/** Boucle d'export. S'exécute dans le worker. */
import { AppError, type ExportSettings, type PcmChunk, type Project } from "@realmaker/contracts";
import { StreamTarget, VideoSample } from "mediabunny";
import { checkAborted, toAppError } from "../errors.ts";
import { contiguous, framesIn } from "../media/pcm.ts";
import type { OpenMedia } from "../media/pool.ts";
import { SceneRenderer } from "../render/scene.ts";
import { frameCount, frameTimeUs, projectDurationUs } from "../timeline.ts";
import { Guard } from "./guard.ts";
import { AUDIO_FORMAT, addAudio, openOutput } from "./output.ts";

export type OutputChunk = { position: number; data: Uint8Array<ArrayBuffer> };

export type ExportIo = {
  openMedia: OpenMedia;
  /** Son mixé, bloc par bloc ; null à la fin. */
  nextAudio(): Promise<PcmChunk | null>;
  write(chunk: OutputChunk): Promise<void>;
  onProgress(progress: number): void;
  signal?: AbortSignal;
  /** Pour les tests : l'image composée, avant encodage. */
  onComposed?(canvas: OffscreenCanvas, index: number): void;
};

/** Taille des écritures : assez grande pour être rare, assez petite pour la mémoire d'un téléphone. */
const WRITE_BYTES = 2 * 1024 * 1024;

export async function runExport(project: Project, settings: ExportSettings, io: ExportIo): Promise<void> {
  checkAborted(io.signal);
  const { fps } = project.canvas;
  const total = frameCount(project);
  if (total === 0) throw new AppError("INVALID_PROJECT", "Projet vide");

  const scene = new SceneRenderer(project, io.openMedia, settings.size);
  const guard = new Guard(io.signal);
  const file = new WritableStream<OutputChunk>({ write: ({ position, data }) => io.write({ position, data }) });
  const { output, video, audio } = openOutput(
    settings,
    fps.num / fps.den,
    new StreamTarget(file, { chunked: true, chunkSize: WRITE_BYTES }),
  );

  const audioFrames = framesIn(projectDurationUs(project), AUDIO_FORMAT.sampleRate);
  const sound = contiguous(pull(io.nextAudio), { startUs: 0, frames: audioFrames, ...AUDIO_FORMAT });
  let audioSent = 0;
  const sendAudioUntil = async (timeUs: number) => {
    const until = Math.min(audioFrames, framesIn(timeUs, AUDIO_FORMAT.sampleRate));
    while (audioSent < until) {
      const { value, done } = await guard.wait(sound.next());
      if (done) return;
      await guard.wait(addAudio(audio, value, audioSent));
      audioSent += value.length / AUDIO_FORMAT.channels;
    }
  };

  try {
    await guard.wait(output.start());
    for (let index = 0; index < total; index++) {
      const sample = await composeFrame(scene, index, project, guard);
      try {
        io.onComposed?.(scene.canvas, index);
        await guard.wait(video.add(sample));
      } finally {
        sample.close();
      }
      await sendAudioUntil(frameTimeUs(index + 1, fps));
      // La fin est réservée à la fermeture du fichier.
      io.onProgress(((index + 1) / total) * 0.99);
    }
    await sendAudioUntil(Number.POSITIVE_INFINITY);
    video.close();
    audio.close();
    await guard.wait(output.finalize());
  } catch (error) {
    // Ferme les encodeurs. Sans attendre plus que de raison : l'un d'eux peut être bloqué.
    await Promise.race([output.cancel().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 2000))]);
    checkAborted(io.signal);
    throw unsupported(error) ?? toAppError(error);
  } finally {
    guard.dispose();
    scene.dispose();
  }
}

async function composeFrame(scene: SceneRenderer, index: number, project: Project, guard: Guard) {
  const { fps } = project.canvas;
  const timeUs = frameTimeUs(index, fps);
  for (let attempt = 0; ; attempt++) {
    await guard.wait(scene.render(timeUs));
    const sample = new VideoSample(scene.canvas, {
      timestamp: timeUs / 1e6,
      duration: (frameTimeUs(index + 1, fps) - timeUs) / 1e6,
    });
    // Contexte perdu entre le dessin et la capture : l'image serait noire.
    if (!scene.contextLost) return sample;
    sample.close();
    if (attempt === 2) throw new AppError("INTERNAL", "Contexte WebGL perdu à répétition");
  }
}

async function* pull(next: ExportIo["nextAudio"]): AsyncGenerator<PcmChunk> {
  for (let chunk = await next(); chunk; chunk = await next()) yield chunk;
}

function unsupported(error: unknown): AppError | null {
  const refused = error instanceof Error && !(error instanceof AppError) && /not supported/i.test(error.message);
  return refused ? new AppError("CODEC_UNAVAILABLE", error.message, { cause: error }) : null;
}
