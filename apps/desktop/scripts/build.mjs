/** Construit les trois parties : processus principal (ESM), preload (CommonJS, exigé par le bac à sable), page. */
import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const here = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const resolve = { alias: { "@shared": here("../shared") } };

await rm(here("dist/main"), { recursive: true, force: true });

/** Tout est inclus dans le fichier produit : le paquet n'embarque aucun `node_modules`. */
const node = (entry, outDir, format, fileName) =>
  build({
    configFile: false,
    root: here("."),
    resolve,
    logLevel: "warn",
    ssr: { noExternal: true, external: ["electron"] },
    build: {
      ssr: here(entry),
      outDir: here(outDir),
      target: "node22",
      rollupOptions: { external: ["electron", /^node:/], output: { format, entryFileNames: fileName } },
    },
  });

await node("src/main/main.ts", "dist/main", "es", "main.js");
await node("src/preload/preload.ts", "dist/preload", "cjs", "preload.cjs");
await build({
  configFile: false,
  root: here("src/renderer"),
  base: "./",
  resolve,
  plugins: [react()],
  logLevel: "warn",
  worker: { format: "es" },
  build: { outDir: here("dist/renderer"), emptyOutDir: true, assetsInlineLimit: 0 },
});
