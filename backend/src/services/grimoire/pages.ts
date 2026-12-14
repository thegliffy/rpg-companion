import { grimoireReaderUrl, snippetParts, tidyTitle, type BookSource } from "shared";

/** A page hit from `GET /api/search`, shaped like Grimoire 1.12.0's documented response. */
export interface BookPageHit {
  bookId: string;
  title: string;
  page: number;
  snippet: { text: string; highlight: boolean }[];
  url: string;
  gameSystem: string;
  /** Present after local re-ranking. Reasons are for tuning; they are not shown as the answer. */
  rank?: { score: number; reasons: string[] };
}

export interface LibraryBook {
  id: string;
  title: string;
  pageCount: number | null;
}

export function pageHitsFromSearch(body: unknown, baseUrl: string): BookPageHit[] {
  const rows = isRecord(body) && Array.isArray(body.results) ? body.results : [];
  const hits: BookPageHit[] = [];
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const bookId = stringOf(row.id).trim();
    const page = numberOf(row.page_number);
    const title = bookTitleOf(row) || "Untitled book";
    if (!bookId || page == null || page < 1) continue;
    hits.push({
      bookId,
      title: title.slice(0, 300),
      page,
      snippet: tidySnippet(snippetParts(stringOf(row.snippet))),
      url: grimoireReaderUrl(baseUrl, bookId, page),
      gameSystem: stringOf(row.game_system),
    });
  }
  return hits;
}

export function textFromPage(body: unknown): string {
  if (typeof body === "string") return body;
  if (!isRecord(body)) return "";
  if (typeof body.text === "string") return body.text;
  if (typeof body.content === "string") return body.content;
  return "";
}

export function booksFromList(body: unknown): LibraryBook[] {
  const rows = Array.isArray(body)
    ? body
    : isRecord(body) && Array.isArray(body.books)
      ? body.books
      : isRecord(body) && Array.isArray(body.items)
        ? body.items
        : [];
  const books: LibraryBook[] = [];
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const id = stringOf(row.id).trim();
    const title = tidyTitle(stringOf(row.title));
    if (!id || !title) continue;
    const pageCount = numberOf(row.page_count);
    books.push({ id, title: title.slice(0, 300), pageCount });
  }
  return books;
}

export function clipPageText(text: string, max: number): string {
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max).trimEnd()}…`;
}

export function sourceForPages(baseUrl: string, bookId: string, title: string, pages: number[]): BookSource {
  const sorted = [...pages].sort((a, b) => a - b);
  const page = sorted[0] ?? 1;
  const pageEnd = sorted[sorted.length - 1];
  return {
    bookId,
    bookTitle: title.trim().slice(0, 300) || "Untitled book",
    page,
    ...(pageEnd != null && pageEnd !== page ? { pageEnd } : {}),
    url: grimoireReaderUrl(baseUrl, bookId, page),
  };
}

export function searchTotal(body: unknown): number | null {
  if (!isRecord(body) || typeof body.total !== "number" || !Number.isFinite(body.total)) return null;
  return Math.max(0, Math.trunc(body.total));
}

function bookTitleOf(row: Record<string, unknown>): string {
  const direct = tidyTitle(stringOf(row.title));
  if (direct) return direct;
  const book = isRecord(row.book) ? row.book : null;
  return tidyTitle(
    stringOf(row.book_title) || stringOf(book?.title) || stringOf(book?.name) || stringOf(row.name),
  );
}

function tidySnippet(parts: { text: string; highlight: boolean }[]): { text: string; highlight: boolean }[] {
  return parts.map((part) => ({
    highlight: part.highlight,
    text: part.text.replace(/[ \t\u00a0]{2,}/g, " ").replace(/\s*\n\s*/g, " "),
  }));
}

function stringOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
