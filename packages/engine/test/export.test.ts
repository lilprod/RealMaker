import { AppError, type ExportSettings, type Project } from "@realmaker/contracts";
import { afterEach, describe, expect, test } from "vitest";
import { Guard } from "../src/export/guard.ts";
import { runExport } from "../src/export/run.ts";
import {
  createExporter,
  createMediaReader,
  createPreviewPlayer,
  createProvisionalAudioRenderer,
} from "../src/index.ts";
import { frameTimeUs } from "../src/timeline.ts";
import {
  asset,
  MP4,
  mediaClip,
  memoryOutput,
  openMedia,
  pixelsOf,
  projectOf,
  readBack,
  silentPlayer,
  spawnInPage,
  trackCodecs,
  WEBM,
} from "./helpers.ts";

const S = 1_000_000;
const media = createMediaReader({ openMedia });
const audio = createProvisionalAudioRenderer(media);
const exporter = createExporter({ openMedia, audio });

let tracked: ReturnType<typeof trackCodecs> | undefined;
afterEach(() => {
  tracked?.stop();
  tracked = undefined;
});

/** Trois clips coupés dans deux sources de cadences différentes, puis une image fixe. */
const montage = () =>
  projectOf([
    mediaClip({ id: "a", startUs: 0, durationUs: S, sourceInUs: 2 * S }),
    mediaClip({ id: "b", startUs: S, durationUs: S, sourceInUs: 0, mediaId: "mire-h264" }),
    mediaClip({ id: "c", startUs: 2 * S, durationUs: S, sourceInUs: S }),
    mediaClip({ id: "d", startUs: 3 * S, durationUs: 500_000, mediaId: "image" }),
  ]);

describe("fichier exporté", () => {
  for (const [name, settings, codecs] of [
    ["WebM", WEBM, ["vp9", "opus"]],
    ["MP4", MP4, ["avc", "opus"]],
  ] as const) {
    test(`${name} : chaque image à sa place, bips et éclairs ensemble`, async () => {
      const { stream, state, file } = memoryOutput();
      const progress: number[] = [];
      await exporter.export(montage(), settings, stream, { onProgress: (value) => progress.push(value) });
      expect(state.ended).toBe("fermé");
      expect(progress.at(-1)).toBe(1);
      expect(progress).toEqual([...progress].sort((a, b) => a - b));

      const read = await readBack(file());
      expect(read.codecs).toEqual(codecs);
      expect(read.size).toEqual({ width: 640, height: 360 });
      const expected = Array.from({ length: 105 }, (_, index) => {
        if (index < 30) return 60 + index;
        if (index < 60) return Math.floor(((index - 30) * 25) / 30);
        return index < 90 ? index - 30 : 0;
      });
      expect(read.frames.map((frame) => frame.number)).toEqual(expected);
      const late = read.frames.map(({ timeUs }, i) => Math.abs(timeUs - frameTimeUs(i, { num: 30, den: 1 })));
      expect(Math.max(...late)).toBeLessThanOrEqual(500); // Arrondi du WebM à la milliseconde.
      expect(Math.abs(read.videoEndUs - 3_500_000)).toBeLessThanOrEqual(1000);

      // Un bip au début de chacun des trois clips, comme les éclairs.
      const flashes = read.frames.filter((f, i) => f.flash && !read.frames[i - 1]?.flash).map((f) => f.timeUs);
      expect(flashes).toEqual([0, S, 2 * S, 3 * S]);
      // Le son de mire.webm est en avance d'une demi-milliseconde : la coupe à 3 s laisse passer un début de bip.
      const beeps = read.beepsUs.filter((beep) => beep < 3 * S - 2000);
      expect(beeps).toHaveLength(3);
      beeps.forEach((beep, i) => {
        expect(Math.abs(beep - i * S)).toBeLessThan(3000);
      });
    });
  }

  test("29,97 i/s en vertical : recadrage, durée et heures exactes", async () => {
    const fps = { num: 30_000, den: 1001 };
    const { durationUs } = asset("mire-telephone");
    const clip = mediaClip({ id: "a", startUs: 0, mediaId: "mire-telephone", durationUs: durationUs ?? S });
    const { stream, file } = memoryOutput();
    const size = { width: 360, height: 640 };
    await exporter.export(projectOf([clip], { ...size, fps }), { ...MP4, size }, stream, {});
    const read = await readBack(file());
    expect(read.size).toEqual(size);
    expect(read.frames.map((frame) => frame.number)).toEqual(Array.from({ length: 120 }, (_, i) => i));
    read.frames.forEach(({ timeUs }, i) => {
      expect(Math.abs(timeUs - frameTimeUs(i, fps))).toBeLessThanOrEqual(1);
    });
  });
});

test("l'aperçu et l'export composent les mêmes pixels", async () => {
  const project = montage();
  project.canvas.background = "#204060";
  const [first] = project.tracks;
  if (first?.kind === "visual" && first.clips[1]?.type === "media") {
    // Un cadrage avec bandes et une mise à l'échelle, pas seulement des copies à l'identique.
    first.clips[1] = { ...first.clips[1], mediaId: "mire-telephone" };
    first.clips[1].transform.fit = "contain";
  }
  const checked = [0, 29, 30, 44, 59, 60, 77, 90, 104];
  const composed = new Map<number, ImageData>();
  await runExport(project, WEBM, {
    openMedia,
    nextAudio: async () => null,
    write: async () => {},
    onProgress() {},
    onComposed(canvas, index) {
      if (checked.includes(index)) composed.set(index, pixelsOf(canvas, 640, 360));
    },
  });

  // L'aperçu réel : son worker, son canvas, et des déplacements dans le désordre.
  const preview = createPreviewPlayer({ openMedia, audio: silentPlayer() });
  const canvas = document.createElement("canvas");
  preview.attach(canvas);
  preview.setProject(project);
  for (const index of [...checked].reverse()) {
    await preview.seek(frameTimeUs(index, project.canvas.fps));
    const shown = pixelsOf(canvas, 640, 360);
    const exported = composed.get(index);
    const different = shown.data.reduce((count, value, i) => count + (value === exported?.data[i] ? 0 : 1), 0);
    expect(different, `octets différents dans l'image ${index}`).toBe(0);
  }
  preview.dispose();
});

describe("arrêts et erreurs", () => {
  const inPage = createExporter({ openMedia, audio, spawn: spawnInPage });
  const long = () => projectOf([mediaClip({ id: "a", startUs: 0, durationUs: 6 * S })]);
  const nothingOpen = { frames: 0, sounds: 0, codecs: 0 };

  const failure = (promise: Promise<unknown>) =>
    promise.then(
      () => "réussi",
      (error) => (error instanceof AppError ? error.code : `pas une AppError : ${error}`),
    );
  const run = (project: Project, settings: ExportSettings, abortAt: number) => {
    const controller = new AbortController();
    const output = memoryOutput();
    const promise = failure(
      inPage.export(project, settings, output.stream, {
        signal: controller.signal,
        onProgress: (value) => value >= abortAt && controller.abort(),
      }),
    );
    return { promise, state: output.state };
  };

  test("annulé en cours : sortie interrompue, plus aucune image ni codec ouvert", async () => {
    tracked = trackCodecs();
    for (const settings of [WEBM, MP4]) {
      const { promise, state } = run(long(), settings, 0.3);
      expect(await promise).toBe("ABORTED");
      expect(state.ended).toBe("interrompu");
      await expect.poll(tracked.now, { timeout: 1000 }).toEqual(nothingOpen);
    }
    // Le compteur a bien vu passer des images : zéro n'est pas dû à un suivi aveugle.
    expect(tracked.peak.frames).toBeGreaterThan(2);
    expect(tracked.peak.codecs).toBeGreaterThanOrEqual(4);
    // Et leur nombre est resté borné : décodeur, encodeur et image composée.
    expect(tracked.peak.frames).toBeLessThan(20);
  });

  test("terminé normalement : tout est fermé aussi", async () => {
    tracked = trackCodecs();
    const { stream } = memoryOutput();
    await inPage.export(montage(), WEBM, stream, {});
    await expect.poll(tracked.now, { timeout: 1000 }).toEqual(nothingOpen);
  });

  test("vingt clips : sons et décodeurs sont fermés au fur et à mesure, pas à la fin", async () => {
    tracked = trackCodecs();
    const clips = Array.from({ length: 20 }, (_, i) =>
      mediaClip({ id: `c${i}`, startUs: i * 200_000, durationUs: 200_000, sourceInUs: (i % 5) * S }),
    );
    await inPage.export(projectOf(clips), WEBM, memoryOutput().stream, {});
    expect(tracked.peak.sounds).toBeLessThanOrEqual(4);
    // Deux encodeurs, plus les décodeurs du clip présent et de ceux préparés une seconde à l'avance.
    expect(tracked.peak.codecs).toBeLessThanOrEqual(12);
  });

  test("annulé dans le worker, et annulé avant de commencer", async () => {
    const controller = new AbortController();
    const output = memoryOutput();
    const started = performance.now();
    const promise = exporter.export(long(), WEBM, output.stream, {
      signal: controller.signal,
      onProgress: () => controller.abort(),
    });
    expect(await failure(promise)).toBe("ABORTED");
    expect(performance.now() - started).toBeLessThan(2500);
    expect(output.state.ended).toBe("interrompu");

    const second = memoryOutput();
    expect(await failure(exporter.export(long(), WEBM, second.stream, { signal: controller.signal }))).toBe("ABORTED");
    expect(second.state).toMatchObject({ ended: "interrompu", writes: 0 });
  });

  test("disque plein : STORAGE_FULL, sortie interrompue, rien d'ouvert", async () => {
    tracked = trackCodecs();
    const output = memoryOutput({
      onWrite: () => {
        throw new DOMException("plein", "QuotaExceededError");
      },
    });
    expect(await failure(inPage.export(long(), WEBM, output.stream, {}))).toBe("STORAGE_FULL");
    await expect.poll(tracked.now, { timeout: 1000 }).toEqual(nothingOpen);
  });

  test("fichier déplacé, projet vide, codec absent : le bon code d'erreur", async () => {
    const missing = createExporter({
      openMedia: () => Promise.reject(new AppError("MEDIA_NOT_FOUND", "absent")),
      audio,
    });
    expect(await failure(missing.export(long(), WEBM, memoryOutput().stream, {}))).toBe("MEDIA_NOT_FOUND");
    expect(await failure(exporter.export(projectOf([]), WEBM, memoryOutput().stream, {}))).toBe("INVALID_PROJECT");
    const hevc = { ...MP4, videoCodec: "hevc" } as const;
    expect(await failure(exporter.export(long(), hevc, memoryOutput().stream, {}))).toBe("CODEC_UNAVAILABLE");
  });

  test("encodeur qui ne répond plus : l'export échoue au lieu d'attendre sans fin", async () => {
    const guard = new Guard(undefined, 1);
    expect(await guard.wait(Promise.resolve(3))).toBe(3);
    expect(await failure(guard.wait(new Promise(() => {})))).toBe("INTERNAL");
    guard.dispose();
  });
});

describe("réglages proposés", () => {
  test("seulement ce qui encode vraiment ici", async () => {
    const found = await exporter.supported(montage());
    expect(found.length).toBeGreaterThan(0);
    for (const settings of found) {
      const { stream, state } = memoryOutput();
      await exporter.export(montage(), settings, stream, {});
      expect(state.ended).toBe("fermé");
    }
    // AAC d'abord là où il existe ; sinon Opus.
    const aac = await AudioEncoder.isConfigSupported({
      codec: "mp4a.40.2",
      sampleRate: 48_000,
      numberOfChannels: 2,
      bitrate: 192_000,
    });
    expect(found[0]?.audioCodec).toBe(aac.supported ? "aac" : "opus");
  });

  test("un encodeur qui se dit capable mais échoue est écarté", async () => {
    const Real = VideoEncoder;
    class Liar extends Real {
      override encode(...args: Parameters<VideoEncoder["encode"]>) {
        // Accepte la configuration H.264, puis tombe à la première image.
        if (this.liar) this.close();
        else super.encode(...args);
      }
      liar = false;
      override configure(config: VideoEncoderConfig) {
        this.liar = config.codec.startsWith("avc1");
        super.configure(config);
      }
    }
    Object.assign(globalThis, { VideoEncoder: Liar });
    try {
      const fresh = createExporter({ openMedia, audio, spawn: spawnInPage });
      const found = await fresh.supported(montage());
      expect(found.map((settings) => settings.videoCodec)).toEqual(["vp9"]);
    } finally {
      Object.assign(globalThis, { VideoEncoder: Real });
    }
  });
});
