/** Prépare l'encodeur et le fichier. Le sondage et l'export passent par ici : ce qui est sondé est ce qui servira. */
import type { ExportSettings } from "@realmaker/contracts";
import {
  AudioSample,
  AudioSampleSource,
  Mp4OutputFormat,
  Output,
  Quality,
  type Target,
  VideoSampleSource,
  WebMOutputFormat,
} from "mediabunny";

export const AUDIO_FORMAT = { sampleRate: 48_000, channels: 2 } as const;

const VIDEO_CODECS = { h264: "avc", hevc: "hevc", vp9: "vp9", av1: "av1" } as const;

export function openOutput(settings: ExportSettings, fps: number, target: Target, onVideoPacket?: () => void) {
  // Index écrit à la fin (`fastStart: false`) : le mettre au début obligerait à garder tout le fichier en mémoire.
  const format = settings.container === "mp4" ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat();
  const output = new Output({ format, target });
  // `add` attend quand plus de quatre images sont en file (`encodeQueueSize`) ou que l'écriture est en retard.
  const video = new VideoSampleSource({
    codec: VIDEO_CODECS[settings.videoCodec],
    quality: new Quality({ bitrate: settings.videoBitrate }),
    keyFrameInterval: 2,
    latencyMode: "quality", // Interdit à l'encodeur de sauter des images.
    ...(onVideoPacket && { onEncodedPacket: onVideoPacket }),
  });
  const audio = new AudioSampleSource({
    codec: settings.audioCodec,
    quality: new Quality({ bitrate: settings.audioBitrate }),
  });
  output.addVideoTrack(video, { frameRate: fps });
  output.addAudioTrack(audio);
  return { output, video, audio };
}

/** `first` : rang du premier échantillon depuis le début du fichier. L'heure en est déduite, jamais cumulée. */
export async function addAudio(source: AudioSampleSource, data: Float32Array, first: number): Promise<void> {
  const sample = new AudioSample({
    data: data as Float32Array<ArrayBuffer>,
    format: "f32",
    numberOfChannels: AUDIO_FORMAT.channels,
    sampleRate: AUDIO_FORMAT.sampleRate,
    timestamp: first / AUDIO_FORMAT.sampleRate,
  });
  try {
    await source.add(sample);
  } finally {
    sample.close();
  }
}
