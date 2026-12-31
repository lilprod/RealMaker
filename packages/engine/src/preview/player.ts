import {
  AppError,
  type AudioPlayer,
  type CaptionRenderer,
  type PlatformAdapter,
  type PreviewPlayer,
  type Project,
} from "@realmaker/contracts";
import { aborted } from "../errors.ts";
import { frameCount, frameIndexAt, frameTimeUs, projectDurationUs } from "../timeline.ts";
import { type SpawnHost, spawnWorker } from "../worker/spawn.ts";

export type PreviewOptions = Pick<PlatformAdapter, "openMedia"> & {
  audio: AudioPlayer;
  /** Accepté dès maintenant, utilisé en phase 2. */
  captions?: CaptionRenderer;
  spawn?: SpawnHost;
};

type Seek = { resolve(): void; reject(error: unknown): void };

/**
 * L'image est composée dans le worker, puis affichée ici. Une seule image en préparation à la fois : pendant la
 * lecture, celles qui tombent entre deux sont sautées ; pendant un balayage, l'image en cours s'affiche quand même,
 * sinon rien ne bougerait avant l'arrêt du doigt.
 */
export function createPreviewPlayer({ openMedia, audio, spawn = spawnWorker }: PreviewOptions): PreviewPlayer {
  const host = spawn({ openMedia, nextAudio: async () => null, write: async () => {}, progress() {} });
  const listeners = new Set<(timeUs: number) => void>();
  const errorListeners = new Set<(error: unknown) => void>();
  let project: Project | null = null;
  let display: ImageBitmapRenderingContext | null = null;
  let positionUs = 0;
  let playing = false;
  let ticker = 0;
  let disposed = false;

  /** Une image est en préparation dans le worker. */
  let rendering = false;
  /** Il faut recomposer après l'image en cours : position, projet ou canvas ont changé. */
  let dirty = false;
  let seek: Seek | null = null;
  let shownFrame = -1;

  const notify = () => {
    for (const listener of listeners) listener(positionUs);
  };

  /** Début de l'image affichée à `positionUs`. À la fin du projet, la dernière image reste visible. */
  const currentFrame = (current: Project) =>
    Math.max(0, Math.min(frameIndexAt(positionUs, current.canvas.fps), frameCount(current) - 1));

  const refresh = async () => {
    dirty = true;
    if (rendering || !project) return;
    rendering = true;
    try {
      while (dirty && project && !disposed) {
        dirty = false;
        const waiting = seek;
        const frame = currentFrame(project);
        const { image } = await host.call("render", frameTimeUs(frame, project.canvas.fps));
        if (disposed) {
          image.close();
          return;
        }
        shownFrame = frame;
        show(image);
        if (waiting && waiting === seek) {
          seek = null;
          waiting.resolve();
        }
      }
    } catch (error) {
      if (playing) pause();
      if (seek) seek.reject(error);
      else if (!disposed) for (const listener of errorListeners) listener(error);
      seek = null;
    } finally {
      rendering = false;
    }
    if (dirty && !disposed) void refresh();
  };

  const show = (image: ImageBitmap) => {
    if (!display) return image.close();
    const { canvas } = display;
    if (canvas.width !== image.width) canvas.width = image.width;
    if (canvas.height !== image.height) canvas.height = image.height;
    display.transferFromImageBitmap(image);
  };

  const tick = () => {
    if (!playing || !project) return;
    const endUs = projectDurationUs(project);
    positionUs = Math.min(audio.currentTimeUs(), endUs);
    notify();
    if (!rendering && currentFrame(project) !== shownFrame) void refresh();
    if (positionUs >= endUs) {
      pause();
      return;
    }
    ticker = requestAnimationFrame(tick);
  };

  const pause = () => {
    if (!playing) return;
    playing = false;
    cancelAnimationFrame(ticker);
    positionUs = Math.min(audio.currentTimeUs(), project ? projectDurationUs(project) : 0);
    audio.pause();
    notify();
    void refresh();
  };

  return {
    attach(canvas) {
      display = canvas.getContext("bitmaprenderer", { alpha: false });
      if (!display) throw new AppError("INTERNAL", "Ce canvas a déjà un autre usage");
      void refresh();
    },

    setProject(next) {
      project = next;
      audio.setProject(next);
      positionUs = Math.min(positionUs, projectDurationUs(next));
      host.call("setProject", next).catch(() => {}); // Une panne du worker sera signalée par le prochain rendu.
      void refresh();
    },

    async play() {
      if (playing || !project) return;
      const durationUs = projectDurationUs(project);
      if (durationUs === 0) return;
      if (positionUs >= durationUs) positionUs = 0;
      playing = true;
      try {
        // Appelé sans attente préalable : iOS n'autorise le son que pendant le geste de l'utilisateur.
        await audio.play(positionUs);
      } catch (error) {
        playing = false;
        throw error;
      }
      if (playing) tick();
    },

    pause,

    async seek(timeUs) {
      if (!project) throw new AppError("INTERNAL", "Aucun projet à afficher");
      positionUs = Math.max(0, Math.min(Math.round(timeUs), projectDurationUs(project)));
      notify();
      seek?.reject(aborted());
      const shown = new Promise<void>((resolve, reject) => {
        seek = { resolve, reject };
      });
      void refresh();
      if (playing) await Promise.all([shown, audio.play(positionUs)]);
      else await shown;
    },

    onTime(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    onError(listener) {
      errorListeners.add(listener);
      return () => {
        errorListeners.delete(listener);
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      playing = false;
      cancelAnimationFrame(ticker);
      audio.pause();
      seek?.reject(aborted());
      seek = null;
      listeners.clear();
      errorListeners.clear();
      host.terminate();
    },
  };
}
