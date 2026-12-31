import { join } from "node:path";
import { defineConfig } from "vitest/config";

const resolve = { alias: { "@shared": join(import.meta.dirname, "../shared") } };

export default defineConfig({
  test: {
    fileParallelism: false,
    projects: [
      { resolve, test: { name: "unitaire", include: ["test/**/*.test.ts"], exclude: ["test/e2e.test.ts"] } },
      // Lance l'application : demande Electron installé et, sous Linux, un écran (`xvfb-run`).
      {
        resolve,
        test: { name: "bout-en-bout", include: ["test/e2e.test.ts"], testTimeout: 180_000, hookTimeout: 120_000 },
      },
    ],
  },
});
