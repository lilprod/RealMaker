import type { ExportSettings } from "@realmaker/contracts";

export type PresetId = "social" | "best" | "light";
export type Preset = { id: PresetId; settings: ExportSettings };

/** Petit côté du « fichier léger ». */
const LIGHT_SIDE = 720;

const even = (value: number) => Math.round(value / 2) * 2;

/** `supported` va du meilleur au plus compatible. Vide : rien n'est encodable sur cet appareil. */
export function presets(supported: readonly ExportSettings[]): Preset[] {
  const [best] = supported;
  if (!best) return [];
  const compatible = supported.find((s) => s.container === "mp4" && s.videoCodec === "h264") ?? best;
  const { width, height } = compatible.size;
  const ratio = Math.min(1, LIGHT_SIDE / Math.min(width, height));
  return [
    { id: "social", settings: compatible },
    { id: "best", settings: { ...best, videoBitrate: Math.round(best.videoBitrate * 1.5) } },
    {
      id: "light",
      settings: {
        ...compatible,
        size: { width: even(width * ratio), height: even(height * ratio) },
        videoBitrate: Math.round(compatible.videoBitrate * 0.4),
        audioBitrate: Math.min(compatible.audioBitrate, 128_000),
      },
    },
  ];
}
