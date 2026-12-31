/** Écritures sûres et traduction des erreurs du système, sans jamais citer un chemin. */
import { copyFile, open, rename, rm } from "node:fs/promises";
import { AppError, type AppErrorCode } from "@realmaker/contracts";

const CODES: Record<string, AppErrorCode> = {
  ENOSPC: "STORAGE_FULL",
  EDQUOT: "STORAGE_FULL",
  EACCES: "PERMISSION_DENIED",
  EPERM: "PERMISSION_DENIED",
  EROFS: "PERMISSION_DENIED",
};

export const systemCode = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;

export function toAppError(error: unknown, missing: AppErrorCode = "INTERNAL"): AppError {
  if (error instanceof AppError) return error;
  const code = systemCode(error) ?? "inconnue";
  return new AppError(code === "ENOENT" ? missing : (CODES[code] ?? "INTERNAL"), `Erreur système ${code}`);
}

/** Sous Windows, un antivirus ou l'indexation peuvent retenir un fichier un instant. */
export async function replace(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (attempt >= 5 || !["EPERM", "EACCES", "EBUSY"].includes(systemCode(error) ?? "")) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20 * 2 ** attempt));
    }
  }
}

/**
 * Fichier temporaire, vidé sur le disque, puis renommé : une coupure laisse l'ancienne version ou la nouvelle.
 * `backup` reçoit une copie de l'ancienne, elle aussi mise en place par renommage.
 */
export async function writeAtomic(path: string, content: string, backup?: string): Promise<void> {
  const temporary = `${path}.tmp`;
  try {
    const file = await open(temporary, "w");
    try {
      await file.writeFile(content);
      await file.sync();
    } finally {
      await file.close();
    }
    if (backup) {
      await copyFile(path, `${backup}.tmp`);
      await replace(`${backup}.tmp`, backup);
    }
    await replace(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/** Exécute les tâches une par une ; l'échec de l'une ne bloque pas les suivantes. */
export function createQueue() {
  let last: Promise<unknown> = Promise.resolve();
  return {
    run<T>(task: () => Promise<T>): Promise<T> {
      const next = last.then(task, task);
      last = next.catch(() => {});
      return next;
    },
    idle: () => last,
  };
}
