/**
 * Projets dans IndexedDB. Chaque enregistrement est une transaction : elle passe entière ou pas du tout, et
 * conserve la version précédente dans la même ligne.
 */
import { AppError, type Project, type ProjectRepository } from "@realmaker/contracts";
import { parseProject, serializeProject } from "@realmaker/core";
import { toAppError } from "./errors.ts";

export type Row = { id: string; json: string; previous?: string };
export const PROJECT_STORE = "projects";

export function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(PROJECT_STORE, { keyPath: "id" });
    request.onsuccess = () => {
      // Une version plus récente ouverte dans un autre onglet ne doit pas rester bloquée.
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(toAppError(request.error));
  });
}

export async function transaction<T>(
  database: IDBDatabase,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T> | undefined,
): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(PROJECT_STORE, mode, { durability: "strict" });
    const request = run(tx.objectStore(PROJECT_STORE));
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = () => reject(toAppError(tx.error ?? request?.error));
  });
}

/** Lecture tolérante : la version précédente prend le relais d'une dernière version abîmée. */
function read(row: Row): Project {
  try {
    return parseProject(row.json);
  } catch (error) {
    // Un projet trop récent n'est pas abîmé : revenir en arrière ferait perdre du travail.
    if (!row.previous || (error instanceof AppError && error.code === "PROJECT_TOO_RECENT")) throw error;
    return parseProject(row.previous);
  }
}

const readable = (json: string) => {
  try {
    parseProject(json);
    return true;
  } catch (error) {
    return error instanceof AppError && error.code === "PROJECT_TOO_RECENT";
  }
};

/** Pour la liste : un projet trop récent ou abîmé reste visible, l'ouvrir dira pourquoi. */
function summary(row: Row): { id: string; name: string; updatedAt: string } {
  for (const json of [row.json, row.previous]) {
    if (json === undefined) continue;
    try {
      const { name, updatedAt } = JSON.parse(json) as { name: unknown; updatedAt: unknown };
      if (typeof name === "string" && typeof updatedAt === "string") return { id: row.id, name, updatedAt };
    } catch {
      // Version illisible : essayer la précédente.
    }
  }
  return { id: row.id, name: "?", updatedAt: new Date(0).toISOString() };
}

export function createProjectRepository(databaseName: string): ProjectRepository {
  let database: Promise<IDBDatabase> | undefined;
  const open = () => {
    database ??= openDatabase(databaseName).catch((error) => {
      database = undefined;
      throw error;
    });
    return database;
  };
  const get = async (id: string) =>
    (await transaction(await open(), "readonly", (store) => store.get(id) as IDBRequest<Row | undefined>)) ?? undefined;

  return {
    async list() {
      const rows = await transaction(await open(), "readonly", (store) => store.getAll() as IDBRequest<Row[]>);
      return (rows ?? []).map(summary);
    },
    async load(id) {
      const row = await get(id);
      if (!row) throw new AppError("INVALID_PROJECT", "Projet absent");
      return read(row);
    },
    async save(project) {
      const json = serializeProject(project);
      await transaction(await open(), "readwrite", (store) => {
        const request = store.get(project.id) as IDBRequest<Row | undefined>;
        request.onsuccess = () => {
          const old = request.result;
          const previous = old && readable(old.json) ? old.json : old?.previous;
          store.put({ id: project.id, json, ...(previous === undefined ? {} : { previous }) } satisfies Row);
        };
        return undefined;
      });
    },
    async remove(id) {
      await transaction(await open(), "readwrite", (store) => store.delete(id));
    },
  };
}
