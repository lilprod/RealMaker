/**
 * Génère les médias synthétiques dans fixtures/media/ (hors Git) : `pnpm fixtures:media`.
 * L'encodage se fait dans Chromium, avec WebCodecs. Chaque fichier est relu et contrôlé avant d'être écrit.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const FALLBACK_CHROMIUM = "/opt/pw-browsers/chromium";
const root = join(import.meta.dirname, "..");
const target = join(root, "media");

async function launch() {
  try {
    return await chromium.launch();
  } catch (error) {
    if (existsSync(FALLBACK_CHROMIUM)) return chromium.launch({ executablePath: FALLBACK_CHROMIUM });
    throw new Error(
      "Chromium absent : lancer « pnpm --filter @realmaker/fixtures exec playwright-core install chromium »",
      {
        cause: error,
      },
    );
  }
}

const server = await createServer({
  root,
  configFile: false,
  logLevel: "warn",
  cacheDir: join(root, "node_modules/.vite"),
  // Sans quoi Vite recharge la page en découvrant cette dépendance pendant la génération.
  optimizeDeps: { include: ["mediabunny"] },
  server: { host: "127.0.0.1", port: 0, strictPort: false },
});
let browser;
try {
  await server.listen();
  browser = await launch();
  const page = await browser.newPage();
  // Date et hasard figés : ils sont inscrits dans les fichiers MP4 et WebM.
  await page.clock.setFixedTime("2027-01-01T00:00:00Z");
  await page.addInitScript(() => {
    Math.random = () => 0.5;
  });
  const { port } = server.httpServer.address();
  await page.goto(`http://127.0.0.1:${port}/media-generator/index.html`);
  await page.waitForFunction(() => "generateMedia" in globalThis);

  await mkdir(target, { recursive: true });
  for (const name of await page.evaluate(() => globalThis.mediaNames)) {
    const { base64, report } = await page.evaluate((n) => globalThis.generateMedia(n), name);
    const bytes = Buffer.from(base64, "base64");
    await writeFile(join(target, name), bytes);
    const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
    console.log(`${name.padEnd(20)} ${String(bytes.length).padStart(8)} octets  ${digest}  ${report}`);
  }
} finally {
  await browser?.close();
  await server.close();
}
