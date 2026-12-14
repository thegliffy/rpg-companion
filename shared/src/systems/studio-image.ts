// Image prompt assembly for portraits, tokens, and free-form studio generations.
// The model never chooses dimensions or the checkpoint; those stay in code.

export const IMAGE_STYLES = [
  {
    id: "painted",
    label: "Painted fantasy",
    suffix: "detailed fantasy character art, oil painting, dramatic lighting, high detail",
  },
  {
    id: "portrait",
    label: "Studio portrait",
    suffix: "head and shoulders portrait, soft light, sharp focus, neutral backdrop",
  },
  {
    id: "ink",
    label: "Ink illustration",
    suffix: "ink and watercolor illustration on parchment, fine linework, fantasy bestiary plate",
  },
  {
    id: "token",
    label: "Tabletop token",
    suffix: "centered bust, plain background, high contrast, readable at token size, tabletop miniature portrait",
  },
] as const;

export type ImageStyleId = (typeof IMAGE_STYLES)[number]["id"];

export const DEFAULT_NEGATIVE_PROMPT =
  "ugly, blurry, low quality, deformed, extra fingers, extra limbs, watermark, text, signature, cropped, frame";

const SIZE_MIN = 256;
const SIZE_MAX = 1536;

/** Snap a requested side to a multiple of 64 inside the range local checkpoints can handle. */
export function clampImageSide(value: number, fallback: number): number {
  const n = Number.isFinite(value) ? value : fallback;
  const snapped = Math.round(n / 64) * 64;
  return Math.min(SIZE_MAX, Math.max(SIZE_MIN, snapped));
}

export function imageStyle(id: string | undefined) {
  return IMAGE_STYLES.find((style) => style.id === id) ?? IMAGE_STYLES[0];
}

export function buildImagePrompt(input: {
  subject: string;
  styleId?: string;
  extra?: string;
  negative?: string;
}): { positive: string; negative: string; styleId: ImageStyleId } {
  const style = imageStyle(input.styleId);
  const positive = [input.subject.trim(), input.extra?.trim() ?? "", style.suffix].filter(Boolean).join(", ");
  const negative = (input.negative?.trim() || DEFAULT_NEGATIVE_PROMPT).slice(0, 1000);
  return { positive: positive.slice(0, 2000), negative, styleId: style.id };
}

/** Prompt text derived from a character or NPC description. The caller can edit it before generating. */
export function describeForImage(parts: {
  name?: string;
  race?: string;
  className?: string;
  appearance?: string;
  personality?: string;
  role?: string;
}): string {
  return [
    parts.name,
    [parts.race, parts.className].filter(Boolean).join(" "),
    parts.role,
    parts.appearance,
    parts.personality ? `expression: ${parts.personality.split(/[.;]/)[0]}` : "",
  ]
    .map((part) => part?.trim() ?? "")
    .filter(Boolean)
    .join(", ");
}
