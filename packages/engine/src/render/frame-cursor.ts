/** Avance dans une vidéo et donne l'image exacte à un instant de la source. */
import type { MediaAsset } from "@realmaker/contracts";
import { EncodedPacketSink, type Input, type VideoSample, VideoSampleSink } from "mediabunny";
import { aborted } from "../errors.ts";
import { type Lease, type MediaPool, videoTrackOf } from "../media/pool.ts";
import { FRAME_TOLERANCE_US } from "../timeline.ts";

/** Au-delà, vérifier s'il est plus court de repartir d'une image clé que de tout décoder. */
const LONG_JUMP_US = 500_000;

type Source = { lease: Lease<Input>; frames: VideoSampleSink; packets: EncodedPacketSink };

/**
 * mediabunny livre les images dans l'ordre d'affichage (images B comprises) et borne ses files.
 * Le curseur garde ouvertes au plus deux images : l'actuelle, et la suivante qui prouve qu'elle est actuelle.
 */
export class FrameCursor {
  readonly #pool: MediaPool;
  readonly asset: MediaAsset;
  #source: Promise<Source> | null = null;
  #iterator: AsyncGenerator<VideoSample, void, unknown> | null = null;
  #current: VideoSample | null = null;
  #next: VideoSample | null = null;
  /** Plus petit instant pour lequel `#current` est la bonne image. */
  #validFromUs = 0;
  #queue: Promise<unknown> = Promise.resolve();
  #closed = false;

  constructor(pool: MediaPool, asset: MediaAsset) {
    this.#pool = pool;
    this.asset = asset;
  }

  /** L'image reste la propriété du curseur : valable jusqu'au prochain appel, ne pas la fermer. */
  frameAt(sourceUs: number): Promise<VideoSample | null> {
    const run = this.#queue.then(() => this.#advance(sourceUs + FRAME_TOLERANCE_US));
    this.#queue = run.catch(() => {});
    return run;
  }

  async #advance(targetUs: number): Promise<VideoSample | null> {
    if (this.#closed) throw aborted();
    this.#source ??= this.#openSource();
    const source = await this.#source.catch((error) => {
      this.#source = null; // Le fichier peut être retrouvé ensuite.
      throw error;
    });
    if (this.#closed) throw aborted();

    if (this.#iterator && (await this.#mustRestart(source, targetUs))) this.#stop();
    if (!this.#iterator) {
      this.#iterator = source.frames.samples(targetUs / 1e6);
      this.#current = await this.#pull();
      this.#validFromUs = Math.min(targetUs, this.#current ? this.#current.timestamp * 1e6 : targetUs);
    }
    while (true) {
      this.#next ??= await this.#pull();
      if (!this.#next || this.#next.timestamp * 1e6 > targetUs) return this.#current;
      this.#current?.close();
      this.#current = this.#next;
      this.#next = null;
      this.#validFromUs = this.#current.timestamp * 1e6;
    }
  }

  async #mustRestart(source: Source, targetUs: number): Promise<boolean> {
    if (!this.#current || targetUs < this.#validFromUs) return true;
    const currentUs = this.#current.timestamp * 1e6;
    if (targetUs - currentUs < LONG_JUMP_US) return false;
    const key = await source.packets.getKeyPacket(targetUs / 1e6, { metadataOnly: true });
    return key !== null && key.timestamp * 1e6 > (this.#next?.timestamp ?? this.#current.timestamp) * 1e6;
  }

  async #openSource(): Promise<Source> {
    const lease = await this.#pool.acquire(this.asset);
    try {
      const track = await videoTrackOf(lease.value);
      return { lease, frames: new VideoSampleSink(track), packets: new EncodedPacketSink(track) };
    } catch (error) {
      lease.release();
      throw error;
    }
  }

  async #pull(): Promise<VideoSample | null> {
    const result = await this.#iterator?.next();
    const sample = result?.value ?? null;
    if (this.#closed) {
      sample?.close();
      throw aborted();
    }
    return sample;
  }

  #stop(): void {
    void this.#iterator?.return();
    this.#iterator = null;
    this.#current?.close();
    this.#next?.close();
    this.#current = null;
    this.#next = null;
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#stop();
    void this.#source?.then(
      ({ lease }) => lease.release(),
      () => {},
    );
  }
}
