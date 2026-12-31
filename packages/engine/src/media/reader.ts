import {
  AppError,
  type MediaAsset,
  type MediaInfo,
  type MediaReader,
  type PcmChunk,
  type PlatformAdapter,
  type TimeRange,
} from "@realmaker/contracts";
import { type AudioSample, AudioSampleSink, type InputAudioTrack, VideoSampleSink } from "mediabunny";
import { checkAborted, toAppError } from "../errors.ts";
import { FRAME_TOLERANCE_US } from "../timeline.ts";
import { decodeImage } from "./image.ts";
import { contiguous, framesIn, mixChannels, resample, resampleMargin } from "./pcm.ts";
import { audioTrackOf, MediaPool, openInput, videoTrackOf } from "./pool.ts";

/** Une bande son plus longue que l'image d'au moins cette durée est voulue : ne pas la couper. */
const LONGER_SOUND_US = 500_000;

type AudioFormat = { sampleRate: number; channels: number };

export function createMediaReader({ openMedia }: Pick<PlatformAdapter, "openMedia">): MediaReader {
  const pool = new MediaPool(openMedia);
  return {
    probe: (file) => probe(file).catch((error) => Promise.reject(toAppError(error))),

    async *readAudio(asset, range, format, signal) {
      checkAborted(signal);
      const lease = await pool.acquire(asset).catch((error) => Promise.reject(toAppError(error)));
      try {
        const track = await audioTrackOf(lease.value);
        let done = 0;
        for await (const data of readTrack(track, range, format, signal)) {
          checkAborted(signal);
          const startUs = range.startUs + Math.round((done * 1e6) / format.sampleRate);
          done += data.length / format.channels;
          yield { startUs, ...format, data } satisfies PcmChunk;
        }
      } catch (error) {
        throw toAppError(error);
      } finally {
        lease.release();
      }
    },

    thumbnail: (asset, atUs, height) =>
      thumbnail(pool, asset, atUs, height).catch((error) => Promise.reject(toAppError(error))),

    async createProxy() {
      throw new AppError("INTERNAL", "Copies allégées : prévues en phase 3");
    },
  };
}

async function probe(file: Blob): Promise<MediaInfo> {
  const input = openInput(file);
  try {
    if (file.type.startsWith("image/") || !(await input.canRead())) {
      const bitmap = await decodeImage(file, Number.POSITIVE_INFINITY);
      const { width, height } = bitmap;
      bitmap.close();
      return { kind: "image", durationUs: null, width, height, hasAudio: false };
    }
    const audio = await input.getPrimaryAudioTrack();
    // Le contrat ne sait pas dire « son illisible » : il est déclaré absent plutôt que de faire échouer l'export.
    const hasAudio = audio !== null && (await audio.canDecode());
    const soundEndUs = hasAudio ? Math.round((await audio.computeDuration()) * 1e6) : 0;

    if (!(await input.getPrimaryVideoTrack())) {
      if (!hasAudio || soundEndUs <= 0) throw new AppError("MEDIA_UNSUPPORTED", "Aucune piste lisible");
      return { kind: "audio", durationUs: soundEndUs, width: null, height: null, hasAudio };
    }
    const video = await videoTrackOf(input);
    const [width, height, end] = await Promise.all([
      video.getDisplayWidth(),
      video.getDisplayHeight(),
      video.computeDuration(),
    ]);
    // Le son dépasse souvent l'image de quelques millisecondes : la dernière image resterait figée à chaque raccord.
    const imageEndUs = Math.round(end * 1e6);
    const durationUs = soundEndUs - imageEndUs >= LONGER_SOUND_US ? soundEndUs : imageEndUs;
    if (durationUs <= 0) throw new AppError("MEDIA_UNSUPPORTED", "Vidéo vide");
    return { kind: "video", durationUs, width, height, hasAudio };
  } finally {
    input.dispose();
  }
}

/** Blocs contigus couvrant exactement la plage, silence compris. */
async function* readTrack(
  track: InputAudioTrack,
  range: TimeRange,
  format: AudioFormat,
  signal?: AbortSignal,
): AsyncGenerator<Float32Array> {
  const { sampleRate, channels } = format;
  const from = await track.getSampleRate();
  const frames = framesIn(range.endUs - range.startUs, sampleRate);
  if (frames <= 0) return;
  if (from === sampleRate) {
    const chunks = decode(track, range.startUs / 1e6, range.endUs / 1e6, channels, signal);
    yield* contiguous(chunks, { startUs: range.startUs, frames, sampleRate, channels });
    return;
  }
  const margin = resampleMargin(from, sampleRate);
  const startUs = range.startUs - (margin * 1e6) / from;
  const needed = Math.ceil((frames * from) / sampleRate) + margin * 2 + 1;
  const chunks = decode(track, Math.max(0, startUs / 1e6), startUs / 1e6 + needed / from, channels, signal);
  const source = contiguous(chunks, { startUs, frames: needed, sampleRate: from, channels });
  yield* resample(source, { from, to: sampleRate, channels, frames });
}

async function* decode(
  track: InputAudioTrack,
  startSeconds: number,
  endSeconds: number,
  channels: number,
  signal?: AbortSignal,
): AsyncGenerator<PcmChunk> {
  for await (const sample of new AudioSampleSink(track).samples(startSeconds, endSeconds)) {
    try {
      checkAborted(signal);
      const data = mixChannels(interleaved(sample), sample.numberOfChannels, channels);
      yield { startUs: sample.timestamp * 1e6, sampleRate: sample.sampleRate, channels, data };
    } finally {
      sample.close();
    }
  }
}

function interleaved(sample: AudioSample): Float32Array {
  const data = new Float32Array(sample.numberOfFrames * sample.numberOfChannels);
  sample.copyTo(data, { planeIndex: 0, format: "f32" });
  return data;
}

async function thumbnail(pool: MediaPool, asset: MediaAsset, atUs: number, height: number): Promise<ImageBitmap> {
  const canvasFor = (source: { width: number; height: number }) => {
    const canvas = new OffscreenCanvas(Math.max(1, Math.round((height * source.width) / source.height)), height);
    const context = canvas.getContext("2d");
    if (!context) throw new AppError("INTERNAL", "Canvas 2D indisponible");
    return { canvas, context };
  };
  if (asset.kind === "image") {
    const bitmap = await decodeImage(await pool.openFile(asset));
    try {
      const { canvas, context } = canvasFor(bitmap);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.transferToImageBitmap();
    } finally {
      bitmap.close();
    }
  }
  const { value: input, release } = await pool.acquire(asset);
  try {
    const track = await videoTrackOf(input);
    const sink = new VideoSampleSink(track);
    const seconds = (atUs + FRAME_TOLERANCE_US) / 1e6;
    // Avant la première image, ou un fichier qui ne commence pas à zéro : prendre la première.
    const sample = (await sink.getSample(seconds)) ?? (await sink.getSample(await track.getFirstTimestamp()));
    if (!sample) throw new AppError("MEDIA_UNSUPPORTED", "Aucune image");
    try {
      const { canvas, context } = canvasFor({ width: sample.displayWidth, height: sample.displayHeight });
      sample.draw(context, 0, 0, canvas.width, canvas.height);
      return canvas.transferToImageBitmap();
    } finally {
      sample.close();
    }
  } finally {
    release();
  }
}
