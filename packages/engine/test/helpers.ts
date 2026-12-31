import type { AudioPlayer, ExportSettings, MediaAsset, MediaClip, PcmChunk, Project } from "@realmaker/contracts";
import { ProjectSchema } from "@realmaker/contracts";
import { emptyProject, mediaClip, readFlash, readFrameNumber, syntheticAssets, visualTrack } from "@realmaker/fixtures";
import { ALL_FORMATS, AudioSampleSink, BlobSource, CanvasSink, Input } from "mediabunny";
import type { ClientApi, HostApi } from "../src/worker/host.ts";
import { serve } from "../src/worker/host.ts";
import { connect, type Endpoint } from "../src/worker/rpc.ts";
import type { SpawnHost } from "../src/worker/spawn.ts";

/** Les fichiers de fixtures/media, servis par Vite. */
export async function openMedia(storageKey: string): Promise<Blob> {
  const response = await fetch(`/${storageKey.replace("fixture:", "")}`);
  if (!response.ok) throw new Error(`Média de test absent : lancer « pnpm fixtures:media »`);
  return response.blob();
}

export const asset = (id: string): MediaAsset => {
  const found = syntheticAssets().find((a) => a.id === id);
  if (!found) throw new Error(`Média inconnu : ${id}`);
  return found;
};

/** Projet 640×360 à 30 i/s, fait de clips posés sur une piste. */
export function projectOf(clips: MediaClip[], canvas: Partial<Project["canvas"]> = {}): Project {
  return ProjectSchema.parse({
    ...emptyProject(),
    canvas: { width: 640, height: 360, fps: { num: 30, den: 1 }, background: "#000000", ...canvas },
    media: syntheticAssets(),
    tracks: [visualTrack("video", clips)],
  });
}
export { mediaClip };

export const WEBM: ExportSettings = {
  container: "webm",
  videoCodec: "vp9",
  audioCodec: "opus",
  size: { width: 640, height: 360 },
  videoBitrate: 2_000_000,
  audioBitrate: 128_000,
  burnCaptions: false,
};
export const MP4: ExportSettings = { ...WEBM, container: "mp4", videoCodec: "h264" };

/** Même code que le worker, sur le fil du test : les objets ouverts peuvent y être comptés. */
export const spawnInPage: SpawnHost = (local) => {
  const { port1, port2 } = new MessageChannel();
  port1.start();
  port2.start();
  const stop = serve(port2 as Endpoint);
  const connection = connect<HostApi, ClientApi>(port1 as Endpoint, local);
  return {
    call: connection.call,
    terminate() {
      connection.close();
      stop();
      port1.close();
    },
  };
};

/** Fichier de sortie en mémoire, qui note comment il a été fermé. */
export function memoryOutput(options: { onWrite?: (writes: number) => void | Promise<void> } = {}) {
  let bytes = new Uint8Array(0);
  const state = { ended: "non" as "non" | "fermé" | "interrompu", writes: 0, largest: 0 };
  const stream = new WritableStream<{ position: number; data: Uint8Array }>({
    async write({ position, data }) {
      state.writes++;
      state.largest = Math.max(state.largest, data.length);
      await options.onWrite?.(state.writes);
      if (position + data.length > bytes.length) {
        const larger = new Uint8Array(position + data.length);
        larger.set(bytes);
        bytes = larger;
      }
      bytes.set(data, position);
    },
    close() {
      state.ended = "fermé";
    },
    abort() {
      state.ended = "interrompu";
    },
  });
  return { stream, state, file: () => new Blob([bytes]) };
}

export function pixelsOf(source: CanvasImageSource, width: number, height: number): ImageData {
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas 2D indisponible");
  context.drawImage(source, 0, 0, width, height);
  return context.getImageData(0, 0, width, height);
}

export type ReadFrame = { number: number; flash: boolean; timeUs: number; durationUs: number };

/** Relit un fichier exporté : numéro, éclair et heure de chaque image, et heure de début de chaque bip. */
export async function readBack(file: Blob) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  const audio = await input.getPrimaryAudioTrack();
  if (!video || !audio) throw new Error("Piste absente");
  const frames: ReadFrame[] = [];
  for await (const { canvas, timestamp, duration } of new CanvasSink(video, { poolSize: 2 }).canvases()) {
    const pixels = pixelsOf(canvas, canvas.width, canvas.height);
    frames.push({
      number: readFrameNumber(pixels),
      flash: readFlash(pixels),
      timeUs: Math.round(timestamp * 1e6),
      durationUs: Math.round(duration * 1e6),
    });
  }
  const chunks = (async function* () {
    for await (const sample of new AudioSampleSink(audio).samples()) {
      const data = new Float32Array(sample.numberOfFrames);
      sample.copyTo(data, { planeIndex: 0, format: "f32-planar" });
      yield { startUs: sample.timestamp * 1e6, sampleRate: sample.sampleRate, channels: 1, data };
      sample.close();
    }
  })();
  const beepsUs = await beepOnsets(chunks);
  const size = { width: await video.getDisplayWidth(), height: await video.getDisplayHeight() };
  const result = {
    size,
    frames,
    beepsUs,
    videoEndUs: Math.round((await video.computeDuration()) * 1e6),
    audioEndUs: Math.round((await audio.computeDuration()) * 1e6),
    codecs: [await video.getCodec(), await audio.getCodec()],
  };
  input.dispose();
  return result;
}

/** Heure du début de chaque bip : premier échantillon fort après 300 ms de calme. */
export async function beepOnsets(chunks: AsyncIterable<PcmChunk>): Promise<number[]> {
  const onsets: number[] = [];
  let lastLoudUs = Number.NEGATIVE_INFINITY;
  for await (const { startUs, sampleRate, channels, data } of chunks) {
    for (let i = 0; i < data.length; i += channels) {
      if (Math.abs(data[i] ?? 0) < 0.1) continue;
      const timeUs = startUs + ((i / channels) * 1e6) / sampleRate;
      if (timeUs - lastLoudUs > 300_000) onsets.push(Math.round(timeUs));
      lastLoudUs = timeUs;
    }
  }
  return onsets;
}

/**
 * Compte les objets WebCodecs vivants. À installer avant l'opération et à retirer après.
 * Toute image vient d'un décodeur, d'un constructeur ou d'un clone : les trois sont suivis.
 */
export function trackCodecs() {
  const open = { frames: 0, sounds: 0, codecs: 0 };
  const peak = { frames: 0, sounds: 0, codecs: 0 };
  const undo: (() => void)[] = [];
  const add = (kind: keyof typeof open) => {
    open[kind]++;
    peak[kind] = Math.max(peak[kind], open[kind]);
  };

  const live = new WeakSet<object>();
  for (const [name, kind] of [
    ["VideoFrame", "frames"],
    ["AudioData", "sounds"],
  ] as const) {
    const Original = globalThis[name] as unknown as new (...args: unknown[]) => { close(): void; clone(): object };
    const born = <T extends object>(item: T) => {
      if (!live.has(item)) {
        live.add(item);
        add(kind);
      }
      return item;
    };
    const { close, clone } = Original.prototype;
    Original.prototype.close = function (this: { close(): void }) {
      if (live.delete(this)) open[kind]--;
      close.call(this);
    };
    Original.prototype.clone = function (this: { clone(): object }) {
      return born(clone.call(this));
    };
    const Tracked = new Proxy(Original, { construct: (target, args) => born(new target(...args)) });
    Object.assign(globalThis, { [name]: Tracked });

    const decoderName = name === "VideoFrame" ? "VideoDecoder" : "AudioDecoder";
    const Decoder = globalThis[decoderName] as unknown as new (init: { output(item: object): void }) => object;
    Object.assign(globalThis, {
      [decoderName]: new Proxy(Decoder, {
        construct: (target, [init]) =>
          new target({ ...init, error: init.error, output: (item: object) => init.output(born(item)) }),
      }),
    });
    undo.push(() => {
      Object.assign(Original.prototype, { close, clone });
      Object.assign(globalThis, { [name]: Original, [decoderName]: Decoder });
    });
  }

  const codecs = new Set<{ state: string }>();
  const openCodecs = () => {
    for (const codec of codecs) if (codec.state === "closed") codecs.delete(codec);
    return codecs.size;
  };
  for (const name of ["VideoDecoder", "AudioDecoder", "VideoEncoder", "AudioEncoder"] as const) {
    const Current = globalThis[name] as unknown as new (...args: unknown[]) => { state: string };
    Object.assign(globalThis, {
      [name]: new Proxy(Current, {
        construct(target, args) {
          const codec = new target(...args);
          codecs.add(codec);
          peak.codecs = Math.max(peak.codecs, openCodecs());
          return codec;
        },
      }),
    });
    undo.unshift(() => Object.assign(globalThis, { [name]: Current }));
  }

  return {
    peak,
    now: () => ({ frames: open.frames, sounds: open.sounds, codecs: openCodecs() }),
    stop() {
      for (const restore of undo) restore();
    },
  };
}

/** Horloge réglable à la main, sans son. */
export function silentPlayer() {
  const state = { nowUs: 0, playing: false, plays: [] as number[] };
  const player: AudioPlayer & typeof state = Object.assign(state, {
    setProject() {},
    async play(fromUs: number) {
      state.nowUs = fromUs;
      state.playing = true;
      state.plays.push(fromUs);
    },
    pause() {
      state.playing = false;
    },
    currentTimeUs: () => state.nowUs,
    dispose() {},
  });
  return player;
}
