/**
 * Interfaces entre modules. Règles communes :
 * - toute opération longue accepte un AbortSignal et lève alors AppError("ABORTED") ;
 * - toute erreur prévue est une AppError ;
 * - `progress` va de 0 à 1 et ne recule jamais ;
 * - qui reçoit une VideoFrame en devient propriétaire et doit appeler close().
 */
import type { Canvas, CaptionCue, MediaAsset, Project } from "./project.ts";

export type LongTask = { signal?: AbortSignal; onProgress?: (progress: number) => void };
export type TimeRange = { startUs: number; endUs: number };

/** Son entrelacé, 32 bits flottants. */
export type PcmChunk = { startUs: number; sampleRate: number; channels: number; data: Float32Array };

// ── engine ────────────────────────────────────────────────────────────────
export type MediaInfo = Pick<MediaAsset, "kind" | "durationUs" | "width" | "height" | "hasAudio">;

export interface MediaReader {
  probe(file: Blob): Promise<MediaInfo>;
  /** Son décodé, dans le temps de la SOURCE. Utilisé par audio et captions. */
  readAudio(asset: MediaAsset, range: TimeRange, format: { sampleRate: number; channels: number }, signal?: AbortSignal): AsyncIterable<PcmChunk>;
  thumbnail(asset: MediaAsset, atUs: number, height: number): Promise<ImageBitmap>;
  /** Copie allégée pour l'aperçu, 540 px de petit côté. */
  createProxy(asset: MediaAsset, task: LongTask): Promise<Blob>;
}

export interface PreviewPlayer {
  attach(canvas: HTMLCanvasElement): void;
  setProject(project: Project): void;
  play(): Promise<void>;
  pause(): void;
  /** Résolu quand l'image exacte est affichée. Un appel plus récent rejette le précédent avec ABORTED. */
  seek(timeUs: number): Promise<void>;
  onTime(listener: (timeUs: number) => void): () => void;
  /** Panne hors de tout appel, par exemple pendant la lecture, qui est alors déjà en pause. */
  onError(listener: (error: unknown) => void): () => void;
  dispose(): void;
}

export type ExportSettings = {
  container: "mp4" | "webm";
  videoCodec: "h264" | "hevc" | "vp9" | "av1";
  audioCodec: "aac" | "opus";
  size: Pick<Canvas, "width" | "height">;
  videoBitrate: number;
  audioBitrate: number;
  burnCaptions: boolean;
};

export interface Exporter {
  /** Réglages réellement encodables sur CET appareil, du meilleur au plus compatible. */
  supported(project: Project): Promise<ExportSettings[]>;
  /** Écrit au fil de l'eau : le fichier complet ne tient jamais en mémoire. Ferme `output` en cas de succès, l'interrompt (`abort`) sinon. */
  export(project: Project, settings: ExportSettings, output: WritableStream<{ position: number; data: Uint8Array }>, task: LongTask): Promise<void>;
}

// ── audio ─────────────────────────────────────────────────────────────────
export interface AudioRenderer {
  /** Mixage complet (volumes, fondus, vitesse, ducking, bruit). Même résultat en aperçu et à l'export. */
  render(project: Project, range: TimeRange, format: { sampleRate: number; channels: number }, signal?: AbortSignal): AsyncIterable<PcmChunk>;
}

/** Horloge maîtresse de la lecture : l'image se cale sur le son. */
export interface AudioPlayer {
  setProject(project: Project): void;
  play(fromUs: number): Promise<void>;
  pause(): void;
  currentTimeUs(): number;
  dispose(): void;
}

export interface VoiceRecorder {
  start(): Promise<void>;
  stop(): Promise<Blob>;
  /** Niveau du micro, de 0 à 1. */
  onLevel(listener: (level: number) => void): () => void;
}

export type Voice = { id: string; name: string; language: string };
export interface SpeechSynthesizer {
  voices(): Promise<Voice[]>;
  synthesize(text: string, voiceId: string, task: LongTask): Promise<Blob>;
}

export type Peaks = { samplesPerSecond: number; values: Float32Array };
export interface WaveformProvider {
  peaks(asset: MediaAsset, samplesPerSecond: number, signal?: AbortSignal): Promise<Peaks>;
}

// ── captions ──────────────────────────────────────────────────────────────
export interface Transcriber {
  modelStatus(): Promise<{ installed: boolean; downloadBytes: number }>;
  installModel(task: LongTask): Promise<void>;
  /** Transcrit les voix de la timeline, sans la musique. Temps exprimés sur la timeline. */
  transcribe(project: Project, options: { language: string | "auto" }, task: LongTask): Promise<{ language: string; cues: CaptionCue[] }>;
}

export interface CaptionRenderer {
  /** Dessine les sous-titres visibles à timeUs. Déterministe : appelé par l'aperçu et par l'export. */
  draw(ctx: OffscreenCanvasRenderingContext2D, project: Project, timeUs: number): void;
}

export interface SubtitleFormat {
  parse(text: string): CaptionCue[];
  serialize(cues: readonly CaptionCue[]): string;
}

// ── apps (une implémentation par plateforme) ──────────────────────────────
export type PickedFile = { storageKey: string; name: string; file: Blob };

export interface PlatformAdapter {
  readonly kind: "web" | "desktop" | "mobile";
  pickMedia(accept: MediaAsset["kind"][]): Promise<PickedFile[]>;
  /** Lève MEDIA_NOT_FOUND si le fichier a été déplacé : l'interface propose de le retrouver. */
  openMedia(storageKey: string): Promise<Blob>;
  storeMedia(name: string, data: Blob): Promise<string>;
  /** null si l'utilisateur annule. */
  createOutput(suggestedName: string, mimeType: string): Promise<{
    stream: WritableStream<{ position: number; data: Uint8Array }>;
    /** Ouvre le fichier, le partage ou l'enregistre dans la galerie. */
    reveal(): Promise<void>;
    discard(): Promise<void>;
  } | null>;
  /** Empêche la veille pendant un export ; renvoie la fonction de libération. */
  keepAwake(): Promise<() => void>;
  projects: ProjectRepository;
}

export interface ProjectRepository {
  list(): Promise<{ id: string; name: string; updatedAt: string }[]>;
  /** Migre les anciennes versions ; PROJECT_TOO_RECENT si le format est postérieur. */
  load(id: string): Promise<Project>;
  /** Atomique : une interruption laisse la version précédente intacte. */
  save(project: Project): Promise<void>;
  remove(id: string): Promise<void>;
}

/** Assemblage fait par chaque application et transmis à l'éditeur. */
export type Services = {
  platform: PlatformAdapter;
  media: MediaReader;
  preview: PreviewPlayer;
  exporter: Exporter;
  audio: AudioRenderer;
  recorder: VoiceRecorder;
  speech: SpeechSynthesizer;
  waveform: WaveformProvider;
  transcriber: Transcriber;
  subtitles: { srt: SubtitleFormat; vtt: SubtitleFormat };
};
