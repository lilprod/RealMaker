/** Son entrelacé : mélange de canaux, mise bout à bout, changement de cadence. */
import type { PcmChunk } from "@realmaker/contracts";

/**
 * Écart d'horodatage sous lequel deux blocs se suivent. Le WebM arrondit les heures à la milliseconde :
 * les respecter à la lettre créerait un craquement par bloc. Au-delà, l'heure écrite fait foi.
 */
const JITTER_US = 5_000;

export const framesIn = (durationUs: number, sampleRate: number) => Math.round((durationUs * sampleRate) / 1e6);

/**
 * Rend exactement `frames` échantillons par canal à partir de `startUs`, sans trou ni recouvrement :
 * silence là où il n'y a rien, et ce qui dépasse est coupé.
 */
export async function* contiguous(
  chunks: AsyncIterable<PcmChunk>,
  { startUs, frames, sampleRate, channels }: { startUs: number; frames: number; sampleRate: number; channels: number },
): AsyncGenerator<Float32Array> {
  const jitter = framesIn(JITTER_US, sampleRate);
  let done = 0;
  /** Rang où le bloc suivant commence s'il suit le précédent. */
  let expected: number | null = null;
  for await (const chunk of chunks) {
    const length = chunk.data.length / channels;
    let at = framesIn(chunk.startUs - startUs, sampleRate);
    if (expected !== null && Math.abs(at - expected) <= jitter) at = expected;
    expected = at + length;
    if (at > done) {
      yield* silence(Math.min(at, frames) - done, channels, sampleRate);
      done = Math.min(at, frames);
    }
    const from = Math.max(0, done - at);
    const to = Math.min(length, frames - at);
    if (to > from) {
      yield from === 0 && to === length ? chunk.data : chunk.data.subarray(from * channels, to * channels);
      done += to - from;
    }
    if (done >= frames) return;
  }
  yield* silence(frames - done, channels, sampleRate);
}

/** Par blocs d'une seconde au plus : une longue plage muette ne remplit pas la mémoire. */
function* silence(frames: number, channels: number, blockFrames: number): Generator<Float32Array> {
  for (let left = frames; left > 0; left -= blockFrames) yield new Float32Array(Math.min(left, blockFrames) * channels);
}

/** Poids de chaque canal source dans chaque canal de sortie, selon les règles de Web Audio. */
function mixWeights(from: number, to: number): number[][] {
  const r = Math.SQRT1_2;
  if (from === 6 && to === 2)
    return [
      [1, 0, r, 0, r, 0],
      [0, 1, r, 0, 0, r],
    ];
  if (from === 6 && to === 1) return [[r, r, 1, 0, 0.5, 0.5]];
  if (to === 1) return [Array.from({ length: from }, () => 1 / from)];
  return Array.from({ length: to }, (_, out) =>
    Array.from({ length: from }, (_, input) => (input === (from === 1 ? 0 : out) ? 1 : 0)),
  );
}

export function mixChannels(data: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return data;
  const frames = data.length / from;
  const mixed = new Float32Array(frames * to);
  mixWeights(from, to).forEach((weights, out) => {
    weights.forEach((weight, input) => {
      if (weight === 0) return;
      for (let i = 0; i < frames; i++)
        mixed[i * to + out] = (mixed[i * to + out] ?? 0) + (data[i * from + input] ?? 0) * weight;
    });
  });
  return mixed;
}

/** Demi-largeur du filtre, en échantillons de la cadence la plus basse. */
const HALF_TAPS = 16;
const PHASES = 512;

/** Marge à lire avant et après une plage pour que le filtre ait tout son contexte. */
export const resampleMargin = (from: number, to: number) => Math.ceil(HALF_TAPS * Math.max(1, from / to)) + 1;

/** Table du sinus cardinal fenêtré (Blackman), sans repliement à la baisse. */
function buildFilter(from: number, to: number) {
  const cutoff = Math.min(1, to / from) * 0.95;
  const half = resampleMargin(from, to) - 1;
  const table = new Float32Array((half * 2 + 1) * PHASES);
  for (let phase = 0; phase < PHASES; phase++) {
    let sum = 0;
    const row = table.subarray(phase * (half * 2 + 1), (phase + 1) * (half * 2 + 1));
    for (let tap = -half; tap <= half; tap++) {
      const x = tap - phase / PHASES;
      const angle = Math.PI * x * cutoff;
      const window =
        Math.abs(x) >= half
          ? 0
          : 0.42 + 0.5 * Math.cos((Math.PI * x) / half) + 0.08 * Math.cos((2 * Math.PI * x) / half);
      const value = (angle === 0 ? 1 : Math.sin(angle) / angle) * window;
      row[tap + half] = value;
      sum += value;
    }
    // Gain unitaire à chaque phase, sinon un son continu tremblerait.
    for (let i = 0; i < row.length; i++) row[i] = (row[i] ?? 0) / sum;
  }
  return { table, half };
}

/**
 * Change la cadence d'un flux dont le premier échantillon précède la sortie de `margin` échantillons.
 * L'échantillon de sortie n° k est lu à `margin + k × from / to` : calculé depuis k, il ne dérive pas.
 */
export async function* resample(
  blocks: AsyncIterable<Float32Array>,
  { from, to, channels, frames }: { from: number; to: number; channels: number; frames: number },
): AsyncGenerator<Float32Array> {
  const margin = resampleMargin(from, to);
  const { table, half } = buildFilter(from, to);
  const width = half * 2 + 1;
  let input = new Float32Array(0);
  /** Rang, dans le flux, du premier échantillon conservé. */
  let first = 0;
  let produced = 0;
  for await (const block of blocks) {
    const joined = new Float32Array(input.length + block.length);
    joined.set(input);
    joined.set(block, input.length);
    const available = first + joined.length / channels;

    const output = new Float32Array((Math.ceil(((available - first) * to) / from) + 1) * channels);
    let written = 0;
    for (; produced < frames; produced++) {
      const position = margin + (produced * from) / to;
      const base = Math.floor(position);
      if (base + half >= available) break;
      const row = Math.floor((position - base) * PHASES) * width;
      const start = (base - half - first) * channels;
      for (let channel = 0; channel < channels; channel++) {
        let sum = 0;
        for (let tap = 0; tap < width; tap++)
          sum += (joined[start + tap * channels + channel] ?? 0) * (table[row + tap] ?? 0);
        output[written++] = sum;
      }
    }
    if (written > 0) yield output.subarray(0, written);
    if (produced >= frames) return;
    const keep = Math.max(first, Math.floor(margin + (produced * from) / to) - half);
    input = joined.slice((keep - first) * channels);
    first = keep;
  }
}
