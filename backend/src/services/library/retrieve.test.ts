import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GrimoireHttpError } from "../grimoire/client.js";
import { gatherForQuestion, readEntrySpan, searchLibrary, type LibraryReader } from "./retrieve.js";

const BASE = "http://grimoire.local:9481";
const PHB = "phb-book-id";
const DMG = "dmg-book-id";

const FIREBALL_ENTRY = `Fireball
3rd-level evocation

Casting Time: 1 action
Range: 150 feet
Components: V, S, M (a tiny ball of bat guano and sulfur)
Duration: Instantaneous

A bright streak flashes from your pointing finger to a point you choose within range and then blossoms with a low roar into an explosion of flame. Each creature in a 20-foot-radius sphere centered on that point must make a Dexterity saving throw. A target takes 8d6 fire damage on a failed save, or half as much damage on a successful one.

At Higher Levels. When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d6 for each slot level above 3rd.`;

const FIREBALL_LIST = `Wizard Spell List

3rd Level
Animate Dead, Bestow Curse, Blink, Counterspell, Dispel Magic, Fear, Fireball, Fly, Gaseous Form, Haste, Hypnotic Pattern, Lightning Bolt, Major Image, Phantom Steed, Protection from Energy, Slow, Stinking Cloud, Tongues, Vampiric Touch, Water Breathing, Water Walk`;

const RESTING = `Resting

Heroes need rest to recover from their adventures.

Short Rest
A short rest is a period of downtime, at least 1 hour long, during which a character does nothing more strenuous than eating, drinking, reading, and tending to wounds. A character can spend one or more Hit Dice at the end of a short rest.

Long Rest
A long rest is a period of extended downtime, at least 8 hours long, during which a character sleeps or performs light activity. At the end of a long rest, a character regains all lost hit points.`;

const REST_VARIANTS = `Rest Variants

The rules for a short rest and a long rest presented in the Player's Handbook work well for a campaign that focuses on dungeon delving.

Epic Heroism
This variant uses a short rest of 5 minutes and a long rest of 1 hour. Characters heal quickly between fights.

Gritty Realism
This variant uses a short rest of 8 hours and a long rest of 7 days.`;

const BOOKS = {
  books: [
    { id: PHB, title: "Player's Handbook", page_count: 322 },
    { id: DMG, title: "Dungeon Master's Guide", page_count: 320 },
  ],
};

function hit(id: string, title: string, page: number, snippet: string) {
  return {
    id,
    title,
    game_system: "Dungeons & Dragons 5e",
    page_number: page,
    snippet,
    page_count: 322,
  };
}

function client(pages: Record<string, string>, searches: { query: string; bookId?: string; results: ReturnType<typeof hit>[] }[]): LibraryReader & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async search(query, _limit, scope) {
      calls.push(`search:${query}:${scope?.bookId ?? ""}`);
      const found = searches.find((row) => row.query === query && (row.bookId ?? "") === (scope?.bookId ?? ""));
      return { query, total: found?.results.length ?? 0, results: found?.results ?? [] };
    },
    async pageText(bookId, page) {
      calls.push(`page:${bookId}:${page}`);
      const text = pages[`${bookId}:${page}`];
      if (text == null) throw new GrimoireHttpError("missing", 404);
      return { text };
    },
    async listBooks() {
      return BOOKS;
    },
  };
}

describe("book retrieval", () => {
  it("reads the fireball entry instead of the spell list Grimoire ranked first", async () => {
    const pages = {
      [`${PHB}:211`]: FIREBALL_LIST,
      [`${PHB}:241`]: FIREBALL_ENTRY,
    };
    const fake = client(pages, [
      {
        query: "fireball",
        results: [
          hit(PHB, "Player's Handbook", 211, "3rd Level Fireball, Fly, Haste, Lightning Bolt, Slow"),
          hit(PHB, "Player's Handbook", 241, "A bright streak flashes. <b>fireball</b> blossoms."),
        ],
      },
    ]);
    const result = await gatherForQuestion(fake, BASE, "What does fireball do?", { queries: ["fireball"], book: "", bookType: "phb" }, 3, 1200);
    assert.equal(result.pages[0]?.page, 241);
    assert.equal(result.pages[0]?.bookId, PHB);
    assert.match(result.pages[0]?.text ?? "", /Casting Time: 1 action/);
    assert.equal(result.pages.some((page) => page.page === 211), false);
    assert.ok(result.pages[0]?.rank.reasons.some((reason) => reason.startsWith("heading:")));
    assert.equal(result.retried, false);
  });

  it("reaches the PHB resting rules when full-text search led with the DMG variant", async () => {
    const pages = {
      [`${DMG}:267`]: REST_VARIANTS,
      [`${PHB}:186`]: RESTING,
    };
    const fake = client(pages, [
      {
        query: "resting",
        results: [
          hit(DMG, "Dungeon Master's Guide", 267, "This variant uses a short rest of 5 minutes"),
          hit(PHB, "Player's Handbook", 186, "<b>Resting</b> Heroes need rest. Short Rest. A short rest is a period of downtime."),
        ],
      },
    ]);
    const result = await gatherForQuestion(fake, BASE, "How does resting work?", { queries: ["resting"], book: "", bookType: "phb" }, 3, 1200);
    assert.equal(result.pages[0]?.bookId, PHB);
    assert.equal(result.pages[0]?.page, 186);
    assert.match(result.pages[0]?.text ?? "", /A short rest is a period of downtime/);
    assert.ok(result.pages[0]?.rank.reasons.some((reason) => reason.includes("preferred book: phb")));
  });

  it("retries inside the Player's Handbook when the first page is only a spell list", async () => {
    const pages = {
      [`${PHB}:211`]: FIREBALL_LIST,
      [`${PHB}:241`]: FIREBALL_ENTRY,
    };
    const fake = client(pages, [
      { query: "fireball", results: [hit(PHB, "Player's Handbook", 211, "Fireball, Fly, Haste, Lightning Bolt")] },
      { query: "fireball", bookId: PHB, results: [hit(PHB, "Player's Handbook", 241, "<b>Fireball</b>\n3rd-level evocation\nCasting Time: 1 action")] },
      { query: "fireball Player's Handbook", bookId: PHB, results: [] },
    ]);
    const result = await gatherForQuestion(fake, BASE, "What does fireball do?", { queries: ["fireball"], book: "", bookType: "" }, 3, 1200);
    assert.equal(result.retried, true);
    assert.equal(result.pages[0]?.page, 241);
    assert.match(result.pages[0]?.text ?? "", /8d6 fire damage/);
  });

  it("includes the next page when the entry is cut off, and tidies a spaced-out title", async () => {
    const pages = {
      [`${PHB}:241`]: "Earlier notes.\n".repeat(5) + "Fireball\n3rd-level evocation\n\nCasting Time: 1 action\nRange: 150 feet",
      [`${PHB}:242`]: "Duration: Instantaneous\n\nA bright streak flashes from your pointing finger. Each creature takes 8d6 fire damage on a failed save.",
    };
    const fake = client(pages, [
      {
        query: "fireball",
        results: [hit(PHB, "5e   Player's Handbook   ", 241, "<b>Fireball</b>")],
      },
    ]);
    const result = await gatherForQuestion(fake, BASE, "What does fireball do?", { queries: ["fireball"], book: "", bookType: "phb" }, 3, 1200);
    assert.equal(result.pages[0]?.title, "5e Player's Handbook");
    assert.deepEqual(
      result.pages.map((page) => page.page),
      [241, 242],
    );
    assert.match(result.pages[1]?.text ?? "", /Duration: Instantaneous/);
    assert.match(result.pages[1]?.url ?? "", /page=242/);
  });

  it("reads flame blade instead of fire bolt and pulls the next page when the entry continues", async () => {
    const shared = `Fire Bolt
Evocation cantrip

Casting Time: 1 action
Range: 120 feet
Components: V, S
Duration: Instantaneous

You hurl a mote of fire at a creature or object within range.

Flame Blade
2nd-level evocation

Casting Time: 1 bonus action
Range: Self`;
    const next = `Duration: Concentration, up to 10 minutes

You evoke a fiery blade in your free hand.

Fireball
3rd-level evocation

Casting Time: 1 action
Range: 150 feet`;
    const fake = client(
      { [`${PHB}:243`]: shared, [`${PHB}:244`]: next },
      [],
    );
    const pages = await readEntrySpan(fake, PHB, 243, "Player's Handbook", 1600, 3, [], ["flame blade", "flame", "blade"]);
    assert.deepEqual(pages.map((page) => page.page), [243, 244]);
    assert.equal(pages[0]?.text.startsWith("Flame Blade"), true);
    assert.equal(pages[0]?.text.includes("Fire Bolt"), false);
    assert.match(pages[1]?.text ?? "", /Duration: Concentration/);
    assert.equal(pages[1]?.text.includes("Fireball"), false);
  });

  it("puts the entry first in search results and records why", async () => {
    const fake = client(
      {},
      [
        {
          query: "fireball",
          results: [
            hit(PHB, "Player's Handbook", 211, "Wizard Spell List. Fireball, Fly, Haste, Lightning Bolt, Slow, Stinking Cloud"),
            hit(PHB, "Player's Handbook", 241, "Fireball\n3rd-level evocation\nCasting Time: 1 action"),
          ],
        },
      ],
    );
    const hits = await searchLibrary(fake, BASE, ["fireball"], 8, { bookType: "phb" });
    assert.equal(hits[0]?.page, 241);
    assert.ok(hits[0]?.rank?.reasons.some((reason) => reason.startsWith("heading:") || reason === "stat block"));
    assert.ok((hits[1]?.rank?.score ?? 0) < (hits[0]?.rank?.score ?? 0));
  });
});
