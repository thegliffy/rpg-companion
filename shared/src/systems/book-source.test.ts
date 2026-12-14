import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bookSourceByName,
  bookSourceForId,
  fallbackQueries,
  grimoireReaderUrl,
  planFromToolArguments,
  queriesFromModelText,
  queriesFromToolArguments,
  rewriteReaderUrl,
  snippetParts,
  snippetText,
  toPublicAiSettings,
} from "../index.js";
import type { CustomContent } from "../types.js";

const PHB = "11111111-1111-1111-1111-111111111111";

function item(id: number, name: string, url?: string): CustomContent {
  return {
    id,
    type: "monster",
    system: "dnd5e",
    createdByUserId: 1,
    createdByUsername: "dm",
    name,
    data: {},
    status: "approved",
    approvedByUserId: 1,
    approvedAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    bookSource: url
      ? { bookId: PHB, bookTitle: "Player's Handbook", page: 241, url }
      : null,
  };
}

describe("Grimoire reader links", () => {
  it("opens the book at the page Grimoire's own search hits use", () => {
    assert.equal(
      grimoireReaderUrl("http://grimoire.local:9481/", PHB, 241),
      `http://grimoire.local:9481/library/book/${PHB}?page=241`,
    );
  });

  it("keeps a path prefix on the server URL and encodes the book id", () => {
    assert.equal(
      grimoireReaderUrl("https://books.example/grimoire", "id with space", 12),
      "https://books.example/grimoire/library/book/id%20with%20space?page=12",
    );
  });
});

describe("search snippets", () => {
  it("keeps Grimoire's <b> highlight and unescapes the surrounding text", () => {
    const parts = snippetParts("a &lt;script&gt; tag and the <b>lich</b> waits");
    assert.deepEqual(parts, [
      { text: "a <script> tag and the ", highlight: false },
      { text: "lich", highlight: true },
      { text: " waits", highlight: false },
    ]);
    assert.equal(snippetText("the <b>fireball</b> spell"), "the fireball spell");
  });

  it("drops any tag that is not the highlight", () => {
    assert.equal(snippetText("no <img src=x onerror=alert(1)> <b>goblin</b>"), "no goblin");
  });

  it("keeps a <mark> highlight and drops every other tag, including one nested inside it", () => {
    const parts = snippetParts('the <mark class="hit">flame blade</mark> spell');
    assert.deepEqual(parts, [
      { text: "the ", highlight: false },
      { text: "flame blade", highlight: true },
      { text: " spell", highlight: false },
    ]);
    assert.equal(snippetText('no <img src=x onerror=alert(1)> <mark>goblin</mark>'), "no goblin");
    assert.equal(snippetText("<mark>flame <b>blade</b></mark>"), "flame blade");
    assert.equal(snippetText("<mark><script>alert(1)</script>blade</mark>"), "alert(1)blade");
    assert.equal(JSON.stringify(parts).includes("<mark>"), false);
  });
});

describe("public reader links", () => {
  it("rewrites a saved LAN citation onto the public Grimoire URL", () => {
    const stored = `http://10.0.0.10:9481/library/book/${PHB}?page=250`;
    assert.equal(
      rewriteReaderUrl(stored, "https://grimm.gliffy.tv"),
      `https://grimm.gliffy.tv/library/book/${PHB}?page=250`,
    );
    assert.equal(
      rewriteReaderUrl(stored, "https://books.example/grimoire/"),
      `https://books.example/grimoire/library/book/${PHB}?page=250`,
    );
    assert.equal(rewriteReaderUrl(stored, ""), stored);
    assert.equal(rewriteReaderUrl("https://example.com/other", "https://grimm.gliffy.tv"), "https://example.com/other");
  });
});

describe("search queries", () => {
  it("reads tool-call arguments and drops field syntax", () => {
    assert.deepEqual(queriesFromToolArguments({ queries: ["title:fireball", "grappling rules", "a"] }), [
      "title fireball",
      "grappling rules",
    ]);
  });

  it("keeps a book title and a core-book hint from the planner", () => {
    assert.deepEqual(planFromToolArguments({ queries: ["fireball"], book: "Player's Handbook", bookType: "PHB" }), {
      queries: ["fireball"],
      book: "Player's Handbook",
      bookType: "phb",
    });
  });

  it("reads a JSON plan from a model that cannot call tools", () => {
    const text = "Sure!\n```json\n{\"queries\":[\"grappled condition\"]}\n```";
    assert.deepEqual(queriesFromModelText(text), ["grappled condition"]);
  });

  it("falls back to a few keywords from the question", () => {
    assert.deepEqual(fallbackQueries("How does grappling work in combat?"), ["grappling work combat"]);
  });
});

describe("book sources on content", () => {
  it("finds a source by custom id and by initiative name", () => {
    const url = `http://grimoire.local:9481/library/book/${PHB}?page=241`;
    const items = [item(4, "Goblin", url), item(5, "Bandit")];
    assert.equal(bookSourceForId(items, "custom-4")?.url, url);
    assert.equal(bookSourceForId(items, "fire-bolt"), null);
    assert.equal(bookSourceByName(items, "Goblin 2")?.page, 241);
    assert.equal(bookSourceByName(items, "Bandit"), null);
  });
});

describe("AI settings shown to the browser", () => {
  it("masks secrets and does not return them", () => {
    const secret = "sk-live-supersecretvalue";
    const password = "basic-password-value";
    const pub = toPublicAiSettings({
      llmUrl: "https://chat.example/api",
      llmModel: "qwen",
      llmApiKey: secret,
      llmBasicUser: "casa",
      llmBasicPassword: password,
      comfyUrl: "http://10.1.202.26:8188",
      comfyCheckpoint: "checkpoint.safetensors",
    });
    const json = JSON.stringify(pub);
    assert.equal(json.includes(secret), false);
    assert.equal(json.includes(password), false);
    assert.equal(pub.llmApiKeySet, true);
    assert.equal(pub.llmApiKeyMasked, "••••alue");
    assert.equal(pub.llmBasicUser, "casa");
    assert.equal(pub.llmBasicPasswordSet, true);
  });
});
