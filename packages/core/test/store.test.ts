import type { Command, Project } from "@realmaker/contracts";
import {
  audioClip,
  audioTrack,
  captionTrack,
  cue,
  emptyProject,
  longProject,
  mediaClip,
  sampleProject,
  syntheticAssets,
  textClip,
  visualTrack,
} from "@realmaker/fixtures";
import { describe, expect, test, vi } from "vitest";
import { createEditorStore } from "../src/index.ts";
import { clipOf, codeOf, expectRefused, ids, S, storeWith } from "./helpers.ts";

const rename = (name: string): Command => ({ type: "project.rename", name });

describe("clips et pistes", () => {
  const three = () =>
    visualTrack(
      "t",
      ["a", "b", "c"].map((id, i) => mediaClip({ id, startUs: i * 2 * S })),
    );

  test("insérer et déplacer gardent l'ordre ; un chevauchement est refusé", () => {
    const store = storeWith(three(), visualTrack("t2"));
    store.dispatch({ type: "clip.insert", trackId: "t", clip: textClip({ id: "x", startUs: S }) });
    expect(ids(store)).toEqual(["a", "x", "b", "c"]);
    store.dispatch({ type: "clip.move", clipId: "a", trackId: "t", startUs: 3 * S });
    expect(ids(store)).toEqual(["x", "b", "a", "c"]);
    store.dispatch({ type: "clip.move", clipId: "b", trackId: "t2", startUs: 0 });
    expect([ids(store), ids(store, 1)]).toEqual([["x", "a", "c"], ["b"]]);
    expectRefused(store, { type: "clip.move", clipId: "c", trackId: "t", startUs: S + 1 });
    expectRefused(store, { type: "clip.move", clipId: "c", trackId: "t", startUs: -1 });
  });

  test("un clip ne va que sur une piste de sa nature", () => {
    const store = storeWith(three(), audioTrack("s", [audioClip({ id: "m", startUs: 0 })]), captionTrack("c1"));
    expectRefused(store, { type: "clip.move", clipId: "a", trackId: "s", startUs: 8 * S });
    expectRefused(store, { type: "clip.move", clipId: "m", trackId: "t", startUs: 8 * S });
    expectRefused(store, { type: "clip.insert", trackId: "c1", clip: textClip({ id: "x", startUs: 0 }) });
    expectRefused(store, { type: "clip.insert", trackId: "s", clip: cue("x", 5 * S, S, "mot") });
  });

  test("supprimer laisse un trou, ou le referme sur cette piste seulement, mots compris", () => {
    const captions = captionTrack("sous-titres", [cue("c1", 0, S, "un"), cue("c2", 3 * S, S, "deux")]);
    const store = storeWith(three(), captions);
    store.dispatch({ type: "clip.remove", clipId: "a", ripple: false });
    expect(clipOf(store, "b").startUs).toBe(2 * S);
    store.dispatch({ type: "clip.remove", clipId: "b", ripple: true });
    expect(clipOf(store, "c").startUs).toBe(3 * S);
    expect(clipOf(store, "c2").startUs).toBe(3 * S);
    store.dispatch({ type: "clip.remove", clipId: "c1", ripple: true });
    expect(clipOf(store, "c2")).toEqual(cue("c2", 2 * S, S, "deux"));
  });

  test("pistes : ajouter, déplacer, modifier, supprimer", () => {
    const store = storeWith(visualTrack("a"), visualTrack("b"));
    store.dispatch({ type: "track.add", track: audioTrack("s"), index: 1 });
    store.dispatch({ type: "track.move", trackId: "a", index: 2 });
    expect(store.getProject().tracks.map((t) => t.id)).toEqual(["s", "b", "a"]);
    store.dispatch({ type: "track.update", trackId: "s", patch: { ducking: 0.2, name: "Voix" } });
    expect(store.getProject().tracks[0]).toMatchObject({ ducking: 0.2, name: "Voix" });
    store.dispatch({ type: "track.remove", trackId: "b" });
    expect(store.getProject().tracks.map((t) => t.id)).toEqual(["s", "a"]);
    expectRefused(store, { type: "track.add", track: visualTrack("z"), index: 3 });
    expectRefused(store, { type: "track.add", track: visualTrack("a"), index: 0 });
    expectRefused(store, { type: "track.move", trackId: "a", index: 2 });
    expectRefused(store, { type: "track.update", trackId: "a", patch: { ducking: 0.5 } });
  });

  test("médias : ajouter, relier, supprimer avec leurs clips", () => {
    const [asset] = syntheticAssets();
    if (!asset) throw new Error("média attendu");
    const store = storeWith(visualTrack("t", [mediaClip({ id: "a", startUs: 0 }), textClip({ id: "x", startUs: S })]));
    store.dispatch({ type: "media.add", asset: { ...asset, id: "neuf" } });
    store.dispatch({ type: "media.relink", mediaId: "neuf", proxyStorageKey: "p" });
    expect(store.getProject().media.at(-1)).toMatchObject({
      id: "neuf",
      storageKey: asset.storageKey,
      proxyStorageKey: "p",
    });
    store.dispatch({ type: "media.remove", mediaId: "mire" });
    expect(ids(store)).toEqual(["x"]);
    expectRefused(store, { type: "media.add", asset: { ...asset, id: "neuf" } });
    expectRefused(store, { type: "media.remove", mediaId: "absent" });
    expectRefused(store, { type: "media.relink", mediaId: "absent", storageKey: "k" });
  });

  test("projet : nom et format", () => {
    const store = createEditorStore(emptyProject());
    const canvas = { ...emptyProject().canvas, width: 1920, height: 1080 };
    store.dispatch(rename("Vacances"));
    store.dispatch({ type: "canvas.set", canvas });
    expect(store.getProject()).toMatchObject({ name: "Vacances", canvas });
    expectRefused(store, rename(""));
    expectRefused(store, { type: "canvas.set", canvas: { ...canvas, width: 1081 } });
  });
});

test("piste verrouillée : tout est refusé, sauf la déverrouiller", () => {
  const locked = { ...visualTrack("t", [mediaClip({ id: "a", startUs: 0 })]), locked: true };
  const lockedCaptions = { ...captionTrack("c", [cue("c1", 0, S, "un deux")]), locked: true };
  const store = storeWith(locked, visualTrack("libre", [mediaClip({ id: "b", startUs: 0 })]), lockedCaptions);
  const refused: Command[] = [
    { type: "clip.insert", trackId: "t", clip: textClip({ id: "x", startUs: 5 * S }) },
    { type: "clip.move", clipId: "a", trackId: "t", startUs: S },
    { type: "clip.move", clipId: "a", trackId: "libre", startUs: 5 * S },
    { type: "clip.move", clipId: "b", trackId: "t", startUs: 5 * S },
    { type: "clip.trim", clipId: "a", edge: "end", toUs: S / 2 },
    { type: "clip.split", clipId: "a", atUs: S / 2, newClipId: "x" },
    { type: "clip.remove", clipId: "a", ripple: false },
    { type: "clip.update", clipId: "a", patch: { speed: 2 } },
    { type: "track.remove", trackId: "t" },
    { type: "track.move", trackId: "t", index: 1 },
    { type: "track.update", trackId: "t", patch: { name: "x" } },
    { type: "track.update", trackId: "t", patch: { name: "x", locked: true } },
    { type: "media.remove", mediaId: "mire" },
    { type: "captions.replace", trackId: "c", cues: [], language: "fr" },
    { type: "captions.editText", clipId: "c1", text: "x" },
    { type: "captions.style", trackId: "c", patch: { maxLines: 1 } },
  ];
  for (const command of refused) expectRefused(store, command);
  store.dispatch({ type: "track.update", trackId: "t", patch: { locked: false } });
  store.dispatch({ type: "clip.remove", clipId: "a", ripple: false });
  expect(ids(store)).toEqual([]);
});

describe("batch", () => {
  test("une seule étape d'annulation, états intermédiaires invalides permis", () => {
    const store = storeWith(visualTrack("t", [mediaClip({ id: "a", startUs: 0 }), mediaClip({ id: "b", startUs: S })]));
    const before = store.getProject();
    store.dispatch({
      type: "batch",
      label: "Échanger",
      commands: [
        { type: "clip.move", clipId: "a", trackId: "t", startUs: S },
        { type: "clip.move", clipId: "b", trackId: "t", startUs: 0 },
      ],
    });
    expect(ids(store)).toEqual(["b", "a"]);
    store.undo();
    expect(store.getProject()).toBe(before);
  });

  test("tout ou rien : une commande refusée annule les précédentes, même imbriquée", () => {
    const store = createEditorStore(sampleProject());
    const listener = vi.fn();
    store.subscribe(listener);
    const bad: Command = { type: "clip.remove", clipId: "absent", ripple: false };
    expectRefused(store, { type: "batch", label: "", commands: [rename("a"), bad] });
    expectRefused(store, {
      type: "batch",
      label: "",
      commands: [rename("a"), { type: "batch", label: "", commands: [bad] }],
    });
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("historique", () => {
  test("annuler, rétablir ; une nouvelle commande efface ce qui était à rétablir", () => {
    const store = createEditorStore(emptyProject());
    const start = store.getProject();
    expect([store.canUndo(), store.canRedo()]).toEqual([false, false]);
    store.undo();
    store.redo();
    store.dispatch(rename("a"));
    store.dispatch(rename("b"));
    store.undo();
    expect(store.getProject().name).toBe("a");
    store.redo();
    expect(store.getProject().name).toBe("b");
    store.undo();
    store.undo();
    expect(store.getProject()).toBe(start);
    store.dispatch(rename("c"));
    expect(store.canRedo()).toBe(false);
  });

  test("mergeKey : appels successifs fusionnés, sauf après une autre commande ou une annulation", () => {
    const store = createEditorStore(emptyProject());
    const names: string[] = [];
    const undoAll = () => {
      names.length = 0;
      while (store.canUndo()) {
        store.undo();
        names.push(store.getProject().name);
      }
    };
    for (const name of ["a", "b", "c"]) store.dispatch(rename(name), { mergeKey: "k" });
    undoAll();
    expect(names).toEqual(["Sans titre"]);

    store.dispatch(rename("a"), { mergeKey: "k" });
    store.dispatch(rename("b"));
    store.dispatch(rename("c"), { mergeKey: "k" });
    store.dispatch(rename("d"), { mergeKey: "autre" });
    undoAll();
    expect(names).toEqual(["c", "b", "a", "Sans titre"]);

    store.dispatch(rename("a"), { mergeKey: "k" });
    store.dispatch(rename("b"), { mergeKey: "k2" });
    store.undo();
    store.dispatch(rename("c"), { mergeKey: "k" });
    undoAll();
    expect(names).toEqual(["a", "Sans titre"]);
  });

  test("une commande sans effet ne crée pas d'étape et n'efface pas ce qui est à rétablir", () => {
    const store = createEditorStore(sampleProject());
    store.dispatch(rename("a"));
    store.undo();
    const listener = vi.fn();
    store.subscribe(listener);
    store.dispatch(rename(store.getProject().name));
    store.dispatch({ type: "clip.move", clipId: "c1", trackId: "sous-titres", startUs: 0 });
    store.dispatch({ type: "batch", label: "", commands: [] });
    expect([store.canUndo(), store.canRedo(), listener.mock.calls.length]).toEqual([false, true, 0]);
  });

  test("au-delà de la limite, les étapes les plus anciennes sont oubliées", () => {
    const store = createEditorStore(emptyProject(), { historyLimit: 2 });
    for (const name of ["a", "b", "c", "d"]) store.dispatch(rename(name));
    while (store.canUndo()) store.undo();
    expect(store.getProject().name).toBe("b");
  });

  test("updatedAt suit les commandes ; annuler rend l'ancienne valeur", () => {
    const store = createEditorStore(emptyProject(), { now: () => new Date("2027-05-05T05:05:05Z") });
    store.dispatch(rename("a"));
    expect(store.getProject().updatedAt).toBe("2027-05-05T05:05:05.000Z");
    store.undo();
    expect(store.getProject()).toEqual(emptyProject());
  });
});

describe("isolement", () => {
  test("modifier ses objets après coup n'altère pas le projet, qui est gelé", () => {
    const initial = sampleProject();
    const store = createEditorStore(initial);
    initial.name = "piraté";
    const clip = textClip({ id: "x", startUs: 20 * S });
    store.dispatch({ type: "clip.insert", trackId: "titres", clip });
    clip.text = "piraté";
    clip.style.color = "piraté";
    expect(JSON.stringify(store.getProject())).not.toContain("piraté");
    expect(() => {
      (clipOf(store, "x") as typeof clip).style.color = "#000000";
    }).toThrow(TypeError);
  });

  test("les parties inchangées sont partagées entre versions", () => {
    const store = createEditorStore(sampleProject());
    const before = store.getProject();
    store.dispatch({ type: "clip.trim", clipId: "titre", edge: "end", toUs: S });
    const after = store.getProject();
    expect(after.tracks[0]).toBe(before.tracks[0]);
    expect(after.tracks[1]).not.toBe(before.tracks[1]);
    expect(after.tracks[1]?.clips[1]).toBe(before.tracks[1]?.clips[1]);
  });

  test("commande mal formée ou inconnue : refusée comme les autres", () => {
    const store = createEditorStore(sampleProject());
    for (const command of [
      null,
      {},
      { type: "inconnue" },
      { type: "batch" },
      { type: "track.add", index: 0 },
      { type: "project.rename", name: () => {} },
    ])
      expectRefused(store, command as unknown as Command);
  });

  test("projet de départ invalide : INVALID_PROJECT", () => {
    expect(codeOf(() => createEditorStore({ ...emptyProject(), name: "" }))).toBe("INVALID_PROJECT");
  });
});

describe("abonnés", () => {
  test("prévenus à chaque changement, jusqu'au désabonnement", () => {
    const store = createEditorStore(emptyProject());
    const seen: string[] = [];
    const stop = store.subscribe((p: Project) => seen.push(p.name));
    store.dispatch(rename("a"));
    store.undo();
    store.redo();
    stop();
    store.dispatch(rename("b"));
    expect(seen).toEqual(["a", "Sans titre", "a"]);
  });

  test("un abonné en erreur ne bloque ni la commande ni les autres abonnés", () => {
    const store = createEditorStore(emptyProject());
    const queue = vi.spyOn(globalThis, "queueMicrotask").mockImplementation(() => {});
    const other = vi.fn();
    store.subscribe(() => {
      throw new Error("panne");
    });
    store.subscribe(other);
    store.dispatch(rename("a"));
    expect(store.getProject().name).toBe("a");
    expect(other).toHaveBeenCalledOnce();
    const report = queue.mock.calls[0]?.[0];
    queue.mockRestore();
    expect(report).toThrow("panne");
  });
});

test("une commande sur un projet de 200 clips prend moins de 5 ms", () => {
  const store = createEditorStore(longProject(200));
  const durations: number[] = [];
  for (let i = 0; i < 400; i++) {
    const command: Command =
      i % 2 === 0
        ? { type: "clip.trim", clipId: `v${(i % 50) * 4}`, edge: "end", toUs: (i % 50) * S + S - 1000 - i }
        : { type: "clip.update", clipId: `v${(i % 50) * 4}`, patch: { transform: { x: i / 400 } } };
    const start = performance.now();
    store.dispatch(command);
    durations.push(performance.now() - start);
  }
  durations.sort((a, b) => a - b);
  const [median = 99, p95 = 99, max = 99] = [durations[200], durations[380], durations[399]];
  console.info(
    `200 clips : médiane ${median.toFixed(2)} ms, 95 % sous ${p95.toFixed(2)} ms, maximum ${max.toFixed(2)} ms`,
  );
  expect(p95).toBeLessThan(5);
});
