/** Les actions de montage de la barre d'outils et du clavier. */
import type { Clip, Command, Project } from "@realmaker/contracts";
import {
  clipEnd,
  findClip,
  mainTrack,
  newId,
  roundToFrame,
  SECOND_US,
  startTrim,
  swapCommands,
  trimCommands,
} from "../timeline/ops.ts";

/** Clip que visent « diviser » et « couper » : la sélection, sinon le clip sous la tête de lecture. */
export function targetClip(project: Project, selectedId: string | null, atUs: number): Clip | undefined {
  const inside = (clip: Clip) => atUs > clip.startUs && atUs < clipEnd(clip);
  const selected = selectedId ? findClip(project, selectedId) : undefined;
  if (selected && !selected.track.locked && inside(selected.clip)) return selected.clip;
  const main = mainTrack(project);
  const tracks = main ? [main, ...project.tracks.filter((t) => t !== main)] : project.tracks;
  for (const track of tracks) {
    if (track.locked) continue;
    const clip = (track.clips as readonly Clip[]).find(inside);
    if (clip) return clip;
  }
  return undefined;
}

export type Edit = { command: Command; select?: string; seekUs?: number };

/** Instant de la coupe, ramené sur une image. */
const cutTime = (project: Project, timeUs: number) => roundToFrame(timeUs, project.canvas.fps);

export function splitEdit(project: Project, selectedId: string | null, timeUs: number): Edit | undefined {
  const atUs = cutTime(project, timeUs);
  const clip = targetClip(project, selectedId, atUs);
  if (!clip) return undefined;
  const newClipId = newId("clip");
  return { command: { type: "clip.split", clipId: clip.id, atUs, newClipId }, select: newClipId };
}

export function cutEdit(
  project: Project,
  selectedId: string | null,
  timeUs: number,
  edge: "start" | "end",
): Edit | undefined {
  const atUs = cutTime(project, timeUs);
  const clip = targetClip(project, selectedId, atUs);
  const trim = clip && startTrim(project, clip.id, edge);
  if (!trim) return undefined;
  const { commands, edgeUs } = trimCommands(project, trim, atUs, true);
  if (!commands.length) return undefined;
  return { command: { type: "batch", label: "cut", commands }, select: trim.clipId, seekUs: edgeUs };
}

/** Rallonge d'une seconde au plus : avec « couper », toute durée s'obtient sans glisser (WCAG 2.5.7). */
export function extendEdit(project: Project, clipId: string, edge: "start" | "end"): Edit | undefined {
  const trim = startTrim(project, clipId, edge);
  if (!trim) return undefined;
  const origin = edge === "start" ? trim.startUs : trim.startUs + trim.durationUs;
  const { commands } = trimCommands(project, trim, origin + (edge === "start" ? -SECOND_US : SECOND_US), true);
  return commands.length ? { command: { type: "batch", label: "extend", commands } } : undefined;
}

export function moveEdit(project: Project, clipId: string, direction: -1 | 1): Edit | undefined {
  const commands = swapCommands(project, clipId, direction);
  return commands.length ? { command: { type: "batch", label: "move", commands } } : undefined;
}

/** Sur la piste principale, le trou se referme ; ailleurs, il reste pour ne rien désynchroniser. */
export function removeEdit(project: Project, clipId: string): Edit | undefined {
  const found = findClip(project, clipId);
  if (!found || found.track.locked) return undefined;
  return { command: { type: "clip.remove", clipId, ripple: found.track.id === mainTrack(project)?.id } };
}
