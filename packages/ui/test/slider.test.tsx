import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Slider } from "../src/index.ts";
import { parseNumber, snap } from "../src/slider-math.ts";
import { $, byName, cleanup, render } from "./render.tsx";

afterEach(cleanup);

const onChange = vi.fn();
const onCommit = vi.fn();

function Controlled({ initial = 20, min = 0, max = 100, step = 1 }) {
  const [value, setValue] = useState(initial);
  return (
    <div style={{ width: "400px" }}>
      <Slider
        label="Volume"
        inputLabel="Valeur"
        resetLabel="Par défaut"
        value={value}
        defaultValue={50}
        min={min}
        max={max}
        step={step}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
        onCommit={(next) => {
          onCommit(next);
          setValue(next);
        }}
      />
    </div>
  );
}

function setup(props?: Parameters<typeof Controlled>[0]) {
  onChange.mockClear();
  onCommit.mockClear();
  render(<Controlled {...props} />);
  const area = $(".rm-slider-track-area");
  const range = $<HTMLInputElement>("input[type=range]");
  const size = $(".rm-slider-thumb").offsetWidth;
  const width = area.getBoundingClientRect().width;
  /** Position du pointeur, dans la zone, qui correspond à une valeur de 0 à 100. */
  const at = (value: number) => ({ x: size / 2 + (value / 100) * (width - size), y: area.offsetHeight / 2 });
  const drag = (from: number, to: number) =>
    userEvent.dragAndDrop(area, area, { sourcePosition: at(from), targetPosition: at(to) });
  return { area, range, at, drag };
}

describe("calculs", () => {
  it("aligne sur le pas et borne", () => {
    expect(snap(0.1 + 0.2, 0, 1, 0.1)).toBe(0.3);
    expect(snap(1e-7 * 3, 0, 1, 1e-7)).toBe(3e-7);
    expect(snap(140, 0, 100, 1)).toBe(100);
    expect(snap(-3, 0, 100, 1)).toBe(0);
  });
  it("lit la saisie française et refuse le texte", () => {
    expect(parseNumber(" 1,5 ")).toBe(1.5);
    expect(parseNumber("−12")).toBe(-12);
    expect(parseNumber("abc")).toBeNull();
    expect(parseNumber("")).toBeNull();
  });
});

describe("pointeur", () => {
  it("un glissement donne des valeurs intermédiaires et un seul événement de fin", async () => {
    const { drag, range } = setup();
    await drag(20, 80);
    expect(range.value).toBe("80");
    expect(onChange.mock.calls.length).toBeGreaterThan(0);
    expect(onCommit.mock.calls).toEqual([[80]]);
  });
  it("avec Majuscule, le glissement est dix fois plus fin", async () => {
    const { drag } = setup();
    await userEvent.keyboard("{Shift>}");
    await drag(20, 80);
    await userEvent.keyboard("{/Shift}");
    expect(onCommit.mock.calls).toEqual([[26]]);
  });
  it("un clic sur la poignée sans bouger ne produit rien", async () => {
    const { area, at } = setup();
    await userEvent.click(area, { position: at(20) });
    expect(onCommit).not.toHaveBeenCalled();
  });
  it("un double-clic sur la poignée rend la valeur par défaut, en un seul événement", async () => {
    const { area, at, range } = setup();
    await userEvent.dblClick(area, { position: at(20) });
    expect(range.value).toBe("50");
    expect(onCommit.mock.calls).toEqual([[50]]);
  });
});

/** Le tactile est simulé : la capture n'existe pas pour un pointeur fabriqué. */
function touch(area: HTMLElement, type: string, x: number) {
  area.setPointerCapture = () => {};
  const left = area.getBoundingClientRect().left;
  area.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 7,
      pointerType: "touch",
      button: 0,
      clientX: left + x,
    }),
  );
}

describe("toucher (simulé)", () => {
  it("poser le doigt ne change rien, et un défilement repris par le système annule", () => {
    const { area, at, range } = setup();
    touch(area, "pointerdown", at(70).x);
    expect(range.value).toBe("20");
    touch(area, "pointercancel", at(70).x);
    expect(range.value).toBe("20");
    expect(onCommit).not.toHaveBeenCalled();
  });
  it("le glissement est relatif : la valeur ne saute pas sous le doigt", async () => {
    const { area, at, range } = setup();
    touch(area, "pointerdown", at(60).x);
    touch(area, "pointermove", at(70).x);
    touch(area, "pointerup", at(70).x);
    await expect.poll(() => range.value).toBe("30");
    expect(onCommit.mock.calls).toEqual([[30]]);
  });
  it("Échap pendant le geste revient à la valeur de départ", async () => {
    const { area, at, range } = setup();
    touch(area, "pointerdown", at(20).x);
    touch(area, "pointermove", at(90).x);
    await userEvent.keyboard("{Escape}");
    expect(range.value).toBe("20");
    expect(onCommit).not.toHaveBeenCalled();
  });
});

describe("clavier", () => {
  it("Tab atteint le curseur ; les flèches, Début et Fin agissent", async () => {
    const { range } = setup();
    range.focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.keyboard("{End}");
    expect(onCommit.mock.calls).toEqual([[21], [100]]);
  });
  it("une touche maintenue ne produit qu'un événement de fin", async () => {
    const { range } = setup();
    range.focus();
    await userEvent.keyboard("{ArrowRight>5/}");
    expect(onChange.mock.calls.length).toBe(5);
    expect(onCommit.mock.calls).toEqual([[25]]);
  });
  it("Suppr rend la valeur par défaut", async () => {
    const { range } = setup();
    range.focus();
    await userEvent.keyboard("{Delete}");
    expect(onCommit.mock.calls).toEqual([[50]]);
  });
  it("un changement natif sans touche (lecteur d'écran) est validé", () => {
    const { range } = setup();
    range.stepUp();
    range.dispatchEvent(new Event("input", { bubbles: true }));
    range.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onCommit.mock.calls).toEqual([[21]]);
  });
});

describe("saisie", () => {
  const field = () => $<HTMLInputElement>('input[aria-label="Valeur"]');
  it("valide à Entrée, en bornant, une seule fois", async () => {
    setup();
    await userEvent.fill(field(), "250");
    expect(onCommit).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    field().blur();
    expect(onCommit.mock.calls).toEqual([[100]]);
  });
  it("Échap et un texte illisible ne changent rien", async () => {
    setup();
    await userEvent.fill(field(), "90");
    await userEvent.keyboard("{Escape}");
    expect(field().value).toBe("20");
    await userEvent.fill(field(), "abc");
    await userEvent.keyboard("{Enter}");
    expect(field().value).toBe("20");
    expect(onCommit).not.toHaveBeenCalled();
  });
  it("le bouton de remise à la valeur par défaut évite tout glissement", async () => {
    setup();
    await userEvent.click(byName("Par défaut"));
    expect(onCommit.mock.calls).toEqual([[50]]);
  });
});

describe("remplissage d'un réglage signé", () => {
  it.each([
    [0, 0, 0],
    [50, 200, 1],
    [-100, 200, -1],
  ])("valeur %i : part du centre", (initial, middle, side) => {
    setup({ initial, min: -100, max: 100 });
    const area = $(".rm-slider-track-area").getBoundingClientRect();
    const fill = $(".rm-slider-fill").getBoundingClientRect();
    if (side === 0) return expect(fill.width).toBeCloseTo(0, 0);
    expect((side > 0 ? fill.left : fill.right) - area.left).toBeCloseTo(middle, 0);
    expect(fill.width).toBeGreaterThan(50);
  });
});
