import type { ExportSettings } from "@realmaker/contracts";
import { NullTarget, VideoSample } from "mediabunny";
import { Guard } from "./guard.ts";
import { AUDIO_FORMAT, addAudio, openOutput } from "./output.ts";

const FRAMES = 8;
const TIMEOUT_S = 8;

/** Encode réellement quelques images et un peu de son : `isConfigSupported` accepte parfois ce qui échoue ensuite. */
export async function probeSettings(settings: ExportSettings, fps: number): Promise<boolean> {
  if (typeof VideoEncoder === "undefined" || typeof AudioEncoder === "undefined") return false;
  let packets = 0;
  const { output, video, audio } = openOutput(settings, fps, new NullTarget(), () => packets++);
  const guard = new Guard(undefined, TIMEOUT_S);
  const canvas = new OffscreenCanvas(settings.size.width, settings.size.height);
  const context = canvas.getContext("2d");
  try {
    if (!context) return false;
    await guard.wait(output.start());
    for (let index = 0; index < FRAMES; index++) {
      // Une image différente à chaque fois : un encodeur défaillant peut accepter du noir.
      context.fillStyle = `hsl(${index * 40} 80% 50%)`;
      context.fillRect(0, 0, canvas.width, canvas.height);
      const sample = new VideoSample(canvas, { timestamp: index / fps, duration: 1 / fps });
      try {
        await guard.wait(video.add(sample));
      } finally {
        sample.close();
      }
    }
    const silence = new Float32Array(AUDIO_FORMAT.sampleRate * AUDIO_FORMAT.channels * 0.2);
    await guard.wait(addAudio(audio, silence, 0));
    await guard.wait(output.finalize());
    return packets === FRAMES;
  } catch {
    // Pas d'attente : un encodeur bloqué est libéré avec le worker.
    void output.cancel().catch(() => {});
    return false;
  } finally {
    guard.dispose();
  }
}
