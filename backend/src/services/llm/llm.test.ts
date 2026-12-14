import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { finishStream, llmHeaders, modelIdsFromBody, parseChatCompletion, streamChat, type LlmEndpoint } from "./client.js";

const endpoint = (extra: Partial<LlmEndpoint> = {}): LlmEndpoint => ({
  baseUrl: "http://llm.local/v1",
  model: "qwen",
  apiKey: "",
  basicUser: "",
  basicPassword: "",
  ...extra,
});

describe("LLM auth headers", () => {
  it("sends a bearer token when only an API key is set", () => {
    const headers = llmHeaders(endpoint({ apiKey: "sk-live-secret" }));
    assert.equal(headers.get("Authorization"), "Bearer sk-live-secret");
    assert.equal(headers.get("X-LLM-Authorization"), null);
  });

  it("sends basic auth when that is the only credential", () => {
    const headers = llmHeaders(endpoint({ basicUser: "casa", basicPassword: "s3cret" }));
    const expected = `Basic ${Buffer.from("casa:s3cret", "utf8").toString("base64")}`;
    assert.equal(headers.get("Authorization"), expected);
    assert.equal(headers.get("X-LLM-Authorization"), null);
  });

  it("keeps basic auth on Authorization and the API key on a separate header", () => {
    const headers = llmHeaders(endpoint({ apiKey: "sk-openwebui", basicUser: "casa", basicPassword: "s3cret" }));
    assert.match(headers.get("Authorization") ?? "", /^Basic /);
    assert.equal(headers.get("X-LLM-Authorization"), "Bearer sk-openwebui");
    assert.equal((headers.get("Authorization") ?? "").includes("sk-openwebui"), false);
  });
});

describe("LLM responses", () => {
  it("reads OpenAI and Ollama model lists", () => {
    assert.deepEqual(modelIdsFromBody({ data: [{ id: "qwen" }, { id: "llama" }] }), ["qwen", "llama"]);
    assert.deepEqual(modelIdsFromBody({ models: [{ name: "qwen:latest" }] }), ["qwen:latest"]);
  });

  it("prefers the answer over reasoning, and keeps reasoning when that is all the model returned", () => {
    const both = parseChatCompletion({
      choices: [{ message: { content: "{\"queries\":[\"fireball\"]}", reasoning_content: "thinking" } }],
    });
    assert.equal(both.content.includes("fireball"), true);
    assert.equal(
      finishStream([
        { content: "", reasoning: "think" },
        { content: "The spell deals 8d6.", reasoning: "" },
      ]),
      "The spell deals 8d6.",
    );
    assert.equal(finishStream([{ content: "", reasoning: "only thoughts" }]), "only thoughts");
  });

  it("reads tool calls and streams SSE tokens without leaking the key", async () => {
    const parsed = parseChatCompletion({
      choices: [{
        message: {
          content: null,
          tool_calls: [{ id: "call_1", type: "function", function: { name: "search_books", arguments: "{\"queries\":[\"grappling\"]}" } }],
        },
      }],
    });
    assert.equal(parsed.toolCalls[0].name, "search_books");
    assert.equal(parsed.toolCalls[0].arguments.includes("grappling"), true);

    const key = "sk-stream-secret";
    const sse = [
      'data: {"choices":[{"delta":{"content":"Grappled"}}]}',
      "",
      'data: {"choices":[{"delta":{"content":" creatures"}}]}',
      "",
      "data: [DONE]",
      "",
    ].join("\n");
    const fetchImpl = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      assert.equal(String(input).includes(key), false);
      assert.equal(headers.get("Authorization"), `Bearer ${key}`);
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    };
    try {
      let text = "";
      for await (const chunk of streamChat(endpoint({ apiKey: key }), [{ role: "user", content: "hi" }], { timeoutMs: 5_000 })) {
        text += chunk;
      }
      assert.equal(text, "Grappled creatures");
    } finally {
      globalThis.fetch = fetchImpl;
    }
  });

  it("scrubs the API key out of an error body", async () => {
    const key = "sk-error-secret-value";
    const fetchImpl = globalThis.fetch;
    globalThis.fetch = async () => new Response(`bad key ${key}`, { status: 401 });
    try {
      await streamChat(endpoint({ apiKey: key }), [{ role: "user", content: "hi" }], { timeoutMs: 5_000 }).next();
      assert.fail("expected an error");
    } catch (err) {
      assert.equal(err instanceof Error, true);
      assert.equal((err as Error).message.includes(key), false);
      assert.match((err as Error).message, /HTTP 401/);
    } finally {
      globalThis.fetch = fetchImpl;
    }
  });
});
