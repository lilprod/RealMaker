import type { Project } from "@realmaker/contracts";
import { readFrameNumber } from "@realmaker/fixtures";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  createMediaReader,
  createPreviewPlayer,
  createProvisionalAudioPlayer,
  createProvisionalAudioRenderer,
} from "../src/index.ts";
import { frameTimeUs } from "../src/timeline.ts";
import { mediaClip, openMedia, pixelsOf, projectOf, silentPlayer } from "./helpers.ts";

const S = 1_000_000;
const FPS = { num: 30, den: 1 };
let dispose = () => {};
afterEach(() => dispose());

function open(
  project: Project,
  audio: Parameters<typeof createPreviewPlayer>[0]["audio"] = silentPlayer(),
  read = openMedia,
) {
  const preview = createPreviewPlayer({ openMedia: read, audio });
  const canvas = document.createElement("canvas");
  preview.attach(canvas);
  preview.setProject(project);
  dispose = () => {
    preview.dispose();
    audio.dispose();
  };
  return { preview, canvas, number: () => readFrameNumber(pixelsOf(canvas, canvas.width, canvas.height)) };
}
const mire = (durationUs = 6 * S) => projectOf([mediaClip({ id: "a", startUs: 0, durationUs })]);

describe("déplacement", () => {
  test("l'image exacte est affichée quand seek se termine", async () => {
    const { preview, number } = open(mire());
    for (const index of [100, 7, 8, 150, 149]) {
      await preview.seek(frameTimeUs(index, FPS));
      expect(number()).toBe(index);
      await preview.seek(frameTimeUs(index + 1, FPS) - 1); // Dernier instant de la même image.
      expect(number()).toBe(index);
    }
  });

  test("un déplacement plus récent annule le précédent", async () => {
    const { preview, number } = open(mire());
    const results = await Promise.allSettled([1, 2, 3, 4].map((second) => preview.seek(second * S)));
    expect(results.map((r) => (r.status === "rejected" ? r.reason.code : "affiché"))).toEqual([
      "ABORTED",
      "ABORTED",
      "ABORTED",
      "affiché",
    ]);
    expect(number()).toBe(120);
  });

  test("après la fin : dernière image, et heure bornée", async () => {
    const { preview, number } = open(mire(2 * S));
    const times: number[] = [];
    preview.onTime((timeUs) => times.push(timeUs));
    await preview.seek(9 * S);
    expect(number()).toBe(59);
    await preview.seek(-5);
    expect(number()).toBe(0);
    expect(times).toEqual([2 * S, 0]);
  });

  test("à l'arrêt, une modification du projet se voit sans déplacement", async () => {
    const { preview, canvas, number } = open(mire());
    await preview.seek(S);
    preview.setProject(projectOf([mediaClip({ id: "a", startUs: 0, durationUs: 2 * S, sourceInUs: 3 * S })]));
    await expect.poll(number).toBe(120);
    // Changement de format en cours de montage.
    preview.setProject(projectOf([], { width: 360, height: 640, background: "#ff8000" }));
    await expect.poll(() => canvas.width).toBe(360);
    expect([...pixelsOf(canvas, 360, 640).data.slice(0, 3)]).toEqual([255, 128, 0]);
  });

  test("un canvas remplacé reçoit l'image courante", async () => {
    const { preview } = open(mire());
    await preview.seek(S);
    const other = document.createElement("canvas");
    preview.attach(other);
    await expect.poll(() => readFrameNumber(pixelsOf(other, other.width, other.height))).toBe(30);
  });

  test("fichier absent : seek échoue avec le code de la plateforme", async () => {
    const preview = createPreviewPlayer({ openMedia: () => openMedia("absent.webm"), audio: silentPlayer() });
    dispose = () => preview.dispose();
    preview.setProject(mire());
    await expect(preview.seek(0)).rejects.toMatchObject({ name: "AppError" });
  });
});

describe("lecture", () => {
  test("l'image suit l'horloge du son et saute ce qui est en retard", async () => {
    const audio = silentPlayer();
    const { preview, number } = open(mire(), audio);
    await preview.play();
    expect(audio.plays).toEqual([0]);
    for (const index of [10, 11, 60, 100]) {
      audio.nowUs = frameTimeUs(index, FPS);
      await expect.poll(number).toBe(index);
    }
    preview.pause();
    expect(audio.playing).toBe(false);
    audio.nowUs = 5 * S;
    await preview.play();
    expect(audio.plays).toEqual([0, frameTimeUs(100, FPS)]);
  });

  test("fichier illisible en pleine lecture : pause, et l'erreur est annoncée", async () => {
    const audio = silentPlayer();
    const project = projectOf([
      mediaClip({ id: "a", startUs: 0, durationUs: S }),
      mediaClip({ id: "b", startUs: S, durationUs: S, mediaId: "mire-h264" }),
    ]);
    const missing = project.media.find((m) => m.id === "mire-h264")?.storageKey;
    const { preview, number } = open(project, audio, (key) => openMedia(key === missing ? "absent.mp4" : key));
    const errors: unknown[] = [];
    preview.onError((error) => errors.push(error));
    await preview.play();
    audio.nowUs = S / 2;
    await expect.poll(number).toBe(15);
    expect(errors).toEqual([]);
    audio.nowUs = 1.5 * S;
    await vi.waitFor(() => expect(errors.length).toBeGreaterThan(0));
    expect(errors[0]).toMatchObject({ name: "AppError" });
    expect(audio.playing).toBe(false);
  });

  test("s'arrête à la fin sur la dernière image, puis repart du début", async () => {
    const audio = silentPlayer();
    const { preview, number } = open(mire(2 * S), audio);
    await preview.play();
    audio.nowUs = 3 * S;
    await vi.waitFor(() => expect(audio.playing).toBe(false));
    await expect.poll(number).toBe(59);
    await preview.play();
    expect(audio.plays).toEqual([0, 0]);
  });

  test("avec le lecteur audio provisoire, l'image affichée est celle de l'heure annoncée", async () => {
    const renderer = createProvisionalAudioRenderer(createMediaReader({ openMedia }));
    // Une coupe vers un autre fichier au milieu de la lecture.
    const project = projectOf([
      mediaClip({ id: "a", startUs: 0, durationUs: S }),
      mediaClip({ id: "b", startUs: S, durationUs: S, sourceInUs: 3 * S }),
    ]);
    const { preview, number } = open(project, createProvisionalAudioPlayer(renderer));
    const seen: { behind: number }[] = [];
    preview.onTime((timeUs) => {
      const shown = number();
      const timeline = shown >= 90 ? shown - 60 : shown;
      if (timeUs > 0 && timeUs < 2 * S) seen.push({ behind: Math.floor((timeUs * 30) / 1e6) - timeline });
    });
    const started = performance.now();
    await preview.play();
    await vi.waitFor(() => expect(number()).toBe(119), { timeout: 5000 });
    // Temps réel : ni emballement, ni arrêt à la coupe.
    expect(performance.now() - started).toBeGreaterThan(1800);
    expect(performance.now() - started).toBeLessThan(3500);
    const behind = seen.map((s) => s.behind).sort((a, b) => a - b);
    expect(behind[Math.floor(behind.length * 0.9)]).toBeLessThanOrEqual(3);
  });
});
