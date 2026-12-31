import type { MediaAsset, PcmChunk } from "@realmaker/contracts";
import { beepSample, readFrameNumber, SYNTHETIC_VIDEOS, wavBlob } from "@realmaker/fixtures";
import { describe, expect, test } from "vitest";
import { createMediaReader, createProvisionalAudioRenderer } from "../src/index.ts";
import { contiguous, mixChannels } from "../src/media/pcm.ts";
import { asset, beepOnsets, mediaClip, openMedia, pixelsOf, projectOf } from "./helpers.ts";
import bFramesUrl from "./media/images-b.mp4?url";

const S = 1_000_000;
const media = createMediaReader({ openMedia });
const STEREO = { sampleRate: 48_000, channels: 2 };

async function collect(chunks: AsyncIterable<PcmChunk>) {
  const list: PcmChunk[] = [];
  for await (const chunk of chunks) list.push(chunk);
  const frames = list.reduce((sum, { data, channels }) => sum + data.length / channels, 0);
  const contiguousTimes = list.every((chunk, i) => {
    const before = list.slice(0, i).reduce((sum, { data, channels }) => sum + data.length / channels, 0);
    return Math.abs(chunk.startUs - (list[0]?.startUs ?? 0) - (before * 1e6) / chunk.sampleRate) <= 1;
  });
  return { list, frames, contiguousTimes };
}
async function* from(list: PcmChunk[]) {
  yield* list;
}

describe("probe", () => {
  test("chaque média synthétique est décrit comme attendu", async () => {
    for (const id of [...SYNTHETIC_VIDEOS.map((v) => v.id), "bip", "image"]) {
      const { kind, width, height, hasAudio, durationUs, storageKey } = asset(id);
      const info = await media.probe(await openMedia(storageKey));
      expect(info, id).toMatchObject({ kind, width, height, hasAudio });
      if (durationUs === null) expect(info.durationUs).toBeNull();
      else expect(Math.abs((info.durationUs ?? 0) - durationUs), id).toBeLessThanOrEqual(1000);
    }
  });

  test("fichier illisible : MEDIA_UNSUPPORTED", async () => {
    await expect(media.probe(new Blob(["pas un média"]))).rejects.toMatchObject({ code: "MEDIA_UNSUPPORTED" });
    await expect(media.probe(new Blob([], { type: "image/png" }))).rejects.toMatchObject({ code: "MEDIA_UNSUPPORTED" });
  });
});

describe("readAudio", () => {
  test("plage exacte et bips datés, à 48 kHz stéréo et 16 kHz mono, pour chaque format", async () => {
    for (const id of ["mire", "mire-h264", "mire-telephone", "bip"]) {
      for (const format of [STEREO, { sampleRate: 16_000, channels: 1 }, { sampleRate: 44_100, channels: 2 }]) {
        const range = { startUs: 500_000, endUs: 3_700_000 };
        const { list, frames, contiguousTimes } = await collect(media.readAudio(asset(id), range, format));
        expect(frames, id).toBe((3.2 * format.sampleRate) | 0);
        expect(list[0]?.startUs).toBe(500_000);
        expect(contiguousTimes).toBe(true);
        const beeps = await beepOnsets(from(list));
        expect(beeps, id).toHaveLength(3);
        beeps.forEach((beep, i) => {
          expect(Math.abs(beep - (i + 1) * S), `${id} à ${format.sampleRate}`).toBeLessThan(1500);
        });
      }
    }
  });

  test("AAC d'un MP4 : l'amorce de l'encodeur est retirée", async () => {
    const aac = createMediaReader({ openMedia: async () => (await fetch(bFramesUrl)).blob() });
    const { list } = await collect(aac.readAudio(asset("mire"), { startUs: 0, endUs: 2_900_000 }, STEREO));
    const beeps = await beepOnsets(from(list));
    expect(beeps).toHaveLength(3);
    // Non retirée, elle décalerait tout de 21 ms (1024 échantillons).
    beeps.forEach((beep, i) => {
      expect(Math.abs(beep - i * S), String(beeps)).toBeLessThan(3000);
    });
  });

  test("au-delà de la source : silence, sans raccourcir la plage", async () => {
    const { list, frames } = await collect(media.readAudio(asset("bip"), { startUs: 5.5 * S, endUs: 8 * S }, STEREO));
    expect(frames).toBe(2.5 * 48_000);
    expect(list.at(-1)?.data.every((v) => v === 0)).toBe(true);
  });

  test("changement de cadence : même signal à 1 % près, sans craquement entre les blocs", async () => {
    const rate = 44_100;
    const tone = (timeS: number) => 0.5 * Math.sin(2 * Math.PI * 1000 * timeS);
    const data = Float32Array.from({ length: rate * 2 }, (_, i) => tone(i / rate));
    const file = wavBlob({ data, sampleRate: rate, channels: 1 });
    const reader = createMediaReader({ openMedia: async () => file });
    for (const sampleRate of [48_000, 16_000]) {
      const range = { startUs: 300_000, endUs: 1_700_000 };
      const { list } = await collect(reader.readAudio(asset("bip"), range, { sampleRate, channels: 1 }));
      let worst = 0;
      let index = 0;
      for (const chunk of list)
        for (const value of chunk.data) worst = Math.max(worst, Math.abs(value - tone(0.3 + index++ / sampleRate)));
      expect(worst, `${sampleRate} Hz`).toBeLessThan(0.005);
    }
  });

  test("annulation : ABORTED", async () => {
    const controller = new AbortController();
    const read = async () => {
      for await (const _ of media.readAudio(asset("bip"), { startUs: 0, endUs: 6 * S }, STEREO, controller.signal))
        controller.abort();
    };
    await expect(read()).rejects.toMatchObject({ code: "ABORTED" });
  });

  test("raccord des blocs : petit écart absorbé, vrai trou rempli, recouvrement coupé", async () => {
    const chunk = (startUs: number, value: number): PcmChunk => ({
      startUs,
      sampleRate: 1000,
      channels: 1,
      data: new Float32Array(100).fill(value),
    });
    const join = async (chunks: PcmChunk[], frames: number) => {
      const out: number[] = [];
      const options = { startUs: 0, frames, sampleRate: 1000, channels: 1 };
      for await (const data of contiguous(from(chunks), options)) out.push(...data);
      return out;
    };
    const jitter = await join([chunk(0, 1), chunk(102_000, 2)], 200);
    expect([jitter.length, jitter[99], jitter[100]]).toEqual([200, 1, 2]);
    const gap = await join([chunk(0, 1), chunk(150_000, 2)], 300);
    expect([gap.length, gap[120], gap[150], gap[260]]).toEqual([300, 0, 2, 0]);
    const overlap = await join([chunk(-50_000, 1), chunk(20_000, 2)], 120);
    expect([overlap.length, overlap[49], overlap[50]]).toEqual([120, 1, 2]);
  });

  test("mélange de canaux", () => {
    expect([...mixChannels(new Float32Array([1, 0, 0.5, 0.5]), 2, 1)]).toEqual([0.5, 0.5]);
    expect([...mixChannels(new Float32Array([1, 2]), 1, 2)]).toEqual([1, 1, 2, 2]);
    const [left = 0, right = 0] = mixChannels(new Float32Array([1, 0, 0, 0, 0, 0]), 6, 2);
    expect([left, right]).toEqual([1, 0]);
  });
});

test("miniature : bonne image, bonne taille, dans le bon sens", async () => {
  const phone = await media.thumbnail(asset("mire-telephone"), 2 * S, 320);
  expect([phone.width, phone.height]).toEqual([180, 320]);
  expect(readFrameNumber(pixelsOf(phone, 180, 320))).toBe(59);
  const still = await media.thumbnail(asset("image"), 0, 90);
  expect([still.width, still.height]).toEqual([160, 90]);
});

describe("rendu audio provisoire", () => {
  const renderer = createProvisionalAudioRenderer(media);
  const sound = { volume: 1, muted: false, fadeInUs: 0, fadeOutUs: 0, denoise: false };

  test("coupes et volume, à l'échantillon près", async () => {
    // Le WAV est exact : le résultat se compare à la formule du bip.
    const project = projectOf([
      mediaClip({ id: "a", startUs: 250_000, durationUs: S, sourceInUs: 900_000, mediaId: "mire" }),
    ]);
    project.tracks = [
      {
        kind: "audio",
        id: "son",
        name: "Son",
        hidden: false,
        locked: false,
        role: "effects",
        ducking: 0,
        clips: [
          {
            type: "audio",
            id: "b",
            mediaId: "bip",
            startUs: 250_000,
            durationUs: S,
            sourceInUs: 900_000,
            speed: 1,
            audio: { ...sound, volume: 0.5 },
          },
        ],
      },
    ];
    const { list, frames } = await collect(renderer.render(project, { startUs: 0, endUs: 2 * S }, STEREO));
    expect(frames).toBe(96_000);
    let worst = 0;
    let index = 0;
    for (const { data } of list)
      for (let i = 0; i < data.length; i += 2, index++) {
        const timeUs = (index * 1e6) / 48_000;
        const inside = index >= 12_000 && index < 60_000;
        const expected = inside ? 0.5 * beepSample(Math.round(timeUs - 250_000 + 900_000)) : 0;
        worst = Math.max(worst, Math.abs((data[i] ?? 0) - expected));
      }
    expect(worst).toBeLessThan(0.001);
  });

  test("muet, piste masquée et média sans son : silence", async () => {
    const silentClips: MediaAsset["id"][] = ["mire-muette", "image"];
    const project = projectOf([
      mediaClip({ id: "m", startUs: 0, audio: { ...sound, muted: true } }),
      ...silentClips.map((mediaId, i) => mediaClip({ id: `muet-${mediaId}`, startUs: (i + 1) * S, mediaId })),
    ]);
    const { list } = await collect(renderer.render(project, { startUs: 0, endUs: 3 * S }, STEREO));
    expect(list.every(({ data }) => data.every((v) => v === 0))).toBe(true);
  });
});
