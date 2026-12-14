import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import express from "express";
import type { Server } from "node:http";
import { setupTestDatabase } from "../test/harness.js";
import { createSessionMiddleware } from "../middleware/session.js";
import { resolveAuth } from "../middleware/auth.js";
import { authRouter } from "./auth.routes.js";
import { adminRouter } from "./admin.routes.js";
import { libraryRouter } from "./library.routes.js";
import { grimoireRouter } from "./grimoire.routes.js";
import { customContentRouter } from "./customContent.routes.js";
import { createUser, updateUserRole } from "../services/users.service.js";
import { listVisibleCustomContent } from "../services/customContent.service.js";
import { setGrimoireFetchForTests } from "../services/grimoire/client.js";

process.env.SESSION_SECRET = process.env.SESSION_SECRET ?? "test-session-secret";

const KEY = "grim_library_route_secret";
const BOOK = "6f1c2a40-1111-4a1e-9c0a-aaaaaaaaaaaa";
const LLM_KEY = "sk-route-secret-value";

let server: Server;
let baseUrl: string;
let adminCookie = "";
let dmCookie = "";
let playerCookie = "";
const originalFetch = globalThis.fetch;

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

before(async () => {
  setupTestDatabase();
  const admin = await createUser("lib-admin", "password-1");
  const player = await createUser("lib-player", "password-1");
  const dm = await createUser("lib-dm", "password-1");
  await updateUserRole(dm.id, "dm");
  assert.equal(admin.role, "admin");
  assert.equal(player.role, "player");

  const app = express();
  app.use(express.json());
  app.use(createSessionMiddleware());
  app.use(resolveAuth);
  app.use("/api/auth", authRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/library", libraryRouter);
  app.use("/api/integrations/grimoire", grimoireRouter);
  app.use("/api/custom-content", customContentRouter);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("no port");
  baseUrl = `http://127.0.0.1:${addr.port}`;
  adminCookie = await login("lib-admin", "password-1");
  dmCookie = await login("lib-dm", "password-1");
  playerCookie = await login("lib-player", "password-1");

  setGrimoireFetchForTests(async (input, init) => {
    const url = String(input);
    const key = new Headers(init?.headers).get("X-API-Key");
    assert.equal(key, KEY);
    assert.equal(url.includes(KEY), false);
    if (url.includes("/api/search")) {
      return jsonResponse(200, {
        query: "fireball",
        total: 1,
        results: [{
          id: BOOK,
          title: "Player's Handbook",
          game_system: "Dungeons & Dragons 5e",
          page_number: 241,
          snippet: "A bright streak… <b>fireball</b> blossoms with a low roar.",
          category: "core",
          content_token: "a1b2c3d4",
          mime_type: "application/pdf",
          page_count: 320,
        }],
        book_matches: [],
        maps: [],
        tokens: [],
        audio: [],
        fields: [],
      });
    }
    if (url.includes(`/page/241/text`)) {
      return jsonResponse(200, { text: "Fireball. A bright streak flashes from your pointing finger to a point you choose within range and then blossoms with a low roar into an explosion of flame. Each creature in a 20-foot-radius sphere must make a Dexterity saving throw. A target takes 8d6 fire damage on a failed save, or half as much on a successful one." });
    }
    if (url.includes("/api/books?")) {
      return jsonResponse(200, { books: [{ id: BOOK, title: "Player's Handbook", page_count: 320 }] });
    }
    return jsonResponse(404, { detail: "not found" });
  });
});

after(async () => {
  setGrimoireFetchForTests(null);
  globalThis.fetch = originalFetch;
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
});

async function login(username: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200);
  return res.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
}

function authed(cookie: string, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("cookie", cookie);
  return fetch(`${baseUrl}${path}`, { ...init, headers });
}

describe("book search and cited answers", () => {
  it("hides the feature until Grimoire is saved, then links each hit to the reader page", async () => {
    const beforeConfig = await authed(dmCookie, "/api/library/status");
    assert.deepEqual(await beforeConfig.json(), { grimoire: false, llm: true });

    const saved = await authed(adminCookie, "/api/integrations/grimoire/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: "http://grimoire.local:9481", apiKey: KEY }),
    });
    assert.equal(saved.status, 200);
    assert.equal(JSON.stringify(await saved.json()).includes(KEY), false);

    const search = await authed(playerCookie, "/api/library/search?q=fireball");
    assert.equal(search.status, 200);
    const body = await search.json();
    assert.equal(body.hits[0].url, `http://grimoire.local:9481/library/book/${BOOK}?page=241`);
    assert.equal(body.hits[0].title, "Player's Handbook");
    assert.equal(body.hits[0].page, 241);
    assert.equal(JSON.stringify(body).includes("<b>"), false);
    assert.equal(JSON.stringify(body).includes(KEY), false);
    assert.deepEqual(body.hits[0].snippet.filter((part: { highlight: boolean }) => part.highlight), [
      { text: "fireball", highlight: true },
    ]);
  });

  it("does not save a draft, and refuses prose that is not JSON", async () => {
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith(baseUrl)) return originalFetch(input, init);
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("Authorization"), `Bearer ${LLM_KEY}`);
      assert.equal(url.includes(LLM_KEY), false);
      return jsonResponse(200, { choices: [{ message: { content: "Goblins are small. I would give them 7 hit points." } }] });
    };
    await authed(adminCookie, "/api/admin/settings/ai", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ llmUrl: "http://llm.local/v1", llmModel: "qwen", llmApiKey: LLM_KEY }),
    });
    const settings = await authed(adminCookie, "/api/admin/settings/ai");
    const settingsBody = await settings.json();
    assert.equal(JSON.stringify(settingsBody).includes(LLM_KEY), false);
    assert.equal(settingsBody.settings.llmApiKeySet, true);

    const extracted = await authed(dmCookie, "/api/library/extract", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "monster", pages: [{ bookId: BOOK, page: 241, title: "Player's Handbook" }] }),
    });
    assert.equal(extracted.status, 200);
    const draft = await extracted.json();
    assert.equal(draft.draft.ok, false);
    assert.equal(draft.bookSource.url, `http://grimoire.local:9481/library/book/${BOOK}?page=241`);
    assert.equal(listVisibleCustomContent(1).length, 0);

    const player = await authed(playerCookie, "/api/library/extract", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "spell", pages: [{ bookId: BOOK, page: 241 }] }),
    });
    assert.equal(player.status, 403);
  });

  it("streams an answer that cites only the fetched page", async () => {
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith(baseUrl)) return originalFetch(input, init);
      const body = JSON.parse(String(init?.body));
      if (body.tools) {
        return jsonResponse(200, {
          choices: [{ message: { content: null, tool_calls: [{ id: "c1", function: { name: "search_books", arguments: "{\"queries\":[\"fireball\"]}" } }] } }],
        });
      }
      const sse = 'data: {"choices":[{"delta":{"content":"A failed save takes 8d6 fire damage [1]."}}]}\n\ndata: [DONE]\n\n';
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    };
    const res = await authed(dmCookie, "/api/library/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "How much damage does fireball deal?" }),
    });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /8d6 fire damage/);
    assert.match(text, new RegExp(`/library/book/${BOOK}\\?page=241`));
    assert.equal(text.includes(LLM_KEY), false);
    assert.equal(text.includes(KEY), false);
  });
});
