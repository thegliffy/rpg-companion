import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GrimoireClient } from "./client.js";
import { booksFromList, pageHitsFromSearch, sourceForPages, textFromPage } from "./pages.js";

const BASE = "http://grimoire.local:9481";
const BOOK = "6f1c2a40-1111-4a1e-9c0a-aaaaaaaaaaaa";

const SEARCH = {
  query: "fireball",
  total: 1,
  results: [
    {
      id: BOOK,
      title: "Player's Handbook",
      game_system: "Dungeons & Dragons 5e",
      page_number: 241,
      snippet: "A bright streak flashes… <b>fireball</b> blossoms.",
      category: "core",
      content_token: "a1b2c3d4",
      mime_type: "application/pdf",
      page_count: 320,
    },
  ],
  book_matches: [{ id: BOOK, title: "Player's Handbook", game_system: "Dungeons & Dragons 5e", page_count: 320 }],
  maps: [],
  tokens: [],
  audio: [],
  fields: [],
};

describe("Grimoire page search", () => {
  it("maps the documented search body onto a reader link and a safe snippet", () => {
    const [hit] = pageHitsFromSearch(SEARCH, BASE);
    assert.equal(hit.bookId, BOOK);
    assert.equal(hit.title, "Player's Handbook");
    assert.equal(hit.page, 241);
    assert.equal(hit.url, `${BASE}/library/book/${BOOK}?page=241`);
    assert.deepEqual(hit.snippet.filter((part) => part.highlight).map((part) => part.text), ["fireball"]);
    assert.equal(JSON.stringify(hit).includes("<b>"), false);
  });

  it("reads a book title from book metadata and a <mark> highlight", () => {
    const [hit] = pageHitsFromSearch(
      {
        results: [
          {
            id: BOOK,
            book_title: "Monster Manual",
            page_number: 250,
            snippet: 'the <mark>goblin</mark> <img src=x onerror=alert(1)> waits',
          },
        ],
      },
      BASE,
    );
    assert.equal(hit.title, "Monster Manual");
    assert.deepEqual(hit.snippet.filter((part) => part.highlight).map((part) => part.text), ["goblin"]);
    assert.equal(JSON.stringify(hit).includes("<mark>"), false);
    assert.equal(JSON.stringify(hit).includes("<img"), false);
  });

  it("reads page text from { text } and lists books from { books }", () => {
    assert.equal(textFromPage({ text: "Fireball\nA bright streak…" }), "Fireball\nA bright streak…");
    assert.deepEqual(booksFromList({ books: [{ id: BOOK, title: "Player's Handbook", page_count: 320 }] }), [
      { id: BOOK, title: "Player's Handbook", pageCount: 320 },
    ]);
  });

  it("builds one citation covering a page range, linking the first page", () => {
    const source = sourceForPages(BASE, BOOK, "Player's Handbook", [242, 241]);
    assert.equal(source.page, 241);
    assert.equal(source.pageEnd, 242);
    assert.equal(source.url, `${BASE}/library/book/${BOOK}?page=241`);
  });

  it("calls the search and page-text routes and keeps the API key out of the URL", async () => {
    const key = "grim_library_secret_key";
    const seen: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      seen.push(url);
      assert.equal(url.includes(key), false);
      assert.equal(new Headers(init?.headers).get("X-API-Key"), key);
      if (url.includes("/api/search")) return Response.json(SEARCH);
      if (url.includes("/page/241/text")) return Response.json({ text: "Fireball. A bright streak flashes from your pointing finger." });
      return Response.json({ books: [] });
    };
    const client = new GrimoireClient(BASE, key, fetchImpl);
    const hits = pageHitsFromSearch(await client.search("fireball", 8), BASE);
    assert.equal(hits[0].page, 241);
    assert.equal(textFromPage(await client.pageText(BOOK, 241)).startsWith("Fireball"), true);
    assert.match(seen[0], /\/api\/search\?q=fireball&limit=8/);
    assert.match(seen[1], new RegExp(`/api/books/${BOOK}/page/241/text`));
    await client.search("fireball", 80, { bookId: BOOK, systemId: "dnd5e" });
    assert.match(seen[2], new RegExp(`/api/search\\?q=fireball&limit=80&book_id=${BOOK}&system_id=dnd5e`));
    assert.equal(seen[2].includes(key), false);
  });
});
