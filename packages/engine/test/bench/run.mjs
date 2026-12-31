/**
 * Mesures longues : `pnpm --filter @realmaker/engine mesure`, ou `… mesure "minutes=2&conteneur=webm"`.
 * Lance Chromium, suit la mémoire de ses processus et affiche les résultats.
 */
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = join(import.meta.dirname, "../..");
const query = process.argv.slice(2).find((argument) => argument !== "--") ?? "minutes=10";

/** Mémoire résidente, en Mo, par type de processus de ce navigateur (Linux seulement). */
async function memory(profile) {
  const total = {};
  if (process.platform !== "linux") return total;
  for (const pid of (await readdir("/proc")).filter((name) => /^\d+$/.test(name))) {
    try {
      const command = await readFile(`/proc/${pid}/cmdline`, "utf8");
      const type = command.match(/--type=([\w-]+)/)?.[1] ?? "browser";
      if (!command.includes(profile) && !families.has(await parent(pid))) continue;
      families.add(pid);
      const rss = (await readFile(`/proc/${pid}/status`, "utf8")).match(/VmRSS:\s+(\d+)/)?.[1];
      total[type] = (total[type] ?? 0) + Number(rss ?? 0) / 1024;
    } catch {
      // Processus terminé entre-temps.
    }
  }
  return total;
}
const families = new Set();
const parent = async (pid) => (await readFile(`/proc/${pid}/status`, "utf8")).match(/PPid:\s+(\d+)/)?.[1];

const server = await createServer({
  root,
  configFile: false,
  logLevel: "warn",
  publicDir: join(root, "../../fixtures/media"),
  cacheDir: join(root, "node_modules/.vite-mesure"),
  optimizeDeps: { include: ["mediabunny", "@realmaker/contracts > zod"] },
  server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
});
await server.listen();
const profile = await mkdtemp(join(tmpdir(), "realmaker-mesure-"));
const context = await chromium.launchPersistentContext(profile, {
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const samples = [];
try {
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error(String(error)));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/test/bench/index.html?${query}`);
  await page.waitForFunction(() => "measure" in globalThis);
  let finished = false;
  const measuring = page
    .evaluate(() => globalThis.measure())
    .finally(() => {
      finished = true;
    });
  measuring.catch(() => {});
  while (!finished) {
    const { step, progress } = await page.evaluate(() => ({ step: globalThis.step, progress: globalThis.progress }));
    samples.push({ step, progress, ...(await memory(profile)) });
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.log(JSON.stringify(await measuring, null, 2));

  for (const step of ["montage", "source-longue"]) {
    console.log(`\nMémoire pendant « ${step} », médiane en Mo par dixième de l'export`);
    for (let tenth = 0; tenth < 10; tenth++) {
      const part = samples.filter((s) => s.step === step && Math.min(9, Math.floor(s.progress * 10)) === tenth);
      const types = [...new Set(part.flatMap((s) => Object.keys(s)))].filter((k) => k !== "step" && k !== "progress");
      const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
      const columns = types.sort().map((type) => `${type} ${Math.round(median(part.map((s) => s[type] ?? 0)))}`);
      const all = Math.round(median(part.map((s) => types.reduce((sum, type) => sum + (s[type] ?? 0), 0))));
      console.log(`${String(tenth + 1).padStart(2)}/10  total ${all}  (${columns.join(", ")})`);
    }
  }
} finally {
  await context.close();
  await server.close();
  await rm(profile, { recursive: true, force: true });
}
