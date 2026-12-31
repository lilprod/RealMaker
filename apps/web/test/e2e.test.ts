/**
 * De bout en bout : l'application construite, le vrai moteur, une vidéo de `fixtures` importée, coupée puis
 * exportée, et le fichier produit contrôlé image par image et au son.
 */
import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { readFrameNumber } from "@realmaker/fixtures";
import { type Evaluate, FRAME, inspect } from "@shared/e2e.ts";
import { type BrowserContext, chromium, type Page } from "playwright";
import { build, type PreviewServer, preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const media = join(root, "../../fixtures/media/mire.webm");
const captures = process.env.REALMAKER_CAPTURES_DIR;
const exportsDir = process.env.REALMAKER_EXPORTS_DIR;

let server: PreviewServer;
let url: string;

beforeAll(async () => {
  const config = { root, configFile: join(root, "vite.config.ts"), logLevel: "error" as const };
  await build(config);
  server = await preview({ ...config, preview: { port: 0 } });
  url = server.resolvedUrls?.local[0] ?? "";
});
afterAll(() => server?.close());

const capture = async (page: Page, name: string) => {
  if (captures) await page.screenshot({ path: join(captures, name) });
};

/** Tue sans préavis le navigateur lancé sur ce profil, et lui seul : son chemin est unique à cet essai. */
async function killBrowser(profile: string) {
  execFileSync("pkill", ["-KILL", "-f", `user-data-dir=${profile}`]);
  await new Promise((resolve) => setTimeout(resolve, 500));
}

/** Erreurs de page et requêtes sortantes : les deux doivent rester vides. */
function watch(page: Page, origin = url) {
  const errors: string[] = [];
  const foreign: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("request", (request) => {
    const target = request.url();
    if (!target.startsWith(origin) && !/^(data|blob):/.test(target)) foreign.push(target);
  });
  return { errors, foreign };
}

async function importCutExport(page: Page) {
  await page.getByRole("button", { name: "Nouveau projet" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Importer" }).first().click();
  await (await chooser).setFiles(media);
  await page.getByRole("button", { name: /^Vidéo mire\.webm/ }).waitFor();
  await page.getByRole("button", { name: "9:16" }).click();
  await page.getByRole("menuitemradio", { name: "16:9, paysage" }).click();
  // Deux secondes plus loin, au clavier, puis retrait de ce qui précède.
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.getByRole("button", { name: "Couper avant" }).click();
  await page.getByRole("button", { name: /de 0:00,0 à 0:04,0/ }).waitFor();
}

describe("application web construite", () => {
  let context: BrowserContext;
  beforeAll(async () => {
    const browser = await chromium.launch();
    context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "fr-FR" });
    // Chemin de Safari : ni sélecteur d'enregistrement, ni partage.
    await context.addInitScript(() => {
      delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    });
  });
  afterAll(() => context?.browser()?.close());

  it("importe, coupe, exporte, et le fichier contient les bonnes images et les bons sons", async () => {
    const page = await context.newPage();
    const { errors, foreign } = watch(page);
    await page.goto(url);
    await importCutExport(page);
    await page.waitForTimeout(800);
    await capture(page, "web-editeur.png");

    await page.getByRole("button", { name: "Exporter" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: /Pour les réseaux/ }).waitFor();
    await dialog.getByRole("button", { name: "Exporter" }).click();
    await dialog.getByText("Votre vidéo est prête.").waitFor({ timeout: 120_000 });
    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Ouvrir le fichier" }).click();
    const file = await download;
    const path = join(tmpdir(), `realmaker-web-${process.pid}-${file.suggestedFilename()}`);
    await file.saveAs(path);
    const data = await readFile(path);
    if (exportsDir) {
      await mkdir(exportsDir, { recursive: true });
      await writeFile(join(exportsDir, `web-${file.suggestedFilename().replace(/ /g, "-")}`), data);
    }

    // 4 s à 30 i/s : l'image n° i montre l'image n° 60 + i de la source.
    const wanted = [0, 1, 29, 30, 59, 60, 119];
    const found = await inspect(
      page.evaluate.bind(page) as Evaluate,
      data.toString("base64"),
      file.suggestedFilename().endsWith(".webm") ? "video/webm" : "video/mp4",
      wanted.map((index) => (index + 0.5) / 30),
    );
    expect([found.width, found.height]).toEqual([1920, 1080]);
    expect(Math.abs(found.durationS - 4)).toBeLessThan(0.1);
    expect(found.frames.map((frame) => readFrameNumber({ data: Buffer.from(frame, "base64"), ...FRAME }))).toEqual(
      wanted.map((index) => 60 + index),
    );
    expect(found.beepsS).toHaveLength(4);
    for (const [second, beep] of found.beepsS.entries()) expect(Math.abs(beep - second)).toBeLessThan(0.05);
    expect(errors).toEqual([]);
    expect(foreign).toEqual([]);

    // Après rechargement, le projet et son média sont toujours là.
    await page.reload();
    await page.getByRole("button", { name: /Ouvrir le projet Sans titre/ }).click();
    await page.getByRole("button", { name: /de 0:00,0 à 0:04,0/ }).waitFor();
    await page.close();
  });

  it("rouvre le projet après la mort du navigateur pendant une modification", async () => {
    const profile = join(tmpdir(), `realmaker-profil-${process.pid}-${Date.now()}`);
    const launch = () => chromium.launchPersistentContext(profile, { locale: "fr-FR" });
    const first = await launch();
    const page = first.pages()[0] ?? (await first.newPage());
    await page.goto(url);
    await importCutExport(page);
    await page.getByText("Enregistré", { exact: true }).waitFor();
    // Une modification en attente d'écriture au moment de la mort.
    await page.getByRole("button", { name: "16:9" }).click();
    await page.getByRole("menuitemradio", { name: "1:1, carré" }).click();
    await page.waitForTimeout(1000);
    await killBrowser(profile);
    await first.close().catch(() => {});

    const second = await launch();
    const reopened = second.pages()[0] ?? (await second.newPage());
    await reopened.goto(url);
    await reopened.getByRole("button", { name: /Ouvrir le projet Sans titre/ }).click();
    await reopened.getByRole("button", { name: /de 0:00,0 à 0:04,0/ }).waitFor();
    await second.close();
  });
});

/** Un serveur de fichiers nu : aucun en-tête particulier, seulement le type de chaque fichier. */
async function staticServer(folder: string, prefix: string): Promise<{ server: Server; url: string }> {
  const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
  const server = createServer(async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    const name = path.slice(prefix.length) || "index.html";
    try {
      if (!path.startsWith(prefix) || name.includes("..")) throw new Error("hors du site");
      const content = await readFile(join(folder, name));
      response.writeHead(200, { "content-type": types[extname(name)] ?? "application/octet-stream" }).end(content);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return { server, url: `http://127.0.0.1:${port}${prefix}` };
}

describe("page de mesure publiée seule, sur un écran de téléphone", () => {
  const folder = join(root, "dist-mesure");
  beforeAll(async () => {
    await build({ root, configFile: join(root, "vite.mesure.config.ts"), logLevel: "error" });
  });

  it("ne contient que ses fichiers, sans l'application, et demande à ne pas être indexée", async () => {
    const files = (await readdir(folder, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
    expect(files).toContain("index.html");
    expect(files.filter((name) => name.endsWith(".html"))).toEqual(["index.html"]);
    expect(files.filter((name) => /\.woff2?$/.test(name))).toEqual([]);
    const html = await readFile(join(folder, "index.html"), "utf8");
    expect(html).toContain('name="robots" content="noindex, nofollow"');
    expect(html).toContain("Content-Security-Policy");
    expect(html).not.toMatch(/(src|href)="\/(?!\/)/);
  });

  it.each(["/", "/un/sous-dossier/"])("mesure, servie sous %s, sans divulguer de nom ni sortir", async (prefix) => {
    const site = await staticServer(folder, prefix);
    const browser = await chromium.launch();
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: "fr-FR",
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const page = await context.newPage();
    const { errors, foreign } = watch(page, site.url);
    // Export raccourci : les trois minutes se mesurent sur le téléphone.
    await page.goto(`${site.url}?duree=8`);
    if (prefix === "/") await capture(page, "mesure-accueil.png");
    await page.getByLabel("Choisir une vidéo").setInputFiles(media);
    await page.getByRole("button", { name: "Lancer la mesure" }).click();
    await page.getByText("Mesure terminée.", { exact: false }).waitFor({ timeout: 120_000 });
    await page.getByRole("button", { name: "Copier le résultat" }).click();
    await page.getByText("Résultat copié.").waitFor();
    const report = await page.evaluate(() => navigator.clipboard.readText());
    if (prefix === "/") {
      if (exportsDir) await writeFile(join(exportsDir, "rapport-mesure-chromium.txt"), report);
      await capture(page, "mesure-resultat.png");
      if (captures) await page.screenshot({ path: join(captures, "mesure-resultat-entier.png"), fullPage: true });
    }
    expect(report).toMatch(/H\.264 : oui \/ oui/);
    expect(report).toContain("RÉUSSI");
    expect(report).toMatch(/durée 8 s/);
    expect(report).toMatch(/lu par le système : [+-]?\d/);
    expect(report).not.toContain("ÉCHEC");
    expect(report).not.toContain("mire");
    expect(errors).toEqual([]);
    expect(foreign).toEqual([]);
    await browser.close();
    site.server.close();
  });
});
