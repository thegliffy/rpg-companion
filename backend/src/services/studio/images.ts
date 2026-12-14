import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { ALLOWED_PORTRAIT_MIME_TYPES, detectImageMime } from "../../lib/portraits.js";
import { studioImageDir } from "../comfy/runtime.js";

export function saveStudioImage(buffer: Buffer): string {
  const mime = detectImageMime(buffer);
  if (!mime) throw new Error("ComfyUI returned a file that is not an image.");
  const filename = `${randomUUID()}.${ALLOWED_PORTRAIT_MIME_TYPES[mime]}`;
  fs.mkdirSync(studioImageDir(), { recursive: true });
  fs.writeFileSync(path.join(studioImageDir(), filename), buffer);
  return filename;
}

export function studioImagePath(filename: string): string {
  return path.join(studioImageDir(), path.basename(filename));
}
