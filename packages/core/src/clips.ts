/** Opérations sur un seul clip : elles tiennent à jour source, fondus, transition et mots. */
import {
  type AudioClip,
  type AudioSettings,
  type CaptionCue,
  type Clip,
  type MediaAsset,
  type MediaClip,
  SOURCE_TOLERANCE_US,
} from "@realmaker/contracts";

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export const isCue = (clip: Clip): clip is CaptionCue => !("type" in clip);
const hasSource = (clip: Clip): clip is MediaClip | AudioClip => "mediaId" in clip;
/** Une image n'a pas de déroulement : ni point d'entrée, ni fin. */
const isTimed = (asset: MediaAsset | undefined) => asset?.kind !== "image";

/** Même calcul et même tolérance que la validation du contrat. */
function fitsSource(asset: MediaAsset | undefined, sourceInUs: number, durationUs: number, speed: number): boolean {
  return (
    typeof asset?.durationUs !== "number" || sourceInUs + durationUs * speed <= asset.durationUs + SOURCE_TOLERANCE_US
  );
}

/** Un glissement enchaîne des centaines de rognages, dont les arrondis s'ajoutent : marge imperceptible. */
const DRIFT_US = 1000;

/** Point d'entrée le plus proche de `exactUs` ; l'arrondi ne doit pas faire dépasser la fin de la source. */
function roundSourceIn(asset: MediaAsset | undefined, exactUs: number, durationUs: number, speed: number): number {
  const rounded = exactUs < 0 && exactUs > -DRIFT_US ? 0 : Math.round(exactUs);
  return rounded > 0 && !fitsSource(asset, rounded, durationUs, speed) ? rounded - 1 : rounded;
}

function fitFades(audio: AudioSettings, durationUs: number): AudioSettings {
  const fadeInUs = Math.min(audio.fadeInUs, durationUs);
  return { ...audio, fadeInUs, fadeOutUs: Math.min(audio.fadeOutUs, durationUs - fadeInUs) };
}

/** Ramène transition, fondus et mots dans les limites du clip, après un changement de durée. */
function fitContents(clip: Clip): Clip {
  if (isCue(clip)) {
    const endUs = clip.startUs + clip.durationUs;
    return {
      ...clip,
      words: clip.words.map((word) => ({
        ...word,
        startUs: clamp(word.startUs, clip.startUs, endUs),
        endUs: clamp(word.endUs, clip.startUs, endUs),
      })),
    };
  }
  let fitted: Exclude<Clip, CaptionCue> = clip;
  if (fitted.type !== "text") fitted = { ...fitted, audio: fitFades(fitted.audio, fitted.durationUs) };
  if (fitted.type !== "audio" && fitted.transitionIn) {
    const durationUs = Math.min(fitted.transitionIn.durationUs, fitted.durationUs);
    fitted = { ...fitted, transitionIn: { ...fitted.transitionIn, durationUs } };
  }
  return fitted;
}

export function moveClip(clip: Clip, startUs: number): Clip {
  if (!isCue(clip)) return { ...clip, startUs };
  const delta = startUs - clip.startUs;
  const words = clip.words.map((w) => ({ ...w, startUs: w.startUs + delta, endUs: w.endUs + delta }));
  return { ...clip, startUs, words };
}

export function trimClip(clip: Clip, edge: "start" | "end", toUs: number, asset: MediaAsset | undefined): Clip {
  if (edge === "end") return fitContents({ ...clip, durationUs: toUs - clip.startUs });
  const durationUs = clip.startUs + clip.durationUs - toUs;
  const trimmed = { ...clip, startUs: toUs, durationUs };
  if (hasSource(trimmed) && isTimed(asset)) {
    const exactUs = trimmed.sourceInUs + (toUs - clip.startUs) * trimmed.speed;
    trimmed.sourceInUs = roundSourceIn(asset, exactUs, durationUs, trimmed.speed);
  }
  return fitContents(trimmed);
}

/** L'extrait de source reste le même : la durée sur la timeline s'adapte. */
export function changeSpeed(clip: MediaClip | AudioClip, speed: number, asset: MediaAsset | undefined): Clip {
  if (!isTimed(asset)) return { ...clip, speed };
  let durationUs = Math.max(1, Math.round((clip.durationUs * clip.speed) / speed));
  if (durationUs > 1 && !fitsSource(asset, clip.sourceInUs, durationUs, speed)) durationUs -= 1;
  return fitContents({ ...clip, speed, durationUs });
}

/** `atUs` doit être strictement à l'intérieur du clip. */
export function splitClip(clip: Clip, atUs: number, newId: string, asset: MediaAsset | undefined): [Clip, Clip] {
  if (isCue(clip)) return splitCue(clip, atUs, newId);
  const left = trimClip(clip, "end", atUs, asset);
  const right = { ...trimClip(clip, "start", atUs, asset), id: newId };
  // La coupe doit être invisible et inaudible : ni transition, ni fondu à cet endroit.
  if ("transitionIn" in right) delete right.transitionIn;
  if ("audio" in left && "audio" in right && "audio" in clip) {
    left.audio = fitFades({ ...clip.audio, fadeOutUs: 0 }, left.durationUs);
    right.audio = fitFades({ ...clip.audio, fadeInUs: 0 }, right.durationUs);
  }
  return [left, right];
}

function splitCue(cue: CaptionCue, atUs: number, newId: string): [Clip, Clip] {
  const left = { ...cue, durationUs: atUs - cue.startUs };
  const right = { ...cue, id: newId, startUs: atUs, durationUs: cue.startUs + cue.durationUs - atUs };
  const tokens = [...cue.text.matchAll(/\S+/g)];
  const count = cue.words.length || tokens.length;
  // Un mot seul reste affiché des deux côtés de la coupe.
  if (count >= 2) {
    const before = cue.words.length
      ? cue.words.filter((w) => (w.startUs + w.endUs) / 2 < atUs).length
      : Math.round((count * left.durationUs) / cue.durationUs);
    const cut = clamp(before, 1, count - 1);
    left.words = cue.words.slice(0, cut);
    right.words = cue.words.slice(cut);
    const offset = cue.words.length ? wordOffset(cue, cut) : tokens[cut]?.index;
    left.text = offset === undefined ? left.words.map((w) => w.text).join(" ") : cue.text.slice(0, offset).trimEnd();
    right.text = offset === undefined ? right.words.map((w) => w.text).join(" ") : cue.text.slice(offset);
  }
  return [fitContents(left), fitContents(right)];
}

/** Position dans le texte du mot n° `index` ; undefined si texte et mots ne correspondent pas. */
function wordOffset(cue: CaptionCue, index: number): number | undefined {
  let from = 0;
  let offset = 0;
  for (const word of cue.words.slice(0, index + 1)) {
    offset = cue.text.indexOf(word.text, from);
    if (offset < 0) return undefined;
    from = offset + word.text.length;
  }
  return offset;
}

/** Autant de mots qu'avant : chacun garde son horaire. Sinon l'alignement est perdu. */
export function editCueText(cue: CaptionCue, text: string): CaptionCue {
  if (text === cue.text) return cue;
  const tokens = text.match(/\S+/g) ?? [];
  const words =
    tokens.length === cue.words.length ? cue.words.map((word, i) => ({ ...word, text: tokens[i] ?? word.text })) : [];
  return { ...cue, text, words };
}
