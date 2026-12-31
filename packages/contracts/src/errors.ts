export type AppErrorCode =
  | "INVALID_COMMAND"
  | "INVALID_PROJECT"
  | "PROJECT_TOO_RECENT"
  | "MEDIA_NOT_FOUND"
  | "MEDIA_UNSUPPORTED"
  | "CODEC_UNAVAILABLE"
  | "STORAGE_FULL"
  | "PERMISSION_DENIED"
  | "MODEL_DOWNLOAD_FAILED"
  | "ABORTED"
  | "INTERNAL";

/** `message` est destiné aux journaux ; l'interface traduit `code` pour l'utilisateur. */
export class AppError extends Error {
  readonly code: AppErrorCode;
  constructor(code: AppErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "AppError";
    this.code = code;
  }
}
