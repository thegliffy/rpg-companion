import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { queryTerms } from "./book-source.js";
import { clipAroundMatch, entryLooksCutOff, normalizeOcrText, OCR_HINT, tidyTitle, trimToEntry } from "./page-text.js";
import { preferredBookType, rankPages, reformulateQueries, type RankPage } from "./page-rank.js";

const PHB = "phb-book";
const DMG = "dmg-book";
const XGE = "xge-book";

const FIREBALL_ENTRY = `Fireball
3rd-level evocation

Casting Time: 1 action
Range: 150 feet
Components: V, S, M (a tiny ball of bat guano and sulfur)
Duration: Instantaneous

A bright streak flashes from your pointing finger to a point you choose within range and then blossoms with a low roar into an explosion of flame. Each creature in a 20-foot-radius sphere centered on that point must make a Dexterity saving throw. A target takes 8d6 fire damage on a failed save, or half as much damage on a successful one.

The fire spreads around corners. It ignites flammable objects in the area that aren't being worn or carried.

At Higher Levels. When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d6 for each slot level above 3rd.`;

const FIREBALL_SPELL_LIST = `Wizard Spell List

Cantrips (0 Level)
Acid Splash, Blade Ward, Chill Touch, Dancing Lights, Fire Bolt, Friends, Light, Mage Hand, Mending, Message, Minor Illusion, Poison Spray, Prestidigitation, Ray of Frost, Shocking Grasp, True Strike

3rd Level
Animate Dead, Bestow Curse, Blink, Clairvoyance, Counterspell, Dispel Magic, Fear, Feign Death, Fireball, Fly, Gaseous Form, Haste, Hypnotic Pattern, Lightning Bolt, Magic Circle, Major Image, Phantom Steed, Protection from Energy, Remove Curse, Sending, Sleet Storm, Slow, Stinking Cloud, Tongues, Vampiric Touch, Water Breathing, Water Walk`;

const FIREBALL_INDEX = `Index

Familiar, 240
Fear, 239
Feign death, 240
Fireball, 241
Fire bolt, 242
Fire shield, 242
Flame blade, 242
Flame strike, 242
Flaming sphere, 242
Fly, 243
Fog cloud, 243
Freedom of movement, 244`;

const RESTING_PHB = `Chapter 8: Adventuring

Resting

Heroes need rest to recover from their adventures. The rules offer two ways to rest.

Short Rest
A short rest is a period of downtime, at least 1 hour long, during which a character does nothing more strenuous than eating, drinking, reading, and tending to wounds.

A character can spend one or more Hit Dice at the end of a short rest, up to the character's maximum number of Hit Dice, which is equal to the character's level. For each Hit Die spent in this way, the player rolls the die and adds the character's Constitution modifier to it. The character regains hit points equal to the total.

Long Rest
A long rest is a period of extended downtime, at least 8 hours long, during which a character sleeps or performs light activity: reading, talking, eating, or standing watch for no more than 2 hours. If the rest is interrupted by a period of strenuous activity, the character must begin the rest again.

At the end of a long rest, a character regains all lost hit points. The character also regains spent Hit Dice, up to a number of dice equal to half of the character's total number of them (minimum of one die).`;

const REST_VARIANTS_DMG = `Rest Variants

The rules for a short rest and a long rest presented in the Player's Handbook work well for a campaign that focuses on dungeon delving. You might want a different pace.

Epic Heroism
This variant uses a short rest of 5 minutes and a long rest of 1 hour. This change makes combat more routine, since characters heal quickly between fights. Consider this variant for a campaign of high magic and daring deeds.

Gritty Realism
This variant uses a short rest of 8 hours and a long rest of 7 days. This change puts more emphasis on the consequences of combat and on the need to plan ahead. Characters can't afford to engage in too many fights in a row, and all but the most extraordinary healing magic is a scarce resource.`;

function page(partial: Partial<RankPage> & Pick<RankPage, "bookId" | "title" | "page" | "text" | "upstreamRank">): RankPage {
  return { gameSystem: "Dungeons & Dragons 5e", ...partial };
}

describe("page ranking", () => {
  it("ranks the fireball entry above a spell list and an index", () => {
    const terms = queryTerms("What does fireball do?");
    assert.deepEqual(terms, ["fireball"]);
    const ranked = rankPages(
      [
        page({ bookId: PHB, title: "Player's Handbook", page: 211, text: FIREBALL_SPELL_LIST, upstreamRank: 0 }),
        page({ bookId: PHB, title: "Player's Handbook", page: 317, text: FIREBALL_INDEX, upstreamRank: 1 }),
        page({ bookId: XGE, title: "Xanathar's Guide to Everything", page: 150, text: "Some wizards prepare fireball every day, alongside shield.", upstreamRank: 2 }),
        page({ bookId: PHB, title: "Player's Handbook", page: 241, text: FIREBALL_ENTRY, upstreamRank: 3 }),
      ],
      { terms, bookType: preferredBookType("What does fireball do?") },
    );
    assert.equal(ranked[0].page, 241);
    assert.equal(ranked[0].bookId, PHB);
    assert.ok(ranked[0].reasons.some((reason) => reason.startsWith("heading:")));
    assert.ok(ranked[0].reasons.includes("stat block"));
    const list = ranked.find((hit) => hit.page === 211);
    assert.ok(list);
    assert.ok(list.reasons.some((reason) => reason.startsWith("list:")));
    assert.ok(ranked[0].score > list.score + 40);
    assert.ok(ranked[0].score > (ranked.find((hit) => hit.page === 317)?.score ?? 0));
  });

  it("ranks PHB resting rules above the DMG rest variants", () => {
    const question = "How does resting work?";
    const terms = queryTerms(question);
    assert.ok(terms.includes("resting"));
    assert.equal(preferredBookType(question), "phb");
    const ranked = rankPages(
      [
        page({ bookId: DMG, title: "Dungeon Master's Guide", page: 267, text: REST_VARIANTS_DMG, upstreamRank: 0 }),
        page({ bookId: PHB, title: "Player's Handbook", page: 186, text: RESTING_PHB, upstreamRank: 7 }),
      ],
      { terms, bookType: "phb" },
    );
    assert.equal(ranked[0].bookId, PHB);
    assert.equal(ranked[0].page, 186);
    assert.ok(ranked[0].reasons.some((reason) => reason.startsWith("heading: Resting") || reason.includes("Resting")));
    assert.ok(ranked[0].reasons.some((reason) => reason.includes("preferred book: phb")));
    assert.ok(ranked[0].score > ranked[1].score);
  });

  it("reformulates a miss with a synonym and the player's handbook", () => {
    const next = reformulateQueries("How does resting work?", ["resting"]);
    assert.deepEqual(next, ["short rest", "resting Player's Handbook"]);
  });
});

describe("ocr page text", () => {
  it("collapses alignment spaces, rejoins hyphenation, and merges a soft wrap", () => {
    const raw = [
      "5e   The Book of Many Things   Card Reference",
      "",
      "Fire-",
      "ball",
      "3rd-level evoc-",
      "ation",
      "",
      "A bright streak",
      "flashes from your pointing finger.",
      "",
      "241",
    ].join("\n");
    const normalized = normalizeOcrText(raw, "The Book of Many Things");
    assert.equal(normalized.poor, false);
    assert.equal(normalized.text.includes("5e   The"), false);
    assert.equal(normalized.text.includes("Fireball"), true);
    assert.equal(normalized.text.includes("evocation"), true);
    assert.match(normalized.text, /A bright streak flashes from your pointing finger\./);
    assert.equal(normalized.text.includes("\n241"), false);
    assert.equal(tidyTitle("5e   The Book of Many Things   Card Reference"), "5e The Book of Many Things Card Reference");
  });

  it("flags a scan with no real text and does not invent OCR", () => {
    const normalized = normalizeOcrText("|||| .... ___  \n\n  ***");
    assert.equal(normalized.poor, true);
    assert.equal(normalized.hint, OCR_HINT);
  });

  it("trims to flame blade and leaves fire bolt off a shared page", () => {
    const page = `Fire Bolt
Evocation cantrip

Casting Time: 1 action
Range: 120 feet
Components: V, S
Duration: Instantaneous

You hurl a mote of fire at a creature or object within range.

Flame Blade
2nd-level evocation

Casting Time: 1 bonus action
Range: Self
Components: V, S, M (a leaf of sumac)
Duration: Concentration, up to 10 minutes

You evoke a fiery blade in your free hand. The blade is similar to a scimitar.`;
    const trimmed = trimToEntry(page, ["flame blade", "flame", "blade"], 1600);
    assert.equal(trimmed.startsWith("Flame Blade"), true);
    assert.equal(trimmed.includes("Fire Bolt"), false);
    assert.match(trimmed, /Casting Time: 1 bonus action/);
    assert.equal(trimmed.includes("You hurl a mote"), false);
  });

  it("clips around the entry instead of the earlier spell, and notices a cut-off stat block", () => {
    const earlier = `${"Shield is a different spell. ".repeat(40)}\n`;
    const cut = `${earlier}Fireball\n3rd-level evocation\n\nCasting Time: 1 action\nRange: 150 feet`;
    const clip = clipAroundMatch(cut, ["fireball"], 400);
    assert.equal(clip.startsWith("Fireball"), true);
    assert.equal(clip.includes("Shield is a different spell"), false);
    assert.equal(entryLooksCutOff(cut, ["fireball"]), true);
    assert.equal(entryLooksCutOff(FIREBALL_ENTRY, ["fireball"]), false);
  });
});
