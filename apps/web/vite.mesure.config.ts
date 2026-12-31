/** La page de mesure seule, sans l'application : un dossier que n'importe quel hébergement de fichiers peut servir. */
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { csp } from "./csp-plugin.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const asIndex = (): Plugin => ({
  name: "realmaker-mesure-index",
  enforce: "post",
  generateBundle(_options, bundle) {
    const page = bundle["mesure.html"];
    if (page) page.fileName = "index.html";
  },
});

export default defineConfig({
  root: here("."),
  // Adresses relatives, workers compris : à la racine d'un domaine comme dans un sous-dossier.
  base: "./",
  plugins: [csp(), asIndex()],
  worker: { format: "es" },
  build: {
    outDir: here("dist-mesure"),
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rollupOptions: { input: here("mesure.html") },
  },
});
