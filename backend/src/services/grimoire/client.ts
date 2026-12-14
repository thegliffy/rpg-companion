import { assertPathToken } from "./url.js";

/** Server-side Grimoire HTTP client. The API key is sent only as `X-API-Key` and is never
 * placed in the URL, a log line, or an error message. Redirects are not followed, so a
 * misconfigured host can't bounce the key to somewhere else. */

export class GrimoireHttpError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "GrimoireHttpError";
    this.status = status;
  }
}

export interface GrimoirePack {
  pack_id: string;
  schema_id: string;
  name: string;
  version: string;
  description: string;
  license: string;
  attribution: string;
  entry_count: number;
}

export interface GrimoireContentType {
  name: string;
  label: string;
  label_plural: string;
  icon: string;
  identity_field: string;
  sort_default: string;
  search_fields: string[];
  filter_fields: string[];
  entry_count: number;
}

export interface GrimoireEntry {
  entry_id: string;
  source?: string;
  name: string;
  content_type: string;
  data: Record<string, unknown>;
  ruleset?: boolean;
  ruleset_id?: string | null;
  ruleset_name?: string | null;
  missing?: boolean;
}

export interface GrimoireRuleset {
  id: string;
  name: string;
}

export interface GrimoirePage {
  entries: GrimoireEntry[];
  total: number;
  page: number;
  page_size: number;
}

export interface GrimoireTestResult {
  ok: boolean;
  detail: string;
  packs: GrimoirePack[];
  schemas: string[];
  permissions: {
    catalog: "ok" | "forbidden" | "error";
    compendium: "ok" | "forbidden" | "skipped" | "error";
  };
  /** Null when the book list could not be read. Zero is a real empty library. */
  bookCount: number | null;
}

const RESOLVE_CHUNK = 200;
const MAX_BODY = 5_000_000;
const TIMEOUT_MS = 15_000;

let fetchOverride: typeof fetch | null = null;

/** Route tests replace the global fetch used when a client is built without its own. */
export function setGrimoireFetchForTests(fn: typeof fetch | null) {
  fetchOverride = fn;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

export class GrimoireClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly fetchFn?: typeof fetch,
  ) {}

  packs(schemaId?: string): Promise<GrimoirePack[]> {
    const query = schemaId ? `?schema_id=${encodeURIComponent(assertPathToken(schemaId, "Schema"))}` : "";
    return this.get<{ packs?: GrimoirePack[] }>(`/api/content/packs${query}`).then((body) => body.packs ?? []);
  }

  types(schemaId: string): Promise<GrimoireContentType[]> {
    const schema = assertPathToken(schemaId, "Schema");
    return this.get<{ content_types?: GrimoireContentType[] }>(`/api/content/${schema}/types`).then(
      (body) => body.content_types ?? [],
    );
  }

  browse(schemaId: string, contentType: string, query: { search?: string; page: number; pageSize: number }): Promise<GrimoirePage> {
    const schema = assertPathToken(schemaId, "Schema");
    const type = assertPathToken(contentType, "Content type");
    const params = new URLSearchParams();
    if (query.search) params.set("search", query.search.slice(0, 200));
    params.set("page", String(query.page));
    params.set("page_size", String(query.pageSize));
    params.set("include_rulesets", "true");
    return this.get<GrimoirePage>(`/api/content/${schema}/${type}?${params.toString()}`).then((body) => ({
      entries: Array.isArray(body.entries) ? body.entries : [],
      total: typeof body.total === "number" ? body.total : 0,
      page: typeof body.page === "number" ? body.page : query.page,
      page_size: typeof body.page_size === "number" ? body.page_size : query.pageSize,
    }));
  }

  async resolve(schemaId: string, ids: string[]): Promise<Record<string, GrimoireEntry>> {
    const schema = assertPathToken(schemaId, "Schema");
    const out: Record<string, GrimoireEntry> = {};
    for (let i = 0; i < ids.length; i += RESOLVE_CHUNK) {
      const chunk = ids.slice(i, i + RESOLVE_CHUNK);
      const params = new URLSearchParams();
      params.set("ids", chunk.join(","));
      const body = await this.get<{ entries?: Record<string, GrimoireEntry> }>(
        `/api/content/${schema}/resolve?${params.toString()}`,
      );
      Object.assign(out, body.entries ?? {});
    }
    return out;
  }

  rulesets(): Promise<GrimoireRuleset[]> {
    return this.get<unknown>("/api/rulesets").then(normalizeRulesets);
  }

  /**
   * Full-text page search. `q` is 2–200 characters.
   * Grimoire accepts `book_id` and `system_id` to narrow the search, and `limit` up to 200.
   * The route has no offset, so one request is the whole candidate page.
   */
  search(query: string, limit = 8, scope?: { bookId?: string; systemId?: string }): Promise<unknown> {
    const params = new URLSearchParams();
    params.set("q", query.slice(0, 200));
    params.set("limit", String(Math.min(200, Math.max(1, Math.trunc(limit)))));
    if (scope?.bookId) params.set("book_id", assertPathToken(scope.bookId, "Book"));
    if (scope?.systemId) params.set("system_id", assertPathToken(scope.systemId, "System"));
    return this.get<unknown>(`/api/search?${params.toString()}`);
  }

  /** Plain text of one page. Grimoire returns `{ text }` from the FTS index or a live extract. */
  pageText(bookId: string, page: number): Promise<unknown> {
    const id = assertPathToken(bookId, "Book");
    if (!Number.isInteger(page) || page < 1 || page > 1_000_000) {
      throw new GrimoireHttpError("Page numbers start at 1.", 400);
    }
    return this.get<unknown>(`/api/books/${id}/page/${page}/text`);
  }

  listBooks(): Promise<unknown> {
    return this.get<unknown>("/api/books?limit=200&offset=0&sort=title&order=asc");
  }

  /** `total` from `GET /api/books`, which is paginated. Falls back to counting one page. */
  async bookCount(): Promise<number> {
    const body = await this.get<unknown>("/api/books?limit=1&offset=0");
    if (isRecord(body) && typeof body.total === "number" && Number.isFinite(body.total)) {
      return Math.max(0, Math.trunc(body.total));
    }
    const listed = Array.isArray(body) ? body.length : isRecord(body) && Array.isArray(body.books) ? body.books.length : 0;
    if (listed === 0) return 0;
    const wide = await this.get<unknown>("/api/books?limit=500&offset=0");
    if (isRecord(wide) && typeof wide.total === "number" && Number.isFinite(wide.total)) {
      return Math.max(0, Math.trunc(wide.total));
    }
    return isRecord(wide) && Array.isArray(wide.books) ? wide.books.length : listed;
  }

  rulesetEntries(rulesetId: string, contentType?: string): Promise<GrimoireEntry[]> {
    const id = assertPathToken(rulesetId, "Ruleset");
    const params = new URLSearchParams();
    if (contentType) params.set("content_type", assertPathToken(contentType, "Content type"));
    const query = params.size > 0 ? `?${params.toString()}` : "";
    return this.get<unknown>(`/api/rulesets/${id}/entries${query}`).then(entriesOf);
  }

  /** Confirms the key can read the catalog (`characters: Read`) and a compendium (`systems: Read`). */
  async testConnection(): Promise<GrimoireTestResult> {
    let packs: GrimoirePack[];
    try {
      packs = await this.packs();
    } catch (err) {
      const detail = err instanceof GrimoireHttpError ? err.message : "Could not reach the Grimoire server.";
      const catalog = err instanceof GrimoireHttpError && err.status === 403 ? "forbidden" : "error";
      return {
        ok: false,
        detail,
        packs: [],
        schemas: [],
        permissions: { catalog, compendium: "skipped" },
        bookCount: null,
      };
    }

    const bookCount = await this.safeBookCount();
    const schemas = [...new Set(packs.map((pack) => pack.schema_id).filter(Boolean))];
    const schema = schemas.includes("dnd-5e-2014") ? "dnd-5e-2014" : schemas[0];
    if (!schema) {
      return {
        ok: true,
        detail: connectedDetail(packs.length, bookCount),
        packs,
        schemas,
        permissions: { catalog: "ok", compendium: "skipped" },
        bookCount,
      };
    }

    try {
      await this.types(schema);
    } catch (err) {
      const detail = err instanceof GrimoireHttpError ? err.message : "Could not read compendium types.";
      const compendium = err instanceof GrimoireHttpError && err.status === 403 ? "forbidden" : "error";
      return {
        ok: false,
        detail: `Catalog read succeeded, but compendium read failed: ${detail}`,
        packs,
        schemas,
        permissions: { catalog: "ok", compendium },
        bookCount,
      };
    }

    return {
      ok: true,
      detail: connectedDetail(packs.length, bookCount),
      packs,
      schemas,
      permissions: { catalog: "ok", compendium: "ok" },
      bookCount,
    };
  }

  private async safeBookCount(): Promise<number | null> {
    try {
      return await this.bookCount();
    } catch {
      return null;
    }
  }

  private async get<T>(path: string): Promise<T> {
    const url = `${this.baseUrl.replace(/\/$/, "")}${path}`;
    const fetchImpl = this.fetchFn ?? fetchOverride ?? fetch;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetchImpl(url, {
        method: "GET",
        headers: { "X-API-Key": this.apiKey, Accept: "application/json" },
        redirect: "manual",
        signal: ctrl.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        throw new GrimoireHttpError("Grimoire redirected the request. Redirects are not followed.", res.status);
      }
      const text = await res.text();
      if (text.length > MAX_BODY) {
        throw new GrimoireHttpError("Grimoire response was too large.", res.status);
      }
      const body = parseBody(text);
      if (res.status === 401) {
        throw new GrimoireHttpError(detailOf(body) || "Grimoire rejected the API key.", 401);
      }
      if (res.status === 403) {
        throw new GrimoireHttpError(detailOf(body) || "Grimoire API key is missing a required permission.", 403);
      }
      if (!res.ok) {
        throw new GrimoireHttpError(detailOf(body) || `Grimoire returned HTTP ${res.status}.`, res.status);
      }
      return body as T;
    } catch (err) {
      if (err instanceof GrimoireHttpError) throw err;
      if (err instanceof Error && err.name === "AbortError") {
        throw new GrimoireHttpError("Grimoire did not respond in time.", 0);
      }
      throw new GrimoireHttpError("Could not reach the Grimoire server.", 0);
    } finally {
      clearTimeout(timer);
    }
  }
}

function parseBody(text: string): unknown {
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { detail: text.slice(0, 300) };
  }
}

function detailOf(body: unknown): string {
  if (!isRecord(body) || typeof body.detail !== "string") return "";
  return body.detail.trim().slice(0, 300);
}

function entriesOf(body: unknown): GrimoireEntry[] {
  if (Array.isArray(body)) return body as GrimoireEntry[];
  if (isRecord(body) && Array.isArray(body.entries)) return body.entries as GrimoireEntry[];
  return [];
}

function connectedDetail(packs: number, books: number | null): string {
  const packLabel = `${packs} content pack${packs === 1 ? "" : "s"}`;
  const bookLabel = books == null ? "books unavailable" : `${books} book${books === 1 ? "" : "s"}`;
  return `Connected — ${packLabel}, ${bookLabel}`;
}

function normalizeRulesets(body: unknown): GrimoireRuleset[] {
  const raw = Array.isArray(body) ? body : isRecord(body) && Array.isArray(body.rulesets) ? body.rulesets : [];
  const out: GrimoireRuleset[] = [];
  for (const row of raw) {
    if (!isRecord(row)) continue;
    const id = asString(row.id || row.ruleset_id).trim();
    if (!id) continue;
    out.push({ id, name: asString(row.name).trim() || id });
  }
  return out;
}
