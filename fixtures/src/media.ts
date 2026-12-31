import type { Canvas, MediaAsset } from "@realmaker/contracts";
import { frameTimeUs } from "./pattern.ts";

type SyntheticVideo = {
  id: string;
  /** Dans `fixtures/media/`, après `pnpm fixtures:media`. */
  fileName: string;
  codec: "avc" | "vp9";
  /** Dimensions AFFICHÉES, après rotation. */
  width: number;
  height: number;
  /** Rotation inscrite dans le fichier, comme le font les téléphones. */
  rotation: 0 | 90;
  fps: Canvas["fps"];
  frames: number;
  hasAudio: boolean;
};

export const SYNTHETIC_VIDEOS = [
  {
    id: "mire",
    fileName: "mire.webm",
    codec: "vp9",
    width: 640,
    height: 360,
    rotation: 0,
    fps: { num: 30, den: 1 },
    frames: 180,
    hasAudio: true,
  },
  {
    id: "mire-h264",
    fileName: "mire-h264.mp4",
    codec: "avc",
    width: 640,
    height: 360,
    rotation: 0,
    fps: { num: 25, den: 1 },
    frames: 150,
    hasAudio: true,
  },
  {
    id: "mire-telephone",
    fileName: "mire-telephone.mp4",
    codec: "avc",
    width: 360,
    height: 640,
    rotation: 90,
    fps: { num: 30000, den: 1001 },
    frames: 120,
    hasAudio: true,
  },
  {
    id: "mire-muette",
    fileName: "mire-muette.webm",
    codec: "vp9",
    width: 360,
    height: 360,
    rotation: 0,
    fps: { num: 24, den: 1 },
    frames: 48,
    hasAudio: false,
  },
] as const satisfies readonly SyntheticVideo[];

export const SYNTHETIC_SOUND = { id: "bip", fileName: "bip.wav", durationUs: 6_000_000, sampleRate: 48_000 } as const;
export const SYNTHETIC_IMAGE = { id: "image", fileName: "mire.png", width: 640, height: 360 } as const;

/** `sizeBytes` vaut 0 : la taille réelle dépend de l'encodeur. */
const reference = (fileName: string) => ({ name: fileName, storageKey: `fixture:${fileName}`, sizeBytes: 0 });

/** Les mêmes médias, tels qu'un projet les référence. Copie neuve à chaque appel. */
export const syntheticAssets = (): MediaAsset[] => [
  ...SYNTHETIC_VIDEOS.map(
    ({ id, fileName, width, height, hasAudio, frames, fps }): MediaAsset => ({
      id,
      kind: "video",
      ...reference(fileName),
      durationUs: frameTimeUs(frames, fps),
      width,
      height,
      hasAudio,
    }),
  ),
  {
    id: SYNTHETIC_SOUND.id,
    kind: "audio",
    ...reference(SYNTHETIC_SOUND.fileName),
    durationUs: SYNTHETIC_SOUND.durationUs,
    width: null,
    height: null,
    hasAudio: true,
  },
  {
    id: SYNTHETIC_IMAGE.id,
    kind: "image",
    ...reference(SYNTHETIC_IMAGE.fileName),
    durationUs: null,
    width: SYNTHETIC_IMAGE.width,
    height: SYNTHETIC_IMAGE.height,
    hasAudio: false,
  },
];
