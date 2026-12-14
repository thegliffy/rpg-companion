import { z } from "zod";
import type { CustomContent } from "../types.js";

/** Where an imported entry was read. The URL is Grimoire's reader opened on that page. */
export const bookSourceSchema = z
  .object({
    bookId: z.string().trim().min(1).max(80),
    bookTitle: z.string().trim().min(1).max(300),
    page: z.number().int().min(1).max(1_000_000),
    pageEnd: z.number().int().min(1).max(1_000_000).optional(),
    url: z
      .string()
      .trim()
      .url()
      .max(800)
      .refine((value) => value.startsWith("http://") || value.startsWith("https://"), "Only http and https links are allowed."),
  })
  .strict();
export type BookSource = z.infer<typeof bookSourceSchema>;

/**
 * Grimoire 1.12.0 opens a book at `/library/book/{id}?page={n}` (see PageHit.test.tsx).
 * The reader does not take a text-highlight or selection query; `?page` is the deep link.
 */
export function grimoireReaderUrl(baseUrl: string, bookId: string, page: number): string {
  const base = baseUrl.replace(/\/+$/, "");
  const id = encodeURIComponent(bookId);
  const n = Math.trunc(page);
  return `${base}/library/book/${id}?page=${n}`;
}

export function bookSourceForId(items: CustomContent[], contentId: string | undefined): BookSource | null {
  if (!contentId?.startsWith("custom-")) return null;
  const id = Number(contentId.slice("custom-".length));
  if (!Number.isInteger(id)) return null;
  return items.find((item) => item.id === id)?.bookSource ?? null;
}

/** Initiative combatants are stored by name ("Goblin" or "Goblin 2"), not by content id. */
export function bookSourceByName(items: CustomContent[], name: string): BookSource | null {
  const norm = (value: string) => value.trim().toLowerCase();
  const exact = items.find((item) => item.bookSource && norm(item.name) === norm(name));
  if (exact?.bookSource) return exact.bookSource;
  const stripped = name.replace(/ \d+$/, "");
  if (stripped === name) return null;
  return items.find((item) => item.bookSource && norm(item.name) === norm(stripped))?.bookSource ?? null;
}

/** Grimoire wraps the matched term in `<b>` and HTML-escapes the rest. Keep only that highlight. */
export function snippetParts(raw: string): { text: string; highlight: boolean }[] {
  const input = raw.slice(0, 2000);
  const parts: { text: string; highlight: boolean }[] = [];
  const re = /<b>([\s\S]*?)<\/b>|([^<]+)|<[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(input))) {
    if (match[1] !== undefined) pushPart(parts, decodeEntities(match[1]), true);
    else if (match[2] !== undefined) pushPart(parts, decodeEntities(match[2]), false);
  }
  if (parts.length === 0 && input.trim()) pushPart(parts, decodeEntities(input.replace(/<[^>]*>/g, "")), false);
  return parts;
}

export function snippetText(raw: string): string {
  return snippetParts(raw)
    .map((part) => part.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function pushPart(parts: { text: string; highlight: boolean }[], text: string, highlight: boolean) {
  if (!text) return;
  const last = parts[parts.length - 1];
  if (last && last.highlight === highlight) last.text += text;
  else parts.push({ text, highlight });
}

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

const STOP = new Set([
  "the", "a", "an", "of", "to", "and", "or", "in", "on", "for", "with", "how", "does", "do", "what",
  "is", "are", "was", "were", "my", "me", "when", "can", "you", "your", "from", "that", "this", "it",
  "its", "be", "about", "into", "at", "by", "if",
]);

/** Search text Grimoire can run: no field prefixes, no FTS punctuation. */
export function safeSearchQuery(query: string): string {
  return query
    .replace(/[^\p{L}\p{N}\s'-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/** Used when the model cannot pick queries. One short keyword query, not the whole question. */
export function fallbackQueries(question: string): string[] {
  const words = safeSearchQuery(question)
    .toLowerCase()
    .split(" ")
    .filter((word) => word.length > 2 && !STOP.has(word));
  const unique = [...new Set(words)].slice(0, 6);
  if (unique.length === 0) {
    const raw = safeSearchQuery(question);
    return raw.length >= 2 ? [raw] : [];
  }
  return [unique.slice(0, 4).join(" ")];
}

export function queriesFromToolArguments(raw: unknown): string[] {
  const parsed = typeof raw === "string" ? safeJson(raw) : raw;
  if (!parsed || typeof parsed !== "object") return [];
  const record = parsed as { queries?: unknown; query?: unknown };
  const list = Array.isArray(record.queries) ? record.queries : record.query != null ? [record.query] : [];
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const query = safeSearchQuery(item);
    if (query.length >= 2 && !out.includes(query)) out.push(query);
    if (out.length === 2) break;
  }
  return out;
}

export function queriesFromModelText(text: string): string[] {
  const parsed = safeJson(extractJsonObject(text) ?? "");
  if (parsed) {
    const fromArgs = queriesFromToolArguments(parsed);
    if (fromArgs.length > 0) return fromArgs;
  }
  return [];
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function extractJsonObject(text: string): string | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const source = fenced?.[1] ?? text;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  return source.slice(start, end + 1);
}
