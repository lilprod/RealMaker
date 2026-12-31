/** Exécuté dans Chromium par generate.mjs. */
import {
  ALL_FORMATS,
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
} from "mediabunny";
import { SYNTHETIC_IMAGE, SYNTHETIC_SOUND, SYNTHETIC_VIDEOS } from "../src/media.ts";
import { beepSample, drawFrame, frameTimeUs, isSignalOn, readFlash, readFrameNumber } from "../src/pattern.ts";
import { wavBlob } from "../src/wav.ts";

type Video = (typeof SYNTHETIC_VIDEOS)[number];
const SAMPLE_RATE = 48_000;
/** Écart admis entre le bip relu et sa position théorique. */
const SYNC_TOLERANCE_US = 2_000;

function check(condition: boolean, problem: string): asserts condition {
  if (!condition) throw new Error(`Contrôle échoué : ${problem}`);
}

function context(width: number, height: number) {
  const ctx = new OffscreenCanvas(width, height).getContext("2d", { alpha: false });
  check(ctx !== null, "canvas 2D indisponible");
  return ctx;
}

const beeps = (durationUs: number, channels: number) =>
  Float32Array.from({ length: Math.round((durationUs * SAMPLE_RATE) / 1e6) * channels }, (_, i) =>
    beepSample((Math.floor(i / channels) * 1e6) / SAMPLE_RATE),
  );

async function encodeVideo(video: Video): Promise<Blob> {
  const { width, height, rotation, fps, frames, codec } = video;
  const turned = rotation === 90;
  const ctx = context(turned ? height : width, turned ? width : height);
  // Le lecteur tournera l'image de 90° dans le sens horaire : elle est enregistrée tournée dans l'autre sens.
  if (turned) ctx.setTransform(0, -1, 1, 0, 0, width);

  const target = new BufferTarget();
  const mp4 = video.fileName.endsWith(".mp4");
  const output = new Output({ format: mp4 ? new Mp4OutputFormat() : new WebMOutputFormat(), target });
  const videoSource = new CanvasSource(ctx.canvas, {
    codec,
    bitrate: 1_000_000,
    keyFrameInterval: 1,
    hardwareAcceleration: "prefer-software",
  });
  output.addVideoTrack(videoSource, { rotation });
  const audioSource = video.hasAudio ? new AudioSampleSource({ codec: "opus", bitrate: 96_000 }) : null;
  if (audioSource) output.addAudioTrack(audioSource);
  await output.start();

  const sound = beeps(frameTimeUs(frames, fps), 2);
  let sent = 0;
  for (let index = 0; index < frames; index++) {
    const startUs = frameTimeUs(index, fps);
    const endUs = frameTimeUs(index + 1, fps);
    drawFrame(ctx, { width, height }, index, startUs);
    await videoSource.add(startUs / 1e6, (endUs - startUs) / 1e6);
    if (!audioSource) continue;
    const until = Math.round((endUs * SAMPLE_RATE) / 1e6);
    const sample = new AudioSample({
      data: sound.slice(sent * 2, until * 2),
      format: "f32",
      numberOfChannels: 2,
      sampleRate: SAMPLE_RATE,
      timestamp: sent / SAMPLE_RATE,
    });
    await audioSource.add(sample);
    sample.close();
    sent = until;
  }
  await output.finalize();
  check(target.buffer !== null, "fichier vide");
  return new Blob([target.buffer], { type: mp4 ? "video/mp4" : "video/webm" });
}

/** Relit tout le fichier : numéro et heure de chaque image, éclair, et position de chaque bip. */
async function verifyVideo(video: Video, file: Blob): Promise<string> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  check(track !== null, "aucune piste vidéo");
  let index = 0;
  for await (const { canvas, timestamp } of new CanvasSink(track).canvases()) {
    const { width, height } = canvas;
    check(width === video.width && height === video.height, `dimensions ${width}×${height}`);
    const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    check(ctx !== null, "image illisible");
    const pixels = ctx.getImageData(0, 0, width, height);
    const startUs = frameTimeUs(index, video.fps);
    check(readFrameNumber(pixels) === index, `image ${index} lue ${readFrameNumber(pixels)}`);
    check(readFlash(pixels) === isSignalOn(startUs), `éclair de l'image ${index}`);
    // Le WebM arrondit les heures à la milliseconde.
    check(Math.abs(timestamp * 1e6 - startUs) <= 1000, `heure de l'image ${index} : ${timestamp}`);
    index++;
  }
  check(index === video.frames, `${index} images au lieu de ${video.frames}`);
  if (!video.hasAudio) return `${index} images, sans son`;

  const audioTrack = await input.getPrimaryAudioTrack();
  check(audioTrack !== null, "aucune piste audio");
  const onsetsUs: number[] = [];
  let lastLoudUs = Number.NEGATIVE_INFINITY;
  for await (const sample of new AudioSampleSink(audioTrack).samples()) {
    const data = new Float32Array(sample.numberOfFrames);
    sample.copyTo(data, { planeIndex: 0, format: "f32-planar" });
    data.forEach((value, i) => {
      if (Math.abs(value) < 0.1) return;
      const timeUs = sample.timestamp * 1e6 + (i * 1e6) / sample.sampleRate;
      if (timeUs - lastLoudUs > 500_000) onsetsUs.push(timeUs);
      lastLoudUs = timeUs;
    });
    sample.close();
  }
  const errors = onsetsUs.map((us, second) => Math.abs(us - second * 1e6));
  const expected = Math.ceil(frameTimeUs(video.frames, video.fps) / 1e6);
  check(onsetsUs.length === expected, `${onsetsUs.length} bips au lieu de ${expected}`);
  const worstUs = Math.round(Math.max(...errors));
  check(worstUs <= SYNC_TOLERANCE_US, `bip décalé de ${worstUs} µs`);
  return `${index} images, ${onsetsUs.length} bips, écart maximal ${worstUs} µs`;
}

/** Second avis, indépendant de la bibliothèque qui a écrit le fichier : le lecteur vidéo du navigateur. */
async function verifyPlayback(video: Video, file: Blob): Promise<void> {
  const element = document.createElement("video");
  const once = (event: string) =>
    new Promise<void>((resolve, reject) => {
      element.addEventListener(event, () => resolve(), { once: true });
      element.addEventListener("error", () => reject(new Error("Lecture impossible")), { once: true });
    });
  const url = URL.createObjectURL(file);
  try {
    const loaded = once("loadeddata");
    element.src = url;
    await loaded;
    const { videoWidth: width, videoHeight: height } = element;
    check(width === video.width && height === video.height, `dimensions en lecture ${width}×${height}`);
    const index = 40;
    const sought = once("seeked");
    element.currentTime = (frameTimeUs(index, video.fps) + frameTimeUs(index + 1, video.fps)) / 2e6;
    await sought;
    const ctx = context(width, height);
    ctx.drawImage(element, 0, 0);
    const shown = readFrameNumber(ctx.getImageData(0, 0, width, height));
    check(shown === index, `image ${index} affichée ${shown}`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function generate(name: string): Promise<{ file: Blob; report: string }> {
  const video = SYNTHETIC_VIDEOS.find((v) => v.fileName === name);
  if (video) {
    const file = await encodeVideo(video);
    const report = await verifyVideo(video, file);
    await verifyPlayback(video, file);
    return { file, report };
  }
  if (name === SYNTHETIC_SOUND.fileName) {
    const { durationUs, sampleRate } = SYNTHETIC_SOUND;
    return { file: wavBlob({ data: beeps(durationUs, 2), sampleRate, channels: 2 }), report: "PCM 16 bits, stéréo" };
  }
  const { width, height } = SYNTHETIC_IMAGE;
  const ctx = context(width, height);
  drawFrame(ctx, { width, height }, 0, 0);
  return { file: await ctx.canvas.convertToBlob({ type: "image/png" }), report: `${width}×${height}` };
}

Object.assign(globalThis, {
  mediaNames: [...SYNTHETIC_VIDEOS.map((v) => v.fileName), SYNTHETIC_SOUND.fileName, SYNTHETIC_IMAGE.fileName],
  async generateMedia(name: string) {
    const { file, report } = await generate(name);
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return { base64: url.slice(url.indexOf(",") + 1), report };
  },
});
