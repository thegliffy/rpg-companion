import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { draftFromModel } from "./book-import.js";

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
