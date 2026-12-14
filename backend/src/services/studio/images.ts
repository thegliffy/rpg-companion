import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { ALLOWED_PORTRAIT_MIME_TYPES, detectImageMime } from "../../lib/portraits.js";
import { resolveInsideDir } from "../../lib/safePath.js";
import { studioImageDir } from "../comfy/runtime.js";

export function saveStudioImage(buffer: Buffer): string {
  const mime = detectImageMime(buffer);
  if (!mime) throw new Error("ComfyUI returned a file that is not an image.");
  const filename = `${randomUUID()}.${ALLOWED_PORTRAIT_MIME_TYPES[mime]}`;
  fs.mkdirSync(studioImageDir(), { recursive: true });
  const file = resolveInsideDir(studioImageDir(), filename);
  if (!file) throw new Error("Invalid studio image name");
  fs.writeFileSync(file, buffer);
  return filename;
}

/**
 * Path of a studio image inside `data/studio/`.
 * Unsafe names resolve to a nonexistent sentinel so file routes cannot be walked
 * out of the directory via a crafted `studio_images.filename`.
 */
export function studioImagePath(filename: string): string {
  return resolveInsideDir(studioImageDir(), filename) ?? path.join(studioImageDir(), ".rejected");
}

export function removeStudioImageFile(filename: string) {
  const file = resolveInsideDir(studioImageDir(), filename);
  if (file && fs.existsSync(file)) fs.unlinkSync(file);
}
