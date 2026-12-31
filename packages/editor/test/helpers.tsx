import type { EditorStore, Project, Services } from "@realmaker/contracts";
import { createEditorStore } from "@realmaker/core";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { expect } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { RealMakerApp } from "../src/index.ts";
import { createDemoServices, type DemoOptions } from "./demo/services.ts";

let mounted: { root: Root; host: HTMLElement } | undefined;

export function cleanup() {
  mounted?.root.unmount();
  mounted?.host.remove();
  mounted = undefined;
}

export function render(node: React.ReactNode) {
  cleanup();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  flushSync(() => root.render(node));
  mounted = { root, host };
}

/** Application complète : vrai magasin de `core`, services factices. */
export function start(options: DemoOptions & { services?: Services; language?: "fr" | "en" } = {}) {
  const services = options.services ?? createDemoServices({ exportStepMs: 5, ...options });
  const stores: EditorStore[] = [];
  render(
    <RealMakerApp
      services={services}
      language={options.language ?? "fr"}
      createStore={(project) => {
        const store = createEditorStore(project);
        stores.push(store);
        return store;
      }}
    />,
  );
  return {
    services,
    store: () => stores.at(-1) as EditorStore,
    project: () => (stores.at(-1) as EditorStore).getProject() as Project,
  };
}

export const button = (name: string | RegExp) =>
  page.getByRole("button", { name, ...(typeof name === "string" ? { exact: true } : {}) });

export const clips = (trackKind = "visual") => [
  ...document.querySelectorAll<HTMLElement>(`[data-track-kind="${trackKind}"] [data-clip-button]`),
];

/** Atteint un élément à la seule touche Tab : prouve qu'il est accessible au clavier. */
export async function tabTo(find: () => Element | null | undefined, limit = 80) {
  await expect.poll(() => Boolean(find())).toBe(true);
  for (let i = 0; i < limit; i++) {
    if (document.activeElement === find()) return;
    await userEvent.tab();
  }
  throw new Error("Élément inaccessible au clavier");
}

export const byName = (name: string, scope: ParentNode = document) =>
  [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => !b.disabled && (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name,
  );

// ── Toucher réel, par le protocole de Chrome ──────────────────────────────

type Point = { x: number; y: number };

/** Les tests tournent dans un cadre, éventuellement réduit : on convertit vers la page hôte. */
function toHost({ x, y }: Point): Point {
  const frame = window.frameElement?.getBoundingClientRect();
  if (!frame) return { x, y };
  const scale = frame.width / window.innerWidth;
  return { x: frame.left + x * scale, y: frame.top + y * scale };
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export const frames = async (count = 2) => {
  for (let i = 0; i < count; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

const send = (type: "touchStart" | "touchMove" | "touchEnd", points: Point[]) =>
  (cdp() as unknown as { send: (method: string, params: object) => Promise<void> }).send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((p, id) => ({ ...toHost(p), id })),
  });

export const center = (element: Element): Point => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2 };
};

export async function tap(element: Element) {
  await send("touchStart", [center(element)]);
  await send("touchEnd", []);
  await frames(3);
}

/** Balayage, ou appui long suivi d'un glissement si `holdMs` dépasse le seuil. */
export async function swipe(from: Point, to: Point, holdMs = 0, steps = 10) {
  await send("touchStart", [from]);
  if (holdMs) await wait(holdMs);
  for (let i = 1; i <= steps; i++) {
    await send("touchMove", [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]);
    await frames(1);
  }
  await send("touchEnd", []);
  await frames(3);
}

export async function pinch(at: Point, from: number, to: number) {
  const points = (gap: number) => [
    { x: at.x - gap / 2, y: at.y },
    { x: at.x + gap / 2, y: at.y },
  ];
  await send("touchStart", points(from));
  for (let i = 1; i <= 5; i++) {
    await send("touchMove", points(from + ((to - from) * i) / 5));
    await frames(1);
  }
  await send("touchEnd", []);
  await frames(3);
}

export async function mouseDrag(from: Point, to: Point, { abandon = false, steps = 8 } = {}) {
  const mouse = (type: string, point: Point, buttons: number) =>
    (cdp() as unknown as { send: (method: string, params: object) => Promise<void> }).send("Input.dispatchMouseEvent", {
      type,
      ...toHost(point),
      button: "left",
      buttons,
      clickCount: 1,
    });
  await mouse("mouseMoved", from, 0);
  await mouse("mousePressed", from, 1);
  for (let i = 1; i <= steps; i++) {
    await mouse(
      "mouseMoved",
      { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps },
      1,
    );
    await frames(1);
  }
  if (abandon) await userEvent.keyboard("{Escape}");
  await mouse("mouseReleased", to, 0);
  await frames(3);
}
