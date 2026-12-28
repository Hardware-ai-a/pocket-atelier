import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { MAX_UPLOAD_BYTES, UPLOAD_DIR } from "./config.js";

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
]);

export interface StoredUpload {
  filename: string;
  url: string;
  bytes: number;
  width: number;
  height: number;
}

export async function compressAndStore(buffer: Buffer, mimeType: string | undefined): Promise<StoredUpload> {
  if (buffer.byteLength === 0) {
    throw Object.assign(new Error("Empty upload"), { statusCode: 400 });
  }
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw Object.assign(new Error("Image exceeds 5 MB limit"), { statusCode: 413 });
  }
  if (mimeType && !ALLOWED_MIME.has(mimeType.toLowerCase()) && mimeType !== "application/octet-stream") {
    throw Object.assign(new Error("Unsupported image type"), { statusCode: 415 });
  }

  let pipeline = sharp(buffer, { failOn: "truncated", limitInputPixels: 40_000_000 }).rotate();
  const meta = await pipeline.metadata();
  if (!meta.format) {
    throw Object.assign(new Error("File is not a readable image"), { statusCode: 415 });
  }

  pipeline = pipeline.resize({
    width: 1920,
    height: 1920,
    fit: "inside",
    withoutEnlargement: true,
  });

  const output = await pipeline.webp({ quality: 80, effort: 4 }).toBuffer({ resolveWithObject: true });
  const filename = `${randomBytes(12).toString("hex")}.webp`;
  await writeFile(join(UPLOAD_DIR, filename), output.data);

  return {
    filename,
    url: `/uploads/${filename}`,
    bytes: output.data.byteLength,
    width: output.info.width,
    height: output.info.height,
  };
}

export function isSafeUploadFilename(filename: string): boolean {
  return /^[a-f0-9]{24}\.webp$/.test(filename);
}
