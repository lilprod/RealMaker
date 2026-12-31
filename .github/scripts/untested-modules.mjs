/** Termine `pnpm test` en nommant les modules sans test : leur succès apparent ne prouve rien. */
import { join } from "node:path";
import { listFiles, listModules, root } from "./workspace.mjs";

const untested = listModules().filter(
  ({ dir }) => !listFiles(join(root, dir)).some((file) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(file)),
);
console.log(
  untested.length
    ? `\nATTENTION, modules SANS AUCUN TEST : ${untested.map((m) => m.dir).join(", ")}`
    : "\nChaque module a des tests",
);
