/** Parcours complet de la phase 1 : importer, couper, exporter, au clavier puis au toucher. */
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { button, byName, center, cleanup, clips, frames, pinch, start, swipe, tabTo, tap, wait } from "./helpers.tsx";

afterEach(async () => {
  cleanup();
  await page.viewport(1280, 800);
});

const S = 1_000_000;
const video = (project: ReturnType<ReturnType<typeof start>["project"]>) =>
  (project.tracks.find((t) => t.kind === "visual")?.clips ?? []).map((c) => [c.startUs, c.durationUs]);
const times = () => [...document.querySelectorAll(".rm-ed-time")].map((e) => e.textContent);

describe("au clavier, sur ordinateur", () => {
  it("créer, importer, diviser, couper, déplacer, supprimer, annuler, changer de format, exporter, rouvrir", async () => {
    const app = start();
    await tabTo(() => byName("Nouveau projet"));
    await userEvent.keyboard("{Enter}");
    await tabTo(() => byName("Importer"));
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => clips().length).toBe(1);
    expect(clips("audio").length).toBe(1);
    expect(video(app.project())).toEqual([[0, 6 * S]]);

    await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{/Shift}");
    await expect.poll(times).toEqual(["0:02,0", "0:06,0"]);
    await userEvent.keyboard("{ArrowRight}{ArrowLeft}");
    await userEvent.keyboard("s");
    expect(video(app.project())).toEqual([
      [0, 2 * S],
      [2 * S, 4 * S],
    ]);
    // La partie droite est sélectionnée.
    await expect.poll(() => clips()[1]?.getAttribute("aria-pressed")).toBe("true");

    await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
    await tabTo(() => byName("Couper avant"));
    await userEvent.keyboard("{Enter}");
    expect(video(app.project())).toEqual([
      [0, 2 * S],
      [2 * S, 3 * S],
    ]);

    await tabTo(() => byName("Vers la gauche"));
    await userEvent.keyboard("{Enter}");
    expect(video(app.project())).toEqual([
      [0, 3 * S],
      [3 * S, 2 * S],
    ]);

    // Rallonger sans glisser : le menu « Plus », au clavier. La partie coupée revient.
    await tabTo(() => byName("Plus"));
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.activeElement?.textContent).toBe("Rallonger le début");
    await userEvent.keyboard("{Enter}");
    expect(video(app.project())).toEqual([
      [0, 4 * S],
      [4 * S, 2 * S],
    ]);
    await userEvent.keyboard("{Control>}z{/Control}");

    await userEvent.keyboard("{Delete}");
    expect(video(app.project())).toEqual([[0, 2 * S]]);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(video(app.project()).length).toBe(2);
    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    expect(video(app.project()).length).toBe(1);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(video(app.project()).length).toBe(2);

    await tabTo(() => byName("9:16"));
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.activeElement?.getAttribute("role")).toBe("menuitemradio");
    await userEvent.keyboard("{Home}{Enter}");
    expect(app.project().canvas).toMatchObject({ width: 1920, height: 1080 });

    // Espace lit et met en pause, même depuis un clip.
    await userEvent.keyboard("{Home}");
    await tabTo(() => clips()[0]);
    await userEvent.keyboard(" ");
    await expect.element(button("Mettre en pause")).toBeVisible();
    expect(document.documentElement.hasAttribute("data-rm-playing")).toBe(true);
    await userEvent.keyboard("k");
    await expect.element(button("Lire")).toBeVisible();

    await tabTo(() => byName("Exporter"));
    await userEvent.keyboard("{Enter}");
    const dialog = () => document.querySelector("dialog") as HTMLElement;
    await tabTo(() => byName("Exporter", dialog()));
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText("Votre vidéo est prête.")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(dialog).toBeNull();

    await tabTo(() => byName("Retour aux projets"));
    await userEvent.keyboard("{Enter}");
    await tabTo(() => document.querySelector(".rm-ed-card"));
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => clips().length).toBe(2);
    expect(app.project().canvas.width).toBe(1920);
  });
});

describe("au toucher, sur téléphone", () => {
  const timeline = () => document.querySelector(".rm-ed-scroller") as HTMLElement;
  const playheadTime = () => times()[0];

  async function open() {
    await page.viewport(390, 844);
    const app = start();
    await expect.element(button("Nouveau projet")).toBeVisible();
    await tap(byName("Nouveau projet") as Element);
    await expect.element(button("Importer")).toBeVisible();
    await tap(byName("Importer") as Element);
    await expect.poll(() => clips().length).toBe(1);
    await frames(3);
    return app;
  }

  it("distingue défiler, sélectionner et déplacer", async () => {
    const app = await open();
    const before = app.project();

    // Balayer : la tête de lecture avance, rien n'est sélectionné ni modifié.
    const from = center(timeline());
    await swipe({ x: from.x + 100, y: from.y }, { x: from.x - 60, y: from.y });
    await expect.poll(() => timeline().scrollLeft).toBeGreaterThan(60);
    await expect.poll(playheadTime).not.toBe("0:00,0");
    await wait(600);
    expect(app.project()).toBe(before);
    expect(clips()[0]?.getAttribute("aria-pressed")).toBe("false");

    // Toucher : sélectionne, sans rien modifier.
    const element = clips()[0] as Element;
    const bounds = element.getBoundingClientRect();
    const scrolled = timeline().scrollLeft;
    await tap({ getBoundingClientRect: () => new DOMRect(bounds.left + 20, bounds.top, 40, bounds.height) } as Element);
    await expect.poll(() => clips()[0]?.getAttribute("aria-pressed")).toBe("true");
    expect(app.project()).toBe(before);
    expect(timeline().scrollLeft).toBe(scrolled);
  });

  it("diviser, déplacer par appui long, rogner à la poignée, supprimer, annuler, exporter", async () => {
    const app = await open();
    timeline().scrollLeft = 120;
    await expect.poll(playheadTime).toBe("0:02,0");
    await tap(byName("Diviser") as Element);
    expect(video(app.project())).toEqual([
      [0, 2 * S],
      [2 * S, 4 * S],
    ]);

    // Appui long sur la partie gauche, puis glissement au-delà de la partie droite : elles s'échangent.
    timeline().scrollLeft = 0;
    await frames(4);
    const left = (clips()[0] as Element).getBoundingClientRect();
    const y = left.top + left.height / 2;
    await swipe({ x: left.left + 30, y }, { x: left.left + 30 + 160, y }, 500);
    expect(video(app.project())).toEqual([
      [0, 4 * S],
      [4 * S, 2 * S],
    ]);
    expect(timeline().scrollLeft).toBeLessThan(2);
    // Une seule étape d'annulation pour tout le geste.
    await tap(byName("Annuler") as Element);
    expect(video(app.project())).toEqual([
      [0, 2 * S],
      [2 * S, 4 * S],
    ]);

    // Poignée de fin du clip sélectionné : 1 s de moins, en plusieurs commandes mais une étape.
    await tap({ getBoundingClientRect: () => new DOMRect(left.left + 10, left.top, 40, left.height) } as Element);
    await expect.poll(() => document.querySelector('[data-handle="end"]')).not.toBeNull();
    const handle = center(document.querySelector('[data-handle="end"]') as Element);
    await swipe(handle, { x: handle.x - 60, y: handle.y });
    expect(video(app.project())).toEqual([
      [0, 1 * S],
      [1 * S, 4 * S],
    ]);
    await tap(byName("Annuler") as Element);
    expect(video(app.project())).toEqual([
      [0, 2 * S],
      [2 * S, 4 * S],
    ]);

    // Poignée de début : le bord suit le doigt, puis le trou se referme au relâchement.
    // La coupe est amenée au centre : près d'un bord, la timeline défilerait toute seule.
    timeline().scrollLeft = 120;
    await frames(4);
    const second = (clips()[1] as Element).getBoundingClientRect();
    await tap({ getBoundingClientRect: () => new DOMRect(second.left + 10, second.top, 40, second.height) } as Element);
    await expect.poll(() => clips()[1]?.getAttribute("aria-pressed")).toBe("true");
    const startHandle = center(document.querySelector('[data-handle="start"]') as Element);
    await swipe(startHandle, { x: startHandle.x + 60, y: startHandle.y });
    expect(video(app.project())).toEqual([
      [0, 2 * S],
      [2 * S, 3 * S],
    ]);

    await tap(byName("Supprimer") as Element);
    expect(video(app.project())).toEqual([[0, 2 * S]]);
    await expect.element(page.getByText("Clip supprimé.")).toBeVisible();

    await tap(byName("Exporter") as Element);
    await expect.poll(() => byName("Exporter", document.querySelector("dialog") as Element)).toBeTruthy();
    await tap(byName("Exporter", document.querySelector("dialog") as Element) as Element);
    await expect.element(page.getByText("Votre vidéo est prête.")).toBeVisible();
  });

  it("pincer agrandit la timeline sans rien modifier", async () => {
    const app = await open();
    const before = app.project();
    const width = () => (clips()[0] as Element).getBoundingClientRect().width;
    const initial = width();
    await pinch(center(timeline()), 80, 200);
    await expect.poll(width).toBeGreaterThan(initial * 1.5);
    expect(app.project()).toBe(before);
  });
});
