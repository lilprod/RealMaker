/** Assemblage des services, commun aux applications. Les fabriques sont passées par l'application. */
import type {
  AppError,
  AppErrorCode,
  AudioPlayer,
  AudioRenderer,
  Exporter,
  MediaReader,
  PlatformAdapter,
  PreviewPlayer,
  Services,
} from "@realmaker/contracts";

export type Engine = {
  createMediaReader(options: Pick<PlatformAdapter, "openMedia">): MediaReader;
  createPreviewPlayer(options: Pick<PlatformAdapter, "openMedia"> & { audio: AudioPlayer }): PreviewPlayer;
  createExporter(options: Pick<PlatformAdapter, "openMedia"> & { audio: AudioRenderer }): Exporter;
  createProvisionalAudioRenderer(media: MediaReader): AudioRenderer;
  createProvisionalAudioPlayer(renderer: AudioRenderer): AudioPlayer;
};

type ErrorClass = new (code: AppErrorCode, message: string) => AppError;

export function createServices(platform: PlatformAdapter, engine: Engine, Failure: ErrorClass): Services {
  const { openMedia } = platform;
  const media = engine.createMediaReader({ openMedia });
  const audio = engine.createProvisionalAudioRenderer(media);
  return {
    platform,
    media,
    audio,
    preview: engine.createPreviewPlayer({ openMedia, audio: engine.createProvisionalAudioPlayer(audio) }),
    exporter: engine.createExporter({ openMedia, audio }),
    ...unavailableServices(Failure),
  };
}

/**
 * Services de la phase 2. Ils échouent franchement : une version factice ferait croire à l'utilisateur que
 * l'enregistrement, la voix ou les sous-titres fonctionnent.
 */
export function unavailableServices(
  Failure: ErrorClass,
): Pick<Services, "recorder" | "speech" | "waveform" | "transcriber" | "subtitles"> {
  const error = () => new Failure("INTERNAL", "Fonction pas encore disponible (phase 2)");
  const fail = () => {
    throw error();
  };
  const reject = () => Promise.reject(error());
  const format = { parse: fail, serialize: fail };
  return {
    recorder: { start: reject, stop: reject, onLevel: () => () => {} },
    speech: { voices: reject, synthesize: reject },
    waveform: { peaks: reject },
    transcriber: { modelStatus: reject, installModel: reject, transcribe: reject },
    subtitles: { srt: format, vtt: format },
  };
}
