import { AppError, type Clip, type Command, type Project, ProjectSchema } from "@realmaker/contracts";
import { audioClip, cue, mediaClip, sampleProject, syntheticAssets, textClip, visualTrack } from "@realmaker/fixtures";
import * as fc from "fast-check";
import { expect, test } from "vitest";
import { createEditorStore } from "../src/index.ts";

const RUNS = 10_000;
const TYPES = [
  "project.rename",
  "canvas.set",
  "media.add",
  "media.remove",
  "media.relink",
  "track.add",
  "track.remove",
  "track.move",
  "track.update",
  "clip.insert",
  "clip.move",
  "clip.trim",
  "clip.split",
  "clip.remove",
  "clip.update",
  "captions.replace",
  "captions.editText",
  "captions.style",
  "batch",
] as const satisfies readonly Command["type"][];
type Choice = { type: Command["type"]; a: number; b: number; ratio: number; flag: boolean };

const pick = <T>(items: readonly T[], n: number): T | undefined => items[n % Math.max(1, items.length)];

/** Traduit un tirage en commande plausible pour l'état actuel ; certaines restent invalides, exprès. */
function toCommand(project: Project, { type, a, b, ratio, flag }: Choice, serial: string): Command {
  const track = pick(project.tracks, a);
  const trackId = track?.id ?? "absente";
  // Trois fois sur quatre, une piste qui convient.
  const captionsId = (b % 4 ? project.tracks.find((t) => t.kind === "captions")?.id : undefined) ?? trackId;
  const clips: Clip[] = project.tracks.flatMap((t) => t.clips as Clip[]);
  const clip = pick(clips, b);
  const clipId = clip?.id ?? "absent";
  const start = clip?.startUs ?? 0;
  const length = clip?.durationUs ?? 0;
  const inside = start + Math.floor(ratio * length);
  const mediaId = pick(project.media, b)?.id ?? "absent";
  const anywhere = Math.floor(ratio * 20_000_000);
  switch (type) {
    case "project.rename":
      return { type, name: flag ? serial : "Exemple" };
    case "canvas.set":
      return { type, canvas: { ...project.canvas, width: 16 + (a % 500) * (flag ? 1 : 2) } };
    case "media.add": {
      const asset = pick(syntheticAssets(), a);
      if (!asset) throw new Error("média attendu");
      return { type, asset: flag ? { ...asset, id: serial } : asset };
    }
    case "media.remove":
      return { type, mediaId };
    case "media.relink":
      return flag ? { type, mediaId, storageKey: serial } : { type, mediaId, proxyStorageKey: serial };
    case "track.add":
      return { type, track: visualTrack(serial, [textClip({ id: `${serial}-t`, startUs: anywhere })]), index: b % 6 };
    case "track.remove":
      return { type, trackId };
    case "track.move":
      return { type, trackId, index: b % 5 };
    case "track.update":
      return {
        type,
        trackId,
        patch: b % 3 ? { locked: flag } : flag ? { ducking: ratio } : { hidden: a % 2 === 0, name: serial },
      };
    case "clip.insert": {
      const end = Math.max(0, ...(track?.clips ?? []).map((c) => c.startUs + c.durationUs));
      const place = { id: serial, startUs: b % 4 ? end : anywhere, durationUs: 1 + (a % 1_500_000) };
      const candidates = {
        visual: flag ? mediaClip({ ...place, mediaId, speed: 0.25 + ratio * 3 }) : textClip(place),
        audio: audioClip(place),
        captions: cue(serial, place.startUs, place.durationUs + 10, "un deux trois"),
      };
      return { type, trackId, clip: candidates[track?.kind ?? "visual"] };
    }
    case "clip.move": {
      const home = project.tracks.find((t) => (t.clips as Clip[]).some((c) => c === clip));
      return { type, clipId, trackId: flag ? (home?.id ?? trackId) : trackId, startUs: anywhere };
    }
    case "clip.trim": {
      const edge = flag ? "start" : "end";
      const outside = (flag ? start : start + length) + Math.round((ratio - 0.5) * 400_000);
      return { type, clipId, edge, toUs: a % 2 ? inside : outside };
    }
    case "clip.split":
      return { type, clipId, atUs: inside, newClipId: serial };
    case "clip.remove":
      return { type, clipId, ripple: flag };
    case "clip.update":
      if (clip && !("type" in clip)) return { type, clipId, patch: {} };
      if (clip?.type === "text")
        return {
          type,
          clipId,
          patch: flag
            ? { text: serial, transform: { scale: ratio } }
            : { transitionIn: { type: "zoom", durationUs: 1 + anywhere } },
        };
      return {
        type,
        clipId,
        patch: flag ? { speed: 0.2 + ratio * 4 } : { audio: { fadeInUs: anywhere % 900_000, fadeOutUs: a % 900_000 } },
      };
    case "captions.replace":
      return {
        type,
        trackId: captionsId,
        language: "en",
        cues: [cue(serial, 0, 1_000_000, "a b"), cue(`${serial}-2`, a % 3_000_000, 1_000_000, "c")],
      };
    case "captions.editText":
      return { type, clipId, text: ["un", "un deux", "un deux trois", ""][a % 4] ?? "" };
    case "captions.style":
      return { type, trackId: captionsId, patch: { y: ratio * 1.1 } };
    case "batch": {
      const nested = [a, b].map((n, i) => {
        const inner = TYPES[n % (TYPES.length - 1)] ?? "project.rename";
        return toCommand(project, { type: inner, a: b, b: a + i, ratio, flag }, `${serial}-${i}`);
      });
      return { type, label: serial, commands: nested };
    }
  }
}

// fc.double favorise les valeurs minuscules : presque toutes les coupes tomberaient au bord du clip.
const ratios = fc.integer({ min: 0, max: 1_000_000 }).map((n) => n / 1_000_000);

const choice: fc.Arbitrary<Choice | "undo" | "redo"> = fc.oneof(
  {
    weight: 12,
    arbitrary: fc.record({
      type: fc.constantFrom(...TYPES),
      a: fc.nat(),
      b: fc.nat(),
      ratio: ratios,
      flag: fc.boolean(),
    }),
  },
  { weight: 1, arbitrary: fc.constant("undo" as const) },
  { weight: 1, arbitrary: fc.constant("redo" as const) },
);

test(`${RUNS} suites de commandes : projet toujours valide, tout annuler rend l'état initial`, {
  timeout: 300_000,
}, async () => {
  const accepted = new Map<string, number>();
  let refused = 0;
  await fc.assert(
    fc.property(fc.array(choice, { minLength: 1, maxLength: 15 }), fc.boolean(), (choices, merge) => {
      const store = createEditorStore(sampleProject());
      const initial = store.getProject();
      const initialJson = JSON.stringify(initial);

      choices.forEach((step, i) => {
        const before = store.getProject();
        if (step === "undo") store.undo();
        else if (step === "redo") store.redo();
        else {
          const command = toCommand(before, step, `n${i}`);
          const history = [store.canUndo(), store.canRedo()];
          try {
            store.dispatch(command, merge ? { mergeKey: command.type } : {});
            accepted.set(command.type, (accepted.get(command.type) ?? 0) + 1);
            // Une commande simple ne touche jamais une piste verrouillée, sauf pour la déverrouiller.
            if (command.type !== "batch" && command.type !== "track.update")
              for (const track of before.tracks) if (track.locked) expect(store.getProject().tracks).toContain(track);
          } catch (error) {
            if (!(error instanceof AppError)) throw error;
            refused++;
            expect(error.code).toBe("INVALID_COMMAND");
            // Ce message masquerait une erreur interne : ces commandes sont toutes bien formées.
            expect(error.message).not.toBe("Commande mal formée");
            expect(store.getProject()).toBe(before);
            expect([store.canUndo(), store.canRedo()]).toEqual(history);
          }
        }
        expect(ProjectSchema.safeParse(store.getProject()).success).toBe(true);
      });

      while (store.canRedo()) store.redo();
      const last = store.getProject();
      const lastJson = JSON.stringify(last);
      while (store.canUndo()) store.undo();
      expect(store.getProject()).toBe(initial);
      expect(JSON.stringify(initial)).toBe(initialJson);
      while (store.canRedo()) store.redo();
      expect(JSON.stringify(store.getProject())).toBe(lastJson);
    }),
    { numRuns: RUNS },
  );
  const total = [...accepted.values()].reduce((sum, n) => sum + n, 0);
  console.info(`${RUNS} suites : ${total} commandes acceptées, ${refused} refusées`);
  // Le test ne vaut rien si presque tout est refusé.
  for (const type of TYPES) expect(accepted.get(type) ?? 0, type).toBeGreaterThan(RUNS / 20);
});
