/** Refuse toute dépendance installée dont la licence n'est pas dans la liste ci-dessous, donc GPL et AGPL. */
import { execFileSync } from "node:child_process";
import { root } from "./workspace.mjs";

const ALLOWED = new Set([
  "0BSD",
  "Apache-2.0",
  "BlueOak-1.0.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "CC0-1.0",
  "ISC",
  "MIT",
  "MPL-2.0",
  // Polices seulement.
  "OFL-1.1",
  "Python-2.0",
  "Unlicense",
  "WTFPL",
]);

/** Expression SPDX simple : une branche d'un OR suffit, un AND exige tout. */
export function isAllowed(expression) {
  return expression
    .replaceAll(/[()]/g, "")
    .split(/\s+OR\s+/)
    .some((branch) => branch.split(/\s+AND\s+/).every((license) => ALLOWED.has(license.trim())));
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const output = execFileSync("pnpm", ["licenses", "list", "--json"], { cwd: root, encoding: "utf8", maxBuffer: 1e8 });
  const packages = Object.entries(JSON.parse(output)).flatMap(([license, list]) =>
    list.map(({ name }) => ({ name, license })),
  );
  if (packages.length === 0) throw new Error("Aucune dépendance trouvée : lancer pnpm install");
  const refused = packages.filter(({ license }) => !isAllowed(license));
  for (const { name, license } of refused) console.error(`${name} : licence ${license} non autorisée`);
  console.log(`Licences : ${packages.length} dépendances contrôlées, ${refused.length} refusée(s)`);
  process.exitCode = refused.length ? 1 : 0;
}
