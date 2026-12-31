/**
 * Écriture OPFS pour les navigateurs sans `createWritable` (Safari avant la version 26) : l'accès synchrone
 * n'existe que dans un worker. Un worker par fichier.
 */
type Message =
  | { id: number; type: "open"; path: string[] }
  | { id: number; type: "write"; position: number; data: Uint8Array<ArrayBuffer> | Blob }
  | { id: number; type: "close" };

type SyncHandle = {
  write(data: Uint8Array, options: { at: number }): number;
  truncate(size: number): void;
  flush(): void;
  close(): void;
};

const COPY_BYTES = 4 * 1024 * 1024;
let access: SyncHandle | null = null;

function writeAll(data: Uint8Array, position: number): void {
  let done = 0;
  while (done < data.length) {
    const written = access?.write(data.subarray(done), { at: position + done }) ?? 0;
    if (written <= 0) throw new DOMException("Écriture incomplète", "QuotaExceededError");
    done += written;
  }
}

async function handle(request: Message): Promise<void> {
  if (request.type === "open") {
    let directory = await navigator.storage.getDirectory();
    for (const part of request.path.slice(0, -1))
      directory = await directory.getDirectoryHandle(part, { create: true });
    const file = await directory.getFileHandle(request.path.at(-1) ?? "", { create: true });
    access = await (file as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle();
    access.truncate(0);
  } else if (request.type === "write") {
    const { data, position } = request;
    if (data instanceof Blob) {
      for (let at = 0; at < data.size; at += COPY_BYTES)
        writeAll(new Uint8Array(await data.slice(at, at + COPY_BYTES).arrayBuffer()), position + at);
    } else writeAll(data, position);
  } else {
    access?.flush();
    access?.close();
    access = null;
  }
}

/** Les messages sont traités dans l'ordre. */
let chain = Promise.resolve();
addEventListener("message", (event: MessageEvent<Message>) => {
  chain = chain.then(() =>
    handle(event.data).then(
      () => postMessage({ id: event.data.id }),
      (error: Error) => postMessage({ id: event.data.id, error: error.name }),
    ),
  );
});
