import {
  fallbackQueries,
  queriesFromModelText,
  queriesFromToolArguments,
} from "shared";
import { completeChat, streamChat, LlmError, type LlmEndpoint } from "../llm/client.js";
import type { GrimoireClient } from "../grimoire/client.js";
import { ASK_PAGE_CAP, ASK_PAGE_CHARS, SEARCH_LIMIT, askSystemPrompt, askUserPrompt, planSystemPrompt } from "./prompts.js";
import { readPage, searchLibrary } from "./read.js";
import type { BookPageHit } from "../grimoire/pages.js";

export interface AskSource {
  n: number;
  bookId: string;
  title: string;
  page: number;
  url: string;
}

export interface AskPlan {
  queries: string[];
  mode: "tools" | "json" | "keywords";
  hits: BookPageHit[];
  pages: { n: number; title: string; page: number; bookId: string; url: string; text: string }[];
}

export async function planBookQueries(endpoint: LlmEndpoint, question: string): Promise<{ queries: string[]; mode: AskPlan["mode"] }> {
  const messages = [
    { role: "system", content: planSystemPrompt() },
    { role: "user", content: question },
  ];
  try {
    const first = await completeChat(endpoint, messages, { tools: true, temperature: 0, maxTokens: 200, timeoutMs: 45_000 });
    const fromTools = first.toolCalls.flatMap((call) => (call.name === "search_books" ? queriesFromToolArguments(call.arguments) : []));
    if (fromTools.length > 0) return { queries: fromTools.slice(0, 2), mode: "tools" };
    const fromText = queriesFromModelText(first.content || first.reasoning);
    if (fromText.length > 0) return { queries: fromText, mode: "json" };
  } catch (err) {
    if (err instanceof LlmError && (err.status === 400 || err.status === 422)) {
      try {
        const second = await completeChat(endpoint, messages, { json: true, temperature: 0, maxTokens: 200, timeoutMs: 45_000 });
        const fromText = queriesFromModelText(second.content || second.reasoning);
        if (fromText.length > 0) return { queries: fromText, mode: "json" };
      } catch {
        // The keyword fallback below still searches.
      }
    }
  }
  return { queries: fallbackQueries(question), mode: "keywords" };
}

export async function gatherPages(client: GrimoireClient, baseUrl: string, queries: string[]): Promise<AskPlan["pages"]> {
  const hits = await searchLibrary(client, baseUrl, queries, SEARCH_LIMIT);
  const pages: AskPlan["pages"] = [];
  for (const hit of hits) {
    if (pages.length >= ASK_PAGE_CAP) break;
    const text = await readPage(client, hit.bookId, hit.page, ASK_PAGE_CHARS);
    if (!text) continue;
    pages.push({ n: pages.length + 1, title: hit.title, page: hit.page, bookId: hit.bookId, url: hit.url, text });
  }
  return pages;
}

export function streamAnswer(endpoint: LlmEndpoint, question: string, pages: AskPlan["pages"]): AsyncGenerator<string> {
  return streamChat(
    endpoint,
    [
      { role: "system", content: askSystemPrompt() },
      { role: "user", content: askUserPrompt(question, pages) },
    ],
    { temperature: 0.2, maxTokens: 700, timeoutMs: 180_000 },
  );
}

export function sourcesOf(pages: AskPlan["pages"]): AskSource[] {
  return pages.map((page) => ({ n: page.n, bookId: page.bookId, title: page.title, page: page.page, url: page.url }));
}
