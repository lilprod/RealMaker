/** Rend directe l'API du preload : erreurs levées en `AppError`, médias rendus en `Blob`. */
import { AppError } from "@realmaker/contracts";
import type { DesktopBridge, PreloadApi, Result } from "../ipc.ts";

async function unwrap<T>(result: Promise<Result<T>>): Promise<T> {
  const value = await result;
  if (value.ok) return value.value;
  throw new AppError(value.code, "Refus du processus principal");
}

/** Champ de fichier rempli par le processus principal (voir `fillInput` dans main.ts). */
async function openMedia(api: PreloadApi, storageKey: string): Promise<Blob> {
  const input = document.createElement("input");
  input.type = "file";
  input.hidden = true;
  input.dataset.rmBridge = crypto.randomUUID();
  document.body.append(input);
  try {
    await unwrap(api.fillInput(input.dataset.rmBridge, storageKey));
    const file = input.files?.[0];
    if (!file) throw new AppError("MEDIA_NOT_FOUND", "Fichier non fourni");
    return file;
  } finally {
    input.remove();
  }
}

export function desktopBridge(api: PreloadApi): DesktopBridge {
  const operations = Object.fromEntries(
    Object.entries(api).map(([name, operation]) => [
      name,
      (...args: unknown[]) => unwrap((operation as (...a: unknown[]) => Promise<Result<unknown>>)(...args)),
    ]),
  ) as unknown as DesktopBridge;
  return { ...operations, openMedia: (storageKey) => openMedia(api, storageKey) };
}
