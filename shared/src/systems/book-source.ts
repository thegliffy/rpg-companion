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

/**
 * Reader links stored against the LAN API host are rewritten to the public Grimoire URL
 * at display time. Anything that is not a `/library/book/` link is left alone.
 */
export function rewriteReaderUrl(storedUrl: string, readerBase: string): string {
  const base = readerBase.trim().replace(/\/+$/, "");
  if (!base || !storedUrl) return storedUrl;
  try {
    const stored = new URL(storedUrl);
    const marker = "/library/book/";
    const at = stored.pathname.indexOf(marker);
    if (at < 0) return storedUrl;
    return `${base}${stored.pathname.slice(at)}${stored.search}`;
  } catch {
    return storedUrl;
  }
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

/**
 * Grimoire wraps the matched term in `<b>` or, since 1.12.0, `<mark>`. HTML-escaped text
 * stays as text. Every other tag is dropped, including tags nested inside the highlight.
 */
export function snippetParts(raw: string): { text: string; highlight: boolean }[] {
  const input = raw.slice(0, 2000);
  const parts: { text: string; highlight: boolean }[] = [];
  const re = /<(b|mark)\b[^>]*>([\s\S]*?)<\/\1>|([^<]+)|<[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(input))) {
    if (match[1] !== undefined && match[2] !== undefined) pushPart(parts, decodeEntities(match[2].replace(/<[^>]*>/g, "")), true);
    else if (match[3] !== undefined) pushPart(parts, decodeEntities(match[3]), false);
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

/** Words that almost never identify a book entry. Kept out of ranking, not out of the fallback query. */
const RANK_NOISE = new Set(["work", "works", "rules", "rule", "using", "use", "please", "tell", "explain"]);

/** Significant words used to score a page. Longer phrases stay in `fallbackQueries`. */
export function queryTerms(text: string): string[] {
  const words = safeSearchQuery(text)
    .toLowerCase()
    .split(" ")
    .filter((word) => word.length > 2 && !STOP.has(word) && !RANK_NOISE.has(word));
  return [...new Set(words)].slice(0, 6);
}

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
  return planFromToolArguments(raw)?.queries ?? [];
}

const BOOK_TYPES = new Set(["", "phb", "dmg", "mm", "srd", "core"]);

export interface BookQueryPlan {
  queries: string[];
  /** A book title the question names. Empty when the model did not name one. */
  book: string;
  /** Which core book to prefer. Empty when the model did not say. */
  bookType: "" | "phb" | "dmg" | "mm" | "srd" | "core";
}

/** Tool-call or JSON plan, including an optional book title and core-book hint. */
export function planFromToolArguments(raw: unknown): BookQueryPlan | null {
  const parsed = typeof raw === "string" ? safeJson(raw) : raw;
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as { queries?: unknown; query?: unknown; book?: unknown; bookType?: unknown; book_type?: unknown };
  const list = Array.isArray(record.queries) ? record.queries : record.query != null ? [record.query] : [];
  const queries: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const query = safeSearchQuery(item);
    if (query.length >= 2 && !queries.includes(query)) queries.push(query);
    if (queries.length === 2) break;
  }
  if (queries.length === 0) return null;
  const book = typeof record.book === "string" ? safeSearchQuery(record.book).slice(0, 120) : "";
  const rawType = typeof record.bookType === "string" ? record.bookType : typeof record.book_type === "string" ? record.book_type : "";
  const bookType = rawType.trim().toLowerCase();
  return {
    queries,
    book,
    bookType: BOOK_TYPES.has(bookType) ? (bookType as BookQueryPlan["bookType"]) : "",
  };
}

export function queriesFromModelText(text: string): string[] {
  return planFromModelText(text)?.queries ?? [];
}

export function planFromModelText(text: string): BookQueryPlan | null {
  const parsed = safeJson(extractJsonObject(text) ?? "");
  if (!parsed) return null;
  return planFromToolArguments(parsed);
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
