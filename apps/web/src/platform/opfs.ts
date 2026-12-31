/** Fichiers dans l'espace privé du navigateur (OPFS). */
import { toAppError } from "./errors.ts";

export type FileWriter = {
  write(position: number, data: Uint8Array<ArrayBuffer> | Blob): Promise<void>;
  close(): Promise<void>;
  /** Abandonne ; le fichier partiel reste à supprimer par l'appelant. */
  abort(): Promise<void>;
};

export async function directory(path: readonly string[]): Promise<FileSystemDirectoryHandle> {
  let current = await navigator.storage.getDirectory();
  for (const part of path) current = await current.getDirectoryHandle(part, { create: true });
  return current;
}

export function handleWriter(writable: FileSystemWritableFileStream): FileWriter {
  return {
    write: (position, data) => writable.write({ type: "write", position, data }),
    close: () => writable.close(),
    abort: () => writable.abort(),
  };
}

async function workerWriter(path: string[]): Promise<FileWriter> {
  const worker = new Worker(new URL("./opfs-writer.worker.ts", import.meta.url), { type: "module" });
  const pending = new Map<number, { resolve(): void; reject(error: unknown): void }>();
  let next = 0;
  worker.onmessage = ({ data }: MessageEvent<{ id: number; error?: string }>) => {
    const call = pending.get(data.id);
    pending.delete(data.id);
    if (data.error) call?.reject(toAppError(Object.assign(new Error(), { name: data.error })));
    else call?.resolve();
  };
  worker.onerror = () => {
    for (const call of pending.values()) call.reject(toAppError(new Error("Worker en échec")));
    pending.clear();
  };
  const call = (message: object) =>
    new Promise<void>((resolve, reject) => {
      const id = ++next;
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...message, id });
    });
  try {
    await call({ type: "open", path });
  } catch (error) {
    worker.terminate();
    throw error;
  }
  let ended = false;
  /** Fermer avant d'arrêter le worker libère le verrou du fichier sans délai. */
  const end = async () => {
    if (ended) return;
    ended = true;
    await call({ type: "close" }).finally(() => worker.terminate());
  };
  return {
    write: (position, data) => call({ type: "write", position, data }),
    close: end,
    abort: () => end().catch(() => {}),
  };
}

export async function createFile(path: string[], forceWorker = false): Promise<FileWriter> {
  const folder = await directory(path.slice(0, -1));
  const file = await folder.getFileHandle(path.at(-1) ?? "", { create: true });
  if (!forceWorker && "createWritable" in file) return handleWriter(await file.createWritable());
  return workerWriter(path);
}
