/**
 * Registre des médias : le rendu ne connaît que des clés opaques. Un chemin n'entre ici que par le sélecteur de
 * fichiers ou par un fichier que l'utilisateur a déposé, et il est vérifié.
 */
import { randomUUID } from "node:crypto";
import { type FileHandle, mkdir, open, readFile, rm, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, join, resolve } from "node:path";
import { AppError, type MediaAsset } from "@realmaker/contracts";
import { createQueue, systemCode, toAppError, writeAtomic } from "./files.ts";

export const EXTENSIONS: Record<MediaAsset["kind"], readonly string[]> = {
  video: ["mp4", "mov", "m4v", "webm", "mkv"],
  audio: ["mp3", "wav", "m4a", "aac", "ogg", "opus", "flac"],
  image: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"],
};
const ALLOWED = new Set(Object.values(EXTENSIONS).flat());
const extensionOf = (path: string) => extname(path).slice(1).toLowerCase();

export function createMediaRegistry(dataDirectory: string) {
  const file = join(dataDirectory, "media-registry.json");
  const copies = join(dataDirectory, "media");
  const queue = createQueue();
  const pending = new Map<string, { handle: FileHandle; path: string; position: number }>();
  let entries: Promise<Map<string, string>> | undefined;

  const readRegistry = async () => {
    for (const path of [file, `${file}.bak`]) {
      try {
        return new Map(Object.entries(JSON.parse(await readFile(path, "utf8")) as Record<string, string>));
      } catch (error) {
        // Illisible autrement qu'absent ou abîmé : ne pas repartir de zéro, on écraserait le registre.
        if (!(error instanceof SyntaxError) && systemCode(error) !== "ENOENT") throw toAppError(error);
      }
    }
    return new Map<string, string>();
  };
  const load = () => {
    entries ??= readRegistry().catch((error) => {
      entries = undefined;
      throw error;
    });
    return entries;
  };

  const add = (path: string): Promise<string> =>
    queue.run(async () => {
      const known = await load();
      for (const [key, value] of known) if (value === path) return key;
      const key = `media:${randomUUID()}`;
      known.set(key, path);
      try {
        await mkdir(dataDirectory, { recursive: true });
        const previous = await stat(file).catch(() => undefined);
        await writeAtomic(file, JSON.stringify(Object.fromEntries(known)), previous ? `${file}.bak` : undefined);
      } catch (error) {
        known.delete(key);
        throw toAppError(error);
      }
      return key;
    });

  const current = (id: unknown) => {
    const copy = typeof id === "string" ? pending.get(id) : undefined;
    if (!copy) throw new AppError("INTERNAL", "Copie inconnue");
    return copy;
  };

  const cancel = async (id: unknown) => {
    const copy = typeof id === "string" ? pending.get(id) : undefined;
    if (!copy) return;
    pending.delete(id as string);
    await copy.handle.close().catch(() => {});
    await rm(copy.path, { force: true });
  };

  return {
    /** Valide un chemin avant de l'inscrire. */
    async register(path: unknown): Promise<string> {
      if (typeof path !== "string" || path.includes("\0") || !isAbsolute(path))
        throw new AppError("PERMISSION_DENIED", "Chemin refusé");
      const clean = resolve(path);
      if (!ALLOWED.has(extensionOf(clean))) throw new AppError("MEDIA_UNSUPPORTED", "Type de fichier refusé");
      const found = await stat(clean).catch((error) => Promise.reject(toAppError(error, "MEDIA_NOT_FOUND")));
      if (!found.isFile()) throw new AppError("MEDIA_UNSUPPORTED", "Ce n'est pas un fichier");
      return add(clean);
    },

    /** Chemin d'un média inscrit et toujours présent. */
    async path(key: unknown): Promise<string> {
      const path = typeof key === "string" ? (await load()).get(key) : undefined;
      if (!path) throw new AppError("MEDIA_NOT_FOUND", "Clé inconnue");
      const found = await stat(path).catch((error) => Promise.reject(toAppError(error, "MEDIA_NOT_FOUND")));
      if (!found.isFile()) throw new AppError("MEDIA_NOT_FOUND", "Ce n'est plus un fichier");
      return path;
    },

    /** Contenu sans fichier d'origine (enregistrement, voix) : copié par morceaux dans les données de l'application. */
    async create(name: unknown): Promise<string> {
      const extension = typeof name === "string" ? extensionOf(basename(name)) : "";
      const id = randomUUID();
      const path = join(copies, `${id}.${ALLOWED.has(extension) ? extension : "bin"}`);
      try {
        await mkdir(copies, { recursive: true });
        pending.set(id, { handle: await open(path, "wx"), path, position: 0 });
      } catch (error) {
        throw toAppError(error);
      }
      return id;
    },
    async append(id: unknown, data: unknown): Promise<void> {
      const copy = current(id);
      if (!(data instanceof Uint8Array)) throw new AppError("INTERNAL", "Morceau refusé");
      try {
        await copy.handle.writeFile(data);
      } catch (error) {
        throw toAppError(error);
      }
    },
    async commit(id: unknown): Promise<string> {
      const copy = current(id);
      try {
        await copy.handle.sync();
        await copy.handle.close();
      } catch (error) {
        await cancel(id);
        throw toAppError(error);
      }
      pending.delete(id as string);
      return add(copy.path);
    },
    cancel,

    async dispose(): Promise<void> {
      await Promise.all([...pending.keys()].map(cancel));
      await queue.idle();
    },
  };
}
