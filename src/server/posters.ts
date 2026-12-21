import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export const MAX_LOCAL_POSTER_BYTES = 5 * 1024 * 1024;
export const LOCAL_POSTER_URL_PREFIX = "/api/v1/posters/";

export const ALLOWED_POSTER_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
] as const;

type DetectedImageFormat = {
  ext: "jpg" | "png" | "webp" | "gif" | "avif";
  contentType: (typeof ALLOWED_POSTER_MIME_TYPES)[number];
};

const SAFE_FILENAME_RE = /^[a-f0-9-]+\.(jpg|png|webp|gif|avif)$/;

const EXT_TO_MIME: Record<string, (typeof ALLOWED_POSTER_MIME_TYPES)[number]> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

export function getPostersDir(databasePath: string): string {
  return resolve(dirname(resolve(databasePath)), "posters");
}

export function localPosterUrl(filename: string): string {
  return `${LOCAL_POSTER_URL_PREFIX}${encodeURIComponent(filename)}`;
}

export function isValidLocalPosterFilename(filename: string): boolean {
  return SAFE_FILENAME_RE.test(filename);
}

export function detectImageFormat(buffer: Buffer): DetectedImageFormat | null {
  if (buffer.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: "png", contentType: "image/png" };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", contentType: "image/webp" };
  }

  // GIF87a / GIF89a
  const gifSig = buffer.subarray(0, 6).toString("ascii");
  if (gifSig === "GIF87a" || gifSig === "GIF89a") {
    return { ext: "gif", contentType: "image/gif" };
  }

  // AVIF: ISO BMFF box with 'ftyp' + brand 'avif' or 'avis'
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    const major = buffer.subarray(8, 12).toString("ascii");
    if (major === "avif" || major === "avis") {
      return { ext: "avif", contentType: "image/avif" };
    }
    const headerSlice = buffer
      .subarray(8, Math.min(buffer.length, 64))
      .toString("ascii");
    if (headerSlice.includes("avif") || headerSlice.includes("avis")) {
      return { ext: "avif", contentType: "image/avif" };
    }
  }

  return null;
}

export async function saveLocalPoster(
  postersDir: string,
  buffer: Buffer,
): Promise<{ filename: string; contentType: string }> {
  if (buffer.length === 0) {
    throw new Error("Image file is empty");
  }
  if (buffer.length > MAX_LOCAL_POSTER_BYTES) {
    throw new Error("Image exceeds 5 MB limit");
  }

  const detected = detectImageFormat(buffer);
  if (!detected) {
    throw new Error(
      "Unsupported image format. Upload PNG, JPEG, WebP, GIF, or AVIF.",
    );
  }

  await mkdir(postersDir, { recursive: true });
  const filename = `${randomUUID()}.${detected.ext}`;
  const targetPath = join(postersDir, filename);
  await writeFile(targetPath, buffer);
  return { filename, contentType: detected.contentType };
}

export async function readLocalPoster(
  postersDir: string,
  filename: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!isValidLocalPosterFilename(filename)) {
    return null;
  }
  const ext = filename.slice(filename.lastIndexOf(".") + 1);
  const contentType = EXT_TO_MIME[ext];
  if (!contentType) return null;

  try {
    const buffer = await readFile(join(postersDir, filename));
    return { buffer, contentType };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function deleteLocalPosterFile(
  postersDir: string,
  filename: string | null | undefined,
): Promise<void> {
  if (!filename || !isValidLocalPosterFilename(filename)) return;
  await rm(join(postersDir, filename), { force: true });
}
