/** Importation de fichiers et pose sur la timeline. */
import {
  AppError,
  type AppErrorCode,
  type Clip,
  type Command,
  type MediaAsset,
  type Project,
  type Services,
  type Track,
} from "@realmaker/contracts";
import { errorCode, type Translate } from "../i18n/index.tsx";
import { clipEnd, mainTrack, newId, SECOND_US } from "../timeline/ops.ts";

export const IMAGE_DURATION_US = 3 * SECOND_US;
export const ACCEPTED: MediaAsset["kind"][] = ["video", "audio", "image"];

/** `storageKey` est absent pour un fichier déposé, pas encore rangé par la plateforme. */
export type ImportItem = { name: string; file: Blob; storageKey?: string };

export type ImportResult = { assets: MediaAsset[]; failure: AppErrorCode | undefined; cancelled: boolean };

export async function readItems(
  services: Services,
  items: readonly ImportItem[],
  signal: AbortSignal,
  onStep: (done: number) => void,
): Promise<ImportResult> {
  const assets: MediaAsset[] = [];
  let failure: AppErrorCode | undefined;
  for (const [index, item] of items.entries()) {
    if (signal.aborted) break;
    onStep(index);
    try {
      const info = await services.media.probe(item.file);
      if (info.kind !== "image" && info.durationUs === null) throw new AppError("MEDIA_UNSUPPORTED", "Durée illisible");
      const storageKey = item.storageKey ?? (await services.platform.storeMedia(item.name, item.file));
      assets.push({ ...info, id: newId("media"), name: item.name, storageKey, sizeBytes: item.file.size });
    } catch (error) {
      failure = errorCode(error);
    }
  }
  return { assets, failure, cancelled: signal.aborted };
}

const visualDefaults = () => ({
  // « contain » : rien de l'image n'est perdu, quel que soit le format du projet.
  transform: { x: 0.5, y: 0.5, scale: 1, rotationDeg: 0, opacity: 1, fit: "contain" as const },
  effects: [],
});
const audioDefaults = () => ({ volume: 1, muted: false, fadeInUs: 0, fadeOutUs: 0, denoise: false });

/**
 * Commandes qui posent des médias à la suite : l'image sur la piste principale, le son sur une piste audio.
 * Les pistes manquantes sont créées.
 */
export function placeCommands(project: Project, assets: readonly MediaAsset[], t: Translate): Command[] {
  const commands: Command[] = [];
  const visuals = assets.filter((a) => a.kind !== "audio");
  const sounds = assets.filter((a) => a.kind === "audio");

  const place = (track: Track | undefined, create: Track, index: number, media: MediaAsset[]) => {
    const usable = track && !track.locked ? track : undefined;
    if (!usable) commands.push({ type: "track.add", track: create, index });
    const trackId = usable?.id ?? create.id;
    const last = usable?.clips.at(-1) as Clip | undefined;
    let startUs = last ? clipEnd(last) : 0;
    for (const asset of media) {
      const durationUs = asset.durationUs ?? IMAGE_DURATION_US;
      const timing = { id: newId("clip"), mediaId: asset.id, startUs, durationUs, sourceInUs: 0, speed: 1 };
      const clip: Clip =
        asset.kind === "audio"
          ? { type: "audio", ...timing, audio: audioDefaults() }
          : { type: "media", ...timing, ...visualDefaults(), audio: audioDefaults() };
      commands.push({ type: "clip.insert", trackId, clip });
      startUs += durationUs;
    }
  };

  const base = { hidden: false, locked: false, clips: [] };
  if (visuals.length)
    place(mainTrack(project), { kind: "visual", id: newId("track"), name: t("track.video"), ...base }, 0, visuals);
  if (sounds.length)
    place(
      project.tracks.find((track) => track.kind === "audio" && !track.locked),
      { kind: "audio", id: newId("track"), name: t("track.music"), role: "music", ducking: 0, ...base },
      // La piste visuelle éventuellement créée juste avant compte dans la position.
      project.tracks.length + (visuals.length && (mainTrack(project)?.locked ?? true) ? 1 : 0),
      sounds,
    );
  return commands;
}
