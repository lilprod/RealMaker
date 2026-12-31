import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

export const root = join(import.meta.dirname, "../..");

/** Fichiers d'un dossier, sans les dépendances ni les fichiers produits. */
export function listFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (["node_modules", "dist", "coverage"].includes(entry.name) || entry.isSymbolicLink()) return [];
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

/** Modules du dépôt : { dir, name, manifest }, `dir` relatif à la racine. */
export function listModules(base = root) {
  const children = (parent) =>
    existsSync(join(base, parent)) ? readdirSync(join(base, parent)).map((name) => join(base, parent, name)) : [];
  return [...children("packages"), ...children("apps"), join(base, "fixtures"), join(base, "tests")]
    .filter((dir) => existsSync(join(dir, "package.json")))
    .map((dir) => {
      const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      return { dir: relative(base, dir), name: manifest.name, manifest };
    });
}
