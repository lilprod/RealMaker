/** Géométrie du montage, vérifiée avec le vrai magasin : il refuse tout projet invalide. */
import { CANVAS_PRESETS, type Command, type Project } from "@realmaker/contracts";
import { createEditorStore } from "@realmaker/core";
import { emptyProject, mediaClip, sampleProject, syntheticAssets, visualTrack } from "@realmaker/fixtures";
import { describe, expect, it } from "vitest";
import { cutEdit, extendEdit, removeEdit, splitEdit } from "../src/editor/actions.ts";
import { placeCommands } from "../src/editor/media.ts";
import { presets } from "../src/export/presets.ts";
import { dictionaries, formatTime, translator } from "../src/i18n/index.tsx";
import { moveCommands, reframeCommand, snapDelta, startTrim, swapCommands, trimCommands } from "../src/timeline/ops.ts";

const S = 1_000_000;
const t = translator("fr");

/** Trois clips à la suite de 1, 2 et 3 secondes, chacun rogné d'une seconde à gauche. */
const project = (): Project => ({
  ...emptyProject(),
  media: syntheticAssets(),
  tracks: [
    visualTrack("video", [
      mediaClip({ id: "a", startUs: 0, durationUs: S, sourceInUs: S }),
      mediaClip({ id: "b", startUs: S, durationUs: 2 * S, sourceInUs: S }),
      mediaClip({ id: "c", startUs: 3 * S, durationUs: 3 * S, sourceInUs: S }),
    ]),
  ],
});

const layout = (p: Project) => p.tracks[0]?.clips.map((c) => [c.id, c.startUs, c.durationUs]);

function applied(commands: Command[], initial = project()) {
  const store = createEditorStore(initial);
  store.dispatch({ type: "batch", label: "test", commands });
  return layout(store.getProject());
}

describe("déplacer", () => {
  it("un long clip peut passer tout au début", () => {
    expect(applied(moveCommands(project(), "c", "video", 0))).toEqual([
      ["c", 0, 3 * S],
      ["a", 3 * S, S],
      ["b", 4 * S, 2 * S],
    ]);
  });
  it("le premier peut passer à la fin, sans laisser de trou", () => {
    expect(applied(moveCommands(project(), "a", "video", 5.5 * S))).toEqual([
      ["b", 0, 2 * S],
      ["c", 2 * S, 3 * S],
      ["a", 5 * S, S],
    ]);
  });
  it("sur une place libre, le clip va où on le pose", () => {
    expect(applied(moveCommands(project(), "c", "video", 8 * S))?.at(-1)).toEqual(["c", 8 * S, 3 * S]);
  });
  it("un petit dépassement bute contre le voisin", () => {
    expect(moveCommands(project(), "b", "video", S - 200_000)).toEqual([]);
  });
  it("les boutons échangent avec le voisin", () => {
    expect(applied(swapCommands(project(), "b", -1))?.map((c) => c[0])).toEqual(["b", "a", "c"]);
    expect(applied(swapCommands(project(), "b", 1))?.map((c) => c[0])).toEqual(["a", "c", "b"]);
    expect(swapCommands(project(), "a", -1)).toEqual([]);
    expect(swapCommands(project(), "c", 1)).toEqual([]);
  });
});

describe("rogner", () => {
  it("piste principale : raccourcir la fin resserre la suite", () => {
    const trim = startTrim(project(), "b", "end");
    if (!trim) throw new Error("rognage impossible");
    expect(applied(trimCommands(project(), trim, 2 * S, true).commands)).toEqual([
      ["a", 0, S],
      ["b", S, S],
      ["c", 2 * S, 3 * S],
    ]);
  });

  it("un geste entier est une seule étape, et revenir rend la source exacte", () => {
    const store = createEditorStore(project());
    const trim = startTrim(store.getProject(), "b", "start");
    if (!trim) throw new Error("rognage impossible");
    // Raccourcir, rallonger au-delà du départ, puis relâcher.
    for (const position of [1.5 * S, 2.2 * S, 0.4 * S])
      store.dispatch(
        { type: "batch", label: "trim", commands: trimCommands(store.getProject(), trim, position, false).commands },
        { mergeKey: "g" },
      );
    expect(layout(store.getProject())).toEqual([
      ["a", 0, S],
      ["b", S, 2_600_000],
      ["c", 3_600_000, 3 * S],
    ]);
    expect(store.getProject().tracks[0]?.clips[1]).toMatchObject({ sourceInUs: 400_000 });
    store.dispatch(
      { type: "batch", label: "trim", commands: trimCommands(store.getProject(), trim, 1.5 * S, true).commands },
      { mergeKey: "g" },
    );
    expect(layout(store.getProject())).toEqual([
      ["a", 0, S],
      ["b", S, 1_500_000],
      ["c", 2_500_000, 3 * S],
    ]);
    store.undo();
    expect(layout(store.getProject())).toEqual(layout(project()));
    expect(store.canUndo()).toBe(false);
  });

  it("ne dépasse ni la source ni la durée minimale", () => {
    const start = startTrim(project(), "a", "start");
    const end = startTrim(project(), "c", "end");
    if (!start || !end) throw new Error("rognage impossible");
    // « a » ne peut récupérer qu'une seconde de source à gauche ; « c » il lui en reste deux à droite.
    expect(applied(trimCommands(project(), start, -10 * S, true).commands)?.[0]).toEqual(["a", 0, 2 * S]);
    expect(applied(trimCommands(project(), end, 60 * S, true).commands)?.[2]).toEqual(["c", 3 * S, 5 * S]);
    expect(applied(trimCommands(project(), start, 60 * S, true).commands)?.[0]).toEqual(["a", 0, 100_000]);
  });

  it("vitesses et sous-titres du projet d'exemple restent valides", () => {
    for (const track of sampleProject().tracks)
      for (const clip of track.clips)
        for (const edge of ["start", "end"] as const)
          for (const delta of [-10 * S, -123_457, 98_765, 10 * S]) {
            const store = createEditorStore(sampleProject());
            const trim = startTrim(store.getProject(), clip.id, edge);
            if (!trim) throw new Error("rognage impossible");
            const origin = edge === "start" ? clip.startUs : clip.startUs + clip.durationUs;
            for (const final of [false, true]) {
              const { commands } = trimCommands(store.getProject(), trim, origin + delta, final);
              if (commands.length)
                expect(() => store.dispatch({ type: "batch", label: "trim", commands })).not.toThrow();
            }
          }
  });
});

describe("actions", () => {
  it("diviser et couper visent le clip sous la tête de lecture ; rien au bord", () => {
    expect(splitEdit(project(), null, S)).toBeUndefined();
    expect(splitEdit(project(), null, 2 * S)?.command).toMatchObject({ type: "clip.split", clipId: "b" });
    expect(cutEdit(project(), null, 2 * S, "start")?.seekUs).toBe(S);
  });
  it("rallonger s'arrête à la source", () => {
    const edit = extendEdit(project(), "a", "start");
    expect(edit && applied([edit.command])?.[0]).toEqual(["a", 0, 2 * S]);
    const exhausted = extendEdit(project(), "a", "start")?.command;
    const store = createEditorStore(project());
    if (exhausted) store.dispatch(exhausted);
    expect(extendEdit(store.getProject(), "a", "start")).toBeUndefined();
  });
  it("d'une piste visuelle à l'autre, le clip s'intercale sans trou ajouté", () => {
    const two = { ...project(), tracks: [...project().tracks, visualTrack("dessus")] };
    const store = createEditorStore(two);
    store.dispatch({ type: "batch", label: "move", commands: moveCommands(two, "b", "dessus", S) });
    expect(store.getProject().tracks.map((track) => track.clips.map((c) => c.id))).toEqual([["a", "c"], ["b"]]);
  });
  it("supprimer resserre la piste principale seulement", () => {
    expect(removeEdit(project(), "b")?.command).toMatchObject({ ripple: true });
    expect(removeEdit(sampleProject(), "m1")?.command).toMatchObject({ ripple: false });
  });
  it("poser des médias dans un projet vide crée les pistes nécessaires", () => {
    const store = createEditorStore(emptyProject());
    const assets = syntheticAssets();
    store.dispatch({
      type: "batch",
      label: "import",
      commands: [
        ...assets.map((asset): Command => ({ type: "media.add", asset })),
        ...placeCommands(store.getProject(), assets, t),
      ],
    });
    expect(store.getProject().tracks.map((track) => [track.kind, track.clips.length])).toEqual([
      ["visual", 5],
      ["audio", 1],
    ]);
  });
  it("aimantation : le bord le plus proche l'emporte, au-delà du seuil rien", () => {
    expect(snapDelta([90, 200], [100, 205], 20)).toEqual({ delta: 5, target: 205 });
    expect(snapDelta([50], [100], 20)).toBeUndefined();
  });
});

describe("changer de format", () => {
  const framed = (x: number, scale: number): Project => ({
    ...project(),
    tracks: [
      visualTrack("video", [
        mediaClip({
          id: "a",
          startUs: 0,
          transform: { x, y: 0.5, scale, rotationDeg: 0, opacity: 1, fit: "cover" },
        }),
      ]),
    ],
  });
  const xAfter = (p: Project) => {
    const store = createEditorStore(p);
    store.dispatch(reframeCommand(store.getProject(), CANVAS_PRESETS["1:1"]));
    expect(store.getProject().canvas).toMatchObject(CANVAS_PRESETS["1:1"]);
    const clip = store.getProject().tracks[0]?.clips[0];
    return clip && "transform" in clip ? clip.transform.x : undefined;
  };

  it("un clip centré ne change pas", () => {
    expect(xAfter(framed(0.5, 1))).toBe(0.5);
  });
  it("une incrustation garde sa place relative", () => {
    expect(xAfter(framed(0.8, 0.1))).toBe(0.8);
  });
  it("un recadrage garde le même point au centre, sans découvrir le fond", () => {
    // Source 16:9 en « cover » dans 9:16 : largeur 3,16 fois le cadre ; en 1:1, 1,78 fois.
    const x = xAfter(framed(1, 1)) as number;
    expect(x).toBeCloseTo(0.5 + 0.5 * (16 / 9 / (256 / 81)), 6);
    expect(x - 0.5).toBeLessThanOrEqual((16 / 9 - 1) / 2);
  });
});

describe("textes et réglages d'export", () => {
  it("les deux langues ont les mêmes clés, sans texte vide et avec les mêmes variables", () => {
    const variables = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort();
    expect(Object.keys(dictionaries.en).sort()).toEqual(Object.keys(dictionaries.fr).sort());
    for (const [key, text] of Object.entries(dictionaries.fr)) {
      const english = dictionaries.en[key as keyof typeof dictionaries.fr];
      expect(text.trim() && english.trim()).toBeTruthy();
      expect(variables(english)).toEqual(variables(text));
    }
  });
  it("écrit le temps selon la langue", () => {
    expect(formatTime(t, 65_340_000)).toBe("1:05,3");
    expect(formatTime(translator("en"), 0)).toBe("0:00.0");
  });
  it("trois choix tirés des réglages encodables ; aucun si rien ne l'est", () => {
    const base = {
      audioCodec: "aac",
      size: { width: 1080, height: 1920 },
      videoBitrate: 8_000_000,
      audioBitrate: 192_000,
      burnCaptions: true,
    } as const;
    const list = presets([
      { ...base, container: "webm", videoCodec: "av1" },
      { ...base, container: "mp4", videoCodec: "h264" },
    ]);
    expect(list.map((p) => [p.id, p.settings.videoCodec, p.settings.size.width, p.settings.videoBitrate])).toEqual([
      ["social", "h264", 1080, 8_000_000],
      ["best", "av1", 1080, 12_000_000],
      ["light", "h264", 720, 3_200_000],
    ]);
    expect(presets([])).toEqual([]);
  });
});
