import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const alias = { "@shared": join(import.meta.dirname, "../shared") };

export default defineConfig({
  test: {
    // Un fichier à la fois : les essais partagent le processeur et le disque.
    fileParallelism: false,
    projects: [
      {
        plugins: [react()],
        resolve: { alias },
        publicDir: join(import.meta.dirname, "../../fixtures/media"),
        optimizeDeps: {
          include: ["@realmaker/contracts > zod", "@realmaker/engine > mediabunny"],
        },
        test: {
          name: "navigateur",
          include: ["test/**/*.test.ts"],
          exclude: ["test/e2e.test.ts"],
          testTimeout: 30_000,
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            screenshotFailures: false,
            instances: [{ browser: "chromium" }],
          },
        },
      },
      {
        resolve: { alias },
        test: { name: "bout-en-bout", include: ["test/e2e.test.ts"], testTimeout: 180_000, hookTimeout: 120_000 },
      },
    ],
  },
});
