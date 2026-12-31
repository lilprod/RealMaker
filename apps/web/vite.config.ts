import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { csp } from "./csp-plugin.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  // Adresses relatives : le site peut être publié dans un sous-dossier.
  base: "./",
  plugins: [react(), csp()],
  resolve: { alias: { "@shared": here("../shared") } },
  worker: { format: "es" },
  build: {
    // Rien en `data:` : la politique de sécurité ne l'autorise pas pour les polices.
    assetsInlineLimit: 0,
    rollupOptions: { input: { main: here("index.html"), mesure: here("mesure.html") } },
  },
});
