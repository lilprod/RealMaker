/**
 * Projet de 200 clips. Les durées affichées valent pour la machine qui exécute les tests (Chromium sans
 * écran) : elles ne remplacent pas une mesure sur les appareils de référence. Les seuils sont larges pour
 * rester stables en intégration continue ; les valeurs mesurées sont écrites dans la sortie.
 */

import type { EditorStore, Project } from "@realmaker/contracts";
import { createEditorStore } from "@realmaker/core";
import { longProject, mediaClip, visualTrack } from "@realmaker/fixtures";
import { Profiler } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { RealMakerApp } from "../src/index.ts";
import { createDemoServices } from "./demo/services.ts";
import { button, cleanup, clips, mouseDrag, render, wait } from "./helpers.tsx";

afterEach(cleanup);

const S = 1_000_000;
/** Le pire cas pour une piste : 200 clips à la suite. */
const singleTrack = (): Project => ({
  ...longProject(0),
  id: "une-piste",
  name: "Long",
  tracks: [
    visualTrack(
      "video",
      Array.from({ length: 200 }, (_, i) => mediaClip({ id: `v${i}`, startUs: i * S, sourceInUs: (i % 5) * S })),
    ),
  ],
});

async function open(project: Project) {
  let commits = 0;
  const durations: number[] = [];
  let store: EditorStore | undefined;
  const services = createDemoServices({ projects: [project] });
  render(
    <Profiler
      id="app"
      onRender={(_, __, actual) => {
        commits++;
        durations.push(actual);
      }}
    >
      <RealMakerApp
        services={services}
        language="fr"
        createStore={(initial) => {
          store = createEditorStore(initial);
          return store;
        }}
      />
    </Profiler>,
  );
  await userEvent.click(button(/Long/));
  await expect.poll(() => clips().length).toBeGreaterThan(0);
  await wait(500);
  return { commits: () => commits, durations, store: () => store as EditorStore };
}

/** Relève les intervalles entre images tant que `action` s'exécute. */
async function measure(action: () => Promise<void>) {
  const intervals: number[] = [];
  let running = true;
  let previous = performance.now();
  const tick = (now: number) => {
    intervals.push(now - previous);
    previous = now;
    if (running) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  await action();
  running = false;
  const sorted = intervals.slice(1).sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.floor((sorted.length - 1) * q)] ?? 0;
  return { frames: sorted.length, median: at(0.5), p95: at(0.95), worst: at(1) };
}

const report = (label: string, values: Record<string, number>) =>
  console.log(
    `[perf] ${label} : ${Object.entries(values)
      .map(([k, v]) => `${k} ${Math.round(v * 10) / 10}`)
      .join(", ")}`,
  );

const scroller = () => document.querySelector(".rm-ed-scroller") as HTMLElement;

describe.each([
  ["200 clips sur quatre pistes", () => longProject(200)],
  ["200 clips sur une piste", singleTrack],
])("%s", (label, project) => {
  it("défilement fluide, clips hors champ absents du DOM", async () => {
    await open({ ...project(), name: "Long" });
    let most = 0;
    const result = await measure(async () => {
      for (let i = 0; i < 120; i++) {
        scroller().scrollLeft += i < 60 ? 60 : -60;
        await new Promise((resolve) => requestAnimationFrame(resolve));
        most = Math.max(most, document.querySelectorAll("[data-clip]").length);
      }
    });
    report(`${label}, défilement (ms par image)`, { ...result, "clips dans le DOM au plus": most });
    expect(most).toBeLessThan(200);
    if (label.includes("une piste")) expect(most).toBeLessThan(60);
    expect(result.median).toBeLessThan(25);
  });

  it("glisser un clip et une poignée reste fluide", async () => {
    const app = await open({ ...project(), name: "Long" });
    const target = () => document.querySelector('[data-track="video"] [data-clip-button]') as Element;
    const box = target().getBoundingClientRect();
    const from = { x: box.left + 20, y: box.top + box.height / 2 };
    const commits = app.commits();
    const move = await measure(() => mouseDrag(from, { x: from.x + 400, y: from.y }, { steps: 60 }));
    // Pendant un déplacement, seul le DOM bouge : React ne rend qu'au début et à la fin.
    report(`${label}, déplacement (ms par image)`, { ...move, rendus: app.commits() - commits });
    expect(app.commits() - commits).toBeLessThan(12);
    expect(move.median).toBeLessThan(25);

    const clip = app.store().getProject().tracks[0]?.clips[0];
    expect(clip).toBeDefined();
    await userEvent.click(target());
    const handle = document.querySelector('[data-handle="end"]')?.getBoundingClientRect() as DOMRect;
    const grip = { x: handle.right - 4, y: handle.top + handle.height / 2 };
    const trim = await measure(() => mouseDrag(grip, { x: grip.x - 50, y: grip.y }, { steps: 40 }));
    report(`${label}, rognage (ms par image)`, trim);
    expect(trim.median).toBeLessThan(34);
  });

  it("une édition est visible en moins de 100 ms", async () => {
    const app = await open({ ...project(), name: "Long" });
    const id = app.store().getProject().tracks[0]?.clips[0]?.id as string;
    const start = performance.now();
    app.store().dispatch({ type: "clip.split", clipId: id, atUs: S / 2, newClipId: "moitie" });
    await expect.poll(() => document.querySelector('[data-clip="moitie"]'), { interval: 4 }).not.toBeNull();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const elapsed = performance.now() - start;
    report(`${label}, diviser jusqu'à l'affichage (ms)`, { durée: elapsed });
    expect(elapsed).toBeLessThan(100);
  });
});

describe("tête de lecture", () => {
  it("la lecture ne relance pas le rendu React", async () => {
    const app = await open({ ...longProject(200), name: "Long" });
    await userEvent.click(button("Lire"));
    await wait(200);
    const before = app.commits();
    const playhead = () => (document.querySelector(".rm-ed-playhead") as HTMLElement).style.transform;
    const position = playhead();
    await wait(1500);
    expect(playhead()).not.toBe(position);
    report("lecture pendant 1,5 s", { "rendus React": app.commits() - before });
    expect(app.commits() - before).toBe(0);
    await userEvent.click(button("Mettre en pause"));
  });
});
