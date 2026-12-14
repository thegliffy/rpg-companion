/** OpenAI-compatible chat client for a local model (Ollama `/v1` or Open WebUI `/api`).
 * Secrets stay in the headers built here and are stripped out of error text. */

export interface LlmEndpoint {
  baseUrl: string;
  model: string;
  apiKey: string;
  basicUser: string;
  basicPassword: string;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatResult {
  content: string;
  reasoning: string;
  toolCalls: ToolCall[];
}

export class LlmError extends Error {
  readonly status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "LlmError";
    this.status = status;
  }
}

export function llmHeaders(endpoint: Pick<LlmEndpoint, "apiKey" | "basicUser" | "basicPassword">): Headers {
  const headers = new Headers({ "Content-Type": "application/json", Accept: "application/json" });
  const key = endpoint.apiKey.trim();
  const user = endpoint.basicUser.trim();
  if (user) {
    // A reverse proxy that requires HTTP basic auth consumes Authorization, so the
    // model key cannot ride in that same header. It goes in X-LLM-Authorization.
    const token = Buffer.from(`${user}:${endpoint.basicPassword}`, "utf8").toString("base64");
    headers.set("Authorization", `Basic ${token}`);
    if (key) headers.set("X-LLM-Authorization", `Bearer ${key}`);
  } else if (key) {
    headers.set("Authorization", `Bearer ${key}`);
  }
  return headers;
}

export function modelIdsFromBody(body: unknown): string[] {
  const rows = Array.isArray(body)
    ? body
    : isRecord(body) && Array.isArray(body.data)
      ? body.data
      : isRecord(body) && Array.isArray(body.models)
        ? body.models
        : [];
  const ids: string[] = [];
  for (const row of rows) {
    const id = typeof row === "string" ? row : isRecord(row) ? stringOf(row.id) || stringOf(row.name) : "";
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

export function parseChatCompletion(body: unknown): ChatResult {
  const choice = isRecord(body) && Array.isArray(body.choices) ? body.choices[0] : undefined;
  const message = isRecord(choice)
    ? isRecord(choice.message)
      ? choice.message
      : isRecord(choice.delta)
        ? choice.delta
        : {}
    : {};
  return {
    content: stringOf(message.content),
    reasoning: stringOf(message.reasoning_content) || stringOf(message.reasoning),
    toolCalls: toolCallsOf(message.tool_calls),
  };
}

/** Prefer the answer. Reasoning is only used when the model spent the whole budget thinking. */
export function finishStream(parts: { content: string; reasoning: string }[]): string {
  const content = parts.map((part) => part.content).join("");
  if (content.trim()) return content;
  return parts.map((part) => part.reasoning).join("");
}

export async function listModels(endpoint: LlmEndpoint, timeoutMs = 15_000): Promise<string[]> {
  const body = await requestJson(endpoint, "models", { method: "GET" }, timeoutMs);
  return modelIdsFromBody(body);
}

export async function completeChat(
  endpoint: LlmEndpoint,
  messages: { role: string; content: string }[],
  opts: {
    temperature?: number;
    maxTokens?: number;
    timeoutMs?: number;
    json?: boolean;
    tools?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<ChatResult> {
  const payload: Record<string, unknown> = {
    model: endpoint.model,
    messages,
    temperature: opts.temperature ?? 0.2,
    max_tokens: opts.maxTokens ?? 800,
    stream: false,
  };
  if (opts.json) payload.response_format = { type: "json_object" };
  if (opts.tools) {
    payload.tools = [SEARCH_TOOL];
    payload.tool_choice = "auto";
  }
  try {
    const body = await requestJson(endpoint, "chat/completions", { method: "POST", body: JSON.stringify(payload) }, opts.timeoutMs ?? 60_000, opts.signal);
    return parseChatCompletion(body);
  } catch (err) {
    if (opts.json && err instanceof LlmError && (err.status === 400 || err.status === 422)) {
      delete payload.response_format;
      const body = await requestJson(endpoint, "chat/completions", { method: "POST", body: JSON.stringify(payload) }, opts.timeoutMs ?? 60_000, opts.signal);
      return parseChatCompletion(body);
    }
    throw err;
  }
}

export async function* streamChat(
  endpoint: LlmEndpoint,
  messages: { role: string; content: string }[],
  opts: { temperature?: number; maxTokens?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): AsyncGenerator<string> {
  const payload = {
    model: endpoint.model,
    messages,
    temperature: opts.temperature ?? 0.2,
    max_tokens: opts.maxTokens ?? 700,
    stream: true,
  };
  const res = await send(endpoint, "chat/completions", { method: "POST", body: JSON.stringify(payload) }, opts.timeoutMs ?? 180_000, opts.signal);
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("text/event-stream") && !type.includes("ndjson") && !type.includes("text/plain")) {
    const body = await readBody(res, endpoint);
    const parsed = parseChatCompletion(body);
    const text = parsed.content.trim() ? parsed.content : parsed.reasoning;
    if (text) yield text;
    return;
  }
  if (!res.body) throw new LlmError("The model returned an empty stream.", 502);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const parts: { content: string; reasoning: string }[] = [];
  let yieldedContent = false;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const delta = deltaFromLine(line);
      if (!delta) continue;
      parts.push(delta);
      if (delta.content) {
        yieldedContent = true;
        yield delta.content;
      }
    }
  }
  if (!yieldedContent) {
    const reasoning = finishStream(parts);
    if (reasoning) yield reasoning;
  }
}

const SEARCH_TOOL = {
  type: "function",
  function: {
    name: "search_books",
    description: "Search the owner's books. Use 1 or 2 short keyword queries. Name a book only if the question names one.",
    parameters: {
      type: "object",
      properties: {
        queries: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 2 },
        book: { type: "string", description: "Book title if the question names one. Otherwise empty." },
        bookType: {
          type: "string",
          enum: ["", "phb", "dmg", "mm", "srd", "core"],
          description: "phb for spells, classes, combat, and resting. dmg for DM rules and magic items. mm for monsters. srd if they ask for the SRD.",
        },
      },
      required: ["queries"],
    },
  },
};

function deltaFromLine(line: string): { content: string; reasoning: string } | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return null;
  const data = trimmed.slice(5).trim();
  if (!data || data === "[DONE]") return null;
  try {
    const parsed = parseChatCompletion(JSON.parse(data) as unknown);
    if (!parsed.content && !parsed.reasoning) return null;
    return { content: parsed.content, reasoning: parsed.reasoning };
  } catch {
    return null;
  }
}

async function requestJson(endpoint: LlmEndpoint, path: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
  const res = await send(endpoint, path, init, timeoutMs, signal);
  return readBody(res, endpoint);
}

async function send(endpoint: LlmEndpoint, path: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    if (signal?.aborted) throw new LlmError("Generation cancelled.", 499);
    const res = await fetch(joinUrl(endpoint.baseUrl, path), {
      ...init,
      headers: llmHeaders(endpoint),
      redirect: "manual",
      signal: ctrl.signal,
    });
    if (res.status >= 300 && res.status < 400) {
      throw new LlmError("The model endpoint redirected the request. Redirects are not followed.", res.status);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new LlmError(`The model returned HTTP ${res.status}. ${scrub(text, endpoint)}`.trim(), res.status);
    }
    return res;
  } catch (err) {
    if (err instanceof LlmError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      if (signal?.aborted) throw new LlmError("Generation cancelled.", 499);
      throw new LlmError("The model did not respond in time.", 504);
    }
    throw new LlmError("The model endpoint is unreachable.", 503);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

async function readBody(res: Response, endpoint: LlmEndpoint): Promise<unknown> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new LlmError(`The model returned text that was not JSON. ${scrub(text, endpoint)}`.trim(), 502);
  }
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

function scrub(text: string, endpoint: LlmEndpoint): string {
  let out = text.replace(/\s+/g, " ").trim().slice(0, 180);
  for (const secret of [endpoint.apiKey, endpoint.basicPassword]) {
    if (secret.length >= 4) out = out.split(secret).join("•••");
  }
  return out;
}

function toolCallsOf(value: unknown): ToolCall[] {
  if (!Array.isArray(value)) return [];
  const out: ToolCall[] = [];
  for (const row of value) {
    if (!isRecord(row)) continue;
    const fn = isRecord(row.function) ? row.function : row;
    const name = stringOf(fn.name);
    if (!name) continue;
    const args = typeof fn.arguments === "string" ? fn.arguments : fn.arguments == null ? "" : JSON.stringify(fn.arguments);
    out.push({ id: stringOf(row.id), name, arguments: args });
  }
  return out;
}

function stringOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
