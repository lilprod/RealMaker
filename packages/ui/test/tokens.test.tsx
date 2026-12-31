/// <reference types="vite/client" />
import { afterEach, describe, expect, it } from "vitest";
import "../src/index.ts";

const sources = import.meta.glob<string>(["../src/**/*.{css,ts,tsx}", "../demo/**/*.{css,ts,tsx}"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Les deux fichiers de variables. */
const isTokenFile = (path: string) => /tokens\.css$/.test(path);
const COLOR = /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|oklab|light-dark)\(|:\s*(white|black|red|gray|grey)\b/i;
const SIZE = /(?<![\w.-])(?!0(px|rem|em|ms|s)\b)\d*\.?\d+(px|rem|em|pt|ms|s)\b/;

describe("aucune couleur ni taille écrite en dur", () => {
  it("en dehors des fichiers de variables", () => {
    const found: string[] = [];
    for (const [path, source] of Object.entries(sources)) {
      if (isTokenFile(path)) continue;
      const code = source.replace(/\/\*[\s\S]*?\*\//g, "");
      code.split("\n").forEach((line, index) => {
        // Les conditions @media et @container n'acceptent pas de variables.
        if (/^\s*@(media|container)/.test(line)) return;
        if (COLOR.test(line) || (path.endsWith(".css") && SIZE.test(line)))
          found.push(`${path}:${index + 1} ${line.trim()}`);
      });
    }
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    expect(found).toEqual([]);
  });
});

function rgb(name: string): number[] {
  const probe = document.createElement("span");
  probe.style.color = `var(--rm-color-${name})`;
  document.body.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
}

function contrast(a: string, b: string): number {
  const luminance = (name: string) => {
    const [r = 0, g = 0, blue = 0] = rgb(name).map((c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
  };
  const [high = 0, low = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

describe.each(["dark", "light"])("contrastes, thème %s", (theme) => {
  afterEach(() => delete document.documentElement.dataset.theme);
  const grounds = ["bg", "surface", "raised"];

  it("texte à 4,5:1", () => {
    document.documentElement.dataset.theme = theme;
    for (const ground of grounds)
      for (const ink of ["text", "text-muted", "danger", "accent"])
        expect(contrast(ink, ground), `${ink} sur ${ground}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast("on-accent", "accent")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("text", "clip"), "texte sur clip").toBeGreaterThanOrEqual(4.5);
  });
  it("contrôles, focus et sélection à 3:1", () => {
    document.documentElement.dataset.theme = theme;
    for (const ground of grounds)
      for (const ink of ["control", "focus", "accent"])
        expect(contrast(ink, ground), `${ink} sur ${ground}`).toBeGreaterThanOrEqual(3);
    expect(contrast("accent", "clip"), "sélection sur clip").toBeGreaterThanOrEqual(3);
  });
});
