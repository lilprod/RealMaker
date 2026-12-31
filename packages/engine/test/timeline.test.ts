import { expect, test } from "vitest";
import { clipIndexAt, frameCount, frameIndexAt, frameTimeUs } from "../src/timeline.ts";
import { mediaClip, projectOf } from "./helpers.ts";

const RATES = [
  { num: 24, den: 1 },
  { num: 25, den: 1 },
  { num: 30_000, den: 1001 },
  { num: 30, den: 1 },
  { num: 60_000, den: 1001 },
  { num: 60, den: 1 },
];

test("numéro et heure d'image se correspondent pendant une heure, sans dérive", () => {
  for (const fps of RATES) {
    const wrong: number[] = [];
    for (let index = 0; index < (3600 * fps.num) / fps.den; index++) {
      const timeUs = frameTimeUs(index, fps);
      if (frameIndexAt(timeUs, fps) !== index) wrong.push(index);
      if (index > 0 && frameIndexAt(timeUs - 1, fps) !== index - 1) wrong.push(index);
    }
    expect(wrong, `${fps.num}/${fps.den}`).toEqual([]);
  }
});

test("le nombre d'images couvre tout le projet, même s'il finit au milieu d'une image", () => {
  const count = (durationUs: number) => frameCount(projectOf([mediaClip({ id: "a", startUs: 0, durationUs })]));
  expect(count(1_000_000)).toBe(30);
  expect(count(1_000_001)).toBe(31);
  expect(count(1)).toBe(1);
  expect(frameCount(projectOf([]))).toBe(0);
});

test("clip présent à un instant : début inclus, fin exclue, trous reconnus", () => {
  const clips = [
    { startUs: 10, durationUs: 10 },
    { startUs: 20, durationUs: 5 },
    { startUs: 40, durationUs: 5 },
  ];
  expect([0, 10, 19, 20, 24, 25, 40, 44, 45].map((t) => clipIndexAt(clips, t))).toEqual([0, 0, 0, 1, 1, 2, 2, 2, 3]);
});
