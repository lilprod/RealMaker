/**
 * Contenu des médias synthétiques, lisible par une machine :
 * - bas de l'image : numéro d'image en binaire, 16 cases, bit de poids fort à gauche, blanc = 1 ;
 * - à chaque seconde pleine, pendant 100 ms : bip de 1 kHz et carré blanc en haut à droite.
 */
import type { Canvas } from "@realmaker/contracts";

export const SIGNAL_PERIOD_US = 1_000_000;
export const SIGNAL_DURATION_US = 100_000;
const BITS = 16;

/** Début de l'image n° `index`, calculé depuis son numéro (ARCHITECTURE §4). */
export const frameTimeUs = (index: number, fps: Canvas["fps"]) => Math.round((index * 1e6 * fps.den) / fps.num);

export const isSignalOn = (timeUs: number) => timeUs >= 0 && timeUs % SIGNAL_PERIOD_US < SIGNAL_DURATION_US;

/** Amplitude du bip, de -0.5 à 0.5 ; chaque bip commence à la phase 0. */
export const beepSample = (timeUs: number) =>
  isSignalOn(timeUs) ? 0.5 * Math.sin((2 * Math.PI * 1000 * (timeUs % SIGNAL_PERIOD_US)) / 1e6) : 0;

type Pixels = { data: ArrayLike<number>; width: number; height: number };
const isWhite = ({ data, width, height }: Pixels, x: number, y: number) =>
  (data[(Math.floor(y * height) * width + Math.floor(x * width)) * 4] ?? 0) > 127;

/** Relit le numéro d'image dans des pixels RGBA, à n'importe quelle taille, si le cadre entier est visible. */
export function readFrameNumber(pixels: Pixels): number {
  let value = 0;
  for (let bit = 0; bit < BITS; bit++) value = value * 2 + (isWhite(pixels, (bit + 0.5) / BITS, 0.95) ? 1 : 0);
  return value;
}

export const readFlash = (pixels: Pixels) => isWhite(pixels, 0.9, 0.08);

const BARS = ["#c0c0c0", "#c0c000", "#00c0c0", "#00c000", "#c000c0", "#c00000", "#0000c0"];
/** Segments allumés par chiffre : haut, haut-droite, bas-droite, bas, bas-gauche, haut-gauche, milieu. */
const DIGITS = [
  "1111110",
  "0110000",
  "1101101",
  "1111001",
  "0110011",
  "1011011",
  "1011111",
  "1110000",
  "1111111",
  "1111011",
];
const SEGMENTS = [
  [0, 0, 1, 0.12],
  [0.8, 0, 0.2, 0.5],
  [0.8, 0.5, 0.2, 0.5],
  [0, 0.88, 1, 0.12],
  [0, 0.5, 0.2, 0.5],
  [0, 0, 0.2, 0.5],
  [0, 0.44, 1, 0.12],
] as const;

/** Uniquement des rectangles : aucune police, donc même image sur toutes les machines. */
export function drawFrame(
  ctx: Pick<CanvasRenderingContext2D, "fillStyle" | "fillRect">,
  size: { width: number; height: number },
  index: number,
  timeUs: number,
): void {
  const rect = (color: string, x: number, y: number, w: number, h: number) => {
    const left = Math.round(x * size.width);
    const top = Math.round(y * size.height);
    ctx.fillStyle = color;
    ctx.fillRect(left, top, Math.round((x + w) * size.width) - left, Math.round((y + h) * size.height) - top);
  };
  for (const [i, color] of BARS.entries()) rect(color, i / BARS.length, 0, 1 / BARS.length, 0.9);
  rect(isSignalOn(timeUs) ? "#ffffff" : "#000000", 0.8, 0, 0.2, 0.16);
  rect("#000000", 0.2, 0.3, 0.6, 0.4);
  [...String(index).padStart(4, "0")].forEach((digit, i) => {
    SEGMENTS.forEach(([x, y, w, h], s) => {
      if (DIGITS[Number(digit)]?.[s] === "1")
        rect("#ffffff", 0.24 + i * 0.135 + x * 0.1, 0.36 + y * 0.28, w * 0.1, h * 0.28);
    });
  });
  for (let bit = 0; bit < BITS; bit++)
    rect((index >> (BITS - 1 - bit)) & 1 ? "#ffffff" : "#000000", bit / BITS, 0.9, 1 / BITS, 0.1);
}
