/** Un fichier par projet dans un dossier de l'utilisateur, avec la version précédente à côté. */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { AppError } from "@realmaker/contracts";
import { parseProject } from "@realmaker/core";
import type { ProjectSummary } from "../ipc.ts";
import { createQueue, systemCode, toAppError, writeAtomic } from "./files.ts";

export const EXTENSION = ".rmproj";
export const BACKUP = ".bak";

/** Un identifiant vient d'un fichier non fiable : il ne devient un nom de fichier que s'il est anodin. */
export function projectFileName(id: string): string {
  const plain = /^[a-z0-9_-]{1,80}$/.test(id);
  return `${plain ? `p-${id}` : `h-${createHash("sha256").update(id).digest("hex")}`}${EXTENSION}`;
}

const readText = (path: string) =>
  readFile(path, "utf8").catch((error) => {
    if (systemCode(error) === "ENOENT") return undefined;
    throw toAppError(error);
  });

const isTooRecent = (error: unknown) => error instanceof AppError && error.code === "PROJECT_TOO_RECENT";
const readable = (json: string) => {
  try {
    parseProject(json);
    return true;
  } catch (error) {
    return isTooRecent(error);
  }
};

export function createProjectStore(directory: () => string) {
  const queue = createQueue();
  const pathOf = (id: unknown) => {
    if (typeof id !== "string" || !id) throw new AppError("INVALID_PROJECT", "Identifiant absent");
    return join(directory(), projectFileName(id));
  };

  return {
    async list(): Promise<ProjectSummary[]> {
      const names = await readdir(directory()).catch((error) => {
        if (systemCode(error) === "ENOENT") return [];
        throw toAppError(error);
      });
      const bases = new Set(
        names.flatMap((name) => {
          const base = name.endsWith(BACKUP) ? name.slice(0, -BACKUP.length) : name;
          return base.endsWith(EXTENSION) ? [base] : [];
        }),
      );
      const found: ProjectSummary[] = [];
      for (const base of bases) {
        const path = join(directory(), base);
        for (const candidate of [path, path + BACKUP]) {
          try {
            const { id, name, updatedAt } = JSON.parse((await readText(candidate)) ?? "") as Record<string, unknown>;
            if (typeof id === "string" && typeof name === "string" && typeof updatedAt === "string") {
              found.push({ id, name, updatedAt });
              break;
            }
          } catch {
            // Version absente ou illisible : essayer la précédente.
          }
        }
      }
      return found;
    },

    async load(id: unknown): Promise<string> {
      const path = pathOf(id);
      const current = await readText(path);
      let failure: unknown = new AppError("INVALID_PROJECT", "Projet absent");
      if (current !== undefined) {
        try {
          parseProject(current);
          return current;
        } catch (error) {
          // Un projet trop récent n'est pas abîmé : revenir en arrière ferait perdre du travail.
          if (isTooRecent(error)) throw error;
          failure = error;
        }
      }
      const previous = await readText(path + BACKUP);
      if (previous === undefined) throw failure;
      parseProject(previous);
      return previous;
    },

    save(json: unknown): Promise<void> {
      return queue.run(async () => {
        if (typeof json !== "string") throw new AppError("INVALID_PROJECT", "Contenu absent");
        const path = pathOf(parseProject(json).id);
        try {
          await mkdir(directory(), { recursive: true });
          const current = await readText(path);
          // Une version abîmée n'écrase pas la bonne copie.
          const keep = current !== undefined && readable(current);
          await writeAtomic(path, json, keep ? path + BACKUP : undefined);
        } catch (error) {
          throw toAppError(error);
        }
      });
    },

    remove(id: unknown): Promise<void> {
      return queue.run(async () => {
        const path = pathOf(id);
        // La copie d'abord : sinon une coupure ferait réapparaître une ancienne version.
        await rm(path + BACKUP, { force: true });
        await rm(path, { force: true });
      });
    },

    idle: queue.idle,
  };
}
