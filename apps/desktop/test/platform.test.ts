import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, openAsBlob } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppError } from "@realmaker/contracts";
import { sampleProject } from "@realmaker/fixtures";
import { type Harness, platformSuite } from "@shared/platform-suite.ts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DesktopBridge } from "../src/ipc.ts";
import { BACKUP, projectFileName } from "../src/main/projects.ts";
import { createService, type Service, type System } from "../src/main/service.ts";
import { createDesktopPlatform } from "../src/renderer/platform.ts";

/** Le pont, sans Electron : le même service que le processus principal, appelé directement. */
function directBridge(service: Service): DesktopBridge {
  const { registerPath: _, ...operations } = service.handlers;
  return {
    ...(operations as unknown as DesktopBridge),
    registerFile: async () => null,
    openMedia: async (key) => openAsBlob(await service.mediaPath(key)),
  };
}

async function createDesktopHarness() {
  const root = await mkdtemp(join(tmpdir(), "realmaker-essai-"));
  const picked = join(root, "choisis");
  const projects = join(root, "projets");
  await mkdir(picked);
  await mkdir(projects);
  let chosenMedia: string[] = [];
  let chosenOutput: string | null = null;
  const sleeping = new Set<number>();
  const shown: string[] = [];
  const system: System = {
    dataDirectory: join(root, "donnees"),
    projectDirectory: () => projects,
    chooseMedia: async () => chosenMedia,
    chooseOutput: async () => chosenOutput,
    showFile: (path) => shown.push(path),
    preventSleep: () => {
      sleeping.add(sleeping.size + 1);
      return sleeping.size;
    },
    allowSleep: (id) => void sleeping.delete(id),
  };
  let service = createService(system);
  const harness: Harness = {
    reopen: () => {
      service = createService(system);
      return createDesktopPlatform(directBridge(service));
    },
    async choose(files) {
      chosenMedia = [];
      for (const { name, bytes } of files) {
        await writeFile(join(picked, name), bytes);
        chosenMedia.push(join(picked, name));
      }
    },
    async chooseOutput(name) {
      chosenOutput = name === null ? null : join(root, name);
      return async () => {
        const left = (await readdir(root)).filter((file) => file.endsWith(".part"));
        expect(left).toEqual([]);
        return chosenOutput && existsSync(chosenOutput) ? new Uint8Array(await readFile(chosenOutput)) : null;
      };
    },
    loseMedia: async (key) => rm(await service.mediaPath(key)),
    corruptProject: (id) => writeFile(join(projects, projectFileName(id)), '{"schemaVersion":1,"id'),
    writeRawProject: (id, json) => writeFile(join(projects, projectFileName(id)), json),
    async crashWhileSaving(versions, delayMs) {
      const file = join(root, "versions.json");
      await writeFile(file, JSON.stringify(versions.map((version) => JSON.stringify(version))));
      // Un vrai processus, tué sans préavis (SIGKILL ; TerminateProcess sous Windows).
      const child = spawn(process.execPath, [join(import.meta.dirname, "crash-child.ts"), projects, file], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      let completed = 0;
      let errors = "";
      child.stdout.on("data", (data: Buffer) => (completed += data.length));
      child.stderr.on("data", (data: Buffer) => (errors += data.toString()));
      const exited = once(child, "exit");
      if (delayMs > 0) await Promise.race([once(child.stdout, "data"), exited]);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      expect(child.exitCode, errors).toBeNull();
      child.kill("SIGKILL");
      await exited;
      return completed;
    },
    dispose: () => rm(root, { recursive: true, force: true }),
  };
  return { harness, root, picked, projects, system, shown, sleeping, service: () => service };
}

platformSuite({
  kind: "desktop",
  test: { describe, it, expect, beforeEach, afterEach },
  createHarness: async () => (await createDesktopHarness()).harness,
  sample: sampleProject,
});

/** Ce qui n'existe que sur ordinateur : rien de ce qu'envoie le rendu n'est cru sur parole. */
describe("contrôles du processus principal", () => {
  let desktop: Awaited<ReturnType<typeof createDesktopHarness>>;
  beforeEach(async () => {
    desktop = await createDesktopHarness();
  });
  afterEach(() => desktop.harness.dispose());
  const call = (name: keyof Service["handlers"], ...args: unknown[]) => desktop.service().handlers[name](...args);
  const refused = (promise: Promise<unknown>) =>
    promise.then(
      () => "accepté",
      (error) => (error as AppError).code,
    );

  it("refuse les chemins relatifs, les dossiers et les fichiers qui ne sont pas des médias", async () => {
    await writeFile(join(desktop.picked, "secret.txt"), "x");
    await mkdir(join(desktop.picked, "dossier.mp4"));
    expect(await refused(call("registerPath", "film.mp4"))).toBe("PERMISSION_DENIED");
    expect(await refused(call("registerPath", `${desktop.picked}/a\0.mp4`))).toBe("PERMISSION_DENIED");
    expect(await refused(call("registerPath", 42))).toBe("PERMISSION_DENIED");
    expect(await refused(call("registerPath", join(desktop.picked, "secret.txt")))).toBe("MEDIA_UNSUPPORTED");
    expect(await refused(call("registerPath", join(desktop.picked, "dossier.mp4")))).toBe("MEDIA_UNSUPPORTED");
    expect(await refused(call("registerPath", join(desktop.picked, "absent.mp4")))).toBe("MEDIA_NOT_FOUND");
  });

  it("enregistre un fichier à son emplacement, sans copie, sous une clé stable", async () => {
    const path = join(desktop.picked, "film.mp4");
    await writeFile(path, "abc");
    const key = await call("registerPath", path);
    expect(await call("registerPath", path)).toBe(key);
    expect(await desktop.service().mediaPath(key)).toBe(path);
    expect(existsSync(join(desktop.root, "donnees", "media"))).toBe(false);
  });

  it("garde le registre des médias si sa dernière version est abîmée", async () => {
    await desktop.harness.choose([{ name: "a.png", type: "image/png", bytes: Uint8Array.of(1) }]);
    const [first] = (await call("pickMedia", ["image"])) as { storageKey: string }[];
    await desktop.harness.choose([{ name: "b.png", type: "image/png", bytes: Uint8Array.of(2) }]);
    await call("pickMedia", ["image"]);
    await writeFile(join(desktop.root, "donnees", "media-registry.json"), "{");
    desktop.harness.reopen();
    expect(await desktop.service().mediaPath(first?.storageKey)).toBe(join(desktop.picked, "a.png"));
  });

  it("ne détruit pas un fichier existant quand l'export est abandonné", async () => {
    await writeFile(join(desktop.root, "ancien.mp4"), "ancien");
    await desktop.harness.chooseOutput("ancien.mp4");
    const id = await call("outputCreate", "ancien.mp4", "video/mp4");
    await call("outputWrite", id, 0, Uint8Array.of(1, 2, 3));
    await call("outputDiscard", id);
    expect(await readFile(join(desktop.root, "ancien.mp4"), "utf8")).toBe("ancien");
  });

  it("refuse une écriture hors norme et un format inattendu", async () => {
    await desktop.harness.chooseOutput("a.mp4");
    const id = await call("outputCreate", "a.mp4", "video/mp4");
    expect(await refused(call("outputWrite", id, -1, Uint8Array.of(1)))).toBe("INTERNAL");
    expect(await refused(call("outputWrite", id, 0, "texte"))).toBe("INTERNAL");
    expect(await refused(call("outputWrite", "autre", 0, Uint8Array.of(1)))).toBe("INTERNAL");
    expect(await refused(call("outputCreate", "a.exe", "application/x-msdownload"))).toBe("INTERNAL");
    await desktop.service().dispose();
    expect((await readdir(desktop.root)).filter((name) => name.endsWith(".part"))).toEqual([]);
  });

  it("montre le fichier terminé et libère la mise en veille", async () => {
    await desktop.harness.chooseOutput("a.mp4");
    const platform = createDesktopPlatform(directBridge(desktop.service()));
    const output = await platform.createOutput("a.mp4", "video/mp4");
    await output?.stream.getWriter().close();
    await output?.reveal();
    expect(desktop.shown).toEqual([join(desktop.root, "a.mp4")]);
    await platform.keepAwake();
    expect(desktop.sleeping.size).toBe(1);
    await desktop.service().release();
    expect(desktop.sleeping.size).toBe(0);
  });

  it("vérifie le projet reçu et garde la version précédente dans un fichier à part", async () => {
    expect(await refused(call("projectSave", '{"id":"x"}'))).toBe("INVALID_PROJECT");
    expect(await refused(call("projectSave", 3))).toBe("INVALID_PROJECT");
    await call("projectSave", JSON.stringify({ ...sampleProject(), name: "Un" }));
    await call("projectSave", JSON.stringify({ ...sampleProject(), name: "Deux" }));
    const file = join(desktop.projects, projectFileName(sampleProject().id));
    expect(JSON.parse(await readFile(file, "utf8")).name).toBe("Deux");
    expect(JSON.parse(await readFile(file + BACKUP, "utf8")).name).toBe("Un");
    // Interruption entre les deux renommages : le fichier principal manque, la copie suffit.
    await rm(file);
    desktop.harness.reopen();
    expect(JSON.parse((await call("projectLoad", sampleProject().id)) as string).name).toBe("Un");
  });
});
