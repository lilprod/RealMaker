import {
  AppError,
  type CaptionCue,
  type Clip,
  type ClipPatch,
  type Command,
  type MediaAsset,
  type Project,
  type Track,
} from "@realmaker/contracts";
import { changeSpeed, editCueText, isCue, moveClip, splitClip, trimClip } from "./clips.ts";

function refuse(reason: string): never {
  throw new AppError("INVALID_COMMAND", reason);
}

/** Le type exact des clips est contrôlé par la validation du projet complet, juste après. */
const withClips = (track: Track, clips: readonly Clip[]) =>
  ({ ...track, clips: clips.toSorted((a, b) => a.startUs - b.startUs) }) as Track;

const setTrack = (project: Project, track: Track): Project => ({
  ...project,
  tracks: project.tracks.map((t) => (t.id === track.id ? track : t)),
});

function findTrack(project: Project, trackId: string): Track {
  return project.tracks.find((t) => t.id === trackId) ?? refuse(`Piste inconnue : ${trackId}`);
}

function unlocked(track: Track): Track {
  return track.locked ? refuse(`Piste verrouillée : ${track.id}`) : track;
}

/** Clip à modifier et sa piste, qui ne doit pas être verrouillée. */
function findClip(project: Project, clipId: string): { track: Track; clip: Clip; asset: MediaAsset | undefined } {
  for (const track of project.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (!clip) continue;
    const asset = "mediaId" in clip ? project.media.find((m) => m.id === clip.mediaId) : undefined;
    return { track: unlocked(track), clip, asset };
  }
  return refuse(`Clip inconnu : ${clipId}`);
}

function replaceClip(project: Project, track: Track, clipId: string, replacement: readonly Clip[]): Project {
  const clips = (track.clips as Clip[]).flatMap((c) => (c.id === clipId ? replacement : [c]));
  return setTrack(project, withClips(track, clips));
}

function insertAt<T>(items: readonly T[], item: T, index: number): T[] {
  if (!Number.isInteger(index) || index < 0 || index > items.length) refuse(`Position invalide : ${index}`);
  return items.toSpliced(index, 0, item);
}

const PATCHABLE: Record<"media" | "text" | "audio", readonly string[]> = {
  media: ["transform", "effects", "transitionIn", "audio", "speed"],
  text: ["transform", "effects", "transitionIn", "text", "textStyle"],
  audio: ["audio", "speed"],
};

function updateClip(clip: Clip, patch: ClipPatch, asset: MediaAsset | undefined): Clip {
  const allowed = isCue(clip) ? [] : PATCHABLE[clip.type];
  for (const key of Object.keys(patch)) if (!allowed.includes(key)) refuse(`Réglage sans objet pour ce clip : ${key}`);
  if (isCue(clip)) return clip;

  let next: Exclude<Clip, CaptionCue> = { ...clip };
  // La vitesse d'abord : elle change la durée, dont dépendent les fondus demandés ensuite.
  if (patch.speed !== undefined && next.type !== "text")
    next = changeSpeed(next, patch.speed, asset) as Exclude<Clip, CaptionCue>;
  if (patch.audio && next.type !== "text") next.audio = { ...next.audio, ...patch.audio };
  if (next.type !== "audio") {
    if (patch.transform) next.transform = { ...next.transform, ...patch.transform };
    if (patch.effects) next.effects = patch.effects;
    if (patch.transitionIn) next.transitionIn = patch.transitionIn;
    else if (patch.transitionIn === null) delete next.transitionIn;
  }
  if (next.type === "text") {
    if (patch.text !== undefined) next.text = patch.text;
    if (patch.textStyle) next.style = { ...next.style, ...patch.textStyle };
  }
  return next;
}

/**
 * Applique une commande sans modifier `project`. Le résultat n'est PAS encore validé : dans un `batch`,
 * les étapes intermédiaires peuvent être invalides (échanger deux clips), seul le résultat final compte.
 */
export function applyCommand(project: Project, command: Command): Project {
  switch (command.type) {
    case "project.rename":
      return { ...project, name: command.name };
    case "canvas.set":
      return { ...project, canvas: command.canvas };

    case "media.add":
      return { ...project, media: [...project.media, command.asset] };
    case "media.remove": {
      const media = project.media.filter((m) => m.id !== command.mediaId);
      if (media.length === project.media.length) refuse(`Média inconnu : ${command.mediaId}`);
      const tracks = project.tracks.map((track) => {
        const clips = (track.clips as Clip[]).filter((c) => !("mediaId" in c && c.mediaId === command.mediaId));
        return clips.length === track.clips.length ? track : withClips(unlocked(track), clips);
      });
      return { ...project, media, tracks };
    }
    case "media.relink": {
      const { type: _, mediaId, ...keys } = command;
      if (!project.media.some((m) => m.id === mediaId)) refuse(`Média inconnu : ${mediaId}`);
      return { ...project, media: project.media.map((m) => (m.id === mediaId ? { ...m, ...keys } : m)) };
    }

    case "track.add":
      return { ...project, tracks: insertAt(project.tracks, command.track, command.index) };
    case "track.remove": {
      const track = unlocked(findTrack(project, command.trackId));
      return { ...project, tracks: project.tracks.filter((t) => t !== track) };
    }
    case "track.move": {
      const track = unlocked(findTrack(project, command.trackId));
      const others = project.tracks.filter((t) => t !== track);
      return { ...project, tracks: insertAt(others, track, command.index) };
    }
    case "track.update": {
      const track = findTrack(project, command.trackId);
      // Seule issue pour une piste verrouillée : la déverrouiller.
      if (command.patch.locked !== false) unlocked(track);
      if (command.patch.ducking !== undefined && track.kind !== "audio")
        refuse("Atténuation réservée aux pistes audio");
      return setTrack(project, { ...track, ...command.patch });
    }

    case "clip.insert": {
      const track = unlocked(findTrack(project, command.trackId));
      return setTrack(project, withClips(track, [...track.clips, command.clip]));
    }
    case "clip.move": {
      const { track, clip } = findClip(project, command.clipId);
      const target = unlocked(findTrack(project, command.trackId));
      const moved = moveClip(clip, command.startUs);
      if (target.id === track.id) return replaceClip(project, track, clip.id, [moved]);
      if (target.kind !== track.kind) refuse("Piste d'une autre nature");
      const without = replaceClip(project, track, clip.id, []);
      return setTrack(without, withClips(target, [...target.clips, moved]));
    }
    case "clip.trim": {
      const { track, clip, asset } = findClip(project, command.clipId);
      return replaceClip(project, track, clip.id, [trimClip(clip, command.edge, command.toUs, asset)]);
    }
    case "clip.split": {
      const { track, clip, asset } = findClip(project, command.clipId);
      const { atUs, newClipId } = command;
      if (!(atUs > clip.startUs && atUs < clip.startUs + clip.durationUs)) refuse("Coupe en dehors du clip");
      return replaceClip(project, track, clip.id, splitClip(clip, atUs, newClipId, asset));
    }
    case "clip.remove": {
      const { track, clip } = findClip(project, command.clipId);
      const without = replaceClip(project, track, clip.id, []);
      if (!command.ripple) return without;
      const clips = (findTrack(without, track.id).clips as Clip[]).map((c) =>
        c.startUs > clip.startUs ? moveClip(c, c.startUs - clip.durationUs) : c,
      );
      return setTrack(without, withClips(track, clips));
    }
    case "clip.update": {
      const { track, clip, asset } = findClip(project, command.clipId);
      return replaceClip(project, track, clip.id, [updateClip(clip, command.patch, asset)]);
    }

    case "captions.replace": {
      const track = unlocked(findTrack(project, command.trackId));
      if (track.kind !== "captions") return refuse(`Piste sans sous-titres : ${track.id}`);
      return setTrack(project, withClips({ ...track, language: command.language }, command.cues));
    }
    case "captions.editText": {
      const { track, clip } = findClip(project, command.clipId);
      if (!isCue(clip)) return refuse(`Ce clip n'est pas un sous-titre : ${clip.id}`);
      return replaceClip(project, track, clip.id, [editCueText(clip, command.text)]);
    }
    case "captions.style": {
      const track = unlocked(findTrack(project, command.trackId));
      if (track.kind !== "captions") return refuse(`Piste sans sous-titres : ${track.id}`);
      return setTrack(project, { ...track, style: { ...track.style, ...command.patch } });
    }

    case "batch":
      return command.commands.reduce(applyCommand, project);
    default:
      return refuse("Commande inconnue");
  }
}
