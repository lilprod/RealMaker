import { expect, test } from "vitest";
import { ProjectSchema, type AudioClip, type MediaClip, type Project } from "../src/index.ts";

const S = 1_000_000;
const audio = { volume: 1, muted: false, fadeInUs: 0, fadeOutUs: 0, denoise: false };

function clip(id: string, startUs: number, extra: Partial<MediaClip> = {}): MediaClip {
  return {
    type: "media", id, mediaId: "m1", startUs, durationUs: 2 * S, sourceInUs: 0, speed: 1, audio, effects: [],
    transform: { x: 0.5, y: 0.5, scale: 1, rotationDeg: 0, opacity: 1, fit: "cover" }, ...extra,
  };
}

function project(clips: MediaClip[], sounds: AudioClip[] = []): Project {
  return {
    schemaVersion: 1, id: "p", name: "Vacances",
    createdAt: "2027-01-01T10:00:00Z", updatedAt: "2027-01-01T10:00:00Z",
    canvas: { width: 1080, height: 1920, fps: { num: 30000, den: 1001 }, background: "#000000" },
    media: [
      { id: "m1", kind: "video", name: "a.mp4", storageKey: "k1", sizeBytes: 9, durationUs: 10 * S, width: 1920, height: 1080, hasAudio: false },
    ],
    tracks: [
      { kind: "visual", id: "t1", name: "Vidéo", hidden: false, locked: false, clips },
      { kind: "audio", id: "t2", name: "Musique", hidden: false, locked: false, role: "music", ducking: 0.6, clips: sounds },
      {
        kind: "captions", id: "t3", name: "Sous-titres", hidden: false, locked: false, language: "fr",
        style: { preset: "karaoke", fontFamily: "Inter", fontSize: 0.05, color: "#ffffff", highlightColor: "#ffd60a", backgroundColor: "#00000000", y: 0.8, maxLines: 2 },
        clips: [{ id: "c1", startUs: 0, durationUs: S, text: "Bonjour", words: [{ text: "Bonjour", startUs: 0, endUs: S / 2 }] }],
      },
    ],
  };
}
const errors = (p: Project) => ProjectSchema.safeParse(p).error?.issues.map((i) => i.message) ?? [];

test("un projet valide survit à un aller-retour JSON", () => {
  const p = project([clip("a", 0), clip("b", 2 * S, { transitionIn: { type: "crossfade", durationUs: S } })]);
  expect(ProjectSchema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
});

test("un clip entier arrondi au plus proche est accepté à toute vitesse", () => {
  for (let speed = 0.25; speed <= 4; speed += 0.01) {
    const durationUs = Math.round((10 * S) / speed);
    expect(errors(project([clip("a", 0, { speed, durationUs })])), String(speed)).toEqual([]);
  }
  expect(errors(project([clip("a", 0, { speed: 4, durationUs: 2.5 * S + 2 })]))).toHaveLength(1);
});

test.each<[string, Project]>([
  ["Clips non triés ou qui se chevauchent", project([clip("a", 0), clip("b", S)])],
  ["Média inconnu : x", project([clip("a", 0, { mediaId: "x" })])],
  ["Le clip dépasse la fin de sa source", project([clip("a", 0, { sourceInUs: 5 * S, speed: 4 })])],
  ["Identifiant en double : a", project([clip("a", 0), clip("a", 2 * S)])],
  ["Transition plus longue que le clip", project([clip("a", 0, { transitionIn: { type: "zoom", durationUs: 3 * S } })])],
  ["Fondus plus longs que le clip", project([clip("a", 0, { audio: { ...audio, fadeInUs: 3 * S } })])],
  ["Média sans son", project([], [{ type: "audio", id: "s", mediaId: "m1", startUs: 0, durationUs: S, sourceInUs: 0, speed: 1, audio }])],
])("refuse : %s", (message, p) => {
  expect(errors(p)).toContain(message);
});
