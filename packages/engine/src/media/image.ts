import { AppError } from "@realmaker/contracts";

/** Au-delà, une photo de téléphone (48 Mpx) occuperait 190 Mo et dépasserait la taille de texture de certains mobiles. */
const MAX_SIDE = 4096;

/** Décode une image fixe, orientée selon ses métadonnées. */
export async function decodeImage(file: Blob, maxSide = MAX_SIDE): Promise<ImageBitmap> {
  const options: ImageBitmapOptions = { imageOrientation: "from-image", premultiplyAlpha: "premultiply" };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, options);
  } catch (error) {
    throw new AppError("MEDIA_UNSUPPORTED", "Image illisible", { cause: error });
  }
  const scale = maxSide / Math.max(bitmap.width, bitmap.height);
  if (scale >= 1) return bitmap;
  try {
    return await createImageBitmap(bitmap, {
      premultiplyAlpha: "premultiply",
      resizeWidth: Math.max(1, Math.round(bitmap.width * scale)),
      resizeHeight: Math.max(1, Math.round(bitmap.height * scale)),
      resizeQuality: "high",
    });
  } finally {
    bitmap.close();
  }
}
