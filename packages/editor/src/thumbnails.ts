/** Vignettes en adresses `data:`, calculées une seule fois par média et par seconde de source. */
import type { MediaAsset, MediaReader } from "@realmaker/contracts";
import { useEffect, useState } from "react";
import { errorCode } from "./i18n/index.tsx";

export type Thumbnail = { url?: string; missing?: boolean };

export type Thumbnails = ReturnType<typeof createThumbnails>;

export function createThumbnails(media: MediaReader, height: number) {
  const done = new Map<string, Thumbnail>();
  const pending = new Map<string, Promise<Thumbnail>>();
  const key = (asset: MediaAsset, atUs: number) => `${asset.id}:${asset.storageKey}:${Math.floor(atUs / 1e6)}`;

  async function render(asset: MediaAsset, atUs: number): Promise<Thumbnail> {
    try {
      const bitmap = await media.thumbnail(asset, atUs, height);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
      bitmap.close();
      return { url: canvas.toDataURL() };
    } catch (error) {
      // Sans vignette, le clip reste utilisable ; seul un fichier disparu est signalé.
      return { missing: errorCode(error) === "MEDIA_NOT_FOUND" };
    }
  }

  return {
    peek: (asset: MediaAsset, atUs: number) => done.get(key(asset, atUs)),
    load(asset: MediaAsset, atUs: number): Promise<Thumbnail> {
      const id = key(asset, atUs);
      const known = done.get(id);
      if (known) return Promise.resolve(known);
      let request = pending.get(id);
      if (!request) {
        request = render(asset, atUs).then((result) => {
          done.set(id, result);
          pending.delete(id);
          return result;
        });
        pending.set(id, request);
      }
      return request;
    },
  };
}

/** Rien pour un son, ni tant que la vignette n'est pas prête. */
export function useThumbnail(thumbnails: Thumbnails, asset: MediaAsset | undefined, atUs: number): Thumbnail {
  const visual = asset && asset.kind !== "audio" ? asset : undefined;
  const [, setVersion] = useState(0);
  const cached = visual ? thumbnails.peek(visual, atUs) : undefined;
  useEffect(() => {
    if (!visual || cached) return;
    let alive = true;
    void thumbnails.load(visual, atUs).then(() => {
      if (alive) setVersion((v) => v + 1);
    });
    return () => {
      alive = false;
    };
  }, [thumbnails, visual, atUs, cached]);
  return cached ?? {};
}
