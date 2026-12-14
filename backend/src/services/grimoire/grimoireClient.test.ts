import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GrimoireClient, GrimoireHttpError } from "./client.js";
import { GrimoireUrlError, normalizeGrimoireBaseUrl } from "./url.js";

const KEY = "grim_test_secret_key_99";

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

describe("Grimoire URL normalization", () => {
  it("accepts http and https hosts, including local names, and strips a trailing slash", () => {
    assert.equal(normalizeGrimoireBaseUrl("http://grimoire.local:9481/"), "http://grimoire.local:9481");
    assert.equal(normalizeGrimoireBaseUrl("https://grimoire.example.com/grimoire/"), "https://grimoire.example.com/grimoire");
    assert.equal(normalizeGrimoireBaseUrl("http://10.0.0.5:9481"), "http://10.0.0.5:9481");
  });

  it("rejects unsafe or malformed URLs with a clear message", () => {
    assert.throws(() => normalizeGrimoireBaseUrl("ftp://grimoire.local"), GrimoireUrlError);
    assert.throws(() => normalizeGrimoireBaseUrl("http://user:pass@grimoire.local"), /API key/);
    assert.throws(() => normalizeGrimoireBaseUrl("http://grimoire.local/search?q=1"), /query string/);
    assert.throws(() => normalizeGrimoireBaseUrl("http://169.254.169.254/"), /isn't allowed/);
    assert.throws(() => normalizeGrimoireBaseUrl("http://metadata.google.internal/"), /isn't allowed/);
    assert.throws(() => normalizeGrimoireBaseUrl("http://grimoire.local/../admin"), /\.\./);
    assert.throws(() => normalizeGrimoireBaseUrl("not a url"), /full URL/);
  });
});

describe("Grimoire HTTP client", () => {
  it("sends X-API-Key and never puts the key in the URL", async () => {
    const seen: { url: string; key: string | null }[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      seen.push({ url: String(input), key: headers.get("X-API-Key") });
      assert.equal(String(input).includes(KEY), false);
      if (String(input).endsWith("/api/content/packs")) {
        return jsonResponse(200, { packs: [{ pack_id: "srd", schema_id: "dnd-5e-2014", name: "SRD 5.1", version: "1", description: "", license: "CC-BY-4.0", attribution: "", entry_count: 3 }] });
      }
      return jsonResponse(200, { content_types: [{ name: "spell", label: "Spell", label_plural: "Spells", entry_count: 3 }] });
    };
    const client = new GrimoireClient("http://grimoire.local:9481", KEY, fetchImpl);
    const result = await client.testConnection();
    assert.equal(result.ok, true);
    assert.deepEqual(result.schemas, ["dnd-5e-2014"]);
    assert.equal(result.permissions.catalog, "ok");
    assert.equal(result.permissions.compendium, "ok");
    assert.ok(seen.every((call) => call.key === KEY));
    assert.equal(JSON.stringify(result).includes(KEY), false);
  });

  it("surfaces 401 and 403 detail without echoing the key", async () => {
    const fetchImpl: typeof fetch = async () => jsonResponse(401, { detail: "Invalid or expired API key" });
    const client = new GrimoireClient("http://grimoire.local:9481", KEY, fetchImpl);
    const result = await client.testConnection();
    assert.equal(result.ok, false);
    assert.equal(result.permissions.catalog, "error");
    assert.match(result.detail, /Invalid or expired API key/);
    assert.equal(result.detail.includes(KEY), false);

    const forbidden: typeof fetch = async (input) => {
      if (String(input).includes("/packs")) {
        return jsonResponse(200, { packs: [{ pack_id: "srd", schema_id: "dnd-5e-2014", name: "SRD", version: "1", description: "", license: "", attribution: "", entry_count: 1 }] });
      }
      return jsonResponse(403, { detail: "missing systems: Read" });
    };
    const partial = await new GrimoireClient("http://grimoire.local:9481", KEY, forbidden).testConnection();
    assert.equal(partial.ok, false);
    assert.equal(partial.permissions.catalog, "ok");
    assert.equal(partial.permissions.compendium, "forbidden");
    assert.match(partial.detail, /systems: Read/);
  });

  it("does not follow redirects and reports timeouts without the key", async () => {
    const redirecting: typeof fetch = async () => jsonResponse(302, {}, { location: "http://evil.example/steal" });
    await assert.rejects(
      () => new GrimoireClient("http://grimoire.local:9481", KEY, redirecting).packs(),
      (err: unknown) => err instanceof GrimoireHttpError && /not followed/.test(err.message) && !err.message.includes(KEY),
    );

    const hanging: typeof fetch = async () => {
      const error = new Error("aborted");
      error.name = "AbortError";
      throw error;
    };
    await assert.rejects(
      () => new GrimoireClient("http://grimoire.local:9481", KEY, hanging).packs(),
      (err: unknown) => err instanceof GrimoireHttpError && /did not respond/.test(err.message) && !err.message.includes(KEY),
    );
  });

  it("reports zero content packs and the book count without calling a schema", async () => {
    const seen: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      seen.push(url);
      assert.equal(new Headers(init?.headers).get("X-API-Key"), KEY);
      assert.equal(url.includes(KEY), false);
      if (url.includes("/api/content/packs")) return jsonResponse(200, { packs: [] });
      if (url.includes("/api/books")) return jsonResponse(200, { total: 51, books: [] });
      return jsonResponse(500, { detail: "should not be called" });
    };
    const result = await new GrimoireClient("http://grimoire.local:9481", KEY, fetchImpl).testConnection();
    assert.equal(result.ok, true);
    assert.equal(result.detail, "Connected — 0 content packs, 51 books");
    assert.equal(result.bookCount, 51);
    assert.equal(result.permissions.compendium, "skipped");
    assert.equal(seen.some((url) => url.includes("/types")), false);
  });

  it("chunks resolve requests at 200 ids", async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      const ids = new URL(url).searchParams.get("ids")?.split(",") ?? [];
      const entries = Object.fromEntries(ids.map((id) => [id, { entry_id: id, name: id, content_type: "spell", data: { level: 0 } }]));
      return jsonResponse(200, { entries });
    };
    const ids = Array.from({ length: 201 }, (_, i) => `spell-${i}`);
    const client = new GrimoireClient("http://grimoire.local:9481", KEY, fetchImpl);
    const resolved = await client.resolve("dnd-5e-2014", ids);
    assert.equal(calls.length, 2);
    assert.equal(Object.keys(resolved).length, 201);
    assert.equal(calls.every((url) => !url.includes(KEY)), true);
    const firstCount = new URL(calls[0]).searchParams.get("ids")?.split(",").length;
    const secondCount = new URL(calls[1]).searchParams.get("ids")?.split(",").length;
    assert.equal(firstCount, 200);
    assert.equal(secondCount, 1);
  });

  it("browses with include_rulesets and normalizes ruleset lists", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/api/rulesets?") || url.endsWith("/api/rulesets")) {
        return jsonResponse(200, { rulesets: [{ ruleset_id: "homebrew-1", name: "House rules" }] });
      }
      if (url.includes("/entries")) {
        assert.match(url, /content_type=spell/);
        return jsonResponse(200, { entries: [{ entry_id: "hb-1", name: "House Bolt", content_type: "spell", data: { level: 0 }, ruleset: true }] });
      }
      const parsed = new URL(url);
      assert.equal(parsed.searchParams.get("include_rulesets"), "true");
      assert.equal(parsed.searchParams.get("search"), "fire");
      return jsonResponse(200, { entries: [{ entry_id: "fireball", name: "Fireball", content_type: "spell", data: {} }], total: 1, page: 1, page_size: 50 });
    };
    const client = new GrimoireClient("http://grimoire.local:9481", KEY, fetchImpl);
    const page = await client.browse("dnd-5e-2014", "spell", { search: "fire", page: 1, pageSize: 50 });
    assert.equal(page.entries[0]?.name, "Fireball");
    assert.equal(page.total, 1);
    const rulesets = await client.rulesets();
    assert.deepEqual(rulesets, [{ id: "homebrew-1", name: "House rules" }]);
    const entries = await client.rulesetEntries("homebrew-1", "spell");
    assert.equal(entries[0]?.name, "House Bolt");
  });
});
