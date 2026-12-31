/**
 * Contrôle d'un fichier exporté, commun aux essais de bout en bout. Le navigateur sous test relit lui-même le
 * fichier (élément `<video>` et Web Audio) : un lecteur indépendant du moteur qui l'a écrit.
 */
export type Evaluate = <R, A>(fn: (arg: A) => Promise<R> | R, arg: A) => Promise<R>;

export type Inspected = {
  width: number;
  height: number;
  durationS: number;
  /** Pixels RGBA du bas de l'image à chaque instant demandé, réduits à 160 × 90. */
  frames: string[];
  /** Heures de début des bips, en secondes. */
  beepsS: number[];
  soundS: number;
};

export const FRAME = { width: 160, height: 90 } as const;

export function inspect(evaluate: Evaluate, base64: string, type: string, timesS: number[]): Promise<Inspected> {
  return evaluate(
    async (arg: { base64: string; type: string; timesS: number[]; width: number; height: number }) => {
      const binary = atob(arg.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: arg.type }));
      const video = document.createElement("video");
      video.muted = true;
      video.preload = "auto";
      const once = (name: string) =>
        new Promise((resolve, reject) => {
          video.addEventListener(name, resolve, { once: true });
          video.addEventListener("error", () => reject(new Error("Fichier illisible")), { once: true });
        });
      const ready = once("loadeddata");
      video.src = url;
      await ready;
      const canvas = document.createElement("canvas");
      canvas.width = arg.width;
      canvas.height = arg.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Canvas");
      const frames: string[] = [];
      for (const time of arg.timesS) {
        const sought = once("seeked");
        video.currentTime = time;
        await sought;
        context.drawImage(video, 0, 0, arg.width, arg.height);
        const { data } = context.getImageData(0, 0, arg.width, arg.height);
        let text = "";
        for (let i = 0; i < data.length; i += 4096) text += String.fromCharCode(...data.subarray(i, i + 4096));
        frames.push(btoa(text));
      }
      const audio = new AudioContext({ sampleRate: 48_000 });
      const sound = await audio.decodeAudioData(bytes.buffer.slice(0));
      const samples = sound.getChannelData(0);
      const beepsS: number[] = [];
      let lastLoud = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < samples.length; i++) {
        if (Math.abs(samples[i] ?? 0) < 0.1) continue;
        if (i - lastLoud > 0.3 * sound.sampleRate) beepsS.push(i / sound.sampleRate);
        lastLoud = i;
      }
      await audio.close();
      URL.revokeObjectURL(url);
      return {
        width: video.videoWidth,
        height: video.videoHeight,
        durationS: video.duration,
        frames,
        beepsS,
        soundS: sound.duration,
      };
    },
    { base64, type, timesS, ...FRAME },
  );
}
