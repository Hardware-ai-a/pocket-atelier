const MAX_BYTES = 1.5 * 1024 * 1024;
const MAX_EDGE = 1600;

export async function compressArtwork(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const types = ["image/webp", "image/jpeg"] as const;
  for (const type of types) {
    for (const quality of [0.86, 0.74, 0.62, 0.5]) {
      const blob = await canvasToBlob(canvas, type, quality);
      if (blob && blob.size <= MAX_BYTES) return blob;
    }
  }
  const fallback = await canvasToBlob(canvas, "image/jpeg", 0.42);
  if (!fallback) throw new Error("Could not compress image");
  if (fallback.size > MAX_BYTES) {
    throw new Error("Image is still larger than 1.5 MB after compression");
  }
  return fallback;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}
