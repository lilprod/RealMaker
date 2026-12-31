/**
 * Implémentations factices des services. Elles respectent les règles du contrat (annulation, progression,
 * erreurs) mais ne décodent, n'encodent et ne transcrivent rien : un test qui passe avec elles ne prouve
 * rien sur les vrais modules.
 */
import {
  AppError,
  type AudioPlayer,
  type AudioRenderer,
  type CaptionRenderer,
  type Command,
  type EditorStore,
  type Exporter,
  type ExportSettings,
  type LongTask,
  type MediaAsset,
  type MediaReader,
  type PcmChunk,
  type PickedFile,
  type PlatformAdapter,
  type PreviewPlayer,
  type Project,
  ProjectSchema,
  type Services,
  type SubtitleFormat,
  type TimeRange,
  type Transcriber,
  type VoiceRecorder,
} from "@realmaker/contracts";
import { beepSample } from "./pattern.ts";
import { cue } from "./projects.ts";
import { wavBlob } from "./wav.ts";

const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new AppError("ABORTED", "Opération annulée");
}

/** Avance en quatre étapes, annulable entre chacune. */
async function runTask({ signal, onProgress }: LongTask): Promise<void> {
  for (let step = 0; step <= 4; step++) {
    checkAborted(signal);
    onProgress?.(step / 4);
    await nextTick();
  }
  checkAborted(signal);
}

export const projectDurationUs = (project: Project) =>
  Math.max(0, ...project.tracks.flatMap((t) => t.clips.map((c) => c.startUs + c.durationUs)));

/** Bips du signal synthétique, par blocs de 100 ms au plus. */
async function* beeps(
  range: TimeRange,
  format: { sampleRate: number; channels: number },
  signal?: AbortSignal,
): AsyncGenerator<PcmChunk> {
  const { sampleRate, channels } = format;
  const total = Math.round(((range.endUs - range.startUs) * sampleRate) / 1e6);
  const timeUs = (frame: number) => range.startUs + Math.round((frame * 1e6) / sampleRate);
  for (let first = 0; first < total; first += sampleRate / 10) {
    await nextTick();
    checkAborted(signal);
    const start = Math.round(first);
    const frames = Math.min(Math.round(first + sampleRate / 10), total) - start;
    const data = Float32Array.from({ length: frames * channels }, (_, i) =>
      beepSample(timeUs(start + Math.floor(i / channels))),
    );
    yield { startUs: timeUs(start), sampleRate, channels, data };
  }
}

const beepWav = (durationUs: number) => {
  const data = Float32Array.from({ length: (durationUs * 48_000) / 1e6 }, (_, i) => beepSample((i * 1e6) / 48_000));
  return wavBlob({ data, sampleRate: 48_000, channels: 1 });
};

export function createFakeMediaReader(): MediaReader {
  return {
    async probe(file) {
      const [kind] = file.type.split("/");
      if (kind === "image") return { kind, durationUs: null, width: 640, height: 360, hasAudio: false };
      if (kind === "audio") return { kind, durationUs: 6_000_000, width: null, height: null, hasAudio: true };
      if (kind === "video") return { kind, durationUs: 6_000_000, width: 640, height: 360, hasAudio: true };
      throw new AppError("MEDIA_UNSUPPORTED", "Type de fichier inconnu");
    },
    readAudio: (_asset, range, format, signal) => beeps(range, format, signal),
    async thumbnail(asset, _atUs, height) {
      const width = Math.max(1, Math.round((height * (asset.width ?? 1)) / (asset.height ?? 1)));
      // Hors navigateur, un objet de mêmes dimensions suffit aux tests.
      if (typeof createImageBitmap === "undefined") return { width, height, close() {} };
      return createImageBitmap(new ImageData(width, height));
    },
    async createProxy(_asset, task) {
      await runTask(task);
      return new Blob(["copie factice"], { type: "video/webm" });
    },
  };
}

/** Horloge commune aux deux lecteurs ; suit les faux minuteurs de Vitest. */
function createClock() {
  let originUs = 0;
  let startedAt: number | null = null;
  let endUs = Number.POSITIVE_INFINITY;
  const now = () =>
    Math.min(endUs, startedAt === null ? originUs : originUs + Math.round((performance.now() - startedAt) * 1000));
  return {
    now,
    setEnd(us: number) {
      endUs = us;
    },
    start(us: number) {
      originUs = us;
      startedAt = performance.now();
    },
    stop() {
      originUs = now();
      startedAt = null;
    },
    ended: () => now() >= endUs,
  };
}

/** N'affiche rien ; seul l'écoulement du temps est simulé. */
export function createFakePreviewPlayer(): PreviewPlayer {
  const clock = createClock();
  const listeners = new Set<(timeUs: number) => void>();
  let timer: ReturnType<typeof setInterval> | undefined;
  const notify = () => {
    for (const listener of listeners) listener(clock.now());
  };
  const pause = () => {
    clearInterval(timer);
    timer = undefined;
    clock.stop();
  };
  return {
    attach() {},
    setProject(project) {
      clock.setEnd(projectDurationUs(project));
    },
    async play() {
      if (timer !== undefined) return;
      clock.start(clock.now());
      timer = setInterval(() => {
        notify();
        if (clock.ended()) pause();
      }, 33);
    },
    pause,
    async seek(timeUs) {
      if (timer === undefined) {
        clock.start(timeUs);
        clock.stop();
      } else clock.start(timeUs);
      notify();
    },
    onTime(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onError: () => () => {},
    dispose() {
      pause();
      listeners.clear();
    },
  };
}

export function createFakeAudioPlayer(): AudioPlayer {
  const clock = createClock();
  return {
    setProject(project) {
      clock.setEnd(projectDurationUs(project));
    },
    async play(fromUs) {
      clock.start(fromUs);
    },
    pause: clock.stop,
    currentTimeUs: clock.now,
    dispose: clock.stop,
  };
}

/** Écrit quelques octets sans signification, puis ferme la sortie. */
export function createFakeExporter(): Exporter {
  const common = { videoBitrate: 8_000_000, audioBitrate: 192_000, burnCaptions: true };
  return {
    async supported({ canvas: { width, height } }): Promise<ExportSettings[]> {
      return [
        { container: "mp4", videoCodec: "h264", audioCodec: "aac", size: { width, height }, ...common },
        { container: "webm", videoCodec: "vp9", audioCodec: "opus", size: { width, height }, ...common },
      ];
    },
    async export(_project, _settings, output, { signal, onProgress }) {
      const writer = output.getWriter();
      try {
        for (let step = 0; step < 4; step++) {
          await nextTick();
          checkAborted(signal);
          await writer.write({ position: step * 4, data: new Uint8Array(4).fill(step) });
          onProgress?.((step + 1) / 4);
        }
        await writer.close();
      } catch (error) {
        await writer.abort(error).catch(() => {});
        throw error;
      }
    },
  };
}

export const createFakeAudioRenderer = (): AudioRenderer => ({
  render: (_project, range, format, signal) => beeps(range, format, signal),
});

export function createFakeVoiceRecorder(): VoiceRecorder {
  const listeners = new Set<(level: number) => void>();
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    async start() {
      clearInterval(timer);
      timer = setInterval(() => {
        for (const listener of listeners) listener(0.5);
      }, 50);
    },
    async stop() {
      clearInterval(timer);
      return beepWav(1_000_000);
    },
    onLevel(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function createFakeTranscriber(options: { installed?: boolean } = {}): Transcriber {
  let installed = options.installed ?? true;
  return {
    async modelStatus() {
      return { installed, downloadBytes: installed ? 0 : 80_000_000 };
    },
    async installModel(task) {
      await runTask(task);
      installed = true;
    },
    async transcribe(_project, { language }, task) {
      if (!installed) throw new AppError("INTERNAL", "Modèle non installé");
      await runTask(task);
      return {
        language: language === "auto" ? "fr" : language,
        cues: [cue("cue-1", 0, 1_000_000, "Bonjour à tous"), cue("cue-2", 1_200_000, 1_500_000, "ceci est un exemple")],
      };
    },
  };
}

/** Du JSON, pas du vrai SRT ni du vrai VTT. */
const fakeSubtitles: SubtitleFormat = {
  parse: (text) => JSON.parse(text),
  serialize: (cues) => JSON.stringify(cues),
};

/** Note les appels sans rien dessiner. */
export function createFakeCaptionRenderer(): CaptionRenderer & { drawnAtUs: number[] } {
  const drawnAtUs: number[] = [];
  return {
    drawnAtUs,
    draw(_ctx, _project, timeUs) {
      drawnAtUs.push(timeUs);
    },
  };
}

export type FakePlatformOptions = {
  kind?: PlatformAdapter["kind"];
  projects?: Project[];
  /** Fichiers rendus par `pickMedia`, comme si l'utilisateur les avait choisis. */
  picked?: { name: string; file: Blob; kind: MediaAsset["kind"] }[];
};

/** Tout reste en mémoire. */
export function createFakePlatform(options: FakePlatformOptions = {}): PlatformAdapter {
  const media = new Map<string, Blob>();
  const saved = new Map(options.projects?.map((p) => [p.id, JSON.stringify(p)]));
  const store = (name: string, file: Blob): PickedFile => {
    const storageKey = `memoire:${media.size + 1}`;
    media.set(storageKey, file);
    return { storageKey, name, file };
  };
  return {
    kind: options.kind ?? "web",
    async pickMedia(accept) {
      return (options.picked ?? []).filter((p) => accept.includes(p.kind)).map((p) => store(p.name, p.file));
    },
    async openMedia(storageKey) {
      const file = media.get(storageKey);
      if (!file) throw new AppError("MEDIA_NOT_FOUND", `Média absent : ${storageKey}`);
      return file;
    },
    async storeMedia(name, data) {
      return store(name, data).storageKey;
    },
    async createOutput() {
      return { stream: new WritableStream(), async reveal() {}, async discard() {} };
    },
    async keepAwake() {
      return () => {};
    },
    projects: {
      async list() {
        return [...saved.values()].map((json) => {
          const { id, name, updatedAt } = ProjectSchema.parse(JSON.parse(json));
          return { id, name, updatedAt };
        });
      },
      async load(id) {
        const json = saved.get(id);
        if (json === undefined) throw new AppError("INVALID_PROJECT", `Projet absent : ${id}`);
        return ProjectSchema.parse(JSON.parse(json));
      },
      async save(project) {
        saved.set(project.id, JSON.stringify(project));
      },
      async remove(id) {
        saved.delete(id);
      },
    },
  };
}

/** Tous les services, chacun remplaçable par `overrides`. */
export function createFakeServices(overrides: Partial<Services> = {}): Services {
  return {
    platform: createFakePlatform(),
    media: createFakeMediaReader(),
    preview: createFakePreviewPlayer(),
    exporter: createFakeExporter(),
    audio: createFakeAudioRenderer(),
    recorder: createFakeVoiceRecorder(),
    speech: {
      async voices() {
        return [
          { id: "voix-fr", name: "Voix factice", language: "fr" },
          { id: "voice-en", name: "Fake voice", language: "en" },
        ];
      },
      async synthesize(_text, _voiceId, task) {
        await runTask(task);
        return beepWav(1_000_000);
      },
    },
    waveform: {
      async peaks(asset, samplesPerSecond, signal) {
        checkAborted(signal);
        const length = Math.ceil(((asset.durationUs ?? 0) * samplesPerSecond) / 1e6);
        return { samplesPerSecond, values: Float32Array.from({ length }, (_, i) => Math.abs(Math.sin(i / 5))) };
      },
    },
    transcriber: createFakeTranscriber(),
    subtitles: { srt: fakeSubtitles, vtt: fakeSubtitles },
    ...overrides,
  };
}

/**
 * Note les commandes reçues SANS les appliquer : le vrai comportement est dans `@realmaker/core`.
 * `setProject` simule la réponse du magasin ; undo et redo parcourent les projets ainsi fournis.
 */
export function createFakeEditorStore(initial: Project): EditorStore & {
  readonly dispatched: { command: Command; mergeKey?: string }[];
  setProject(project: Project): void;
} {
  const dispatched: { command: Command; mergeKey?: string }[] = [];
  const listeners = new Set<(project: Project) => void>();
  let versions = [initial];
  let current = 0;
  const go = (index: number) => {
    const project = versions[index];
    if (!project) return;
    current = index;
    for (const listener of listeners) listener(project);
  };
  return {
    dispatched,
    setProject(project) {
      versions = [...versions.slice(0, current + 1), project];
      go(current + 1);
    },
    getProject: () => versions[current] ?? initial,
    dispatch(command, options) {
      dispatched.push({ command, ...options });
    },
    undo: () => go(current - 1),
    redo: () => go(current + 1),
    canUndo: () => current > 0,
    canRedo: () => current < versions.length - 1,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
