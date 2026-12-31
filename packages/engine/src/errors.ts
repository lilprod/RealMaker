import { AppError, type AppErrorCode } from "@realmaker/contracts";
import { UnsupportedInputFormatError } from "mediabunny";

export const aborted = () => new AppError("ABORTED", "Opération annulée");

export function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw aborted();
}

function codeOf(error: Error): AppErrorCode {
  if (error instanceof UnsupportedInputFormatError) return "MEDIA_UNSUPPORTED";
  return error.name === "QuotaExceededError" ? "STORAGE_FULL" : "INTERNAL";
}

/** Toute erreur qui sort du module est une AppError. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (!(error instanceof Error)) return new AppError("INTERNAL", String(error));
  return new AppError(codeOf(error), `${error.name} : ${error.message}`, { cause: error });
}
