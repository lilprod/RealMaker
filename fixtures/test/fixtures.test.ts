import { AppError, ProjectSchema } from "@realmaker/contracts";
import { afterEach, expect, test, vi } from "vitest";
import {
  beepSample,
  createFakeAudioPlayer,
  createFakeEditorStore,
  createFakePlatform,
  createFakePreviewPlayer,
  createFakeServices,
  drawFrame,
  emptyProject,
  frameTimeUs,
  isSignalOn,
  longProject,
  readFlash,
  readFrameNumber,
  sampleProject,
  wavBlob,
} from "../src/index.ts";

afterEach(() => {
  vi.useRealTimers();
});

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return null;
};
const abortedTask = () => ({ signal: AbortSignal.abort() });

test("les projets d'exemple respectent le contrat, et chaque appel rend un objet neuf", () => {
  for (const make of [emptyProject, sampleProject, longProject]) {
    expect(ProjectSchema.parse(make())).toEqual(make());
    expect(make()).not.toBe(make());
  }
  expect(longProject(200).tracks.flatMap((t) => t.clips.map((c) => c.id))).toHaveLength(200);
  const kinds = sampleProject().tracks.flatMap((t) => t.clips.map((c) => ("type" in c ? c.type : "cue")));
  expect(new Set(kinds)).toEqual(new Set(["media", "text", "audio", "cue"]));
});

test("mire : le numéro et l'éclair se relisent, à toute taille", () => {
  for (const [width, height] of [
    [640, 360],
    [360, 640],
    [97, 53],
  ] as const) {
    const data = new Uint8ClampedArray(width * height * 4);
    const ctx = {
      fillStyle: "",
      fillRect(x: number, y: number, w: number, h: number) {
        const rgb = [1, 3, 5].map((i) => Number.parseInt(this.fillStyle.slice(i, i + 2), 16));
        for (let row = y; row < y + h; row++)
          for (let column = x; column < x + w; column++) data.set(rgb, (row * width + column) * 4);
      },
    };
    for (const index of [0, 1, 29, 30, 1234, 65_535]) {
      const timeUs = frameTimeUs(index, { num: 30000, den: 1001 });
      drawFrame(ctx, { width, height }, index, timeUs);
      expect(readFrameNumber({ data, width, height })).toBe(index);
      expect(readFlash({ data, width, height })).toBe(isSignalOn(timeUs));
    }
  }
});

test("signal : 100 ms à chaque seconde, son et éclair ensemble", () => {
  expect([0, 99_999, 100_000, 999_999, 1_000_000].map(isSignalOn)).toEqual([true, true, false, false, true]);
  expect(beepSample(2_000_250)).toBeCloseTo(0.5);
  expect(beepSample(500_000)).toBe(0);
});

test("wavBlob écrit un en-tête WAV exact", async () => {
  const wav = wavBlob({ data: new Float32Array([0, 1, -2, 0.5]), sampleRate: 48_000, channels: 2 });
  const view = new DataView(await wav.arrayBuffer());
  expect(await wav.slice(0, 4).text()).toBe("RIFF");
  expect([view.byteLength, view.getUint32(4, true), view.getUint32(24, true), view.getUint32(40, true)]).toEqual([
    52, 44, 48_000, 8,
  ]);
  expect([44, 46, 48, 50].map((at) => view.getInt16(at, true))).toEqual([0, 32767, -32767, 16384]);
});

test("tâches longues : progression croissante jusqu'à 1, annulation par ABORTED", async () => {
  const { media, speech, transcriber, exporter } = createFakeServices();
  const project = sampleProject();
  const [asset] = project.media;
  const [settings] = await exporter.supported(project);
  if (!asset || !settings) throw new Error("données attendues");
  for (const run of [
    (task: object) => media.createProxy(asset, task),
    (task: object) => speech.synthesize("Bonjour", "voix-fr", task),
    (task: object) => transcriber.transcribe(project, { language: "auto" }, task),
    (task: object) => transcriber.installModel(task),
    (task: object) => exporter.export(project, settings, new WritableStream(), task),
  ]) {
    const progress: number[] = [];
    await run({ onProgress: (p: number) => progress.push(p) });
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBe(1);
    expect(await codeOf(run(abortedTask()))).toBe("ABORTED");
  }
});

test("le son factice couvre exactement la plage demandée", async () => {
  const { audio } = createFakeServices();
  const range = { startUs: 950_000, endUs: 1_283_333 };
  let frames = 0;
  let loud = false;
  for await (const chunk of audio.render(sampleProject(), range, { sampleRate: 44_100, channels: 2 })) {
    expect(chunk.startUs).toBe(range.startUs + Math.round((frames * 1e6) / 44_100));
    frames += chunk.data.length / 2;
    loud ||= chunk.data.some((v) => Math.abs(v) > 0.4);
  }
  expect(frames).toBe(Math.round((333_333 * 44_100) / 1e6));
  expect(loud).toBe(true);
});

test("la transcription factice est valide dans un projet", async () => {
  const { transcriber } = createFakeServices();
  const { cues } = await transcriber.transcribe(sampleProject(), { language: "fr" }, {});
  const project = sampleProject();
  project.tracks = project.tracks.map((t) => (t.kind === "captions" ? { ...t, clips: cues } : t));
  expect(ProjectSchema.safeParse(project).success).toBe(true);
});

test("lecture : l'heure avance, s'arrête en pause et à la fin", async () => {
  vi.useFakeTimers();
  const player = createFakePreviewPlayer();
  const audio = createFakeAudioPlayer();
  player.setProject(sampleProject());
  audio.setProject(sampleProject());
  let shown = -1;
  player.onTime((timeUs) => {
    shown = timeUs;
  });
  await player.seek(1_000_000);
  expect(shown).toBe(1_000_000);
  await player.play();
  await audio.play(1_000_000);
  vi.advanceTimersByTime(990);
  player.pause();
  audio.pause();
  expect([shown, audio.currentTimeUs()]).toEqual([1_990_000, 1_990_000]);
  vi.advanceTimersByTime(500);
  expect(shown).toBe(1_990_000);
  await player.play();
  vi.advanceTimersByTime(60_000);
  expect(shown).toBe(9_000_000);
  expect(vi.getTimerCount()).toBe(0);
});

test("plateforme factice : médias et projets en mémoire", async () => {
  const file = new Blob(["x"]);
  const platform = createFakePlatform({ projects: [emptyProject()], picked: [{ name: "a.mp4", file, kind: "video" }] });
  expect(await platform.pickMedia(["audio"])).toEqual([]);
  const [picked] = await platform.pickMedia(["video"]);
  expect(await platform.openMedia(picked?.storageKey ?? "")).toBe(file);
  expect(await codeOf(platform.openMedia("absent"))).toBe("MEDIA_NOT_FOUND");

  await platform.projects.save(sampleProject());
  expect(await platform.projects.load("projet-exemple")).toEqual(sampleProject());
  await platform.projects.remove("projet-vide");
  expect((await platform.projects.list()).map((p) => p.name)).toEqual(["Exemple"]);
});

test("magasin factice : note les commandes sans les appliquer", () => {
  const store = createFakeEditorStore(emptyProject());
  const listener = vi.fn();
  const stop = store.subscribe(listener);
  store.dispatch({ type: "project.rename", name: "a" }, { mergeKey: "k" });
  expect(store.dispatched).toEqual([{ command: { type: "project.rename", name: "a" }, mergeKey: "k" }]);
  expect(store.getProject().name).toBe("Sans titre");
  store.setProject(sampleProject());
  store.undo();
  expect([store.getProject().name, store.canUndo(), store.canRedo()]).toEqual(["Sans titre", false, true]);
  stop();
  store.redo();
  expect(listener).toHaveBeenCalledTimes(2);
});
