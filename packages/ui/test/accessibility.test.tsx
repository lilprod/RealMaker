import axe from "axe-core";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { App } from "../demo/App.tsx";
import { $, byText, cleanup, render } from "./render.tsx";

afterEach(async () => {
  cleanup();
  delete document.documentElement.dataset.theme;
  window.history.replaceState(null, "", window.location.pathname);
  await page.viewport(1024, 768);
});

async function violations() {
  // Une animation d'entrée en cours fausserait la mesure des contrastes.
  await Promise.all(
    document
      .getAnimations()
      .filter((a) => a.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY)
      .map((a) => a.finished),
  );
  const { violations } = await axe.run(document, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] },
  });
  return violations.map((v) => `${v.id} : ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

async function open(theme: string, width: number) {
  await page.viewport(width, 900);
  window.history.replaceState(null, "", `?theme=${theme}`);
  document.documentElement.lang = "fr";
  document.title = "RealMaker UI";
  // La page hôte des tests n'est pas la nôtre : la démonstration y fournit son propre <main> et <h1>.
  render(<App />);
  await expect.poll(() => document.documentElement.dataset.theme).toBe(theme);
}

describe.each(["dark", "light"])("contrôle automatique, thème %s", (theme) => {
  it.each([390, 1440])("page de démonstration à %i px", async (width) => {
    await open(theme, width);
    expect(await violations()).toEqual([]);
  });
  it("menu, info-bulle, notification et feuille ouverts", async () => {
    await open(theme, 1024);
    await userEvent.click($('button[aria-label="Actions du clip"]'));
    await expect.poll(() => document.querySelector("[role=menu]:popover-open")).not.toBeNull();
    expect(await violations()).toEqual([]);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(byText("Ouvrir la feuille"));
    await userEvent.click(byText("Afficher une notification"));
    await userEvent.hover($(".rm-tooltip-anchor button"));
    await expect.poll(() => document.querySelector(".rm-tooltip:popover-open")).not.toBeNull();
    expect(await violations()).toEqual([]);
  });
  it("dialogue ouvert", async () => {
    await open(theme, 1024);
    await userEvent.click(byText("Ouvrir le dialogue"));
    expect(await violations()).toEqual([]);
  });
});
