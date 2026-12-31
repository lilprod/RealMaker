/** Les cinq états de chaque écran, les erreurs, la sauvegarde et les pièges de saisie. */
import { AppError } from "@realmaker/contracts";
import { createFakePlatform, sampleProject } from "@realmaker/fixtures";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createDemoServices, demoFiles } from "./demo/services.ts";
import { button, byName, center, cleanup, clips, mouseDrag, start, wait } from "./helpers.tsx";

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await page.viewport(1280, 800);
});

const S = 1_000_000;
const text = (value: string | RegExp, options?: { exact: boolean }) => page.getByText(value, options);
const click = async (name: string | RegExp) => userEvent.click(button(name).first());
const offline = async (value: boolean) => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(!value);
  window.dispatchEvent(new Event(value ? "offline" : "online"));
};
const project = () => ({ ...sampleProject(), name: "Exemple" });
const openSample = async (app: ReturnType<typeof start>) => {
  await click(/Exemple/);
  await expect.poll(() => clips().length).toBeGreaterThan(0);
  return app;
};
async function withClip() {
  const app = start();
  await click("Nouveau projet");
  await click("Importer");
  await expect.poll(() => clips().length).toBe(1);
  return app;
}

describe("accueil", () => {
  it("chargement, puis vide", async () => {
    const services = createDemoServices();
    let ready = () => {};
    const list = services.platform.projects.list;
    services.platform.projects.list = () => new Promise<void>((resolve) => (ready = resolve)).then(list);
    start({ services });
    await expect.element(text("Chargement de vos projets…")).toBeVisible();
    ready();
    await expect.element(text("Créez votre première vidéo.")).toBeVisible();
  });
  it("erreur avec un moyen de réessayer, puis plein, puis hors ligne", async () => {
    const services = createDemoServices({ projects: [project()] });
    const list = services.platform.projects.list;
    services.platform.projects.list = async () => {
      services.platform.projects.list = list;
      throw new AppError("PERMISSION_DENIED", "secret technique");
    };
    start({ services });
    await expect.element(text(/L'accès a été refusé\. Autorisez/)).toBeVisible();
    expect(document.body.textContent).not.toContain("secret");
    await click("Réessayer");
    await expect.element(button(/Exemple/)).toBeVisible();
    await offline(true);
    await expect.element(text(/^Hors ligne/)).toBeVisible();
    await offline(false);
    await expect.poll(() => document.querySelector(".rm-ed-offline")).toBeNull();
  });
  it("un projet trop récent dit quoi faire", async () => {
    const services = createDemoServices({ projects: [project()] });
    start({ services });
    await expect.element(button(/Exemple/)).toBeVisible();
    services.platform.projects.load = async () => {
      throw new AppError("PROJECT_TOO_RECENT", "v2");
    };
    await click(/Exemple/);
    await expect.element(text(/Mettez l'application à jour/)).toBeVisible();
  });
  it("s'affiche en anglais", async () => {
    start({ language: "en" });
    await expect.element(text("Create your first video.")).toBeVisible();
    expect(document.documentElement.lang).toBe("en");
    await click("New project");
    await expect.element(text("Import a video to get started.")).toBeVisible();
  });
});

describe("éditeur", () => {
  it("vide : une phrase et une action principale ; l'export l'explique", async () => {
    start();
    await click("Nouveau projet");
    await expect.element(text("Importez une vidéo pour commencer.")).toBeVisible();
    await expect.element(text("Vos clips apparaîtront ici.")).toBeVisible();
    expect(document.querySelectorAll(".rm-button-primary").length).toBe(1);
    await click("Exporter");
    await expect.element(text("Ajoutez une vidéo avant d'exporter.")).toBeVisible();
  });

  it("importation : progression réelle et annulation sans rien ajouter", async () => {
    const services = createDemoServices();
    const probe = services.media.probe;
    let resume = () => {};
    services.media.probe = async (file) => {
      await new Promise<void>((resolve) => (resume = resolve));
      return probe(file);
    };
    const app = start({ services });
    await click("Nouveau projet");
    await click("Importer");
    await expect.element(page.getByRole("progressbar")).toBeVisible();
    await expect.element(text("0 sur 2")).toBeVisible();
    // « Annuler » désigne aussi le retour en arrière : on vise celui de la progression.
    await userEvent.click(byName("Annuler", document.querySelector(".rm-progress") as Element) as Element);
    await expect.poll(() => document.querySelector("[role=progressbar]")).toBeNull();
    resume();
    await wait(50);
    expect(app.project().media).toEqual([]);
  });

  it("fichier déposé non pris en charge : message et action, les autres sont importés", async () => {
    const app = start();
    await click("Nouveau projet");
    const data = new DataTransfer();
    data.items.add(new File(["x"], "notes.txt", { type: "text/plain" }));
    data.items.add(new File(["x"], "film.webm", { type: "video/webm" }));
    const target = document.querySelector(".rm-ed") as Element;
    target.dispatchEvent(new DragEvent("dragover", { dataTransfer: data, bubbles: true, cancelable: true }));
    await expect.element(text("Déposez vos fichiers ici")).toBeVisible();
    target.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
    await expect.element(text(/Ce fichier n'est pas pris en charge\. Choisissez/)).toBeVisible();
    expect(app.project().media.map((m) => m.name)).toEqual(["film.webm"]);
  });

  it("aperçu en échec : message et nouvel essai", async () => {
    const app = await withClip();
    const seek = app.services.preview.seek;
    app.services.preview.seek = async () => {
      app.services.preview.seek = seek;
      throw new AppError("MEDIA_NOT_FOUND", "absent");
    };
    await userEvent.keyboard("{End}");
    await expect.element(text(/Un fichier est introuvable/)).toBeVisible();
    await click("Réessayer");
    await expect.poll(() => document.querySelector("[role=alert]")).toBeNull();
  });

  it("vignette d'un fichier disparu : le clip le dit", async () => {
    const services = createDemoServices({ projects: [project()] });
    services.media.thumbnail = async () => {
      throw new AppError("MEDIA_NOT_FOUND", "absent");
    };
    await openSample(start({ services }));
    await expect.element(text("Fichier introuvable").first()).toBeVisible();
  });

  it("enregistre en moins de cinq secondes après une modification, pas avant", async () => {
    const app = await withClip();
    await expect.element(text("Enregistrement…")).toBeVisible();
    await expect.element(text("Enregistré", { exact: true })).toBeVisible();
    const save = vi.spyOn(app.services.platform.projects, "save");
    await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}s");
    await expect.element(text("Enregistrement…")).toBeVisible();
    await expect.poll(() => save.mock.calls.length, { timeout: 4000 }).toBe(1);
    expect(save.mock.lastCall?.[0]).toBe(app.project());
  });

  it("échec d'enregistrement : le dire et ne pas sortir en silence", async () => {
    start({ fail: "save" });
    await click("Nouveau projet");
    await click("Importer");
    await expect.element(text(/Il n'y a plus assez d'espace\. Libérez/)).toBeVisible();
    await expect.element(text("Non enregistré")).toBeVisible();
    await click("Retour aux projets");
    await expect.element(button("Retour aux projets")).toBeVisible();
    await click("Retour aux projets");
    await expect.element(text("Vos projets")).toBeVisible();
  });

  it("les raccourcis sont inactifs pendant la saisie", async () => {
    const app = await withClip();
    await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
    await click(/^Renommer le projet/);
    const field = page.getByRole("textbox");
    await userEvent.fill(field, "");
    await expect.element(text("Ce nom est vide. Saisissez un nom.")).toBeVisible();
    const before = app.project();
    await userEvent.type(field, "Les s et k{Backspace} {ArrowLeft}");
    expect(app.project()).toBe(before);
    expect(document.querySelector(".rm-ed-time")?.textContent).toBe("0:01,0");
    await userEvent.keyboard("{Enter}");
    expect(app.project().name).toBe("Les s et");
  });

  it("à la souris : glisser déplace, la poignée rogne, Échap abandonne", async () => {
    const app = start();
    await click("Nouveau projet");
    await click("Importer");
    await expect.poll(() => clips().length).toBe(1);
    await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{/Shift}s");
    const video = () => app.project().tracks[0]?.clips.map((c) => [c.startUs, c.durationUs]);
    const initial = video();
    const first = () => (clips()[0] as Element).getBoundingClientRect();
    const from = { x: first().left + 40, y: first().top + first().height / 2 };

    await mouseDrag(from, { x: from.x + 300, y: from.y }, { abandon: true });
    expect(video()).toEqual(initial);
    await mouseDrag(from, { x: from.x + 300, y: from.y });
    expect(video()).toEqual([
      [0, 4 * S],
      [4 * S, 2 * S],
    ]);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(video()).toEqual(initial);

    await userEvent.click(clips()[0] as Element);
    const handle = () => center(document.querySelector('[data-handle="end"]') as Element);
    // 80 px à 80 px/s : une seconde de moins.
    await mouseDrag(handle(), { x: handle().x - 80, y: handle().y }, { abandon: true });
    expect(video()).toEqual(initial);
    await mouseDrag(handle(), { x: handle().x - 80, y: handle().y });
    expect(video()).toEqual([
      [0, S],
      [S, 4 * S],
    ]);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(video()).toEqual(initial);
  });

  it.each([
    [390, 844],
    [844, 390],
    [375, 667],
  ])("à %i × %i, l'aperçu garde de la place et rien ne déborde", async (width, height) => {
    await page.viewport(width, height);
    await withClip();
    const frame = () => (document.querySelector(".rm-ed-frame") as Element).getBoundingClientRect();
    await expect.poll(() => frame().height).toBeGreaterThan(150);
    const bottom = (selector: string) => (document.querySelector(selector) as Element).getBoundingClientRect().bottom;
    expect(bottom(".rm-ed-actions")).toBeLessThanOrEqual(height);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  });

  it("hors ligne : le dire sans rien bloquer", async () => {
    await withClip();
    await offline(true);
    await expect.element(text(/^Hors ligne/)).toBeVisible();
    await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}s");
    await expect.poll(() => clips().length).toBe(2);
  });
});

describe("export", () => {
  it("fermer n'interrompt pas ; Annuler interrompt et abandonne le fichier", async () => {
    const platform = createFakePlatform({ picked: demoFiles() });
    const discard = vi.fn(async () => {});
    platform.createOutput = async () => ({ stream: new WritableStream(), reveal: async () => {}, discard });
    const services = { ...createDemoServices({ exportStepMs: 200 }), platform };
    start({ services });
    await click("Nouveau projet");
    await click("Importer");
    await expect.poll(() => clips().length).toBe(1);
    await click("Exporter");
    const dialog = () => document.querySelector("dialog") as HTMLElement;
    await userEvent.click(byName("Détails techniques", dialog()) as Element);
    expect(dialog().textContent).toContain("1080 × 1920");
    await userEvent.click(byName("Exporter", dialog()) as Element);
    await expect.element(text("Exportation de la vidéo")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(button(/^Export \d+ %$/)).toBeVisible();
    expect(discard).not.toHaveBeenCalled();
    await click(/^Export \d+ %$/);
    await userEvent.click(byName("Annuler", dialog()) as Element);
    await expect.poll(() => discard.mock.calls.length).toBe(1);
    await expect.element(text("Qualité", { exact: true })).toBeVisible();
  });
  it("erreur : message, action, fichier abandonné", async () => {
    start({ fail: "export" });
    await click("Nouveau projet");
    await click("Importer");
    await expect.poll(() => clips().length).toBe(1);
    await click("Exporter");
    await userEvent.click(byName("Exporter", document.querySelector("dialog") as Element) as Element);
    await expect.element(text(/plus assez d'espace\. Libérez/)).toBeVisible();
    await expect.element(button("Réessayer")).toBeVisible();
  });
  it("enregistrement du fichier refusé par l'utilisateur : on reste sur le choix", async () => {
    const app = await withClip();
    const run = vi.spyOn(app.services.exporter, "export");
    app.services.platform.createOutput = async () => null;
    await click("Exporter");
    await userEvent.click(byName("Exporter", document.querySelector("dialog") as Element) as Element);
    await wait(50);
    expect(run).not.toHaveBeenCalled();
    await expect.element(text("Qualité", { exact: true })).toBeVisible();
  });
});

describe("panne pendant la lecture", () => {
  it("la lecture s'arrête et le message propose de réessayer", async () => {
    const services = createDemoServices({ projects: [project()] });
    let report: (error: unknown) => void = () => {};
    services.preview.onError = (listener) => {
      report = listener;
      return () => {};
    };
    await openSample(start({ services }));
    await click("Lire");
    await expect.element(button("Mettre en pause")).toBeVisible();
    report(new AppError("MEDIA_NOT_FOUND", "secret technique"));
    await expect.element(button("Lire")).toBeVisible();
    await expect.element(button("Réessayer")).toBeVisible();
    expect(document.body.textContent).not.toContain("secret");
  });
});
