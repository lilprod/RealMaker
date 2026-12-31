/**
 * Fichiers exportés. La destination vient du dialogue d'enregistrement, jamais du rendu. L'écriture se fait à
 * côté, puis le fichier est renommé : un abandon ne touche pas un fichier existant du même nom.
 */
import { randomUUID } from "node:crypto";
import { type FileHandle, open, rm } from "node:fs/promises";
import { AppError } from "@realmaker/contracts";
import { replace, toAppError } from "./files.ts";

export type ChooseOutput = (suggestedName: string, extension: string) => Promise<string | null>;

type Output = { path: string; part: string; handle: FileHandle | null; done: boolean };

const EXTENSIONS: Record<string, string> = { "video/mp4": "mp4", "video/webm": "webm" };

export function createOutputs(choose: ChooseOutput, show: (path: string) => void) {
  const outputs = new Map<string, Output>();
  const get = (id: unknown) => {
    const output = typeof id === "string" ? outputs.get(id) : undefined;
    if (!output) throw new AppError("INTERNAL", "Sortie inconnue");
    return output;
  };
  const discard = async (id: unknown) => {
    const output = typeof id === "string" ? outputs.get(id) : undefined;
    if (!output || output.done) return;
    outputs.delete(id as string);
    await output.handle?.close().catch(() => {});
    await rm(output.part, { force: true });
  };

  return {
    async create(suggestedName: unknown, mimeType: unknown): Promise<string | null> {
      const extension = typeof mimeType === "string" ? EXTENSIONS[mimeType] : undefined;
      if (!extension || typeof suggestedName !== "string") throw new AppError("INTERNAL", "Format refusé");
      // Un nom seul : aucun séparateur ne doit orienter le dialogue ailleurs.
      const name = suggestedName.replace(/[\\/:*?"<>|\p{Cc}]+/gu, "-").slice(0, 120);
      const path = await choose(name, extension);
      if (!path) return null;
      const id = randomUUID();
      const part = `${path}.${id.slice(0, 8)}.part`;
      try {
        outputs.set(id, { path, part, handle: await open(part, "wx"), done: false });
      } catch (error) {
        throw toAppError(error);
      }
      return id;
    },

    async write(id: unknown, position: unknown, data: unknown): Promise<void> {
      const { handle } = get(id);
      if (!handle || !(data instanceof Uint8Array) || !Number.isSafeInteger(position) || (position as number) < 0)
        throw new AppError("INTERNAL", "Morceau refusé");
      try {
        for (let done = 0; done < data.length; ) {
          const { bytesWritten } = await handle.write(data, done, data.length - done, (position as number) + done);
          done += bytesWritten;
        }
      } catch (error) {
        throw toAppError(error);
      }
    },

    async close(id: unknown): Promise<void> {
      const output = get(id);
      if (!output.handle) throw new AppError("INTERNAL", "Sortie déjà fermée");
      try {
        await output.handle.sync();
        await output.handle.close();
        output.handle = null;
        await replace(output.part, output.path);
        output.done = true;
      } catch (error) {
        await discard(id);
        throw toAppError(error);
      }
    },

    async reveal(id: unknown): Promise<void> {
      const output = get(id);
      if (output.done) show(output.path);
    },

    discard,
    async dispose(): Promise<void> {
      await Promise.all([...outputs.keys()].map(discard));
    },
  };
}
