import type { AudioClip, CaptionCue, MediaClip, TextClip } from "@realmaker/contracts";
import { audioClip, audioTrack, captionTrack, cue, mediaClip, textClip, visualTrack } from "@realmaker/fixtures";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { createEditorStore } from "../src/index.ts";
import { clipOf, expectRefused, ids, projectWith, S, storeWith } from "./helpers.ts";

const audio = { volume: 1, muted: false, fadeInUs: 0, fadeOutUs: 0, denoise: false };

describe("diviser", () => {
  test("un clip accéléré : aucun trou, et la source reprend où elle s'est arrêtée", () => {
    const store = storeWith(
      visualTrack("t", [mediaClip({ id: "a", startUs: 100, durationUs: S, speed: 1.5, sourceInUs: 10 })]),
    );
    store.dispatch({ type: "clip.split", clipId: "a", atUs: 100 + 333_333, newClipId: "b" });
    expect(clipOf(store, "a")).toMatchObject({ startUs: 100, durationUs: 333_333, sourceInUs: 10 });
    expect(clipOf(store, "b")).toMatchObject({ startUs: 333_433, durationUs: 666_667, sourceInUs: 10 + 500_000 });
  });

  test("à toute vitesse, même coupé en morceaux et à la limite exacte de la source", async () => {
    await fc.assert(
      fc.property(
        fc.double({ min: 0.25, max: 4, noNaN: true }),
        fc.integer({ min: 0, max: 5_000_000 }),
        fc.array(
          fc.integer({ min: 0, max: 1000 }).map((n) => n / 1000),
          { minLength: 1, maxLength: 6 },
        ),
        (speed, sourceInUs, cuts) => {
          const project = projectWith();
          const sourceUs = project.media.find((m) => m.id === "mire")?.durationUs ?? 0;
          // La plus longue durée que le contrat accepte.
          let durationUs = Math.floor((sourceUs - sourceInUs) / speed) + 5;
          while (sourceInUs + durationUs * speed > sourceUs + 1) durationUs--;
          const original = mediaClip({ id: "a", startUs: 7, durationUs, speed, sourceInUs });
          const store = createEditorStore({ ...project, tracks: [visualTrack("t", [original])] });
          cuts.forEach((ratio, i) => {
            const clips = store.getProject().tracks[0]!.clips as MediaClip[];
            const clip = clips[Math.floor(ratio * (clips.length - 1))]!;
            if (clip.durationUs < 2) return;
            const atUs = clip.startUs + 1 + Math.floor(ratio * (clip.durationUs - 2));
            store.dispatch({ type: "clip.split", clipId: clip.id, atUs, newClipId: `n${i}` });
          });
          let endUs = 7;
          for (const clip of store.getProject().tracks[0]!.clips as MediaClip[]) {
            expect(clip.startUs).toBe(endUs);
            endUs = clip.startUs + clip.durationUs;
            const exact = sourceInUs + (clip.startUs - 7) * speed;
            expect(Math.abs(clip.sourceInUs - exact)).toBeLessThanOrEqual(1.5 * cuts.length);
          }
          expect(endUs).toBe(7 + durationUs);
        },
      ),
      { numRuns: 2000 },
    );
  });

  test("la coupe est invisible : ni transition ni fondu à cet endroit", () => {
    const store = storeWith(
      visualTrack("t", [
        mediaClip({
          id: "a",
          startUs: 0,
          durationUs: 2 * S,
          transitionIn: { type: "zoom", durationUs: S },
          audio: { ...audio, fadeInUs: S, fadeOutUs: S },
        }),
      ]),
    );
    store.dispatch({ type: "clip.split", clipId: "a", atUs: S / 2, newClipId: "b" });
    const left = clipOf(store, "a") as MediaClip;
    const right = clipOf(store, "b") as MediaClip;
    expect(left.transitionIn).toEqual({ type: "zoom", durationUs: S / 2 });
    expect(left.audio).toMatchObject({ fadeInUs: S / 2, fadeOutUs: 0 });
    expect(right).not.toHaveProperty("transitionIn");
    expect(right.audio).toMatchObject({ fadeInUs: 0, fadeOutUs: S });
  });

  test("une image n'a pas de point d'entrée", () => {
    const store = storeWith(visualTrack("t", [mediaClip({ id: "a", startUs: 0, durationUs: S, mediaId: "image" })]));
    store.dispatch({ type: "clip.split", clipId: "a", atUs: 400_000, newClipId: "b" });
    expect(clipOf(store, "b")).toMatchObject({ sourceInUs: 0, durationUs: 600_000 });
  });

  test("un sous-titre partage son texte et ses mots", () => {
    const store = storeWith(
      captionTrack("t", [{ ...cue("a", 0, 4 * S, "Bonjour à tous, amis"), text: "Bonjour à  tous, amis" }]),
    );
    store.dispatch({ type: "clip.split", clipId: "a", atUs: 2_100_000, newClipId: "b" });
    const [left, right] = [clipOf(store, "a") as CaptionCue, clipOf(store, "b") as CaptionCue];
    expect([left.text, right.text]).toEqual(["Bonjour à", "tous, amis"]);
    expect(left.words.map((w) => w.text)).toEqual(["Bonjour", "à"]);
    expect(right.words).toEqual([
      { text: "tous,", startUs: 2_100_000, endUs: 3 * S },
      { text: "amis", startUs: 3 * S, endUs: 4 * S },
    ]);
  });

  test("un sous-titre sans horaires se partage au prorata, et garde un mot de chaque côté", () => {
    const text = "un deux\ntrois quatre";
    for (const [atUs, expected] of [
      [1, ["un", "deux\ntrois quatre"]],
      [2 * S, ["un deux", "trois quatre"]],
    ] as const) {
      const store = storeWith(captionTrack("t", [{ ...cue("a", 0, 4 * S, "x"), text, words: [] }]));
      store.dispatch({ type: "clip.split", clipId: "a", atUs, newClipId: "b" });
      expect([(clipOf(store, "a") as CaptionCue).text, (clipOf(store, "b") as CaptionCue).text]).toEqual(expected);
    }
  });

  test("refus au bord ou hors du clip, ou avec un identifiant déjà pris", () => {
    const store = storeWith(visualTrack("t", [mediaClip({ id: "a", startUs: S })]));
    for (const atUs of [0, S, 2 * S, 3 * S, S + 0.5, Number.NaN])
      expectRefused(store, { type: "clip.split", clipId: "a", atUs, newClipId: "b" });
    expectRefused(store, { type: "clip.split", clipId: "a", atUs: S + 5, newClipId: "a" });
  });
});

describe("rogner", () => {
  const clip = mediaClip({ id: "a", startUs: 2 * S, durationUs: 2 * S, sourceInUs: S, speed: 2 });

  test("à gauche : le point d'entrée suit, à la vitesse du clip", () => {
    const store = storeWith(visualTrack("t", [clip]));
    store.dispatch({ type: "clip.trim", clipId: "a", edge: "start", toUs: 2_500_000 });
    expect(clipOf(store, "a")).toMatchObject({ startUs: 2_500_000, durationUs: 1_500_000, sourceInUs: 2 * S });
    store.dispatch({ type: "clip.trim", clipId: "a", edge: "start", toUs: 1_500_000 });
    expect(clipOf(store, "a")).toMatchObject({ startUs: 1_500_000, durationUs: 2_500_000, sourceInUs: 0 });
    expectRefused(store, { type: "clip.trim", clipId: "a", edge: "start", toUs: 1_499_000 });
  });

  test("à droite : l'entrée ne bouge pas, et la fin de la source est une limite", () => {
    const store = storeWith(visualTrack("t", [clip]));
    store.dispatch({ type: "clip.trim", clipId: "a", edge: "end", toUs: 4_500_000 });
    expect(clipOf(store, "a")).toMatchObject({ startUs: 2 * S, durationUs: 2_500_000, sourceInUs: S });
    expectRefused(store, { type: "clip.trim", clipId: "a", edge: "end", toUs: 4_501_000 });
  });

  test("refus : clip vidé, retourné ou débordant sur son voisin", () => {
    const store = storeWith(visualTrack("t", [clip, mediaClip({ id: "b", startUs: 4 * S })]));
    expectRefused(store, { type: "clip.trim", clipId: "a", edge: "end", toUs: 2 * S });
    expectRefused(store, { type: "clip.trim", clipId: "a", edge: "start", toUs: 5 * S });
    expectRefused(store, { type: "clip.trim", clipId: "a", edge: "end", toUs: 4 * S + 1 });
  });

  test("transition et fondus raccourcissent avec le clip", () => {
    const store = storeWith(
      visualTrack("t", [
        {
          ...clip,
          transitionIn: { type: "crossfade", durationUs: S },
          audio: { ...audio, fadeInUs: 300_000, fadeOutUs: S },
        },
      ]),
    );
    store.dispatch({ type: "clip.trim", clipId: "a", edge: "end", toUs: 2_500_000 });
    expect(clipOf(store, "a")).toMatchObject({
      transitionIn: { durationUs: 500_000 },
      audio: { fadeInUs: 300_000, fadeOutUs: 200_000 },
    });
  });

  test("une image s'étend sans limite, sans point d'entrée", () => {
    const store = storeWith(visualTrack("t", [mediaClip({ id: "a", startUs: 50 * S, mediaId: "image" })]));
    store.dispatch({ type: "clip.trim", clipId: "a", edge: "start", toUs: 0 });
    expect(clipOf(store, "a")).toMatchObject({ startUs: 0, durationUs: 51 * S, sourceInUs: 0 });
  });
});

describe("sous-titres", () => {
  test("déplacer déplace les mots", () => {
    const store = storeWith(captionTrack("t", [cue("a", S, 2 * S, "un deux")]));
    store.dispatch({ type: "clip.move", clipId: "a", trackId: "t", startUs: 5 * S });
    expect(clipOf(store, "a")).toEqual(cue("a", 5 * S, 2 * S, "un deux"));
  });

  test("rogner garde tous les mots, ramenés dans le sous-titre", () => {
    const store = storeWith(captionTrack("t", [cue("a", 0, 3 * S, "un deux trois")]));
    store.dispatch({ type: "clip.trim", clipId: "a", edge: "start", toUs: 1_500_000 });
    store.dispatch({ type: "clip.trim", clipId: "a", edge: "end", toUs: 2_500_000 });
    expect((clipOf(store, "a") as CaptionCue).words).toEqual([
      { text: "un", startUs: 1_500_000, endUs: 1_500_000 },
      { text: "deux", startUs: 1_500_000, endUs: 2 * S },
      { text: "trois", startUs: 2 * S, endUs: 2_500_000 },
    ]);
  });

  test("corriger un mot garde les horaires ; en ajouter un les efface", () => {
    const store = storeWith(captionTrack("t", [cue("a", 0, 2 * S, "Bonjour tousse")]));
    store.dispatch({ type: "captions.editText", clipId: "a", text: "Bonjour tous" });
    expect(clipOf(store, "a")).toEqual(cue("a", 0, 2 * S, "Bonjour tous"));
    store.dispatch({ type: "captions.editText", clipId: "a", text: "Bonjour à tous" });
    expect(clipOf(store, "a")).toMatchObject({ text: "Bonjour à tous", words: [] });
  });

  test("remplacer change aussi la langue ; le style se modifie par morceaux", () => {
    const store = storeWith(captionTrack("t", [cue("a", 0, S, "ancien")]), visualTrack("v"));
    store.dispatch({ type: "captions.replace", trackId: "t", cues: [cue("b", 0, S, "new")], language: "en" });
    store.dispatch({ type: "captions.style", trackId: "t", patch: { maxLines: 1 } });
    expect(store.getProject().tracks[0]).toMatchObject({ language: "en", style: { maxLines: 1, preset: "karaoke" } });
    expect(ids(store)).toEqual(["b"]);
    expectRefused(store, { type: "captions.replace", trackId: "v", cues: [], language: "en" });
    expectRefused(store, { type: "captions.style", trackId: "v", patch: { maxLines: 1 } });
  });
});

describe("modifier", () => {
  test("changer la vitesse garde le même extrait de source", () => {
    const store = storeWith(audioTrack("t", [audioClip({ id: "a", startUs: 0, durationUs: 3 * S, sourceInUs: S })]));
    store.dispatch({ type: "clip.update", clipId: "a", patch: { speed: 2 } });
    expect(clipOf(store, "a")).toMatchObject({ speed: 2, durationUs: 1_500_000, sourceInUs: S });
    store.dispatch({ type: "clip.update", clipId: "a", patch: { speed: 0.5 } });
    expect(clipOf(store, "a")).toMatchObject({ durationUs: 6 * S });
    for (const speed of [0, -1, 5, Number.NaN])
      expectRefused(store, { type: "clip.update", clipId: "a", patch: { speed } });
  });

  test("ralentir un clip qui touche le suivant est refusé seul, accepté avec le décalage du suivant", () => {
    const store = storeWith(visualTrack("t", [mediaClip({ id: "a", startUs: 0 }), mediaClip({ id: "b", startUs: S })]));
    const slow = { type: "clip.update", clipId: "a", patch: { speed: 0.5 } } as const;
    expectRefused(store, slow);
    const push = { type: "clip.move", clipId: "b", trackId: "t", startUs: 2 * S } as const;
    store.dispatch({ type: "batch", label: "Ralentir", commands: [slow, push] });
    expect(ids(store)).toEqual(["a", "b"]);
  });

  test("les réglages se fusionnent ; null retire la transition", () => {
    const store = storeWith(
      visualTrack("t", [textClip({ id: "a", startUs: 0, transitionIn: { type: "zoom", durationUs: S } })]),
    );
    store.dispatch({
      type: "clip.update",
      clipId: "a",
      patch: { text: "Fin", textStyle: { align: "left" }, transform: { scale: 2 }, transitionIn: null },
    });
    const clip = clipOf(store, "a") as TextClip;
    expect(clip).toMatchObject({
      text: "Fin",
      style: { align: "left", color: "#ffffff" },
      transform: { scale: 2, x: 0.5 },
    });
    expect(clip).not.toHaveProperty("transitionIn");
  });

  test("refus d'un réglage sans objet, et de fondus plus longs que le clip", () => {
    const store = storeWith(
      visualTrack("v", [mediaClip({ id: "m", startUs: 0 }), textClip({ id: "x", startUs: S })]),
      audioTrack("s", [audioClip({ id: "a", startUs: 0 })]),
      captionTrack("c", [cue("c1", 0, S, "mot")]),
    );
    expectRefused(store, { type: "clip.update", clipId: "m", patch: { text: "non" } });
    expectRefused(store, { type: "clip.update", clipId: "x", patch: { speed: 2 } });
    expectRefused(store, { type: "clip.update", clipId: "a", patch: { transform: { x: 0 } } });
    expectRefused(store, { type: "clip.update", clipId: "c1", patch: { text: "non" } });
    expectRefused(store, { type: "clip.update", clipId: "a", patch: { audio: { fadeInUs: 2 * S } } });
    expect((clipOf(store, "a") as AudioClip).audio.fadeInUs).toBe(0);
  });
});

describe("arrondis, sur un clip qui consomme toute sa source", () => {
  const speeds = fc.integer({ min: 25, max: 400 }).map((n) => n / 100);
  const fullClip = (speed: number) => {
    const sourceUs = projectWith().media.find((m) => m.id === "mire")?.durationUs ?? 0;
    // Arrondi inférieur : au-delà de ×2, l'arrondi au plus proche dépasse la tolérance du contrat.
    return mediaClip({ id: "a", startUs: 50 * S, durationUs: Math.floor(sourceUs / speed), speed });
  };

  test("changer de vitesse, plusieurs fois, n'est jamais refusé", async () => {
    await fc.assert(
      fc.property(speeds, fc.array(speeds, { minLength: 1, maxLength: 5 }), (first, next) => {
        const store = storeWith(visualTrack("t", [fullClip(first)]));
        for (const speed of next) store.dispatch({ type: "clip.update", clipId: "a", patch: { speed } });
        expect((clipOf(store, "a") as MediaClip).speed).toBe(next.at(-1));
      }),
      { numRuns: 2000 },
    );
  });

  test("glisser le bord gauche puis tout rendre ramène au début de la source", async () => {
    await fc.assert(
      fc.property(speeds, fc.array(fc.integer({ min: 0, max: S }), { minLength: 1, maxLength: 40 }), (speed, trims) => {
        const original = fullClip(speed);
        const store = storeWith(visualTrack("t", [original]));
        for (const offset of [...trims, 0])
          store.dispatch({ type: "clip.trim", clipId: "a", edge: "start", toUs: original.startUs + offset });
        const { sourceInUs, ...rest } = clipOf(store, "a") as MediaClip;
        expect(rest).toEqual({ ...original, sourceInUs: undefined });
        expect(sourceInUs).toBeGreaterThanOrEqual(0);
        expect(Object.is(sourceInUs, -0)).toBe(false);
        expect(sourceInUs).toBeLessThanOrEqual(1 + trims.length / 2);
      }),
      { numRuns: 2000 },
    );
  });
});
