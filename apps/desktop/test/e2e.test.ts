/**
 * De bout en bout : la vraie application, le vrai moteur, une vidéo de `fixtures` importée, coupée puis exportée,
 * et le fichier produit contrôlé. `REALMAKER_APP` désigne une application empaquetée à essayer à la place.
 * Seuls les dialogues du système sont remplacés : aucun test ne peut les actionner.
 */
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFrameNumber } from "@realmaker/fixtures";
import { type Evaluate, FRAME, inspect } from "@shared/e2e.ts";
import { _electron, type ElectronApplication, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const appDirectory = join(import.meta.dirname, "..");
const fixture = join(appDirectory, "../../fixtures/media/mire-h264.mp4");
const packaged = process.env.REALMAKER_APP;
const captures = process.env.REALMAKER_CAPTURES_DIR;
const exportsDir = process.env.REALMAKER_EXPORTS_DIR;

let root: string;
let media: string;
let destination: string;
let app: ElectronApplication;
let page: Page;
const errors: string[] = [];

async function launch() {
  // Les essais lisent l'interface en français, quelle que soit la langue de la machine.
  const args = [`--user-data-dir=${join(root, "profil")}`, "--lang=fr"];
  // Machine sans carte graphique (serveur d'intégration) : WebGL 2 calculé par le processeur.
  if (process.env.REALMAKER_SOFTWARE_GL) args.push("--ignore-gpu-blocklist", "--enable-unsafe-swiftshader");
  // Chromium refuse son bac à sable système à l'administrateur.
  if (process.platform === "linux" && process.getuid?.() === 0) args.push("--no-sandbox");
  app = await _electron.launch({
    executablePath: packaged ?? (createRequire(import.meta.url)("electron") as string),
    args: packaged ? args : [appDirectory, ...args],
    env: { ...(process.env as Record<string, string>), LANGUAGE: "fr", LANG: "C.UTF-8" },
  });
  await app.evaluate(
    ({ app, dialog, shell }, paths) => {
      app.setPath("documents", paths.documents);
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.media] });
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: paths.destination });
      shell.showItemInFolder = () => {};
    },
    { documents: join(root, "documents"), media, destination },
  );
  page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  // La première liste a pu être lue avant la redirection des documents.
  await page.reload();
  await page.locator("h1").waitFor();
}

const clip = (range: string) => page.getByRole("button", { name: new RegExp(`^Vidéo .*${range}`) });
const openProject = () => page.getByRole("button", { name: /Ouvrir le projet/ }).click();
const chooseFormat = async (current: string, wanted: string) => {
  await page.getByRole("button", { name: current }).click();
  await page.getByRole("menuitemradio", { name: wanted }).click();
};
const savedProject = async () => {
  const folder = join(root, "documents", "RealMaker");
  const [file] = (await readdir(folder)).filter((name) => name.endsWith(".rmproj"));
  return JSON.parse(await readFile(join(folder, file ?? ""), "utf8"));
};

beforeAll(async () => {
  if (!packaged) {
    const { execFileSync } = await import("node:child_process");
    execFileSync(process.execPath, [join(appDirectory, "scripts/build.mjs")], { stdio: "inherit" });
  }
  root = await mkdtemp(join(tmpdir(), "realmaker-e2e-"));
  await mkdir(join(root, "documents"));
  media = join(root, "Ma vidéo d'été.mp4");
  await copyFile(fixture, media);
  destination = join(root, "export.mp4");
  await launch();
});
afterAll(async () => {
  await app?.close().catch(() => {});
  if (root) await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

describe("application d'ordinateur", () => {
  it("isole la page du système", async () => {
    expect(await page.evaluate(() => [typeof process, typeof require])).toEqual(["undefined", "undefined"]);
    expect(page.url()).toBe("app://realmaker/index.html");
    // La page ne peut ni sortir sur le réseau, ni désigner un chemin.
    const sent = await page.evaluate(() =>
      fetch("https://example.com/").then(
        () => "envoyé",
        () => "bloqué",
      ),
    );
    expect(sent).toBe("bloqué");
    const keys = await page.evaluate(() => Object.keys((window as unknown as { realmaker: object }).realmaker));
    expect(keys).not.toContain("registerPath");
    // La tentative ci-dessus laisse une erreur dans la console : elle est attendue.
    errors.length = 0;
  });

  it("importe, coupe, exporte, et le fichier contient les bonnes images et les bons sons", async () => {
    await page.getByRole("button", { name: "Nouveau projet" }).click();
    await page.getByRole("button", { name: "Importer" }).first().click();
    await clip("de 0:00,0 à 0:06,0")
      .waitFor()
      .catch(async (error) => {
        throw new Error(`${error.message}\nÉcran : ${await page.locator("body").innerText()}\n${errors.join("\n")}`);
      });
    await chooseFormat("9:16", "16:9, paysage");
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowRight");
    await page.getByRole("button", { name: "Couper avant" }).click();
    await clip("de 0:00,0 à 0:04,0").waitFor();
    await page.waitForTimeout(800);
    if (captures) await page.screenshot({ path: join(captures, "ordinateur-editeur.png") });

    await page.getByRole("button", { name: "Exporter" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: /Pour les réseaux/ }).waitFor();
    await dialog.getByRole("button", { name: "Exporter" }).click();
    await dialog.getByText("Votre vidéo est prête.").waitFor({ timeout: 120_000 });
    await dialog.getByRole("button", { name: "Ouvrir le fichier" }).click();
    const data = await readFile(destination);
    if (exportsDir) {
      await mkdir(exportsDir, { recursive: true });
      await writeFile(join(exportsDir, `ordinateur-${process.platform}.mp4`), data);
    }

    // Source à 25 i/s, export à 30 : à l'instant 2 + i/30, la source en est à l'image n° (2 + i/30) × 25.
    const wanted = [0, 1, 29, 30, 59, 60, 119];
    const found = await inspect(
      page.evaluate.bind(page) as Evaluate,
      data.toString("base64"),
      "video/mp4",
      wanted.map((index) => (index + 0.5) / 30),
    );
    expect([found.width, found.height]).toEqual([1920, 1080]);
    expect(Math.abs(found.durationS - 4)).toBeLessThan(0.1);
    expect(found.frames.map((frame) => readFrameNumber({ data: Buffer.from(frame, "base64"), ...FRAME }))).toEqual(
      wanted.map((index) => Math.floor((60 + index) * (25 / 30) + 1e-6)),
    );
    expect(found.beepsS).toHaveLength(4);
    for (const [second, beep] of found.beepsS.entries()) expect(Math.abs(beep - second)).toBeLessThan(0.06);
    await dialog.getByRole("button", { name: "Fermer" }).click();
    expect(errors).toEqual([]);

    // Le média n'a pas été copié : le projet ne contient qu'une clé, sans chemin.
    const project = await savedProject();
    expect(project.media[0].storageKey).toMatch(/^media:/);
    expect(JSON.stringify(project)).not.toContain(root);
  });

  it("enregistre la dernière modification quand on ferme la fenêtre aussitôt, et rouvre le média", async () => {
    await chooseFormat("16:9", "1:1, carré");
    await app.close();
    expect((await savedProject()).canvas.width).toBe(1080);
    expect((await savedProject()).canvas.height).toBe(1080);
    await launch();
    await openProject();
    await clip("de 0:00,0 à 0:04,0").waitFor();
    // Les vignettes viennent du fichier d'origine, relu à son emplacement.
    await page.locator(".rm-ed-media-thumb[style]").waitFor();
    expect(errors).toEqual([]);
  });

  it("rouvre le projet après la mort de l'application pendant une modification", async () => {
    await chooseFormat("1:1", "4:5, portrait");
    await page.waitForTimeout(1000);
    const exited = new Promise((resolve) => app.process().once("exit", resolve));
    // Sous Windows, Playwright passe par un interpréteur de commandes : `app.process()` n'est pas l'application.
    process.kill(await app.evaluate(() => process.pid), "SIGKILL");
    await exited;
    await launch();
    await openProject();
    await clip("de 0:00,0 à 0:04,0").waitFor();
  });

  it("signale un média déplacé sans perdre le projet", async () => {
    await app.close();
    await rm(media);
    await launch();
    await openProject();
    await page.getByText("Fichier introuvable").first().waitFor();
  });
});
