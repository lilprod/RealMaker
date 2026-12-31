/**
 * Services factices, habillés pour qu'on voie quelque chose : l'aperçu et les vignettes dessinent la mire
 * des fixtures, l'export prend quelques secondes. Rien n'est décodé ni encodé.
 */
import { AppError, type PreviewPlayer, type Project, type Services } from "@realmaker/contracts";
import {
  createFakeExporter,
  createFakeMediaReader,
  createFakePlatform,
  createFakePreviewPlayer,
  createFakeServices,
  drawFrame,
  type FakePlatformOptions,
  wavBlob,
} from "@realmaker/fixtures";

/** Ce que rendrait le sélecteur de fichiers. */
export const demoFiles = (): NonNullable<FakePlatformOptions["picked"]> => [
  { name: "plage.webm", kind: "video", file: new Blob(["video factice"], { type: "video/webm" }) },
  {
    name: "ambiance.wav",
    kind: "audio",
    file: wavBlob({ data: new Float32Array(480), sampleRate: 48_000, channels: 1 }),
  },
];

function drawingPreview(): PreviewPlayer {
  const clock = createFakePreviewPlayer();
  let canvas: HTMLCanvasElement | undefined;
  clock.onTime((timeUs) => {
    const context = canvas?.getContext("2d");
    if (canvas && context) drawFrame(context, canvas, Math.floor((timeUs * 30) / 1e6), timeUs);
  });
  return {
    ...clock,
    attach(element) {
      canvas = element;
    },
  };
}

export type DemoOptions = FakePlatformOptions & {
  fail?: "list" | "export" | "save" | null | undefined;
  /** Durée de chacune des vingt étapes de l'export. */
  exportStepMs?: number;
};

export function createDemoServices(options: DemoOptions = {}): Services {
  const { fail, exportStepMs = 300, ...platformOptions } = options;
  const platform = createFakePlatform({ picked: demoFiles(), ...platformOptions });
  if (fail === "list")
    platform.projects.list = async () => {
      throw new AppError("PERMISSION_DENIED", "démonstration");
    };
  if (fail === "save")
    platform.projects.save = async () => {
      throw new AppError("STORAGE_FULL", "démonstration");
    };
  const reader = createFakeMediaReader();
  const exporter = createFakeExporter();
  return createFakeServices({
    platform,
    preview: drawingPreview(),
    media: {
      ...reader,
      async thumbnail(asset, atUs, height) {
        const width = Math.max(1, Math.round((height * (asset.width ?? 16)) / (asset.height ?? 9)));
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext("2d");
        if (context) drawFrame(context, canvas, Math.floor((atUs * 30) / 1e6), atUs);
        return canvas.transferToImageBitmap();
      },
    },
    exporter: {
      supported: exporter.supported,
      async export(_project: Project, _settings, output, { signal, onProgress }) {
        const writer = output.getWriter();
        try {
          for (let step = 1; step <= 20; step++) {
            await new Promise((resolve) => setTimeout(resolve, exportStepMs));
            if (signal?.aborted) throw new AppError("ABORTED", "Export annulé");
            if (fail === "export" && step === 8) throw new AppError("STORAGE_FULL", "démonstration");
            await writer.write({ position: step, data: new Uint8Array(1) });
            onProgress?.(step / 20);
          }
          await writer.close();
        } catch (error) {
          await writer.abort(error).catch(() => {});
          throw error;
        }
      },
    },
  });
}
