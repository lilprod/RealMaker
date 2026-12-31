/**
 * Mesures longues, hors de `pnpm test`. Lancées par run.mjs, ou à la main dans n'importe quel navigateur en contexte
 * sécurisé (https ou localhost). Les fichiers exportés vont sur le disque (OPFS), pour ne pas fausser la mémoire.
 */
import type { ExportSettings, Project } from "@realmaker/contracts";
import {
  createExporter,
  createMediaReader,
  createPreviewPlayer,
  createProvisionalAudioPlayer,
  createProvisionalAudioRenderer,
} from "../../src/index.ts";
import { frameCount, frameTimeUs } from "../../src/timeline.ts";
import { mediaClip, openMedia as openFixture, projectOf, readBack } from "../helpers.ts";

const S = 1_000_000;
const LOOP_FRAMES = 180; // mire.webm : 6 s à 30 i/s.

const log = (text: string) => {
  const area = document.querySelector("#log");
  if (area) area.textContent += `${text}\n`;
};
const folder = () => navigator.storage.getDirectory();
const saved = async (name: string) => (await (await folder()).getFileHandle(name)).getFile();
const openMedia = (key: string) => (key.startsWith("opfs:") ? saved(key.slice(5)) : openFixture(key));

const media = createMediaReader({ openMedia });
const audio = createProvisionalAudioRenderer(media);
const exporter = createExporter({ openMedia, audio });

type Size = ExportSettings["size"];
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const round = (value: number, digits = 1) => Number(value.toFixed(digits));

/** Le média synthétique bout à bout : le numéro lu dans l'image n° i doit être i modulo 180. */
const looped = (minutes: number, size: Size): Project =>
  projectOf(
    Array.from({ length: minutes * 10 }, (_, i) => mediaClip({ id: `c${i}`, startUs: i * 6 * S, durationUs: 6 * S })),
    size,
  );

/** Un seul clip, pris dans un long fichier déjà exporté. */
async function fromFile(name: string, size: Size): Promise<Project> {
  const file = await saved(name);
  const info = await media.probe(file);
  const project = projectOf([], size);
  const id = "long";
  project.media = [{ ...info, id, name: "long", storageKey: `opfs:${name}`, sizeBytes: file.size }];
  const durationUs = info.durationUs ?? S;
  project.tracks = projectOf([mediaClip({ id: "a", startUs: 0 })]).tracks.map((track) =>
    track.kind === "visual"
      ? { ...track, clips: [mediaClip({ id: "a", startUs: 0, mediaId: id, durationUs })] }
      : track,
  );
  return project;
}

async function choose(project: Project, container: string | null): Promise<ExportSettings> {
  const found = await exporter.supported(project);
  const settings = found.find((s) => !container || s.container === container);
  if (!settings) throw new Error("Aucun réglage d'export disponible");
  return settings;
}

async function exportTo(name: string, project: Project, settings: ExportSettings) {
  const file = await (await (await folder()).getFileHandle(name, { create: true })).createWritable();
  const stream = new WritableStream<{ position: number; data: Uint8Array }>({
    // Le système de fichiers exige `type`, que le contrat ne prévoit pas.
    write: ({ position, data }) => file.write({ type: "write", position, data: data as Uint8Array<ArrayBuffer> }),
    close: () => file.close(),
    abort: (reason) => file.abort(reason),
  });
  const started = performance.now();
  await exporter.export(project, settings, stream, {
    onProgress: (value) => Object.assign(globalThis, { progress: value }),
  });
  const seconds = (performance.now() - started) / 1000;
  return { seconds: round(seconds), imagesPerSecond: round(frameCount(project) / seconds) };
}

/** Relit tout le fichier et compare chaque image et chaque bip à ce qui était demandé. */
async function verify(name: string, project: Project) {
  const file = await saved(name);
  const { frames, beepsUs, codecs, audioEndUs, videoEndUs } = await readBack(file);
  const total = frameCount(project);
  const wrong = frames.filter((frame, i) => frame.number !== i % LOOP_FRAMES).length;
  const timing = frames.map((frame, i) => Math.abs(frame.timeUs - frameTimeUs(i, project.canvas.fps)));
  const flashes = frames.filter((frame, i) => frame.flash && !frames[i - 1]?.flash).map((frame) => frame.timeUs);
  // À chaque seconde : bip entendu moins éclair vu. Positif : le son est en retard.
  const gaps = flashes.map((flash) => {
    const beep = beepsUs.find((b) => Math.abs(b - flash) < 500_000);
    return beep === undefined ? null : (beep - flash) / 1000;
  });
  const heard = gaps.filter((gap) => gap !== null);
  return {
    codecs,
    megabytes: round(file.size / 1e6),
    framesExpected: total,
    framesRead: frames.length,
    framesWrong: wrong,
    worstFrameTimeMs: round(timing.reduce((a, b) => Math.max(a, b), 0) / 1000, 3),
    flashes: flashes.length,
    beepsMissing: gaps.length - heard.length,
    soundMinusImageMs: {
      first: round(heard[0] ?? Number.NaN, 2),
      last: round(heard.at(-1) ?? Number.NaN, 2),
      worst: round(
        heard.reduce((a, b) => Math.max(a, Math.abs(b)), 0),
        2,
      ),
    },
    endsMs: { image: round(videoEndUs / 1000), sound: round(audioEndUs / 1000) },
  };
}

/** Lecture et déplacements dans une vraie source 1080p, d'abord fabriquée par un export. */
async function preview() {
  const size = { width: 1920, height: 1080 };
  const source = looped(1, size);
  const settings = await choose(source, null);
  const made = await exportTo("source-1080p", source, settings);
  const project = await fromFile("source-1080p", size);
  const player = createPreviewPlayer({ openMedia, audio: createProvisionalAudioPlayer(audio) });
  const canvas = document.querySelector<HTMLCanvasElement>("#preview");
  if (!canvas) throw new Error("Canvas absent");
  player.attach(canvas);
  player.setProject(project);
  await player.seek(0);

  const seeks: number[] = [];
  for (let i = 0; i < 30; i++) {
    const started = performance.now();
    await player.seek(((i * 7.3) % 59) * S);
    seeks.push(performance.now() - started);
  }
  let shown = 0;
  const context = canvas.getContext("bitmaprenderer");
  if (!context) throw new Error("Canvas inutilisable");
  const original = context.transferFromImageBitmap.bind(context);
  context.transferFromImageBitmap = (image) => {
    shown++;
    original(image);
  };
  await player.seek(0);
  shown = 0;
  const seconds = 10;
  await player.play();
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  player.pause();
  player.dispose();
  return {
    export1080p: made,
    seekMs: { median: round(median(seeks)), worst: round(Math.max(...seeks)) },
    playedImagesPerSecond: round(shown / seconds),
  };
}

async function measure(options: { minutes: number; size: Size; container: string | null }) {
  const project = looped(options.minutes, options.size);
  const settings = await choose(project, options.container);
  log(JSON.stringify(settings));
  const step = (name: string) => {
    Object.assign(globalThis, { step: name, progress: 0 });
    log(name);
  };
  step("montage");
  const montage = await exportTo("montage", project, settings);
  step("controle-montage");
  const montageFile = await verify("montage", project);
  step("source-longue");
  const long = await fromFile("montage", options.size);
  const single = await exportTo("long", long, settings);
  step("controle-source-longue");
  const singleFile = await verify("long", long);
  step("apercu");
  const previewed = await preview();
  step("fini");
  for (const name of ["montage", "long", "source-1080p"]) await (await folder()).removeEntry(name);
  const result = {
    navigateur: navigator.userAgent,
    reglages: settings,
    montage: { ...montage, ...montageFile },
    sourceLongue: { ...single, ...singleFile },
    apercu1080p: previewed,
  };
  log(JSON.stringify(result, null, 2));
  return result;
}

const query = new URLSearchParams(location.search);
const run = () =>
  measure({
    minutes: Number(query.get("minutes") ?? 10),
    size: { width: Number(query.get("largeur") ?? 640), height: Number(query.get("hauteur") ?? 360) },
    container: query.get("conteneur"),
  }).catch((error) => {
    log(`Échec : ${error}`);
    throw error;
  });
document.querySelector("#start")?.addEventListener("click", () => void run().catch(() => {}));
Object.assign(globalThis, { measure: run });
