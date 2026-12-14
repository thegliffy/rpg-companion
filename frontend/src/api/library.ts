import type { BookSource, ContentDraft, CustomContentType } from "shared";

async function parseOrThrow(res: Response) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? "Request failed");
  }
  return res.json();
}

export interface LibraryStatus {
  grimoire: boolean;
  llm: boolean;
  /** Public reader origin when set, otherwise the API URL. Empty when Grimoire is off. */
  readerBaseUrl: string;
}

export interface BookHit {
  bookId: string;
  title: string;
  page: number;
  snippet: { text: string; highlight: boolean }[];
  url: string;
  gameSystem: string;
  rank?: { score: number; reasons: string[] };
}

export interface LibraryBook {
  id: string;
  title: string;
  pageCount: number | null;
}

export interface AskSource {
  n: number;
  bookId: string;
  title: string;
  page: number;
  url: string;
  hint?: string;
}

export interface ExtractResult {
  draft: ContentDraft;
  detectedType: ExtractType | null;
  model: unknown;
  bookSource: BookSource;
  pages: { title: string; page: number; bookId: string; url: string; text: string; hint?: string }[];
}

export async function libraryStatus(): Promise<LibraryStatus> {
  return parseOrThrow(await fetch("/api/library/status"));
}

export async function searchBooks(query: string): Promise<BookHit[]> {
  const data = await parseOrThrow(await fetch(`/api/library/search?q=${encodeURIComponent(query)}`));
  return data.hits ?? [];
}

export async function listBooks(): Promise<LibraryBook[]> {
  const data = await parseOrThrow(await fetch("/api/library/books"));
  return data.books ?? [];
}

export async function extractFromPages(body: {
  type: ExtractType;
  target?: string;
  pages?: { bookId: string; page: number; title?: string }[];
  bookId?: string;
  title?: string;
  pageStart?: number;
  pageEnd?: number;
}): Promise<ExtractResult> {
  return parseOrThrow(
    await fetch("/api/library/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

export type ExtractType = Extract<CustomContentType, "spell" | "monster" | "item" | "feat">;

export type AskEvent =
  | { type: "status"; message: string }
  | { type: "token"; text: string }
  | { type: "sources"; sources: AskSource[] }
  | { type: "error"; message: string }
  | { type: "done" };

export async function askBooks(
  question: string,
  onEvent: (event: AskEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch("/api/library/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
    signal,
  });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? "The question failed.");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      const line = block.split("\n").find((entry) => entry.startsWith("data:"));
      if (!line) continue;
      onEvent(JSON.parse(line.slice(5).trim()) as AskEvent);
    }
  }
}
