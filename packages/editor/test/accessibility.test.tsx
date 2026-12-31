/** Contrôle automatique : il ne remplace pas un essai avec un lecteur d'écran. */
import { sampleProject } from "@realmaker/fixtures";
import axe from "axe-core";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { button, byName, cleanup, clips, start } from "./helpers.tsx";

afterEach(async () => {
  cleanup();
  await page.viewport(1280, 800);
});

async function violations() {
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

describe.each([
  [1280, 800],
  [390, 844],
])("à %i px de large", (width, height) => {
  it("accueil, éditeur et export sans violation", async () => {
    await page.viewport(width, height);
    document.title = "RealMaker";
    start({ projects: [{ ...sampleProject(), name: "Exemple" }] });
    await expect.element(button(/Exemple/)).toBeVisible();
    expect(await violations()).toEqual([]);
    await userEvent.click(button(/Exemple/));
    await expect.poll(() => clips().length).toBeGreaterThan(0);
    await userEvent.click(clips()[0] as Element);
    await expect.poll(() => document.querySelector(".rm-ed-overlay")).toBeNull();
    expect(await violations()).toEqual([]);
    await userEvent.click(byName("Exporter") as Element);
    await expect.poll(() => document.querySelector("dialog input")).not.toBeNull();
    expect(await violations()).toEqual([]);
  });
});
