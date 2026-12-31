import { AppError, type AppErrorCode } from "@realmaker/contracts";

const CODES: Record<string, AppErrorCode> = {
  QuotaExceededError: "STORAGE_FULL",
  NotAllowedError: "PERMISSION_DENIED",
  SecurityError: "PERMISSION_DENIED",
};

/** Le message ne garde que la nature de l'erreur : celui du navigateur peut citer un nom de fichier. */
export function toAppError(error: unknown, missing: AppErrorCode = "INTERNAL"): AppError {
  if (error instanceof AppError) return error;
  const name = error instanceof Error ? error.name : "Erreur inconnue";
  return new AppError(name === "NotFoundError" ? missing : (CODES[name] ?? "INTERNAL"), name);
}
