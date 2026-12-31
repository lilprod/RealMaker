/** Calculs de temps purs, communs à l'aperçu et à l'export. */
import type { Canvas, MediaAsset, MediaClip, Project, Track } from "@realmaker/contracts";

type Fps = Canvas["fps"];
export type VisualTrack = Extract<Track, { kind: "visual" }>;

/**
 * Un fichier arrondit l'heure de ses images à son unité de temps (1 ms en WebM, 1/600 s sur iPhone).
 * Sans cette marge, l'image 2 d'un WebM à 30 i/s, datée 67 ms, serait jugée future à 66,667 ms.
 */
export const FRAME_TOLERANCE_US = 1_000;

export const frameTimeUs = (index: number, fps: Fps) => Math.round((index * 1e6 * fps.den) / fps.num);

/** Numéro de l'image affichée à `timeUs` : la dernière commencée. */
export function frameIndexAt(timeUs: number, fps: Fps): number {
  let index = Math.max(0, Math.floor((timeUs * fps.num) / (1e6 * fps.den)));
  // Les débuts d'image sont arrondis à la microseconde : le calcul inverse peut se tromper d'une unité.
  while (frameTimeUs(index + 1, fps) <= timeUs) index++;
  while (index > 0 && frameTimeUs(index, fps) > timeUs) index--;
  return index;
}

export function projectDurationUs(project: Project): number {
  let end = 0;
  for (const track of project.tracks) {
    const last = track.clips.at(-1);
    if (last) end = Math.max(end, last.startUs + last.durationUs);
  }
  return end;
}

/** Nombre d'images dont le début tombe dans le projet. */
export function frameCount(project: Project): number {
  const durationUs = projectDurationUs(project);
  return durationUs === 0 ? 0 : frameIndexAt(durationUs - 1, project.canvas.fps) + 1;
}

/** Du fond vers l'avant. */
export const visibleTracks = (project: Project) =>
  project.tracks.filter((track): track is VisualTrack => track.kind === "visual" && !track.hidden);

/** Rang du clip présent à `timeUs`, ou du prochain ; `clips.length` après le dernier. Les clips sont triés. */
export function clipIndexAt(clips: readonly { startUs: number; durationUs: number }[], timeUs: number): number {
  let low = 0;
  let high = clips.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const clip = clips[middle];
    if (clip && clip.startUs + clip.durationUs <= timeUs) low = middle + 1;
    else high = middle;
  }
  return low;
}

export const sourceTimeUs = (clip: Pick<MediaClip, "startUs" | "sourceInUs" | "speed">, timeUs: number) =>
  clip.sourceInUs + (timeUs - clip.startUs) * clip.speed;

export const assetsById = (project: Project): ReadonlyMap<string, MediaAsset> =>
  new Map(project.media.map((asset) => [asset.id, asset]));
