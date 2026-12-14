import fs from "node:fs";
import path from "node:path";
import { isSafeImageFilename, resolveInsideDir } from "./safePath.js";

export function portraitsDir(): string {
  return path.join(path.dirname(path.resolve(process.env.DATABASE_PATH ?? "../data/app.db")), "portraits");
}

export const ALLOWED_PORTRAIT_MIME_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export const MAX_PORTRAIT_BYTES = 5 * 1024 * 1024;

function ensureDir() {
  fs.mkdirSync(portraitsDir(), { recursive: true });
}

/** Detect image type from magic bytes; ignores client-declared MIME. */
export function detectImageMime(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  if (buffer.length >= 6) {
    const header = buffer.toString("ascii", 0, 6);
    if (header === "GIF87a" || header === "GIF89a") return "image/gif";
  }
  return null;
}

export function savePortrait(characterId: number, buffer: Buffer, _mimetype?: string): string {
  // Prefer magic-byte detection over the client-declared MIME type.
  const detected = detectImageMime(buffer);
  if (!detected) {
    throw new Error("Unsupported or invalid image file");
  }
  const ext = ALLOWED_PORTRAIT_MIME_TYPES[detected];

  ensureDir();
  removePortraitFile(characterId);

  const filename = `${characterId}.${ext}`;
  const file = resolveInsideDir(portraitsDir(), filename);
  if (!file) throw new Error("Invalid portrait filename");
  fs.writeFileSync(file, buffer);
  return filename;
}

export function removePortraitFile(characterId: number) {
  for (const ext of Object.values(ALLOWED_PORTRAIT_MIME_TYPES)) {
    const p = resolveInsideDir(portraitsDir(), `${characterId}.${ext}`);
    if (p && fs.existsSync(p)) fs.unlinkSync(p);
  }
}

/**
 * Path of a portrait file inside the portraits directory.
 * Unsafe names (traversal, absolute paths) resolve to a nonexistent sentinel
 * so callers that check `existsSync` respond with 404 instead of reading outside the dir.
 */
export function portraitFilePath(filename: string): string {
  return resolveInsideDir(portraitsDir(), filename) ?? path.join(portraitsDir(), ".rejected");
}

export function mimeTypeForFilename(filename: string): string {
  const ext = filename.split(".").pop();
  const found = Object.entries(ALLOWED_PORTRAIT_MIME_TYPES).find(([, e]) => e === ext);
  return found ? found[0] : "application/octet-stream";
}

/** Same storage dir as character portraits, but the caller controls the full basename
 * (e.g. "content-53", "npc-12") so different tables' ids can't collide on one filename. */
export function saveGeneratedImage(basename: string, buffer: Buffer): string {
  const detected = detectImageMime(buffer);
  if (!detected) {
    throw new Error("Unsupported or invalid image file");
  }
  const filename = `${basename}.${ALLOWED_PORTRAIT_MIME_TYPES[detected]}`;
  if (!isSafeImageFilename(filename)) {
    throw new Error("Invalid image name");
  }
  ensureDir();
  for (const ext of Object.values(ALLOWED_PORTRAIT_MIME_TYPES)) {
    const previous = resolveInsideDir(portraitsDir(), `${basename}.${ext}`);
    if (previous && fs.existsSync(previous)) fs.unlinkSync(previous);
  }
  const file = resolveInsideDir(portraitsDir(), filename);
  if (!file) throw new Error("Invalid image name");
  fs.writeFileSync(file, buffer);
  return filename;
}

export function removeGeneratedImage(filename: string | null) {
  if (!filename) return;
  const p = resolveInsideDir(portraitsDir(), filename);
  if (p && fs.existsSync(p)) fs.unlinkSync(p);
}
