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
    assert.deepEqual(await beforeConfig.json(), { grimoire: false, llm: true, readerBaseUrl: "" });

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

  it("keeps spell fields when the page filter asks for a monster", async () => {
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith(baseUrl)) return originalFetch(input, init);
      assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer ${LLM_KEY}`);
      return jsonResponse(200, {
        choices: [{
          message: {
            content: JSON.stringify({
              name: "Flame Blade",
              type: "spell",
              data: {
                level: 2,
                school: "evocation",
                castingTime: "1 bonus action",
                range: "Self",
                duration: "Concentration, up to 10 minutes",
                description: "You evoke a fiery blade.",
                classes: ["druid"],
              },
            }),
          },
        }],
      });
    };
    const extracted = await authed(dmCookie, "/api/library/extract", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "monster", pages: [{ bookId: BOOK, page: 241, title: "Player's Handbook" }] }),
    });
    assert.equal(extracted.status, 200);
    const body = await extracted.json();
    assert.equal(body.draft.ok, false);
    assert.notDeepEqual(body.draft.data, {});
    assert.equal(body.draft.suggestedType, "spell");
    assert.equal(body.detectedType, "spell");
    assert.match(body.draft.issues.join(" "), /spell/i);
    assert.equal(body.draft.data.castingTime, "1 bonus action");
    assert.equal(listVisibleCustomContent(1).length, 0);
  });

  it("tells the model to extract flame blade, not the earlier fire bolt, and warns on a mismatch", async () => {
    const shared = `Fire Bolt
Evocation cantrip

Casting Time: 1 action
Range: 120 feet
Components: V, S
Duration: Instantaneous

You hurl a mote of fire.

Flame Blade
2nd-level evocation

Casting Time: 1 bonus action
Range: Self
Components: V, S, M (a leaf of sumac)
Duration: Concentration, up to 10 minutes

You evoke a fiery blade in your free hand.`;
    setGrimoireFetchForTests(async (input, init) => {
      const url = String(input);
      assert.equal(new Headers(init?.headers).get("X-API-Key"), KEY);
      assert.equal(init?.redirect, "manual");
      assert.equal(url.includes("grimm.gliffy.tv"), false);
      if (url.includes("/page/243/text")) return jsonResponse(200, { text: shared });
      if (url.includes("/api/books?")) return jsonResponse(200, { books: [{ id: BOOK, title: "Player's Handbook", page_count: 320 }] });
      return jsonResponse(404, { detail: "not found" });
    });
    let prompt = "";
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith(baseUrl)) return originalFetch(input, init);
      const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
      prompt = body.messages.map((message) => message.content).join("\n");
      return jsonResponse(200, {
        choices: [{
          message: {
            content: JSON.stringify({
              name: "Fire Bolt",
              type: "spell",
              data: { level: 0, school: "evocation", castingTime: "1 action", description: "You hurl a mote of fire.", classes: ["wizard"] },
            }),
          },
        }],
      });
    };
    const extracted = await authed(dmCookie, "/api/library/extract", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "spell",
        target: "flame blade",
        pages: [{ bookId: BOOK, page: 243, title: "Player's Handbook" }],
      }),
    });
    assert.equal(extracted.status, 200);
    const body = await extracted.json();
    assert.match(prompt, /flame blade/i);
    assert.match(prompt, /Entry to extract: flame blade/);
    assert.equal(prompt.includes("Fire Bolt"), false);
    assert.match(prompt, /Flame Blade/);
    assert.match(body.draft.warnings.join(" "), /Fire Bolt/);
    assert.match(body.draft.warnings.join(" "), /flame blade/);
  });

  it("cites the book title and the public reader URL, and still calls the internal API", async () => {
    const MM = "6f1c2a40-2222-4a1e-9c0a-bbbbbbbbbbbb";
    const seen: string[] = [];
    const saved = await authed(adminCookie, "/api/integrations/grimoire/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ publicUrl: "https://grimm.gliffy.tv/" }),
    });
    assert.equal(saved.status, 200);
    const config = await saved.json();
    assert.equal(config.config.publicUrl, "https://grimm.gliffy.tv");
    assert.equal(config.config.baseUrl, "http://grimoire.local:9481");
    assert.equal(JSON.stringify(config).includes(KEY), false);

    setGrimoireFetchForTests(async (input, init) => {
      const url = String(input);
      seen.push(url);
      assert.equal(new Headers(init?.headers).get("X-API-Key"), KEY);
      assert.equal(url.includes(KEY), false);
      assert.equal(init?.redirect, "manual");
      if (url.includes("/api/search")) {
        return jsonResponse(200, {
          query: "goblin",
          total: 1,
          results: [{
            id: MM,
            book_title: "Monster Manual",
            page_number: 250,
            snippet: "a <mark>goblin</mark> <img src=x onerror=alert(1)>",
          }],
        });
      }
      if (url.includes("/page/250/text")) {
        return jsonResponse(200, { text: "Goblin\nSmall humanoid\nArmor Class 15\nHit Points 7\nChallenge 1/4" });
      }
      if (url.includes("/api/books?")) {
        return jsonResponse(200, { books: [{ id: MM, title: "Monster Manual", page_count: 352 }] });
      }
      return jsonResponse(404, { detail: "not found" });
    });
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith(baseUrl)) return originalFetch(input, init);
      return jsonResponse(200, {
        choices: [{ message: { content: JSON.stringify({ name: "Goblin", data: { cr: 0.25, hp: 7, str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 } }) } }],
      });
    };

    const search = await authed(playerCookie, "/api/library/search?q=goblin");
    assert.equal(search.status, 200);
    const hits = await search.json();
    assert.equal(hits.hits[0].title, "Monster Manual");
    assert.equal(hits.hits[0].url, `https://grimm.gliffy.tv/library/book/${MM}?page=250`);
    assert.deepEqual(hits.hits[0].snippet.filter((part: { highlight: boolean }) => part.highlight), [{ text: "goblin", highlight: true }]);
    assert.equal(JSON.stringify(hits).includes("<mark>"), false);
    assert.equal(JSON.stringify(hits).includes("<img"), false);

    const extracted = await authed(dmCookie, "/api/library/extract", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "monster", pages: [{ bookId: MM, page: 250 }] }),
    });
    assert.equal(extracted.status, 200);
    const draft = await extracted.json();
    assert.equal(draft.bookSource.bookTitle, "Monster Manual");
    assert.equal(draft.bookSource.page, 250);
    assert.equal(draft.bookSource.url, `https://grimm.gliffy.tv/library/book/${MM}?page=250`);
    assert.ok(seen.length > 0);
    assert.ok(seen.every((url) => url.startsWith("http://grimoire.local:9481")));
    assert.equal(seen.some((url) => url.includes("grimm.gliffy.tv")), false);

    const cleared = await authed(adminCookie, "/api/integrations/grimoire/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ publicUrl: "" }),
    });
    assert.equal(cleared.status, 200);
    assert.equal((await cleared.json()).config.publicUrl, "");
  });
});
