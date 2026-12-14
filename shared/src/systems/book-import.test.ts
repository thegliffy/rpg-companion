import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { coerceDraft, detectExtractType, draftFromModel, nameMismatchWarning, namesRoughlyMatch } from "./book-import.js";

const GOBLIN = `{
  "name": "Goblin",
  "data": {
    "cr": "1/4",
    "hp": "7",
    "str": 8, "dex": 14, "con": 10, "int": 10, "wis": 8, "cha": 8,
    "ac": 15,
    "type": "humanoid",
    "source": "Monster Manual",
    "actions": [{ "name": "Scimitar", "desc": "Melee Weapon Attack: +4 to hit. 5 (1d6 + 2) slashing damage.", "attackBonus": 4, "damageDice": "1d6+2", "damageType": "slashing" }]
  }
}`;

describe("LLM import drafts", () => {
  it("accepts a monster stat block, coerces numbers, and drops fields the schema does not know", () => {
    const draft = draftFromModel("monster", "```json\n" + GOBLIN + "\n```");
    assert.equal(draft.ok, true, draft.issues.join("; "));
    assert.equal(draft.name, "Goblin");
    const data = draft.data as { cr: number; hp: number; actions: { name: string }[] };
    assert.equal(data.cr, 0.25);
    assert.equal(data.hp, 7);
    assert.equal(data.actions[0].name, "Scimitar");
    assert.equal("source" in draft.data, false);
    assert.ok(draft.warnings.some((warning) => warning.includes("source")));
  });

  it("accepts a spell with only the level filled in and the rest defaulted", () => {
    const draft = draftFromModel("spell", JSON.stringify({
      name: "Homebrew Bolt",
      data: { level: 0, description: "A beam of fire.", classes: ["wizard"] },
    }));
    assert.equal(draft.ok, true, draft.issues.join("; "));
    assert.equal((draft.data as { level: number }).level, 0);
  });

  it("refuses prose and does not invent a saveable entry", () => {
    const draft = draftFromModel("monster", "Goblins are small and cruel. I would give them 7 hit points.");
    assert.equal(draft.ok, false);
    assert.deepEqual(draft.data, {});
    assert.match(draft.issues[0], /JSON/);
  });

  it("returns the broken object for review when required numbers are missing", () => {
    const draft = draftFromModel("monster", JSON.stringify({ name: "Shambling Mound", data: { type: "plant", hp: "lots" } }));
    assert.equal(draft.ok, false);
    assert.equal(draft.name, "Shambling Mound");
    assert.ok(draft.issues.length > 0);
    assert.equal((draft.data as { hp?: unknown }).hp, "lots");
  });

  it("keeps a spell draft when the caller asked for a monster instead of emptying it", () => {
    const spell = {
      name: "Flame Blade",
      type: "spell",
      data: {
        level: 2,
        school: "evocation",
        castingTime: "1 bonus action",
        range: "Self",
        duration: "Concentration, up to 10 minutes",
        description: "You evoke a fiery blade in your free hand.",
        classes: ["druid"],
      },
    };
    const draft = draftFromModel("monster", JSON.stringify(spell));
    assert.equal(draft.ok, false);
    assert.notDeepEqual(draft.data, {});
    assert.equal(draft.suggestedType, "spell");
    assert.match(draft.issues.join(" "), /spell/i);
    assert.equal((draft.data as { castingTime?: string }).castingTime, "1 bonus action");
    const fixed = coerceDraft("spell", { name: spell.name, data: draft.data });
    assert.equal(fixed.ok, true, fixed.issues.join("; "));
    assert.equal((fixed.data as { level: number }).level, 2);
  });

  it("detects a spell, a monster, and a magic item from the page text", () => {
    assert.equal(detectExtractType("Flame Blade\n2nd-level evocation\n\nCasting Time: 1 bonus action\nDuration: Concentration"), "spell");
    assert.equal(
      detectExtractType("Goblin\nSmall humanoid\n\nArmor Class 15\nHit Points 7 (2d6)\nSTR 8 DEX 14 CON 10\nChallenge 1/4"),
      "monster",
    );
    assert.equal(detectExtractType("Flame Tongue\nWeapon (longsword), rare (requires attunement)"), "item");
    assert.equal(detectExtractType("You gain the following benefits.\nPrerequisite: Wisdom 13 or higher."), "feat");
  });

  it("warns when the drafted name is a different entry", () => {
    assert.equal(namesRoughlyMatch("flame blade", "Flame Blade"), true);
    assert.equal(namesRoughlyMatch("flame blade", "Fire Bolt"), false);
    assert.match(nameMismatchWarning("flame blade", "Fire Bolt") ?? "", /Fire Bolt/);
    assert.equal(nameMismatchWarning("flame blade", "Flame Blade"), null);
  });

  it("trims an action description that is longer than the schema allows", () => {
    const desc = "A".repeat(800);
    const draft = draftFromModel("monster", JSON.stringify({
      name: "Knight",
      data: {
        cr: 3, hp: 52, str: 16, dex: 11, con: 14, int: 11, wis: 11, cha: 15,
        actions: [{ name: "Greatsword", desc }],
      },
    }));
    assert.equal(draft.ok, true, draft.issues.join("; "));
    assert.equal((draft.data as { actions: { desc: string }[] }).actions[0].desc.length, 500);
  });
});
