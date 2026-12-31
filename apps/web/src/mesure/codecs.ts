/** Essaie réellement chaque codec : encoder quelques images ou un peu de son, puis les décoder. */

export type CodecResult = { name: string; encode: string; decode: string };

const WAIT_MS = 15_000;

const reason = (error: unknown) => (error instanceof Error ? `${error.name} : ${error.message}` : String(error));

function within<T>(step: Promise<T>): Promise<T> {
  return Promise.race([
    step,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("pas de réponse")), WAIT_MS)),
  ]);
}

type Codec<Chunk, Config> = {
  encode(chunks: Chunk[], keep: (config: Config) => void): Promise<void>;
  decode(chunks: Chunk[], config: Config): Promise<number>;
  announced(): Promise<boolean>;
};

async function attempt<Chunk, Config>(name: string, codec: Codec<Chunk, Config>): Promise<CodecResult> {
  const chunks: Chunk[] = [];
  let config: Config | undefined;
  let encode: string;
  try {
    await within(codec.encode(chunks, (value) => (config = value)));
    encode = chunks.length > 0 ? "oui" : "non (rien produit)";
  } catch (error) {
    encode = `non (${reason(error)})`;
  }
  let decode: string;
  try {
    if (encode === "oui" && config) {
      const count = await within(codec.decode(chunks, config));
      decode = count > 0 ? "oui" : "non (rien décodé)";
    } else decode = (await within(codec.announced())) ? "annoncé, non essayé" : "non";
  } catch (error) {
    decode = `non (${reason(error)})`;
  }
  return { name, encode, decode };
}

function video(codec: string): Codec<EncodedVideoChunk, VideoDecoderConfig> {
  const size = { width: 1920, height: 1080 };
  return {
    async encode(chunks, keep) {
      let failure: unknown;
      const encoder = new VideoEncoder({
        output(chunk, metadata) {
          chunks.push(chunk);
          if (metadata?.decoderConfig) keep(metadata.decoderConfig);
        },
        error: (error) => (failure = error),
      });
      try {
        encoder.configure({ codec, ...size, bitrate: 6_000_000, framerate: 30 });
        const canvas = new OffscreenCanvas(size.width, size.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("canvas indisponible");
        for (let i = 0; i < 10; i++) {
          context.fillStyle = `hsl(${i * 36} 80% 50%)`;
          context.fillRect(0, 0, size.width, size.height);
          const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / 30) });
          encoder.encode(frame);
          frame.close();
        }
        await encoder.flush();
        if (failure) throw failure;
      } finally {
        if (encoder.state !== "closed") encoder.close();
      }
    },
    async decode(chunks, config) {
      let count = 0;
      let failure: unknown;
      const decoder = new VideoDecoder({
        output(frame) {
          count++;
          frame.close();
        },
        error: (error) => (failure = error),
      });
      try {
        decoder.configure(config);
        for (const chunk of chunks) decoder.decode(chunk);
        await decoder.flush();
        if (failure) throw failure;
        return count;
      } finally {
        if (decoder.state !== "closed") decoder.close();
      }
    },
    announced: async () => (await VideoDecoder.isConfigSupported({ codec })).supported === true,
  };
}

function audio(codec: string): Codec<EncodedAudioChunk, AudioDecoderConfig> {
  const format = { sampleRate: 48_000, numberOfChannels: 2 };
  return {
    async encode(chunks, keep) {
      let failure: unknown;
      const encoder = new AudioEncoder({
        output(chunk, metadata) {
          chunks.push(chunk);
          if (metadata?.decoderConfig) keep(metadata.decoderConfig);
        },
        error: (error) => (failure = error),
      });
      try {
        encoder.configure({ codec, ...format, bitrate: 160_000 });
        const data = new Float32Array(format.sampleRate * format.numberOfChannels);
        for (let i = 0; i < data.length; i++) data[i] = 0.2 * Math.sin(i / 20);
        const sound = new AudioData({
          format: "f32",
          ...format,
          numberOfFrames: format.sampleRate,
          timestamp: 0,
          data,
        });
        encoder.encode(sound);
        sound.close();
        await encoder.flush();
        if (failure) throw failure;
      } finally {
        if (encoder.state !== "closed") encoder.close();
      }
    },
    async decode(chunks, config) {
      let count = 0;
      let failure: unknown;
      const decoder = new AudioDecoder({
        output(sound) {
          count++;
          sound.close();
        },
        error: (error) => (failure = error),
      });
      try {
        decoder.configure(config);
        for (const chunk of chunks) decoder.decode(chunk);
        await decoder.flush();
        if (failure) throw failure;
        return count;
      } finally {
        if (decoder.state !== "closed") decoder.close();
      }
    },
    announced: async () => (await AudioDecoder.isConfigSupported({ codec, ...format })).supported === true,
  };
}

export async function testCodecs(): Promise<CodecResult[]> {
  return [
    await attempt("H.264", video("avc1.640028")),
    await attempt("HEVC", video("hvc1.1.6.L123.B0")),
    await attempt("AAC", audio("mp4a.40.2")),
    await attempt("Opus", audio("opus")),
  ];
}
