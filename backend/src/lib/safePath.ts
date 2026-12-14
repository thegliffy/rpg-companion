import path from "node:path";

/**
 * Image basenames we are willing to join onto a storage directory.
 * Rejects absolute paths, separators, null bytes, and any `..` segment so a
 * filename stored in SQLite cannot escape the directory when it is served or deleted.
 */
const SAFE_IMAGE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/;

export function isSafeImageFilename(filename: string): boolean {
  if (typeof filename !== "string") return false;
  if (filename.length === 0 || filename.length > 200) return false;
  if (filename.includes("\0") || filename.includes("/") || filename.includes("\\") || filename.includes("..")) return false;
  if (path.basename(filename) !== filename) return false;
  return SAFE_IMAGE_FILENAME.test(filename);
}

/** Absolute path to `filename` inside `dir`, or null when the name could escape `dir`. */
export function resolveInsideDir(dir: string, filename: string): string | null {
  if (!isSafeImageFilename(filename)) return null;
  const root = path.resolve(dir);
  const resolved = path.resolve(root, filename);
  if (resolved !== path.join(root, filename)) return null;
  if (!resolved.startsWith(root + path.sep)) return null;
  return resolved;
}
