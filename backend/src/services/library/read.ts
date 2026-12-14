import { GrimoireHttpError, type GrimoireClient } from "../grimoire/client.js";
import { booksFromList, clipPageText, pageHitsFromSearch, textFromPage, type BookPageHit, type LibraryBook } from "../grimoire/pages.js";
import { safeSearchQuery } from "shared";

export async function searchLibrary(client: GrimoireClient, baseUrl: string, queries: string[], limit: number): Promise<BookPageHit[]> {
  const hits: BookPageHit[] = [];
  const seen = new Set<string>();
  for (const query of queries) {
    const safe = safeSearchQuery(query);
    if (safe.length < 2) continue;
    const body = await client.search(safe, limit);
    for (const hit of pageHitsFromSearch(body, baseUrl)) {
      const key = `${hit.bookId}:${hit.page}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push(hit);
      if (hits.length >= limit) return hits;
    }
  }
  return hits;
}

export async function readPage(client: GrimoireClient, bookId: string, page: number, maxChars: number): Promise<string> {
  try {
    const text = textFromPage(await client.pageText(bookId, page));
    return clipPageText(text, maxChars);
  } catch (err) {
    if (err instanceof GrimoireHttpError && err.status === 404) return "";
    throw err;
  }
}

export async function listLibraryBooks(client: GrimoireClient): Promise<LibraryBook[]> {
  return booksFromList(await client.listBooks());
}
