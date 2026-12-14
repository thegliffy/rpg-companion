import {
  clipAroundMatch,
  entryLooksCutOff,
  trimToEntry,
  matchBookTitle,
  matchCoreBook,
  normalizeOcrText,
  preferredBookType,
  queryTerms,
  rankPages,
  reformulateQueries,
  safeSearchQuery,
  type RankHit,
  type RankPage,
} from "shared";
import { GrimoireHttpError } from "../grimoire/client.js";

/** The Grimoire calls retrieval needs. A test can pass a fake with just these methods. */
export interface LibraryReader {
  search(query: string, limit?: number, scope?: { bookId?: string; systemId?: string }): Promise<unknown>;
  pageText(bookId: string, page: number): Promise<unknown>;
  listBooks(): Promise<unknown>;
}
import {
  booksFromList,
  pageHitsFromSearch,
  searchTotal,
  textFromPage,
  type BookPageHit,
  type LibraryBook,
} from "../grimoire/pages.js";

/** Grimoire's `/api/search` takes `limit` up to 200 and has no offset, so this is the whole candidate page. */
export const CANDIDATE_LIMIT = 80;
const READ_LIMIT = 12;
const READ_CONCURRENCY = 4;

export interface SearchScope {
  bookId?: string;
  systemId?: string;
  book?: string;
  bookType?: string;
}

export interface RetrievedPage {
  n: number;
  title: string;
  page: number;
  bookId: string;
  url: string;
  text: string;
  quality: "ok" | "poor";
  hint?: string;
  rank: { score: number; reasons: string[] };
}

export interface GatherResult {
  pages: RetrievedPage[];
  queries: string[];
  retried: boolean;
}

interface LoadedPage {
  hit: BookPageHit;
  full: string;
  quality: "ok" | "poor";
  hint?: string;
}

/** Wider Grimoire search, then a local re-rank. The returned hits are the ones worth showing. */
export async function searchLibrary(
  client: LibraryReader,
  baseUrl: string,
  queries: string[],
  limit: number,
  scope: SearchScope = {},
): Promise<BookPageHit[]> {
  const hits = await fetchHits(client, baseUrl, queries, scope);
  const terms = uniqueTerms(queries.flatMap((query) => queryTerms(query)));
  const ranked = orderByRank(hits, terms, scope);
  return ranked.slice(0, limit).map(({ hit, rank }) => ({ ...hit, rank: { score: rank.score, reasons: rank.reasons } }));
}

/**
 * Pages for /ask. Ranks a wide candidate set, reads the best pages in full, and retries once
 * when those pages are lists, indexes, or too weak to answer from.
 */
export async function gatherForQuestion(
  client: LibraryReader,
  baseUrl: string,
  question: string,
  plan: { queries: string[]; book: string; bookType: string },
  cap: number,
  maxChars: number,
): Promise<GatherResult> {
  const queries = plan.queries.filter((query) => safeSearchQuery(query).length >= 2);
  const bookType = plan.bookType || preferredBookType(question);
  const books = await safeBooks(client);
  const named = plan.book ? matchBookTitle(books, plan.book) : null;
  const scope: SearchScope = {
    book: named?.title || plan.book,
    bookType,
    ...(named ? { bookId: named.id } : {}),
  };
  const terms = uniqueTerms(queries.flatMap((query) => queryTerms(query)).concat(queryTerms(question)));
  let hits = await fetchHits(client, baseUrl, queries, scope);
  let loaded = await readTop(client, orderByRank(hits, terms, scope), new Map());
  let ranked = rankLoaded(loaded, terms, scope, upstreamOf(hits));
  let retried = false;

  if (needsAnotherSearch(ranked)) {
    retried = true;
    const tried = queries.map((query) => safeSearchQuery(query));
    const reformulated = reformulateQueries(question, tried);
    const core = matchCoreBook(books, bookType);
    const retryScope: SearchScope = {
      ...scope,
      ...(core && !named ? { bookId: core.id, book: core.title } : {}),
    };
    const narrowed = Boolean(core && !named && !scope.bookId);
    const nextQueries = (narrowed ? [...queries, ...reformulated] : reformulated.length > 0 ? reformulated : queries)
      .filter((query, index, all) => all.indexOf(query) === index)
      .slice(0, 2);
    const more = await fetchHits(client, baseUrl, nextQueries, retryScope);
    hits = dedupeHits([...hits, ...more]);
    const retryTerms = uniqueTerms([...terms, ...nextQueries.flatMap((query) => queryTerms(query))]);
    loaded = await readTop(client, orderByRank(hits, retryTerms, retryScope), loadedByKey(loaded));
    ranked = rankLoaded(loaded, retryTerms, retryScope, upstreamOf(hits));
    queries.push(...nextQueries.filter((query) => !queries.includes(query)));
  }

  logRank(retried ? "ask after retry" : "ask", ranked.slice(0, READ_LIMIT), loaded);
  const pages = await choosePages(client, ranked, loaded, terms, cap, maxChars);
  return { pages, queries, retried };
}

/** Normalize one page and, when the entry is cut off, the start of the next page. */
export async function readEntrySpan(
  client: LibraryReader,
  bookId: string,
  page: number,
  title: string,
  maxChars: number,
  cap: number,
  already: number[],
  terms: string[] = [],
): Promise<{ title: string; page: number; bookId: string; text: string; quality: "ok" | "poor"; hint?: string }[]> {
  const first = await readOne(client, bookId, page, title);
  if (first.missing) return [];
  const out = [present(first, title, bookId, page, maxChars, terms)];
  const continued = !already.includes(page + 1) && out.length < cap && entryContinues(first.full, terms);
  if (!continued) return out;
  const second = await readOne(client, bookId, page + 1, title);
  if (second.missing) return out;
  const next = present(second, title, bookId, page + 1, maxChars, terms);
  if (next.text) out.push(next);
  return out;
}

function present(
  loaded: { full: string; quality: "ok" | "poor"; hint?: string },
  title: string,
  bookId: string,
  page: number,
  maxChars: number,
  terms: string[],
): { title: string; page: number; bookId: string; text: string; quality: "ok" | "poor"; hint?: string } {
  const text = terms.length > 0 ? trimToEntry(loaded.full, terms, maxChars) : clipStart(loaded.full, maxChars);
  return {
    title,
    page,
    bookId,
    text,
    quality: loaded.quality,
    ...(loaded.hint ? { hint: loaded.hint } : {}),
  };
}

async function choosePages(
  client: LibraryReader,
  ranked: RankHit[],
  loaded: LoadedPage[],
  terms: string[],
  cap: number,
  maxChars: number,
): Promise<RetrievedPage[]> {
  const byKey = loadedByKey(loaded);
  const chosen: LoadedPage[] = [];
  const used = new Set<string>();
  const haveEntry = ranked.some((hit) => hit.reasons.some((reason) => reason.startsWith("heading:")));
  for (const hit of ranked) {
    if (chosen.length >= cap) break;
    if (haveEntry && hit.reasons.some((reason) => reason.startsWith("list:"))) continue;
    const key = `${hit.bookId}:${hit.page}`;
    const page = byKey.get(key);
    if (!page || used.has(key) || (!page.full && !page.hint)) continue;
    chosen.push(page);
    used.add(key);
    if (chosen.length >= cap || !entryLooksCutOff(page.full, terms)) continue;
    const nextKey = `${hit.bookId}:${hit.page + 1}`;
    if (used.has(nextKey)) continue;
    let next = byKey.get(nextKey);
    if (!next) {
      const read = await readOne(client, hit.bookId, hit.page + 1, page.hit.title);
      if (!read.missing) {
        next = {
          hit: { ...page.hit, page: hit.page + 1, url: urlForPage(page.hit.url, hit.page + 1) },
          full: read.full,
          quality: read.quality,
          hint: read.hint,
        };
        byKey.set(nextKey, next);
      }
    }
    if (next && (next.full || next.hint)) {
      chosen.push(next);
      used.add(nextKey);
    }
  }

  const rankByKey = new Map(ranked.map((hit) => [`${hit.bookId}:${hit.page}`, hit]));
  return chosen.slice(0, cap).map((page, index) => {
    const rank = rankByKey.get(`${page.hit.bookId}:${page.hit.page}`);
    return {
      n: index + 1,
      title: page.hit.title,
      page: page.hit.page,
      bookId: page.hit.bookId,
      url: page.hit.url,
      text: clipAroundMatch(page.full, terms, maxChars),
      quality: page.quality,
      ...(page.hint ? { hint: page.hint } : {}),
      rank: { score: rank?.score ?? 0, reasons: rank?.reasons ?? ["continuation"] },
    };
  });
}

function needsAnotherSearch(ranked: RankHit[]): boolean {
  if (ranked.length === 0) return true;
  if (ranked.some((hit) => hit.reasons.some((reason) => reason.startsWith("heading:")))) return false;
  const best = ranked[0];
  if (!best) return true;
  if (best.reasons.some((reason) => reason.startsWith("list:"))) return true;
  return best.score < 20;
}

async function fetchHits(client: LibraryReader, baseUrl: string, queries: string[], scope: SearchScope): Promise<BookPageHit[]> {
  const hits: BookPageHit[] = [];
  const seen = new Set<string>();
  const filter = scope.bookId || scope.systemId ? { bookId: scope.bookId, systemId: scope.systemId } : undefined;
  for (const query of queries) {
    const safe = safeSearchQuery(query);
    if (safe.length < 2) continue;
    const body = await client.search(safe, CANDIDATE_LIMIT, filter);
    const total = searchTotal(body);
    const page = pageHitsFromSearch(body, baseUrl);
    if (total != null && total > page.length) {
      console.info(
        `[library] search returned ${page.length} of ${total} for "${safe}". /api/search has no offset, so the rest cannot be paged.`,
      );
    }
    for (const hit of page) {
      const key = `${hit.bookId}:${hit.page}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push(hit);
    }
  }
  return hits;
}

function orderByRank(hits: BookPageHit[], terms: string[], scope: SearchScope): { hit: BookPageHit; rank: RankHit }[] {
  const ranked = rankPages(hits.map((hit, index) => toRankPage(hit, index, snippetText(hit))), {
    terms,
    book: scope.book,
    bookType: scope.bookType,
  });
  const byKey = new Map(ranked.map((hit) => [`${hit.bookId}:${hit.page}`, hit]));
  return hits
    .map((hit) => ({ hit, rank: byKey.get(`${hit.bookId}:${hit.page}`) }))
    .filter((row): row is { hit: BookPageHit; rank: RankHit } => row.rank != null)
    .sort((a, b) => b.rank.score - a.rank.score || a.hit.page - b.hit.page);
}

function rankLoaded(loaded: LoadedPage[], terms: string[], scope: SearchScope, upstream: Map<string, number>): RankHit[] {
  return rankPages(
    loaded.map((page) =>
      toRankPage(page.hit, upstream.get(`${page.hit.bookId}:${page.hit.page}`) ?? 0, page.full || snippetText(page.hit)),
    ),
    { terms, book: scope.book, bookType: scope.bookType },
  );
}

function upstreamOf(hits: BookPageHit[]): Map<string, number> {
  return new Map(hits.map((hit, index) => [`${hit.bookId}:${hit.page}`, index]));
}

function toRankPage(hit: BookPageHit, upstreamRank: number, text: string): RankPage {
  return {
    bookId: hit.bookId,
    title: hit.title,
    page: hit.page,
    text,
    gameSystem: hit.gameSystem,
    upstreamRank,
  };
}

async function readTop(client: LibraryReader, ordered: { hit: BookPageHit }[], cache: Map<string, LoadedPage>): Promise<LoadedPage[]> {
  const wanted = ordered.slice(0, READ_LIMIT).map((row) => row.hit);
  const pending = wanted.filter((hit) => !cache.has(`${hit.bookId}:${hit.page}`));
  const fresh = await mapPool(pending, READ_CONCURRENCY, async (hit) => {
    const read = await readOne(client, hit.bookId, hit.page, hit.title);
    if (read.missing) return null;
    return { hit, full: read.full, quality: read.quality, hint: read.hint } satisfies LoadedPage;
  });
  for (const page of fresh) {
    if (page) cache.set(`${page.hit.bookId}:${page.hit.page}`, page);
  }
  return wanted.map((hit) => cache.get(`${hit.bookId}:${hit.page}`)).filter((page): page is LoadedPage => page != null && !!(page.full || page.hint));
}

async function readOne(
  client: LibraryReader,
  bookId: string,
  page: number,
  title: string,
): Promise<{ full: string; quality: "ok" | "poor"; hint?: string; missing: boolean }> {
  try {
    const raw = textFromPage(await client.pageText(bookId, page));
    if (!raw.trim()) return { full: "", quality: "poor", hint: normalizeOcrText("").hint, missing: false };
    const normalized = normalizeOcrText(raw, title);
    return { full: normalized.text, quality: normalized.poor ? "poor" : "ok", hint: normalized.hint, missing: false };
  } catch (err) {
    if (err instanceof GrimoireHttpError && err.status === 404) return { full: "", quality: "ok", missing: true };
    throw err;
  }
}

async function safeBooks(client: LibraryReader): Promise<LibraryBook[]> {
  try {
    return booksFromList(await client.listBooks());
  } catch (err) {
    if (err instanceof GrimoireHttpError) return [];
    throw err;
  }
}

function loadedByKey(loaded: LoadedPage[]): Map<string, LoadedPage> {
  return new Map(loaded.map((page) => [`${page.hit.bookId}:${page.hit.page}`, page]));
}

function dedupeHits(hits: BookPageHit[]): BookPageHit[] {
  const seen = new Set<string>();
  const out: BookPageHit[] = [];
  for (const hit of hits) {
    const key = `${hit.bookId}:${hit.page}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hit);
  }
  return out;
}

function snippetText(hit: BookPageHit): string {
  return normalizeOcrText(hit.snippet.map((part) => part.text).join(""), hit.title).text;
}

function uniqueTerms(terms: string[]): string[] {
  const out: string[] = [];
  for (const term of terms) {
    const clean = term.trim().toLowerCase();
    if (clean.length < 2 || out.includes(clean)) continue;
    out.push(clean);
  }
  return out.slice(0, 6);
}

function clipStart(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(" ");
  return `${(lastSpace > maxChars * 0.6 ? slice.slice(0, lastSpace) : slice).trimEnd()}…`;
}

function entryContinues(text: string, terms: string[]): boolean {
  if (terms.length > 0) return entryLooksCutOff(text, terms);
  return pageEndsMidEntry(text);
}

function pageEndsMidEntry(text: string): boolean {
  const clean = text.trim();
  if (clean.length < 80) return false;
  return !/[.!?]["')\]]*$/.test(clean);
}

function urlForPage(url: string, page: number): string {
  try {
    const next = new URL(url);
    next.searchParams.set("page", String(page));
    return next.toString();
  } catch {
    return url;
  }
}

function logRank(label: string, ranked: RankHit[], loaded: LoadedPage[]): void {
  const titles = new Map(loaded.map((page) => [`${page.hit.bookId}:${page.hit.page}`, page.hit.title]));
  const rows = ranked.map((hit) => ({
    title: titles.get(`${hit.bookId}:${hit.page}`) ?? hit.bookId,
    page: hit.page,
    score: hit.score,
    reasons: hit.reasons,
  }));
  console.info(`[library] ${label} ${JSON.stringify(rows)}`);
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  if (items.length === 0) return [];
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      out[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return out;
}
