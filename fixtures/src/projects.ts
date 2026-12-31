/** Projets d'exemple. Chaque appel renvoie un objet neuf, que le test peut modifier. */
import {
  type AudioClip,
  type AudioSettings,
  CANVAS_PRESETS,
  type CaptionCue,
  type MediaClip,
  type Project,
  SCHEMA_VERSION,
  type TextClip,
  type Track,
  type Transform,
} from "@realmaker/contracts";
import { syntheticAssets } from "./media.ts";

const S = 1_000_000;
const transform: Transform = { x: 0.5, y: 0.5, scale: 1, rotationDeg: 0, opacity: 1, fit: "cover" };
const audio: AudioSettings = { volume: 1, muted: false, fadeInUs: 0, fadeOutUs: 0, denoise: false };

export function mediaClip(clip: Partial<MediaClip> & Pick<MediaClip, "id" | "startUs">): MediaClip {
  return {
    type: "media",
    mediaId: "mire",
    durationUs: S,
    sourceInUs: 0,
    speed: 1,
    transform: { ...transform },
    effects: [],
    audio: { ...audio },
    ...clip,
  };
}

export function audioClip(clip: Partial<AudioClip> & Pick<AudioClip, "id" | "startUs">): AudioClip {
  return { type: "audio", mediaId: "bip", durationUs: S, sourceInUs: 0, speed: 1, audio: { ...audio }, ...clip };
}

export function textClip(clip: Partial<TextClip> & Pick<TextClip, "id" | "startUs">): TextClip {
  return {
    type: "text",
    durationUs: S,
    transform: { ...transform },
    effects: [],
    text: "Titre",
    style: {
      fontFamily: "Inter",
      fontSize: 0.08,
      fontWeight: 700,
      color: "#ffffff",
      align: "center",
      animation: "fade",
    },
    ...clip,
  };
}

/** Un horaire par mot, à parts égales dans la durée. */
export function cue(id: string, startUs: number, durationUs: number, text: string): CaptionCue {
  const tokens = text.split(" ");
  const at = (index: number) => startUs + Math.round((durationUs * index) / tokens.length);
  return {
    id,
    startUs,
    durationUs,
    text,
    words: tokens.map((t, i) => ({ text: t, startUs: at(i), endUs: at(i + 1) })),
  };
}

const base = (id: string, name: string) => ({ id, name, hidden: false, locked: false });
export const visualTrack = (id: string, clips: (MediaClip | TextClip)[] = []): Track => ({
  kind: "visual",
  ...base(id, "Vidéo"),
  clips,
});
export const audioTrack = (id: string, clips: AudioClip[] = []): Track => ({
  kind: "audio",
  ...base(id, "Musique"),
  role: "music",
  ducking: 0.6,
  clips,
});
export const captionTrack = (id: string, clips: CaptionCue[] = []): Track => ({
  kind: "captions",
  ...base(id, "Sous-titres"),
  language: "fr",
  clips,
  style: {
    preset: "karaoke",
    fontFamily: "Inter",
    fontSize: 0.05,
    color: "#ffffff",
    highlightColor: "#ffd60a",
    backgroundColor: "#00000080",
    y: 0.8,
    maxLines: 2,
  },
});

/** Projet neuf : aucun média, aucune piste. */
export function emptyProject(): Project {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: "projet-vide",
    name: "Sans titre",
    createdAt: "2027-01-01T10:00:00.000Z",
    updatedAt: "2027-01-01T10:00:00.000Z",
    canvas: { ...CANVAS_PRESETS["9:16"], fps: { num: 30, den: 1 }, background: "#000000" },
    media: [],
    tracks: [],
  };
}

/** Projet court qui utilise chaque sorte de piste, de clip et de réglage. */
export function sampleProject(): Project {
  return {
    ...emptyProject(),
    id: "projet-exemple",
    name: "Exemple",
    canvas: { ...CANVAS_PRESETS["9:16"], fps: { num: 30000, den: 1001 }, background: "#101010" },
    media: syntheticAssets(),
    tracks: [
      visualTrack("video", [
        mediaClip({ id: "v1", startUs: 0, durationUs: 2 * S, audio: { ...audio, fadeInUs: 300_000 } }),
        mediaClip({
          id: "v2",
          startUs: 2 * S,
          durationUs: 1_333_333,
          mediaId: "mire-h264",
          speed: 1.5,
          sourceInUs: S,
          transitionIn: { type: "crossfade", durationUs: 500_000 },
          effects: [
            { type: "contrast", amount: 0.2 },
            { type: "vignette", amount: 0.4 },
          ],
        }),
        mediaClip({ id: "v3", startUs: 3_333_333, durationUs: 1_500_000, mediaId: "image" }),
        mediaClip({
          id: "v4",
          startUs: 5 * S,
          durationUs: 4 * S,
          mediaId: "mire-telephone",
          speed: 0.5,
          sourceInUs: S,
        }),
      ]),
      visualTrack("titres", [
        textClip({ id: "titre", startUs: 200_000, durationUs: 1_500_000, text: "Bienvenue\nà bord" }),
        textClip({ id: "fin", startUs: 8 * S, transitionIn: { type: "fadeBlack", durationUs: 250_000 } }),
      ]),
      audioTrack("musique", [
        audioClip({ id: "m1", startUs: 0, durationUs: 6 * S, audio: { ...audio, volume: 0.5, fadeOutUs: S } }),
        audioClip({ id: "m2", startUs: 6 * S, durationUs: 3 * S, speed: 2 }),
      ]),
      captionTrack("sous-titres", [
        cue("c1", 0, 1_200_000, "Bonjour à tous"),
        cue("c2", 1_200_000, 1_800_000, "voici une vidéo de démonstration"),
        { id: "c3", startUs: 4 * S, durationUs: S, text: "Texte corrigé à la main", words: [] },
      ]),
    ],
  };
}

/** Projet de `clipCount` clips répartis sur quatre pistes, pour les mesures de performance. */
export function longProject(clipCount = 200): Project {
  const clips = {
    video: [] as MediaClip[],
    titles: [] as TextClip[],
    music: [] as AudioClip[],
    captions: [] as CaptionCue[],
  };
  for (let i = 0; i < clipCount; i++) {
    const startUs = Math.floor(i / 4) * S;
    if (i % 4 === 0) clips.video.push(mediaClip({ id: `v${i}`, startUs, sourceInUs: ((i / 4) % 5) * S }));
    else if (i % 4 === 1) clips.titles.push(textClip({ id: `t${i}`, startUs }));
    else if (i % 4 === 2) clips.music.push(audioClip({ id: `m${i}`, startUs }));
    else clips.captions.push(cue(`c${i}`, startUs, S, "un sous-titre de cinq mots"));
  }
  return {
    ...emptyProject(),
    id: "projet-long",
    name: "Long",
    media: syntheticAssets(),
    tracks: [
      visualTrack("video", clips.video),
      visualTrack("titres", clips.titles),
      audioTrack("musique", clips.music),
      captionTrack("sous-titres", clips.captions),
    ],
  };
}
