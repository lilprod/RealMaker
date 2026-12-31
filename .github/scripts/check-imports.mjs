/**
 * Contrôle les imports entre modules (CLAUDE.md, « Règles communes ») :
 * - un module n'importe que `contracts` ; `editor` peut aussi importer `ui` ; `contracts` n'importe personne ;
 * - `apps/` et `tests/` peuvent tout importer, sauf une application ;
 * - les tests d'`editor` peuvent importer `core`, pour essayer l'interface avec le vrai magasin ;
 * - `fixtures` est réservé aux tests et aux applications ;
 * - aucun chemin relatif ne sort de son module.
 */
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { listFiles, listModules, root } from "./workspace.mjs";

const SCOPE = "@realmaker/";
const IMPORT = /(?:\bfrom|\bimport|\brequire\s*\(|\bimport\s*\(|\bimport\.meta\.resolve\s*\()\s*(["'`])([^"'`\n]+)\1/g;

const isTestFile = (path) => /(^|\/)(test|tests)\/|\.(test|spec)\.\w+$/.test(path);

/** Raison du refus, ou null si l'import est permis. */
function refusal(from, to, inTest, apps) {
  if (to === from.name) return null;
  if (apps.has(to)) return "une application ne s'importe pas";
  if (from.name === `${SCOPE}contracts`) return "contracts ne dépend d'aucun module";
  if (to === `${SCOPE}contracts`) return null;
  if (from.dir.startsWith("apps") || from.dir === "tests") return null;
  if (from.name === `${SCOPE}editor` && to === `${SCOPE}ui`) return null;
  if (inTest && from.name === `${SCOPE}editor` && to === `${SCOPE}core`) return null;
  if (to === `${SCOPE}fixtures`) return inTest ? null : "fixtures est réservé aux tests et aux applications";
  return "passer par @realmaker/contracts";
}

const packageName = (specifier) => specifier.split("/").slice(0, 2).join("/");

export function checkImports(base = root) {
  const modules = listModules(base);
  const apps = new Set(modules.filter((m) => m.dir.startsWith("apps")).map((m) => m.name));
  const problems = [];
  for (const module of modules) {
    const { dependencies = {}, devDependencies = {}, peerDependencies = {} } = module.manifest;
    for (const [names, inTest] of [
      [{ ...dependencies, ...peerDependencies }, false],
      [devDependencies, true],
    ]) {
      for (const name of Object.keys(names).filter((n) => n.startsWith(SCOPE))) {
        const reason = refusal(module, name, inTest, apps);
        if (reason) problems.push(`${module.dir}/package.json → ${name} : ${reason}`);
      }
    }

    const moduleRoot = join(base, module.dir);
    for (const file of listFiles(moduleRoot).filter((f) => /\.[cm]?[jt]sx?$/.test(f))) {
      const where = relative(base, file).split(sep).join("/");
      const inTest = isTestFile(relative(moduleRoot, file).split(sep).join("/"));
      for (const [, , specifier] of readFileSync(file, "utf8").matchAll(IMPORT)) {
        if (specifier.startsWith(SCOPE)) {
          const reason = refusal(module, packageName(specifier), inTest, apps);
          if (reason) problems.push(`${where} → ${specifier} : ${reason}`);
        } else if (specifier.startsWith(".")) {
          const target = resolve(dirname(file), specifier);
          if (!target.startsWith(moduleRoot + sep) && target !== moduleRoot)
            problems.push(`${where} → ${specifier} : chemin qui sort du module`);
        }
      }
    }
  }
  return problems;
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const problems = checkImports();
  for (const problem of problems) console.error(problem);
  console.log(problems.length ? `${problems.length} import(s) interdit(s)` : "Imports entre modules : conformes");
  process.exitCode = problems.length ? 1 : 0;
}
