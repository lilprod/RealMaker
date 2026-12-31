/** Ouvre les fichiers des médias et partage chaque fichier ouvert entre ses utilisateurs. */
import { AppError, type MediaAsset, type PlatformAdapter } from "@realmaker/contracts";
import { ALL_FORMATS, BlobSource, Input, type InputAudioTrack, type InputVideoTrack } from "mediabunny";
import { aborted } from "../errors.ts";

export type OpenMedia = PlatformAdapter["openMedia"];
export type Lease<T> = { value: T; release(): void };

/** Fichiers gardés ouverts sans utilisateur : revenir sur un clip ne relit pas son index. */
const MAX_IDLE = 6;

export const openInput = (file: Blob) => new Input({ source: new BlobSource(file), formats: ALL_FORMATS });

export async function videoTrackOf(input: Input): Promise<InputVideoTrack> {
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new AppError("MEDIA_UNSUPPORTED", "Aucune piste vidéo");
  if (!(await track.canDecode()))
    throw new AppError("MEDIA_UNSUPPORTED", `Image non décodable : ${await track.getCodecParameterString()}`);
  return track;
}

export async function audioTrackOf(input: Input): Promise<InputAudioTrack> {
  const track = await input.getPrimaryAudioTrack();
  if (!track) throw new AppError("MEDIA_UNSUPPORTED", "Aucune piste audio");
  if (!(await track.canDecode()))
    throw new AppError("MEDIA_UNSUPPORTED", `Son non décodable : ${await track.getCodecParameterString()}`);
  return track;
}

type Entry = { opening: Promise<Input>; input: Input | null; users: number };

export class MediaPool {
  readonly #open: OpenMedia;
  /** Du moins récemment au plus récemment utilisé. */
  readonly #entries = new Map<string, Entry>();
  #disposed = false;

  constructor(open: OpenMedia) {
    this.#open = open;
  }

  readonly openFile = (asset: MediaAsset): Promise<Blob> => this.#open(asset.storageKey);

  async acquire(asset: MediaAsset): Promise<Lease<Input>> {
    if (this.#disposed) throw aborted();
    const key = asset.storageKey;
    const entry: Entry = this.#entries.get(key) ?? {
      opening: this.openFile(asset).then(openInput),
      input: null,
      users: 0,
    };
    // Remis en fin de liste : c'est le plus récemment utilisé.
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    entry.users++;
    let input: Input;
    try {
      input = await entry.opening;
    } catch (error) {
      // Un échec n'est pas conservé : le fichier peut être retrouvé ensuite.
      if (this.#entries.get(key) === entry) this.#entries.delete(key);
      throw error;
    }
    entry.input = input;
    if (this.#disposed) {
      input.dispose();
      throw aborted();
    }
    this.#trim();
    let released = false;
    return {
      value: input,
      release: () => {
        if (released) return;
        released = true;
        entry.users--;
        this.#trim();
      },
    };
  }

  #trim(): void {
    const idle = [...this.#entries].filter(([, entry]) => entry.users === 0);
    for (const [key, entry] of idle.slice(0, Math.max(0, idle.length - MAX_IDLE))) {
      this.#entries.delete(key);
      entry.input?.dispose();
    }
  }

  dispose(): void {
    this.#disposed = true;
    for (const entry of this.#entries.values()) entry.input?.dispose();
    this.#entries.clear();
  }
}
