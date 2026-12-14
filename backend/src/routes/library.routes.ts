import { Router } from "express";
import { z } from "zod";
import {
  detectExtractType,
  draftFromModel,
  extractJsonObject,
  extractTargetTerms,
  fallbackQueries,
  modelExtractType,
  nameMismatchWarning,
  preferredBookType,
  type CustomContentType,
} from "shared";
import { requireAuth, requireGlobalRole } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { GrimoireClient, GrimoireHttpError } from "../services/grimoire/client.js";
import { GrimoireUrlError, assertPathToken } from "../services/grimoire/url.js";
import { configuredGrimoire } from "../services/grimoire/session.js";
import { sourceForPages, type LibraryBook } from "../services/grimoire/pages.js";
import { getAiSecrets } from "../services/settings.service.js";
import { completeChat, LlmError, type LlmEndpoint } from "../services/llm/client.js";
import { gatherPages, planBookQueries, sourcesOf, streamAnswer } from "../services/library/ask.js";
import { listLibraryBooks, searchLibrary } from "../services/library/read.js";
import { readEntrySpan } from "../services/library/retrieve.js";
import {
  EXTRACT_PAGE_CAP,
  EXTRACT_PAGE_CHARS,
  NOT_IN_SOURCES,
  SEARCH_LIMIT,
  extractSystemPrompt,
  extractUserPrompt,
} from "../services/library/prompts.js";

export const libraryRouter = Router();

libraryRouter.use(requireAuth);

const dmOrAdmin = requireGlobalRole("dm", "admin");
const slow = rateLimit({
  name: "library-llm",
  windowMs: 60_000,
  max: 8,
  key: (req) => `library:${req.authUserId ?? "anon"}`,
  message: "Too many book questions at once. Wait a moment and try again.",
});

const pageRef = z.object({
  bookId: z.string().trim().min(1).max(80),
  page: z.number().int().min(1).max(1_000_000),
  title: z.string().trim().max(300).optional(),
});

const extractBody = z.object({
  type: z.enum(["spell", "monster", "item", "feat"]),
  pages: z.array(pageRef).min(1).max(EXTRACT_PAGE_CAP).optional(),
  bookId: z.string().trim().min(1).max(80).optional(),
  title: z.string().trim().max(300).optional(),
  pageStart: z.number().int().min(1).max(1_000_000).optional(),
  pageEnd: z.number().int().min(1).max(1_000_000).optional(),
  target: z.string().trim().max(200).optional(),
});

libraryRouter.get("/status", (_req, res) => {
  const grimoire = configuredGrimoire();
  const llm = getAiSecrets();
  res.json({
    grimoire: grimoire != null,
    llm: llm.llmUrl !== "" && llm.llmModel !== "",
    readerBaseUrl: grimoire?.readerBaseUrl ?? "",
  });
});

libraryRouter.get("/search", async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (query.length < 2 || query.length > 200) {
    res.status(400).json({ error: "Enter at least 2 characters to search." });
    return;
  }
  const configured = configuredGrimoire();
  if (!configured) {
    res.status(400).json({ error: "Grimoire is not configured." });
    return;
  }
  try {
    const hits = await searchLibrary(configured.client, configured.readerBaseUrl, [query], SEARCH_LIMIT, {
      bookType: preferredBookType(query),
    });
    res.json({ hits });
  } catch (err) {
    sendGrimoireError(res, err);
  }
});

libraryRouter.get("/books", async (_req, res) => {
  const configured = configuredGrimoire();
  if (!configured) {
    res.status(400).json({ error: "Grimoire is not configured." });
    return;
  }
  try {
    res.json({ books: await listLibraryBooks(configured.client) });
  } catch (err) {
    sendGrimoireError(res, err);
  }
});

libraryRouter.post("/ask", slow, async (req, res) => {
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (question.length < 2 || question.length > 500) {
    res.status(400).json({ error: "Ask a question of at least 2 characters." });
    return;
  }
  const configured = configuredGrimoire();
  if (!configured) {
    res.status(400).json({ error: "Grimoire is not configured." });
    return;
  }
  const endpoint = endpointFromSettings();
  if (!endpoint.baseUrl || !endpoint.model) {
    res.status(400).json({ error: "No model is configured." });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  const send = (event: unknown) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    send({ type: "status", message: "Choosing search terms…" });
    const plan = await planBookQueries(endpoint, question);
    const queries = plan.queries.length > 0 ? plan.queries : fallbackQueries(question);
    send({ type: "status", message: queries.length ? `Searching: ${queries.join("; ")}` : "Searching…" });
    const gathered = await gatherPages(configured.client, configured.readerBaseUrl, question, {
      ...plan,
      queries,
    });
    if (gathered.retried) send({ type: "status", message: `Trying another search: ${gathered.queries.join("; ")}` });
    const pages = gathered.pages;
    const sources = sourcesOf(pages);
    if (pages.length === 0) {
      send({ type: "token", text: NOT_IN_SOURCES });
      send({ type: "sources", sources });
      send({ type: "done" });
      res.end();
      return;
    }
    send({ type: "status", message: "Reading the matching pages…" });
    for await (const text of streamAnswer(endpoint, question, pages)) {
      send({ type: "token", text });
    }
    send({ type: "sources", sources });
    send({ type: "done" });
    res.end();
  } catch (err) {
    send({ type: "error", message: libraryErrorMessage(err) });
    res.end();
  }
});

libraryRouter.post("/extract", dmOrAdmin, slow, async (req, res) => {
  const parsed = extractBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  const configured = configuredGrimoire();
  if (!configured) {
    res.status(400).json({ error: "Grimoire is not configured." });
    return;
  }
  const endpoint = endpointFromSettings();
  if (!endpoint.model) {
    res.status(400).json({ error: "No model is configured." });
    return;
  }

  let refs: { bookId: string; page: number; title: string }[];
  try {
    refs = resolvePages(parsed.data);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Invalid pages." });
    return;
  }

  try {
    refs = await withBookTitles(configured.client, refs);
    const target = parsed.data.target?.trim() ?? "";
    const terms = extractTargetTerms(target);
    const pages: { title: string; page: number; bookId: string; url: string; text: string; hint?: string }[] = [];
    const seen = new Set<string>();
    for (const ref of refs) {
      if (pages.length >= EXTRACT_PAGE_CAP) break;
      const span = await readEntrySpan(
        configured.client,
        ref.bookId,
        ref.page,
        ref.title,
        EXTRACT_PAGE_CHARS,
        EXTRACT_PAGE_CAP - pages.length,
        refs.map((item) => item.page),
        terms,
      );
      for (const page of span) {
        const key = `${page.bookId}:${page.page}`;
        if (seen.has(key)) continue;
        seen.add(key);
        pages.push({
          title: page.title,
          page: page.page,
          bookId: page.bookId,
          url: sourceForPages(configured.readerBaseUrl, page.bookId, page.title, [page.page]).url,
          text: page.text,
          ...(page.hint ? { hint: page.hint } : {}),
        });
      }
    }
    const readable = pages.filter((page) => page.text);
    if (readable.length === 0) {
      const hint = pages.find((page) => page.hint)?.hint;
      res.status(404).json({
        error: hint ?? "Those pages have no text yet. If the book was scanned, re-run OCR in Grimoire. This app does not OCR pages.",
      });
      return;
    }
    const completion = await completeChat(
      endpoint,
      [
        { role: "system", content: extractSystemPrompt(parsed.data.type, target) },
        { role: "user", content: extractUserPrompt(readable, target) },
      ],
      { json: true, temperature: 0, maxTokens: 1200, timeoutMs: 120_000 },
    );
    const raw = completion.content || completion.reasoning;
    const model = modelPayload(raw);
    let draft = draftFromModel(parsed.data.type as CustomContentType, raw);
    const nameWarning = nameMismatchWarning(target, draft.name);
    if (nameWarning) draft = { ...draft, warnings: [...draft.warnings, nameWarning] };
    const detectedType =
      detectExtractType(readable.map((page) => page.text).join("\n\n")) ??
      modelExtractType(model) ??
      draft.suggestedType ??
      null;
    const bookSource = sourceForPages(
      configured.readerBaseUrl,
      refs[0].bookId,
      refs[0].title,
      refs.map((ref) => ref.page),
    );
    res.json({
      draft,
      detectedType,
      model,
      bookSource,
      pages: pages.map((page) => ({ ...page, text: page.text.slice(0, 1500) })),
    });
  } catch (err) {
    const message = libraryErrorMessage(err);
    const status = err instanceof LlmError ? (err.status === 504 ? 504 : 502) : err instanceof GrimoireHttpError ? (err.status || 502) : 502;
    res.status(status).json({ error: message });
  }
});

async function withBookTitles(
  client: GrimoireClient,
  refs: { bookId: string; page: number; title: string }[],
): Promise<{ bookId: string; page: number; title: string }[]> {
  const needsLookup = refs.some((ref) => !ref.title.trim() || ref.title.trim().toLowerCase() === "untitled book");
  if (!needsLookup) return refs;
  let books: LibraryBook[] = [];
  try {
    books = await listLibraryBooks(client);
  } catch {
    return refs;
  }
  return refs.map((ref) => {
    const given = ref.title.trim();
    if (given && given.toLowerCase() !== "untitled book") return ref;
    const found = books.find((book) => book.id === ref.bookId)?.title?.trim();
    return { ...ref, title: found || given || "Untitled book" };
  });
}

function modelPayload(raw: string): unknown {
  const json = extractJsonObject(raw);
  if (!json) return null;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}

function resolvePages(input: z.infer<typeof extractBody>): { bookId: string; page: number; title: string }[] {
  if (input.pages && input.pages.length > 0) {
    return input.pages.map((page) => ({
      bookId: assertPathToken(page.bookId, "Book"),
      page: page.page,
      title: page.title?.trim() || "Untitled book",
    }));
  }
  if (!input.bookId || input.pageStart == null) {
    throw new GrimoireUrlError("Pick a search result or a book and a page.");
  }
  const bookId = assertPathToken(input.bookId, "Book");
  const start = input.pageStart;
  const end = input.pageEnd ?? start;
  if (end < start) throw new GrimoireUrlError("The last page has to come after the first.");
  if (end - start + 1 > EXTRACT_PAGE_CAP) {
    throw new GrimoireUrlError(`Pick at most ${EXTRACT_PAGE_CAP} pages. A local model cannot read a whole chapter at once.`);
  }
  const title = input.title?.trim() || "Untitled book";
  const pages = [];
  for (let page = start; page <= end; page++) pages.push({ bookId, page, title });
  return pages;
}

function endpointFromSettings(): LlmEndpoint {
  const saved = getAiSecrets();
  return {
    baseUrl: saved.llmUrl,
    model: saved.llmModel,
    apiKey: saved.llmApiKey,
    basicUser: saved.llmBasicUser,
    basicPassword: saved.llmBasicPassword,
  };
}

function libraryErrorMessage(err: unknown): string {
  if (err instanceof LlmError || err instanceof GrimoireHttpError || err instanceof GrimoireUrlError) return err.message;
  return "The book lookup failed.";
}

function sendGrimoireError(res: import("express").Response, err: unknown) {
  if (err instanceof GrimoireHttpError) {
    const status = err.status === 401 || err.status === 403 ? err.status : 502;
    res.status(status).json({ error: err.message });
    return;
  }
  res.status(502).json({ error: err instanceof Error ? err.message : "Grimoire is unreachable." });
}
