/**
 * PROVISOIRE, à remplacer par le module `audio`.
 * Volume, coupes et pistes masquées seulement : fondus, vitesse, baisse automatique et débruitage sont ignorés.
 * Un clip dont la vitesse n'est pas 1 est muet.
 */
import {
  AppError,
  type AudioPlayer,
  type AudioRenderer,
  type MediaAsset,
  type MediaReader,
  type PcmChunk,
  type Project,
} from "@realmaker/contracts";
import { checkAborted } from "../errors.ts";
import { framesIn } from "../media/pcm.ts";
import { assetsById, projectDurationUs } from "../timeline.ts";

const BLOCK_US = 200_000;

type Voice = {
  /** Rang du premier et du dernier échantillon dans la plage demandée. */
  first: number;
  end: number;
  open(): AsyncIterator<PcmChunk>;
  volume: number;
  iterator: AsyncIterator<PcmChunk> | null;
  rest: Float32Array;
};

export function createProvisionalAudioRenderer(media: Pick<MediaReader, "readAudio">): AudioRenderer {
  return {
    async *render(project, range, format, signal) {
      const { sampleRate, channels } = format;
      const at = (timeUs: number) => framesIn(timeUs - range.startUs, sampleRate);
      const total = at(range.endUs);
      const assets = assetsById(project);
      const voices: Voice[] = [];
      for (const { asset, clip } of soundClips(project, assets)) {
        const startUs = Math.max(clip.startUs, range.startUs);
        const endUs = Math.min(clip.startUs + clip.durationUs, range.endUs);
        if (startUs >= endUs) continue;
        const sourceUs = clip.sourceInUs + startUs - clip.startUs;
        const source = { startUs: sourceUs, endUs: sourceUs + endUs - startUs };
        voices.push({
          first: at(startUs),
          end: at(endUs),
          open: () => media.readAudio(asset, source, format, signal)[Symbol.asyncIterator](),
          volume: clip.audio.volume,
          iterator: null,
          rest: new Float32Array(0),
        });
      }
      const size = framesIn(BLOCK_US, sampleRate);
      try {
        for (let start = 0; start < total; start += size) {
          checkAborted(signal);
          const data = new Float32Array(Math.min(size, total - start) * channels);
          for (const voice of voices) await mixInto(data, start, channels, voice);
          yield { startUs: range.startUs + Math.round((start * 1e6) / sampleRate), sampleRate, channels, data };
        }
      } finally {
        await Promise.all(voices.map((voice) => voice.iterator?.return?.()));
      }
    },
  };
}

function* soundClips(project: Project, assets: ReadonlyMap<string, MediaAsset>) {
  for (const track of project.tracks) {
    if (track.kind === "captions" || track.hidden) continue;
    for (const clip of track.clips) {
      if (clip.type === "text" || clip.audio.muted || clip.audio.volume === 0 || clip.speed !== 1) continue;
      const asset = assets.get(clip.mediaId);
      if (asset?.hasAudio) yield { asset, clip };
    }
  }
}

async function mixInto(block: Float32Array, start: number, channels: number, voice: Voice): Promise<void> {
  const end = Math.min(start + block.length / channels, voice.end);
  let position = Math.max(start, voice.first);
  if (position >= end) return;
  voice.iterator ??= voice.open();
  while (position < end) {
    if (voice.rest.length === 0) {
      const { value, done } = await voice.iterator.next();
      if (done) return;
      voice.rest = value.data;
      continue;
    }
    const count = Math.min((end - position) * channels, voice.rest.length);
    const offset = (position - start) * channels;
    for (let i = 0; i < count; i++) block[offset + i] = (block[offset + i] ?? 0) + (voice.rest[i] ?? 0) * voice.volume;
    voice.rest = voice.rest.subarray(count);
    position += count / channels;
  }
  // Clip terminé : libérer son décodeur tout de suite, sinon un long montage en garde un ouvert par clip.
  if (end === voice.end) {
    voice.rest = new Float32Array(0);
    await voice.iterator.return?.();
  }
}

/** Avance du son déjà confié au navigateur : absorbe les ralentissements du fil principal. */
const AHEAD_S = 0.6;
const START_DELAY_S = 0.05;

export function createProvisionalAudioPlayer(renderer: AudioRenderer): AudioPlayer {
  let context: AudioContext | null = null;
  let project: Project | null = null;
  /** Lecture en cours : la position vaut `fromUs` quand l'horloge du contexte vaut `startedAt`. */
  let run: { abort: AbortController; fromUs: number; startedAt: number; output: GainNode } | null = null;
  let pausedAtUs = 0;

  const currentTimeUs = () => {
    if (!run || !context) return pausedAtUs;
    const heard = context.currentTime - (context.outputLatency || context.baseLatency || 0) - run.startedAt;
    const endUs = project ? projectDurationUs(project) : 0;
    return Math.min(endUs, run.fromUs + Math.round(Math.max(0, heard) * 1e6));
  };

  const pause = () => {
    pausedAtUs = currentTimeUs();
    run?.abort.abort();
    run?.output.disconnect();
    run = null;
  };

  const play = async (fromUs: number) => {
    if (!project) throw new AppError("INTERNAL", "Aucun projet à lire");
    pause();
    context ??= new AudioContext({ sampleRate: 48_000, latencyHint: "playback" });
    // Avant toute attente : iOS n'autorise le son que pendant le geste de l'utilisateur.
    const resumed = context.resume();
    const output = context.createGain();
    output.connect(context.destination);
    const current = { abort: new AbortController(), fromUs, startedAt: Number.POSITIVE_INFINITY, output };
    run = current;
    pausedAtUs = fromUs;

    const range = { startUs: fromUs, endUs: projectDurationUs(project) };
    const { signal } = current.abort;
    const chunks = renderer.render(project, range, { sampleRate: context.sampleRate, channels: 2 }, signal);
    const iterator = chunks[Symbol.asyncIterator]();
    // Le premier bloc est prêt avant que l'horloge parte, sinon le début serait coupé.
    const [first] = await Promise.all([iterator.next(), resumed]).catch((error) => {
      if (run === current) pause();
      throw error;
    });
    if (run !== current) {
      await iterator.return?.();
      return;
    }
    current.startedAt = context.currentTime + START_DELAY_S;
    void schedule(context, current, first, iterator).catch(() => {
      // Son illisible en cours de route : l'horloge continue, l'image aussi.
    });
  };

  return {
    setProject(next) {
      const playing = run !== null;
      const fromUs = currentTimeUs();
      project = next;
      if (playing) void play(fromUs).catch(pause);
    },
    play,
    pause,
    currentTimeUs,
    dispose() {
      pause();
      void context?.close();
      context = null;
    },
  };
}

async function schedule(
  context: AudioContext,
  run: { abort: AbortController; startedAt: number; output: GainNode },
  first: IteratorResult<PcmChunk>,
  iterator: AsyncIterator<PcmChunk>,
): Promise<void> {
  const { signal } = run.abort;
  let framesSent = 0;
  try {
    for (let result = first; !result.done && !signal.aborted; result = await iterator.next()) {
      const { data, channels, sampleRate } = result.value;
      const frames = data.length / channels;
      const buffer = context.createBuffer(channels, frames, sampleRate);
      for (let channel = 0; channel < channels; channel++) {
        const plane = buffer.getChannelData(channel);
        for (let i = 0; i < frames; i++) plane[i] = data[i * channels + channel] ?? 0;
      }
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(run.output);
      const when = run.startedAt + framesSent / sampleRate;
      const late = context.currentTime - when;
      // En retard : sauter ce qui aurait déjà dû être entendu, pour rester calé sur l'horloge.
      if (late < frames / sampleRate) node.start(Math.max(when, context.currentTime), Math.max(0, late));
      framesSent += frames;
      while (!signal.aborted && run.startedAt + framesSent / sampleRate - context.currentTime > AHEAD_S)
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
  } finally {
    await iterator.return?.();
  }
}
