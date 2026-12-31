import type {
  AppError,
  AudioRenderer,
  CaptionRenderer,
  Exporter,
  ExportSettings,
  PlatformAdapter,
  Project,
} from "@realmaker/contracts";
import { aborted, toAppError } from "../errors.ts";
import { projectDurationUs } from "../timeline.ts";
import type { ClientApi } from "../worker/host.ts";
import { type SpawnHost, spawnWorker } from "../worker/spawn.ts";
import { AUDIO_FORMAT } from "./output.ts";

export type ExporterOptions = Pick<PlatformAdapter, "openMedia"> & {
  audio: AudioRenderer;
  /** Accepté dès maintenant, utilisé en phase 2. */
  captions?: CaptionRenderer;
  spawn?: SpawnHost;
};

/** Petit côté de l'image de secours, pour un appareil qui n'encode pas la taille du projet. */
const FALLBACK_SIDE = 720;
/** Délai laissé au worker pour fermer ses encodeurs avant d'être arrêté. */
const ABORT_GRACE_MS = 3_000;

const noClient: ClientApi = {
  openMedia: () => Promise.reject(aborted()),
  nextAudio: async () => null,
  write: async () => {},
  progress() {},
};

export function createExporter({ openMedia, audio, spawn = spawnWorker }: ExporterOptions): Exporter {
  /** Les capacités de l'appareil ne changent pas : chaque réglage n'est sondé qu'une fois. */
  const probed = new Map<string, boolean>();

  return {
    async supported(project) {
      const fps = project.canvas.fps.num / project.canvas.fps.den;
      const host = spawn(noClient);
      const works = async (settings: ExportSettings) => {
        const key = JSON.stringify([settings, fps]);
        const known = probed.get(key) ?? (await host.call("probe", { settings, fps }));
        probed.set(key, known);
        return known;
      };
      try {
        const found: ExportSettings[] = [];
        for (const size of sizes(project)) {
          for (const settings of candidates(size, fps)) {
            // Un MP4 au son Opus n'est lu ni par QuickTime ni par beaucoup de téléphones : seulement sans AAC.
            if (settings.container === "mp4" && found.some((other) => other.container === "mp4")) continue;
            if (await works(settings)) found.push(settings);
          }
          if (found.length > 0) break;
        }
        return found;
      } catch (error) {
        throw toAppError(error);
      } finally {
        host.terminate();
      }
    },

    async export(project, settings, output, { signal, onProgress }) {
      const writer = output.getWriter();
      const sound = new AbortController();
      const range = { startUs: 0, endUs: projectDurationUs(project) };
      const chunks = audio.render(project, range, AUDIO_FORMAT, sound.signal)[Symbol.asyncIterator]();
      let writeError: AppError | null = null;
      let reported = 0;
      const progress = (value: number) => {
        if (value <= reported || signal?.aborted) return;
        reported = value;
        onProgress?.(value);
      };

      const host = spawn({
        openMedia,
        async nextAudio() {
          const { value, done } = await chunks.next();
          return done ? null : value;
        },
        write: (chunk) =>
          writer.write(chunk).catch((error) => {
            // Conservée ici : en traversant le worker et mediabunny, sa nature pourrait se perdre.
            writeError = toAppError(error);
            throw writeError;
          }),
        progress,
      });
      let onAbort = () => {};
      try {
        if (signal?.aborted) throw aborted();
        const running = host.call("export", { project, settings });
        const interrupted = new Promise<never>((_, reject) => {
          onAbort = () => {
            host.call("abort", null).catch(() => {});
            setTimeout(() => reject(aborted()), ABORT_GRACE_MS);
          };
        });
        signal?.addEventListener("abort", onAbort, { once: true });
        await Promise.race([running, interrupted]);
        if (signal?.aborted) throw aborted();
        await writer.close();
        progress(1);
      } catch (error) {
        const reason = signal?.aborted ? aborted() : (writeError ?? toAppError(error));
        await writer.abort(reason).catch(() => {});
        throw reason;
      } finally {
        signal?.removeEventListener("abort", onAbort);
        host.terminate();
        sound.abort();
        chunks.return?.().catch(() => {});
      }
    },
  };
}

function sizes({ canvas }: Project): ExportSettings["size"][] {
  const full = { width: canvas.width, height: canvas.height };
  const scale = FALLBACK_SIDE / Math.min(canvas.width, canvas.height);
  if (scale >= 1) return [full];
  const even = (value: number) => Math.round((value * scale) / 2) * 2;
  return [full, { width: even(canvas.width), height: even(canvas.height) }];
}

/** Du meilleur au plus compatible. Sous-titres incrustés en phase 2 ; HEVC, AV1, 4K et le choix de la qualité viendront en phase 3. */
function candidates(size: ExportSettings["size"], fps: number): ExportSettings[] {
  const bitrate = (bitsPerPixel: number) =>
    Math.max(1_000_000, Math.round((size.width * size.height * fps * bitsPerPixel) / 1000) * 1000);
  const common = { size, burnCaptions: false } as const;
  const h264 = { container: "mp4", videoCodec: "h264", videoBitrate: bitrate(0.13), ...common } as const;
  return [
    { ...h264, audioCodec: "aac", audioBitrate: 192_000 },
    { ...h264, audioCodec: "opus", audioBitrate: 160_000 },
    {
      container: "webm",
      videoCodec: "vp9",
      audioCodec: "opus",
      videoBitrate: bitrate(0.09),
      audioBitrate: 160_000,
      ...common,
    },
  ];
}
