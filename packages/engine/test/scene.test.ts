import type { MediaClip, Project } from "@realmaker/contracts";
import { readFlash, readFrameNumber, SYNTHETIC_VIDEOS } from "@realmaker/fixtures";
import { BufferTarget, CanvasSource, Output, Quality, WebMOutputFormat } from "mediabunny";
import { afterEach, describe, expect, test } from "vitest";
import { SceneRenderer } from "../src/render/scene.ts";
import { FRAME_TOLERANCE_US, frameCount, frameTimeUs } from "../src/timeline.ts";
import { asset, mediaClip, openMedia, pixelsOf, projectOf } from "./helpers.ts";
import bFramesUrl from "./media/images-b.mp4?url";

const S = 1_000_000;
let scene: SceneRenderer | undefined;
afterEach(() => scene?.dispose());

const open = (project: Project, openFile = openMedia) => {
  scene = new SceneRenderer(project, openFile);
  return scene;
};
const shot = async (renderer: SceneRenderer, timeUs: number) => {
  await renderer.render(timeUs);
  return pixelsOf(renderer.canvas, renderer.canvas.width, renderer.canvas.height);
};
const pixel = ({ data, width }: ImageData, x: number, y: number) => [
  ...data.slice((y * width + x) * 4, (y * width + x) * 4 + 3),
];
const COVER = { x: 0.5, y: 0.5, scale: 1, rotationDeg: 0, opacity: 1, fit: "cover" } as const;
const CONTAIN = { ...COVER, fit: "contain" } as const;

/** Clip portant sur tout le média, dans un projet à ses dimensions. */
const whole = (id: string, fps = { num: 30, den: 1 }, clip: Partial<MediaClip> = {}) => {
  const { width, height, durationUs } = asset(id);
  return projectOf([mediaClip({ id: "a", startUs: 0, mediaId: id, durationUs: durationUs ?? S, ...clip })], {
    width: width ?? 640,
    height: height ?? 360,
    fps,
  });
};

describe("image exacte", () => {
  for (const video of SYNTHETIC_VIDEOS) {
    test(`${video.id} : chaque image, à sa cadence puis à 30 i/s`, async () => {
      for (const fps of [video.fps, { num: 30, den: 1 }]) {
        const project = whole(video.id, fps);
        const renderer = open(project);
        const read: number[] = [];
        const expected: number[] = [];
        for (let index = 0; index < frameCount(project); index++) {
          const timeUs = frameTimeUs(index, fps);
          read.push(readFrameNumber(await shot(renderer, timeUs)));
          // Référence indépendante du code testé : parcours naïf des heures d'image.
          let source = 0;
          while (source + 1 < video.frames && frameTimeUs(source + 1, video.fps) <= timeUs + FRAME_TOLERANCE_US)
            source++;
          // À la limite exacte de la tolérance, l'arrondi du fichier décide : les deux voisines sont justes.
          const tie = Math.abs(frameTimeUs(source, video.fps) - timeUs - FRAME_TOLERANCE_US) < 20;
          expected.push(tie && read.at(-1) === source - 1 ? source - 1 : source);
        }
        expect(read).toEqual(expected);
        if (fps === video.fps) expect(read).toEqual(Array.from({ length: video.frames }, (_, i) => i));
        renderer.dispose();
      }
    });
  }

  test("déplacements quelconques, en avant et en arrière", async () => {
    const renderer = open(whole("mire"));
    for (const index of [150, 3, 4, 90, 89, 0, 179, 30, 29, 60, 61, 178]) {
      expect(readFrameNumber(await shot(renderer, frameTimeUs(index, { num: 30, den: 1 })))).toBe(index);
    }
  });

  test("coupes : départ dans la source, clip divisé, trou et retour en arrière", async () => {
    const project = projectOf([
      mediaClip({ id: "a", startUs: 0, durationUs: S, sourceInUs: 2 * S }),
      mediaClip({ id: "b", startUs: S, durationUs: S, sourceInUs: 3 * S }), // Suite exacte de « a ».
      mediaClip({ id: "c", startUs: 2 * S, durationUs: S, sourceInUs: 0 }),
      mediaClip({ id: "d", startUs: 4 * S, durationUs: S, mediaId: "mire-h264", sourceInUs: S }),
    ]);
    const renderer = open(project);
    for (let index = 0; index < 150; index++) {
      const pixels = await shot(renderer, frameTimeUs(index, project.canvas.fps));
      const expected =
        index < 60
          ? 60 + index
          : index < 90
            ? index - 60
            : index < 120
              ? 0
              : 25 + Math.floor(((index - 120) * 25) / 30);
      expect(readFrameNumber(pixels), `image ${index}`).toBe(expected);
      if (index >= 90 && index < 120) expect(Math.max(...pixel(pixels, 320, 20)), "fond").toBe(0);
    }
  });

  test("images B, cadence variable et son AAC (fichier de x264)", async () => {
    const file = await (await fetch(bFramesUrl)).blob();
    const project = whole("mire", undefined, { durationUs: 2_966_667 });
    const renderer = open(project, async () => file);
    // Images retirées à la fabrication : la précédente reste affichée. Voir test/media/LISEZMOI.md.
    const kept = (n: number) => n % 7 !== 3 && n % 11 !== 5;
    const read: number[] = [];
    const expected: number[] = [];
    for (let index = 0; index < 89; index++) {
      read.push(readFrameNumber(await shot(renderer, frameTimeUs(index, project.canvas.fps))));
      expected.push(kept(index) ? index : kept(index - 1) ? index - 1 : index - 2);
    }
    expect(read).toEqual(expected);
  });

  test("cadence irrégulière : l'heure de chaque image est respectée", async () => {
    const timesUs = [0, 20_000, 200_000, 216_000, 233_000, 700_000, 1_100_000];
    const canvas = new OffscreenCanvas(320, 180);
    const context = canvas.getContext("2d");
    const output = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() });
    const source = new CanvasSource(canvas, { codec: "vp9", quality: new Quality(500_000) });
    output.addVideoTrack(source);
    await output.start();
    for (const [index, timeUs] of timesUs.entries()) {
      if (context) context.fillStyle = `rgb(${index * 40} 0 0)`;
      context?.fillRect(0, 0, 320, 180);
      await source.add(timeUs / 1e6, ((timesUs[index + 1] ?? 1_500_000) - timeUs) / 1e6);
    }
    await output.finalize();
    const file = new Blob([output.target.buffer ?? new ArrayBuffer(0)]);
    const renderer = open(whole("mire", { num: 60, den: 1 }, { durationUs: 1_500_000 }), async () => file);
    for (let timeUs = 0; timeUs < 1_500_000; timeUs += 16_667) {
      const expected = timesUs.findLastIndex((t) => t <= timeUs + FRAME_TOLERANCE_US);
      const [red = 0] = pixel(await shot(renderer, timeUs), 320, 180);
      expect(Math.round(red / 40), `à ${timeUs} µs`).toBe(expected);
    }
  });
});

describe("cadrage", () => {
  test("la rotation du téléphone est appliquée : haut en haut, droite à droite", async () => {
    const pixels = await shot(open(whole("mire-telephone")), 0);
    expect(readFrameNumber(pixels)).toBe(0);
    expect(readFlash(pixels)).toBe(true);
    // Première barre grise à gauche, dernière barre bleue à droite, sous l'éclair.
    expect(pixel(pixels, 10, 150).every((c) => Math.abs(c - 0xc0) < 12)).toBe(true);
    const [red = 255, green = 255, blue = 0] = pixel(pixels, 350, 150);
    expect(blue).toBeGreaterThan(170);
    expect(Math.max(red, green)).toBeLessThan(20);
  });

  test("contain laisse voir le fond, cover remplit le cadre", async () => {
    const clip = (fit: typeof COVER | typeof CONTAIN) =>
      projectOf([mediaClip({ id: "a", startUs: 0, mediaId: "mire-muette", transform: fit })], {
        background: "#ff0000",
      });
    const contain = await shot(open(clip(CONTAIN)), 0);
    // Carré de 360 centré dans 640 : bandes de 140 pixels.
    expect(pixel(contain, 138, 180)).toEqual([255, 0, 0]);
    expect(pixel(contain, 501, 180)).toEqual([255, 0, 0]);
    expect(pixel(contain, 145, 20).every((c) => Math.abs(c - 0xc0) < 12)).toBe(true);
    scene?.dispose();
    const cover = await shot(open(clip(COVER)), 0);
    expect(pixel(cover, 2, 180).every((c) => Math.abs(c - 0xc0) < 12)).toBe(true);
    // Haut coupé : la ligne du milieu, elle, ne bouge pas.
    expect(pixel(cover, 638, 180)[2]).toBeGreaterThan(170);
  });
});

describe("couleurs", () => {
  const BARS = [0xc0c0c0, 0xc0c000, 0x00c0c0, 0x00c000, 0xc000c0, 0xc00000, 0x0000c0];
  for (const id of ["image", "mire", "mire-h264"]) {
    test(`${id} : barres fidèles à la source`, async () => {
      const pixels = await shot(open(whole(id, undefined, { durationUs: S })), 0);
      const gap = BARS.map((bar, i) => {
        const [red = 0, green = 0, blue = 0] = pixel(pixels, Math.round(((i + 0.5) * 640) / 7), i === 6 ? 80 : 30);
        return Math.max(
          Math.abs(red - (bar >> 16)),
          Math.abs(green - ((bar >> 8) & 255)),
          Math.abs(blue - (bar & 255)),
        );
      });
      expect(Math.max(...gap)).toBeLessThanOrEqual(id === "image" ? 0 : 8);
    });
  }
});

describe("robustesse", () => {
  test("contexte WebGL perdu : recréé, avec la même image", async () => {
    const renderer = open(whole("mire"));
    const before = await shot(renderer, S);
    renderer.canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
    expect(renderer.contextLost).toBe(true);
    const after = await shot(renderer, S);
    expect(renderer.contextLost).toBe(false);
    expect(after.data).toEqual(before.data);
    expect(readFrameNumber(await shot(renderer, 2 * S))).toBe(60);
  });

  test("fichier déplacé : erreur claire, puis reprise quand il est retrouvé", async () => {
    let missing = true;
    const renderer = open(whole("mire"), async (key) => {
      if (missing) throw Object.assign(new Error("absent"), { name: "NotFoundError" });
      return openMedia(key);
    });
    await expect(renderer.render(0)).rejects.toThrow("absent");
    missing = false;
    expect(readFrameNumber(await shot(renderer, S))).toBe(30);
  });
});
