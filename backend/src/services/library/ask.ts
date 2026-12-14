import { fallbackQueries, planFromModelText, planFromToolArguments, preferredBookType, type BookQueryPlan } from "shared";
import { completeChat, streamChat, LlmError, type LlmEndpoint } from "../llm/client.js";
import type { GrimoireClient } from "../grimoire/client.js";
import { ASK_PAGE_CAP, ASK_PAGE_CHARS, askSystemPrompt, askUserPrompt, planSystemPrompt } from "./prompts.js";
import { gatherForQuestion, type GatherResult, type RetrievedPage } from "./retrieve.js";

export interface AskSource {
  n: number;
  bookId: string;
  title: string;
  page: number;
  url: string;
  hint?: string;
  rank?: { score: number; reasons: string[] };
}

export interface AskPlan {
  queries: string[];
  book: string;
  bookType: string;
  mode: "tools" | "json" | "keywords";
  pages: RetrievedPage[];
}

export async function planBookQueries(endpoint: LlmEndpoint, question: string): Promise<Omit<AskPlan, "pages">> {
  const messages = [
    { role: "system", content: planSystemPrompt() },
    { role: "user", content: question },
  ];
  try {
    const first = await completeChat(endpoint, messages, { tools: true, temperature: 0, maxTokens: 240, timeoutMs: 45_000 });
    const fromTools = first.toolCalls.flatMap((call) => (call.name === "search_books" ? [planFromToolArguments(call.arguments)] : []));
    const planned = fromTools.find((plan): plan is BookQueryPlan => plan != null);
    if (planned) return { ...withBookType(planned, question), mode: "tools" };
    const fromText = planFromModelText(first.content || first.reasoning);
    if (fromText) return { ...withBookType(fromText, question), mode: "json" };
  } catch (err) {
    if (err instanceof LlmError && (err.status === 400 || err.status === 422)) {
      try {
        const second = await completeChat(endpoint, messages, { json: true, temperature: 0, maxTokens: 240, timeoutMs: 45_000 });
        const fromText = planFromModelText(second.content || second.reasoning);
        if (fromText) return { ...withBookType(fromText, question), mode: "json" };
      } catch {
        // The keyword fallback below still searches.
      }
    }
  }
  return { queries: fallbackQueries(question), book: "", bookType: preferredBookType(question), mode: "keywords" };
}

export async function gatherPages(
  client: GrimoireClient,
  baseUrl: string,
  question: string,
  plan: { queries: string[]; book: string; bookType: string },
): Promise<GatherResult> {
  return gatherForQuestion(client, baseUrl, question, plan, ASK_PAGE_CAP, ASK_PAGE_CHARS);
}

function withBookType(plan: BookQueryPlan, question: string): { queries: string[]; book: string; bookType: string } {
  return {
    queries: plan.queries.slice(0, 2),
    book: plan.book,
    bookType: plan.bookType || preferredBookType(question),
  };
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
  return pages.map((page) => ({
    n: page.n,
    bookId: page.bookId,
    title: page.title,
    page: page.page,
    url: page.url,
    ...(page.hint ? { hint: page.hint } : {}),
    rank: page.rank,
  }));
}
