import { join } from "node:path";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Médias de `pnpm fixtures:media`, servis à la racine : /mire.webm.
  publicDir: join(import.meta.dirname, "../../fixtures/media"),
  optimizeDeps: { include: ["mediabunny", "@realmaker/contracts > zod"] },
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 30_000,
    // Un seul fichier à la fois : les tests comptent les images ouvertes et mesurent des durées.
    fileParallelism: false,
    browser: {
      enabled: true,
      provider: playwright({ launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] } }),
      headless: true,
      screenshotFailures: false,
      instances: [{ browser: "chromium" }],
    },
  },
});
