/** Les deux mesures faites avec le vrai moteur : écart image/son, puis long export. */
import {
  type AudioRenderer,
  type ExportSettings,
  type MediaAsset,
  type MediaInfo,
  type Project,
  SCHEMA_VERSION,
} from "@realmaker/contracts";
import { createExporter, createMediaReader, createProvisionalAudioRenderer } from "@realmaker/engine";
import { createFile, directory } from "../platform/opfs.ts";

const S = 1_000_000;
const FOLDER = "realmaker-mesure";
const RATE = 48_000;
/** Instants des éclairs et des bips. */
const MARKS_S = [1, 2, 3];
const SYNC_DURATION_S = 4;

const files = new Map<string, Blob>();
const openMedia = async (key: string) => {
  const file = files.get(key);
  if (!file) throw new Error("Média absent");
  return file;
};
const media = createMediaReader({ openMedia });

const asset = (id: string, info: MediaInfo, file: Blob): MediaAsset => {
  files.set(id, file);
  return { id, name: id, storageKey: id, sizeBytes: file.size, ...info };
};

function timeline(media: MediaAsset[], clips: { mediaId: string; startUs: number; durationUs: number }[]): Project {
  const date = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: "mesure",
    name: "mesure",
    createdAt: date,
    updatedAt: date,
    // Remplacé par chaque mesure.
    canvas: { width: 640, height: 360, fps: { num: 30, den: 1 }, background: "#000000" },
    media,
    tracks: [
      {
        kind: "visual",
        id: "piste",
        name: "piste",
        hidden: false,
        locked: false,
        clips: clips.map((clip, i) => ({
          type: "media",
          id: `clip-${i}`,
          ...clip,
          sourceInUs: 0,
          speed: 1,
          transform: { x: 0.5, y: 0.5, scale: 1, rotationDeg: 0, opacity: 1, fit: "contain" },
          effects: [],
          audio: { volume: 1, muted: false, fadeInUs: 0, fadeOutUs: 0, denoise: false },
        })),
      },
    ],
  };
}

/** Exporte dans un fichier temporaire du navigateur, au fil de l'eau, comme le fait l'application. */
async function exportToFile(
  name: string,
  project: Project,
  settings: ExportSettings,
  audio: AudioRenderer,
  onProgress?: (progress: number) => void,
): Promise<File> {
  const writer = await createFile([FOLDER, name]);
  const stream = new WritableStream<{ position: number; data: Uint8Array }>({
    write: ({ position, data }) => writer.write(position, data as Uint8Array<ArrayBuffer>),
    close: () => writer.close(),
    abort: () => writer.abort(),
  });
  await createExporter({ openMedia, audio }).export(project, settings, stream, onProgress ? { onProgress } : {});
  return (await (await directory([FOLDER])).getFileHandle(name)).getFile();
}

export async function cleanUp(): Promise<void> {
  const root = await navigator.storage.getDirectory();
  await root.removeEntry(FOLDER, { recursive: true }).catch(() => {});
}

async function chooseSettings(project: Project, audio: AudioRenderer): Promise<ExportSettings> {
  const found = await createExporter({ openMedia, audio }).supported(project);
  const mp4 = found.filter((settings) => settings.container === "mp4" && settings.videoCodec === "h264");
  const settings = mp4.find((s) => s.audioCodec === "aac") ?? mp4[0] ?? found[0];
  if (!settings) throw new Error("aucun réglage d'export n'est possible sur cet appareil");
  return settings;
}

/** Un bip de 100 ms à chaque repère. */
const beeps: AudioRenderer = {
  async *render(_project, range, { sampleRate, channels }) {
    const frames = Math.round(((range.endUs - range.startUs) * sampleRate) / 1e6);
    const data = new Float32Array(frames * channels);
    for (const mark of MARKS_S) {
      const first = mark * sampleRate - Math.round((range.startUs * sampleRate) / 1e6);
      for (let i = 0; i < sampleRate / 10; i++) {
        const value = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / sampleRate);
        for (let c = 0; c < channels; c++)
          if (first + i >= 0 && first + i < frames) data[(first + i) * channels + c] = value;
      }
    }
    yield { startUs: range.startUs, sampleRate, channels, data };
  },
};

/** Heure du début de chaque bip, en secondes : premier échantillon fort après 300 ms de calme. */
function onsets(samples: Float32Array, sampleRate: number): number[] {
  const found: number[] = [];
  let lastLoud = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i] ?? 0) < 0.1) continue;
    if (i - lastLoud > 0.3 * sampleRate) found.push(i / sampleRate);
    lastLoud = i;
  }
  return found;
}

async function solid(color: string): Promise<Blob> {
  const canvas = new OffscreenCanvas(640, 360);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas indisponible");
  context.fillStyle = color;
  context.fillRect(0, 0, 640, 360);
  return canvas.convertToBlob({ type: "image/png" });
}

async function isWhite(exported: MediaAsset, atUs: number): Promise<boolean> {
  const bitmap = await media.thumbnail(exported, atUs, 90);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas indisponible");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return (context.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[0] ?? 0) > 127;
}

export type Sync = {
  format: string;
  /** Son moins image, en millisecondes, à chaque repère ; positif : le son est en retard. */
  system: (number | null)[] | string;
  engine: (number | null)[] | string;
};

const describe = ({ container, videoCodec, audioCodec, size }: ExportSettings) =>
  `${container} ${videoCodec} + ${audioCodec}, ${size.width} × ${size.height}`;

export async function measureSync(): Promise<Sync> {
  const info: MediaInfo = { kind: "image", durationUs: null, width: 640, height: 360, hasAudio: false };
  const white = asset("blanc", info, await solid("#ffffff"));
  const black = asset("noir", info, await solid("#000000"));
  const project = timeline(
    [white, black],
    [
      ...MARKS_S.map((mark) => ({ mediaId: white.id, startUs: mark * S, durationUs: S / 10 })),
      { mediaId: black.id, startUs: SYNC_DURATION_S * S - S / 10, durationUs: S / 10 },
    ],
  );
  project.canvas = { width: 640, height: 360, fps: { num: 30, den: 1 }, background: "#000000" };
  const settings = await chooseSettings(project, beeps);
  const file = await exportToFile(`synchro.${settings.container}`, project, settings, beeps);
  const exported = asset("synchro", await media.probe(file), file);

  // Heure réelle de chaque éclair : la première image blanche autour du repère, à l'image près.
  const flashes: (number | null)[] = [];
  for (const mark of MARKS_S) {
    let found: number | null = null;
    for (let frame = mark * 30 - 3; frame <= mark * 30 + 3 && found === null; frame++)
      if (await isWhite(exported, Math.round((frame * S) / 30))) found = frame / 30;
    flashes.push(found);
  }
  const gaps = (beepsS: number[]) =>
    flashes.map((flash) => {
      const beep = flash === null ? undefined : beepsS.find((value) => Math.abs(value - flash) < 0.5);
      return beep === undefined || flash === null ? null : Math.round((beep - flash) * 10_000) / 10;
    });
  const safely = async (read: () => Promise<number[]>) => {
    try {
      return gaps(await read());
    } catch (error) {
      return error instanceof Error ? `${error.name} : ${error.message}` : String(error);
    }
  };
  return {
    format: describe(settings),
    // Lecture par le système (celui des lecteurs vidéo de l'appareil).
    system: await safely(async () => {
      const context = new OfflineAudioContext(1, 1, RATE);
      const sound = await context.decodeAudioData(await file.arrayBuffer());
      return onsets(sound.getChannelData(0), sound.sampleRate);
    }),
    // Relecture par le moteur de RealMaker.
    engine: await safely(async () => {
      const samples = new Float32Array(SYNC_DURATION_S * RATE);
      const range = { startUs: 0, endUs: SYNC_DURATION_S * S };
      for await (const chunk of media.readAudio(exported, range, { sampleRate: RATE, channels: 1 }))
        samples.set(chunk.data.subarray(0, samples.length), Math.round((chunk.startUs * RATE) / 1e6));
      return onsets(samples, RATE);
    }),
  };
}

export type Source = {
  info: MediaInfo;
  /** « ok » ou la raison de l'échec. */
  imageDecode: string;
  soundDecode: string;
};

export async function readSource(file: File): Promise<Source> {
  const info = await media.probe(file);
  const source = asset("source", info, file);
  const attempt = async (run: () => Promise<unknown>) => {
    try {
      await run();
      return "ok";
    } catch (error) {
      return error instanceof Error ? `${error.name} : ${error.message}` : String(error);
    }
  };
  return {
    info,
    imageDecode: await attempt(async () => (await media.thumbnail(source, 0, 90)).close()),
    soundDecode: info.hasAudio
      ? await attempt(async () => {
          for await (const _ of media.readAudio(source, { startUs: 0, endUs: S }, { sampleRate: RATE, channels: 2 }));
        })
      : "pas de son",
  };
}

export type LongExport = { format: string; seconds: number; megabytes: number; durationS: number };

/** La vidéo choisie, répétée jusqu'à la durée voulue, exportée en 1080p. */
export async function measureExport(
  file: File,
  info: MediaInfo,
  durationS: number,
  audio: AudioRenderer,
  onProgress: (progress: number) => void,
): Promise<LongExport> {
  if (info.kind !== "video" || !info.durationUs) throw new Error("le fichier choisi n'est pas une vidéo");
  const source = asset("source", info, file);
  const totalUs = durationS * S;
  const clips = [];
  for (let startUs = 0; startUs < totalUs; startUs += info.durationUs)
    clips.push({ mediaId: source.id, startUs, durationUs: Math.min(info.durationUs, totalUs - startUs) });
  const project = timeline([source], clips);
  const portrait = (info.height ?? 0) > (info.width ?? 0);
  project.canvas = {
    width: portrait ? 1080 : 1920,
    height: portrait ? 1920 : 1080,
    fps: { num: 30, den: 1 },
    background: "#000000",
  };
  const settings = await chooseSettings(project, audio);
  const started = performance.now();
  const output = await exportToFile(`export.${settings.container}`, project, settings, audio, onProgress);
  const seconds = (performance.now() - started) / 1000;
  const produced = await media.probe(output);
  return {
    format: describe(settings),
    seconds: Math.round(seconds),
    megabytes: Math.round(output.size / 1e5) / 10,
    durationS: Math.round((produced.durationUs ?? 0) / 1e5) / 10,
  };
}

export const sourceAudio = createProvisionalAudioRenderer(media);
