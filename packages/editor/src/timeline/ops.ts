/**
 * Géométrie du montage, sans React. Ces fonctions lisent un projet et produisent des commandes :
 * seul le magasin modifie le projet.
 */
import type { Canvas, Clip, Command, MediaAsset, Project, Track } from "@realmaker/contracts";

export const SECOND_US = 1_000_000;
/** Plus court clip obtenu en rognant : en deçà, il ne serait plus saisissable. */
export const MIN_CLIP_US = 100_000;

export const clipEnd = (clip: Clip) => clip.startUs + clip.durationUs;

export const projectDurationUs = (project: Project) =>
  project.tracks.reduce((max, track) => {
    const last = track.clips.at(-1);
    return last ? Math.max(max, clipEnd(last)) : max;
  }, 0);

export const frameUs = (fps: Canvas["fps"]) => (SECOND_US * fps.den) / fps.num;

export const roundToFrame = (timeUs: number, fps: Canvas["fps"]) =>
  Math.round(Math.round(timeUs / frameUs(fps)) * frameUs(fps));

export const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Piste principale : la première piste visuelle. Seule elle se resserre quand on coupe. */
export const mainTrack = (project: Project) => project.tracks.find((t) => t.kind === "visual");

export type Found = { track: Track; clip: Clip; index: number };

export function findClip(project: Project, clipId: string): Found | undefined {
  for (const track of project.tracks) {
    const index = track.clips.findIndex((c) => c.id === clipId);
    const clip = track.clips[index];
    if (clip) return { track, clip, index };
  }
  return undefined;
}

export const assetOf = (project: Project, clip: Clip): MediaAsset | undefined =>
  "mediaId" in clip ? project.media.find((m) => m.id === clip.mediaId) : undefined;

/** Premier clip situé après `index` sur la piste ; les clips sont triés par le magasin. */
const clipsOf = (track: Track) => track.clips as readonly Clip[];

// ── Rognage ───────────────────────────────────────────────────────────────

export type Edge = "start" | "end";

/** État au début d'un rognage : tout se calcule à partir de lui, sans cumul d'arrondis. */
export type Trim = {
  clipId: string;
  edge: Edge;
  startUs: number;
  durationUs: number;
  /** Les clips suivants suivent le bord : piste principale seulement. */
  ripple: boolean;
  followers: { id: string; startUs: number }[];
  /** Positions extrêmes du bord déplacé, dans le repère de départ. */
  minUs: number;
  maxUs: number;
};

export function startTrim(project: Project, clipId: string, edge: Edge): Trim | undefined {
  const found = findClip(project, clipId);
  if (!found || found.track.locked) return undefined;
  const { track, clip, index } = found;
  const asset = assetOf(project, clip);
  const timed = "sourceInUs" in clip && asset && asset.durationUs !== null ? clip : undefined;
  const ripple = track.id === mainTrack(project)?.id;
  const clips = clipsOf(track);
  const previous = clips[index - 1];
  const next = clips[index + 1];
  const shortest = Math.min(MIN_CLIP_US, clip.durationUs);
  const base = {
    clipId,
    edge,
    startUs: clip.startUs,
    durationUs: clip.durationUs,
    ripple,
    followers: clips.slice(index + 1).map((c) => ({ id: c.id, startUs: c.startUs })),
  };
  if (edge === "start") {
    const room = timed ? Math.floor(timed.sourceInUs / timed.speed) : Number.POSITIVE_INFINITY;
    let minUs = clip.startUs - room;
    if (!ripple) minUs = Math.max(minUs, previous ? clipEnd(previous) : 0);
    return { ...base, minUs, maxUs: clipEnd(clip) - shortest };
  }
  const room =
    timed && asset?.durationUs
      ? Math.max(0, Math.floor((asset.durationUs - timed.sourceInUs) / timed.speed) - clip.durationUs)
      : Number.POSITIVE_INFINITY;
  let maxUs = clipEnd(clip) + room;
  if (!ripple && next) maxUs = Math.min(maxUs, next.startUs);
  return { ...base, minUs: clip.startUs + shortest, maxUs };
}

/**
 * Commandes qui mènent de l'état actuel à « bord en `positionUs` ».
 * `final` : geste terminé, le trou laissé au début d'un clip de la piste principale se referme.
 */
export function trimCommands(
  project: Project,
  trim: Trim,
  positionUs: number,
  final: boolean,
): { commands: Command[]; edgeUs: number } {
  const found = findClip(project, trim.clipId);
  if (!found) return { commands: [], edgeUs: trim.startUs };
  const { clip, track } = found;
  const position = Math.round(Math.min(trim.maxUs, Math.max(trim.minUs, positionUs)));
  const commands: Command[] = [];
  const move = (clipId: string, startUs: number) =>
    commands.push({ type: "clip.move", clipId, trackId: track.id, startUs });
  let startUs = trim.startUs;
  let durationUs: number;
  let shift = 0;
  if (trim.edge === "start") {
    const cut = position - trim.startUs;
    durationUs = trim.durationUs - cut;
    if (!trim.ripple) startUs = position;
    else if (cut > 0 && !final) startUs = position;
    else shift = -cut;
    const delta = clip.durationUs - durationUs;
    if (delta !== 0) {
      // Vers la gauche, on décale d'abord le clip pour qu'aucun temps ne devienne négatif.
      const from = clip.startUs + Math.max(0, -delta);
      if (from !== clip.startUs) move(clip.id, from);
      commands.push({ type: "clip.trim", clipId: clip.id, edge: "start", toUs: from + delta });
      if (from + delta !== startUs) move(clip.id, startUs);
    } else if (clip.startUs !== startUs) move(clip.id, startUs);
  } else {
    durationUs = position - trim.startUs;
    if (trim.ripple) shift = durationUs - trim.durationUs;
    if (durationUs !== clip.durationUs)
      commands.push({ type: "clip.trim", clipId: clip.id, edge: "end", toUs: clip.startUs + durationUs });
  }
  for (const follower of trim.followers) {
    const current = clipsOf(track).find((c) => c.id === follower.id);
    if (current && current.startUs !== follower.startUs + shift) move(follower.id, follower.startUs + shift);
  }
  return { commands, edgeUs: trim.edge === "start" ? startUs : startUs + durationUs };
}

// ── Déplacement ───────────────────────────────────────────────────────────

/**
 * Place libre : le clip va où on le pose. Sinon il s'intercale, les autres se décalent ; dépasser le
 * milieu d'un voisin change l'ordre.
 */
export function moveCommands(project: Project, clipId: string, trackId: string, desiredUs: number): Command[] {
  const found = findClip(project, clipId);
  const target = project.tracks.find((t) => t.id === trackId);
  if (!found || !target || found.track.locked || target.locked || target.kind !== found.track.kind) return [];
  const { clip, track, index } = found;
  const { durationUs } = clip;
  const desired = Math.max(0, Math.round(desiredUs));
  const same = target.id === track.id;
  const others = clipsOf(target).filter((c) => c.id !== clip.id);
  const moveTo = (id: string, startUs: number): Command => ({ type: "clip.move", clipId: id, trackId, startUs });
  const unchanged = same && desired === clip.startUs;
  if (unchanged) return [];
  if (!others.some((c) => desired < clipEnd(c) && desired + durationUs > c.startUs)) return [moveTo(clipId, desired)];

  const probe = !same ? desired + durationUs / 2 : desired < clip.startUs ? desired : desired + durationUs;
  const at = others.filter((c) => c.startUs + c.durationUs / 2 < probe).length;
  if (same && at === index) {
    // Même rang : on bute contre le voisin.
    const min = at > 0 ? clipEnd(others[at - 1] as Clip) : 0;
    const max = others[at] ? (others[at] as Clip).startUs - durationUs : desired;
    const startUs = Math.max(min, Math.min(desired, max));
    return startUs === clip.startUs ? [] : [moveTo(clipId, startUs)];
  }
  // Changement de rang : on referme d'abord la place quittée.
  const closed = others.map((c) => ({
    id: c.id,
    from: c.startUs,
    startUs: same && c.startUs > clip.startUs ? c.startUs - durationUs : c.startUs,
    durationUs: c.durationUs,
  }));
  const before = closed[at - 1];
  const startUs = before ? before.startUs + before.durationUs : Math.min(desired, closed[at]?.startUs ?? desired);
  const commands: Command[] = [moveTo(clipId, startUs)];
  let cursor = startUs + durationUs;
  closed.forEach((c, i) => {
    let next = c.startUs;
    if (i >= at) {
      next = Math.max(c.startUs, cursor);
      cursor = next + c.durationUs;
    }
    if (next !== c.from) commands.push(moveTo(c.id, next));
  });
  return commands;
}

/** Échange avec le voisin : l'équivalent sans glisser du déplacement. */
export function swapCommands(project: Project, clipId: string, direction: -1 | 1): Command[] {
  const found = findClip(project, clipId);
  if (!found) return [];
  const neighbour = clipsOf(found.track)[found.index + direction];
  if (!neighbour) return [];
  const desired = direction < 0 ? neighbour.startUs : clipEnd(neighbour) - found.clip.durationUs;
  return moveCommands(project, clipId, found.track.id, Math.max(0, desired));
}

// ── Aimantation ───────────────────────────────────────────────────────────

/** Points qui attirent : début, tête de lecture et bords des autres clips. */
export function snapTargets(project: Project, exceptClipId: string, playheadUs: number): number[] {
  const targets = [0, playheadUs];
  for (const track of project.tracks)
    for (const clip of track.clips) if (clip.id !== exceptClipId) targets.push(clip.startUs, clipEnd(clip));
  return targets;
}

/** Plus petit décalage amenant un des `edges` sur une cible, à moins de `thresholdUs`. */
export function snapDelta(
  edges: readonly number[],
  targets: readonly number[],
  thresholdUs: number,
): { delta: number; target: number } | undefined {
  let best: { delta: number; target: number } | undefined;
  for (const edge of edges)
    for (const target of targets) {
      const delta = target - edge;
      if (Math.abs(delta) <= thresholdUs && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, target };
    }
  return best;
}

// ── Format ────────────────────────────────────────────────────────────────

const fitted = (asset: { width: number; height: number }, canvas: Canvas, fit: "contain" | "cover") => {
  const ratios = [canvas.width / asset.width, canvas.height / asset.height] as const;
  const scale = fit === "cover" ? Math.max(...ratios) : Math.min(...ratios);
  return { width: asset.width * scale, height: asset.height * scale };
};

/**
 * Nouveau centre sur un axe. Un élément qui débordait du cadre garde le même point de la source au centre,
 * sans découvrir le fond ; un élément plus petit garde sa position relative.
 */
function recentre(position: number, oldRatio: number, newRatio: number): number {
  if (oldRatio < 1 - 1e-9) return position;
  const next = 0.5 - ((0.5 - position) / oldRatio) * newRatio;
  const slack = Math.max(0, (newRatio - 1) / 2);
  return Math.abs(position - 0.5) <= (oldRatio - 1) / 2 + 1e-9
    ? Math.min(0.5 + slack, Math.max(0.5 - slack, next))
    : next;
}

/** Change le format en conservant le cadrage de chaque clip autant que possible. */
export function reframeCommand(project: Project, size: { width: number; height: number }): Command {
  const canvas: Canvas = { ...project.canvas, ...size };
  const commands: Command[] = [{ type: "canvas.set", canvas }];
  for (const track of project.tracks) {
    if (track.kind !== "visual" || track.locked) continue;
    for (const clip of track.clips) {
      if (clip.type !== "media") continue;
      const { transform } = clip;
      if (transform.x === 0.5 && transform.y === 0.5) continue;
      const asset = assetOf(project, clip);
      if (!asset?.width || !asset.height) continue;
      const source = { width: asset.width, height: asset.height };
      const before = fitted(source, project.canvas, transform.fit);
      const after = fitted(source, canvas, transform.fit);
      const x = recentre(
        transform.x,
        (before.width * transform.scale) / project.canvas.width,
        (after.width * transform.scale) / canvas.width,
      );
      const y = recentre(
        transform.y,
        (before.height * transform.scale) / project.canvas.height,
        (after.height * transform.scale) / canvas.height,
      );
      if (x !== transform.x || y !== transform.y)
        commands.push({ type: "clip.update", clipId: clip.id, patch: { transform: { x, y } } });
    }
  }
  return { type: "batch", label: "format", commands };
}
