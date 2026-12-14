import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  achievedDifficulty,
  candidateFromStatBlock,
  candidatesFromPackDocument,
  characterXpBudget,
  encounterMultiplier2014,
  generateRandomEncounter,
  generatedEncounterSchema,
  inferMonsterTerrains,
  isMalformedEncounterMonster,
  monsterCountMultiplier,
  monsterInitiativeFormula,
  partyXpBudget,
  rerollRandomEncounter,
  xpForCr,
  type EncounterCandidate,
  type GenerateEncounterInput,
} from "./random-encounter.js";
import { findMonster } from "./srd-monsters.js";

function monster(partial: Partial<EncounterCandidate> & Pick<EncounterCandidate, "id" | "name" | "cr" | "xp">): EncounterCandidate {
  return {
    hp: 20,
    ac: 13,
    type: "beast",
    size: "Medium",
    source: "srd",
    dex: 12,
    ...partial,
  };
}

function baseInput(overrides: Partial<GenerateEncounterInput> & Pick<GenerateEncounterInput, "catalog">): GenerateEncounterInput {
  return {
    partyLevels: [3, 3, 3, 3],
    ruleset: "2014",
    difficulty: "medium",
    terrain: null,
    types: [],
    shape: "mixed",
    maxMonsters: null,
    sources: [],
    seed: 1,
    ...overrides,
  } as GenerateEncounterInput;
}

describe("XP budgets", () => {
  it("uses the 2014 per-level thresholds", () => {
    assert.equal(characterXpBudget(1, "2014", "easy"), 25);
    assert.equal(characterXpBudget(1, "2014", "medium"), 50);
    assert.equal(characterXpBudget(1, "2014", "hard"), 75);
    assert.equal(characterXpBudget(1, "2014", "deadly"), 100);
    assert.equal(characterXpBudget(3, "2014", "medium"), 150);
    assert.equal(characterXpBudget(5, "2014", "deadly"), 1100);
    assert.equal(characterXpBudget(20, "2014", "deadly"), 12700);
  });

  it("uses the 2024 Low / Moderate / High budgets", () => {
    assert.equal(characterXpBudget(1, "2024", "low"), 50);
    assert.equal(characterXpBudget(1, "2024", "moderate"), 75);
    assert.equal(characterXpBudget(1, "2024", "high"), 100);
    assert.equal(characterXpBudget(5, "2024", "high"), 1100);
    assert.equal(characterXpBudget(6, "2024", "moderate"), 1000);
    assert.equal(characterXpBudget(20, "2024", "low"), 6400);
    assert.equal(characterXpBudget(20, "2024", "high"), 22000);
  });

  it("sums a mixed-level party instead of averaging it", () => {
    assert.equal(partyXpBudget([1, 3], "2014", "easy"), 100);
    assert.equal(partyXpBudget([1, 1, 1, 1], "2014", "medium"), 200);
    assert.equal(partyXpBudget([1, 1, 1, 1], "2024", "low"), 200);
  });

  it("ignores levels outside 1–20", () => {
    assert.equal(characterXpBudget(0, "2014", "easy"), 0);
    assert.equal(partyXpBudget([0, 21], "2024", "high"), 0);
  });

  it("maps CR to the standard XP table", () => {
    assert.equal(xpForCr(0), 10);
    assert.equal(xpForCr(0.125), 25);
    assert.equal(xpForCr(0.25), 50);
    assert.equal(xpForCr(0.5), 100);
    assert.equal(xpForCr(1), 200);
    assert.equal(xpForCr(2), 450);
    assert.equal(xpForCr(5), 1800);
    assert.equal(xpForCr(30), 155000);
    assert.equal(xpForCr(1.5), null);
  });
});

describe("2014 encounter multiplier", () => {
  it("follows the monster-count bands", () => {
    assert.equal(monsterCountMultiplier(1), 1);
    assert.equal(monsterCountMultiplier(2), 1.5);
    assert.equal(monsterCountMultiplier(3), 2);
    assert.equal(monsterCountMultiplier(6), 2);
    assert.equal(monsterCountMultiplier(7), 2.5);
    assert.equal(monsterCountMultiplier(10), 2.5);
    assert.equal(monsterCountMultiplier(11), 3);
    assert.equal(monsterCountMultiplier(14), 3);
    assert.equal(monsterCountMultiplier(15), 4);
  });

  it("shifts one band for very small or very large parties", () => {
    assert.equal(encounterMultiplier2014(1, 4), 1);
    assert.equal(encounterMultiplier2014(1, 2), 1.5);
    assert.equal(encounterMultiplier2014(1, 6), 1);
    assert.equal(encounterMultiplier2014(2, 4), 1.5);
    assert.equal(encounterMultiplier2014(2, 2), 2);
    assert.equal(encounterMultiplier2014(2, 6), 1);
    assert.equal(encounterMultiplier2014(4, 4), 2);
    assert.equal(encounterMultiplier2014(4, 1), 2.5);
    assert.equal(encounterMultiplier2014(8, 8), 2);
    assert.equal(encounterMultiplier2014(15, 4), 4);
    assert.equal(encounterMultiplier2014(15, 2), 4);
    assert.equal(encounterMultiplier2014(15, 6), 3);
  });
});

describe("malformed monsters", () => {
  it("rejects a missing CR and a high-CR creature with 1 HP", () => {
    assert.equal(isMalformedEncounterMonster({ name: "Broken", cr: Number.NaN, hp: 40, ac: 12 }), true);
    assert.equal(isMalformedEncounterMonster({ name: "Abhorrent Overlord", cr: 9, hp: 1, ac: 16 }), true);
    assert.equal(isMalformedEncounterMonster({ name: "Broken Gnome", cr: 0.5, hp: 1, ac: 15 }), true);
    assert.equal(isMalformedEncounterMonster({ name: "", cr: 2, hp: 30, ac: 12 }), true);
    assert.equal(isMalformedEncounterMonster({ name: "No AC", cr: 2, hp: 30, ac: 0 }), true);
  });

  it("keeps CR 0 creatures that really have 1 HP", () => {
    assert.equal(isMalformedEncounterMonster({ name: "Bat", cr: 0, hp: 1, ac: 12 }), false);
  });

  it("drops a broken import-pack row and keeps a priced one", () => {
    const doc = {
      items: [
        { type: "monster", name: "Abhorrent Overlord", data: { cr: 9, xp: 5000, hp: 1, ac: 16, type: "fiend", dex: 18 } },
        { type: "monster", name: "Wolf", data: { cr: 0.25, xp: 50, hp: 11, ac: 13, type: "beast", dex: 15 } },
        { type: "spell", name: "Fireball", data: { cr: 1, hp: 10, ac: 10 } },
      ],
    };
    const candidates = candidatesFromPackDocument(doc, "monster");
    assert.deepEqual(candidates.map((c) => c.name), ["Wolf"]);
    assert.equal(candidates[0].id, "pack:monster:wolf");
    assert.equal(candidates[0].source, "pack");
  });

  it("prices import-pack monsters from their CR and unwraps dict-shaped types", () => {
    const gnome = candidateFromStatBlock("pack", "pack:monster:deep-gnome", "Deep Gnome (Svirfneblin)", {
      cr: 0.5,
      xp: 50,
      hp: 16,
      ac: 15,
      type: "{'type': 'humanoid', 'tags': ['gnome']}",
      dex: 14,
    });
    assert.equal(gnome?.xp, 100);
    assert.equal(findMonster("deep-gnome-svirfneblin")?.xp, 100);
    assert.equal(findMonster("dretch")?.xp, 50);
    assert.equal(gnome?.type, "humanoid");
    const custom = candidateFromStatBlock("custom", "custom-9", "Homebrew Brute", {
      cr: 1,
      xp: 300,
      hp: 40,
      ac: 14,
      type: "monstrosity",
      dex: 10,
    });
    assert.equal(custom?.xp, 300);
  });

  it("prices a CR that forgot its XP from the table, and leaves CR 0 noncombatants out", () => {
    const priced = candidateFromStatBlock("custom", "custom-1", "Ogre", { cr: 2, xp: 0, hp: 59, ac: 11, type: "giant", dex: 8 });
    assert.equal(priced?.xp, 450);
    const frog = candidateFromStatBlock("srd", "frog", "Frog", { cr: 0, xp: 0, hp: 1, ac: 11, type: "beast", dex: 13 });
    assert.equal(frog, null);
  });
});

describe("terrain heuristic", () => {
  it("tags creatures by name and by a swim speed with nowhere to walk", () => {
    assert.ok(inferMonsterTerrains({ name: "Reef Shark", type: "beast", speed: { swim: 40 } }).includes("coastal"));
    assert.ok(inferMonsterTerrains({ name: "Wolf", type: "beast" }).includes("forest"));
    assert.ok(inferMonsterTerrains({ name: "Skeleton", type: "undead" }).includes("dungeon"));
    assert.ok(inferMonsterTerrains({ name: "Bandit", type: "humanoid" }).includes("urban"));
    assert.ok(inferMonsterTerrains({ name: "Camel", type: "beast" }).includes("desert"));
    assert.ok(inferMonsterTerrains({ name: "Ancient White Dragon", type: "dragon" }).includes("arctic"));
    assert.ok(inferMonsterTerrains({ name: "Quipper", type: "beast", speed: { swim: 40 } }).includes("coastal"));
    assert.ok(inferMonsterTerrains({ name: "Gelatinous Cube", type: "ooze" }).includes("dungeon"));
  });

  it("agrees with a few real SRD stat blocks", () => {
    const shark = findMonster("reef-shark");
    const wolf = findMonster("wolf");
    assert.ok(shark);
    assert.ok(wolf);
    assert.ok(inferMonsterTerrains(shark).includes("coastal"));
    assert.ok(inferMonsterTerrains(wolf).includes("forest"));
    assert.ok(!inferMonsterTerrains(wolf).includes("coastal"));
  });
});

describe("generateRandomEncounter", () => {
  const catalog: EncounterCandidate[] = [
    monster({ id: "boss", name: "Ogre", cr: 2, xp: 200, type: "giant", hp: 59, ac: 11, dex: 8 }),
    monster({ id: "m1", name: "Goblin", cr: 0.25, xp: 50, type: "humanoid", hp: 7, ac: 15, dex: 14 }),
    monster({ id: "m2", name: "Kobold", cr: 0.125, xp: 50, type: "humanoid", hp: 5, ac: 12, dex: 15 }),
    monster({ id: "brute", name: "Troll", cr: 5, xp: 1000, type: "giant", hp: 84, ac: 15 }),
  ];

  it("is deterministic for a seed", () => {
    const input = baseInput({ catalog, seed: 7, shape: "boss-minions" });
    assert.deepEqual(generateRandomEncounter(input), generateRandomEncounter(input));
  });

  it("builds a medium fight for four 3rd-level characters and applies the 2014 multiplier", () => {
    // Budget 600. A 200 XP boss plus two 50 XP minions is 300 raw × 2 = 600.
    const result = generateRandomEncounter(baseInput({ catalog, seed: 3, shape: "boss-minions" }));
    assert.equal(result.budget, 600);
    assert.ok(result.slots.length >= 3);
    assert.equal(result.slots[0].monsterId, "boss");
    assert.ok(result.slots.slice(1).every((slot) => slot.xp < result.slots[0].xp));
    assert.equal(result.multiplier, encounterMultiplier2014(result.slots.length, 4));
    assert.equal(result.adjustedXp, result.rawXp * result.multiplier);
    assert.equal(result.rawXp, result.slots.reduce((sum, slot) => sum + slot.xp, 0));
    assert.equal(result.achieved, "medium");
    assert.ok(result.adjustedXp <= result.budget * 1.02);
    const stored = generatedEncounterSchema.safeParse(result);
    assert.equal(stored.success, true);
  });

  it("picks a single monster at or under the budget", () => {
    const result = generateRandomEncounter(
      baseInput({
        catalog,
        shape: "single",
        partyLevels: [1, 1, 1, 1],
        difficulty: "deadly",
        seed: 2,
      }),
    );
    // Deadly for four 1st-level characters is 400. 200 is under it; 1000 is not.
    assert.equal(result.slots.length, 1);
    assert.equal(result.slots[0].monsterId, "boss");
    assert.equal(result.multiplier, 1);
    assert.equal(result.achieved, achievedDifficulty(result.adjustedXp, [1, 1, 1, 1], "2014"));
  });

  it("fills a horde with copies of one cheap creature", () => {
    const rats = [monster({ id: "rat", name: "Giant Rat", cr: 0.125, xp: 25, hp: 7, dex: 15 })];
    const result = generateRandomEncounter(
      baseInput({
        catalog: rats,
        shape: "horde",
        partyLevels: [1, 1, 1, 1],
        difficulty: "medium",
        seed: 4,
      }),
    );
    assert.ok(result.slots.length >= 7);
    assert.ok(result.slots.every((slot) => slot.monsterId === "rat"));
    assert.equal(result.multiplier, encounterMultiplier2014(result.slots.length, 4));
  });

  it("will overshoot a 2014 budget slightly rather than drop a difficulty band", () => {
    const rats = [monster({ id: "rat", name: "Giant Rat", cr: 0.125, xp: 50, hp: 7 })];
    const result = generateRandomEncounter(
      baseInput({
        catalog: rats,
        shape: "mixed",
        partyLevels: [5, 3],
        difficulty: "medium",
        seed: 2,
      }),
    );
    assert.equal(result.budget, 650);
    assert.ok(result.adjustedXp >= result.budget, `adjusted ${result.adjustedXp} should reach the Medium budget`);
    assert.equal(result.achieved, "medium");
  });

  it("does not multiply XP under the 2024 rules", () => {
    const result = generateRandomEncounter(
      baseInput({
        catalog,
        ruleset: "2024",
        difficulty: "low",
        shape: "horde",
        partyLevels: [1, 1, 1, 1],
        seed: 5,
      }),
    );
    assert.equal(result.budget, 200);
    assert.equal(result.multiplier, 1);
    assert.equal(result.adjustedXp, result.rawXp);
  });

  it("skips malformed rows and honors source, type, terrain, and max count", () => {
    const mixed: EncounterCandidate[] = [
      monster({ id: "wolf", name: "Wolf", cr: 0.25, xp: 50, type: "beast", terrains: ["forest"] }),
      monster({ id: "shark", name: "Reef Shark", cr: 0.5, xp: 100, type: "beast", terrains: ["coastal"] }),
      monster({ id: "skel", name: "Skeleton", cr: 0.25, xp: 50, type: "undead", source: "pack", terrains: ["dungeon"] }),
      monster({ id: "broken", name: "Abhorrent Overlord", cr: 9, xp: 5000, hp: 1, ac: 16, type: "fiend" }),
    ];
    const coastal = generateRandomEncounter(
      baseInput({ catalog: mixed, terrain: "coastal", shape: "single", partyLevels: [1, 1, 1, 1], difficulty: "medium", seed: 1 }),
    );
    assert.deepEqual(coastal.slots.map((s) => s.monsterId), ["shark"]);
    assert.equal(coastal.skippedMalformed, 1);

    const undead = generateRandomEncounter(
      baseInput({ catalog: mixed, types: ["undead"], sources: ["pack"], shape: "single", seed: 1 }),
    );
    assert.deepEqual(undead.slots.map((s) => s.monsterId), ["skel"]);

    const capped = generateRandomEncounter(baseInput({ catalog, shape: "horde", maxMonsters: 2, seed: 1 }));
    assert.ok(capped.slots.length <= 2);
    assert.ok(capped.warnings.some((warning) => warning.includes("cap")));
  });

  it("reports an empty pool instead of inventing a monster", () => {
    const result = generateRandomEncounter(baseInput({ catalog, types: ["dragon"], seed: 1 }));
    assert.equal(result.slots.length, 0);
    assert.ok(result.warnings.some((warning) => warning.includes("No monsters")));
  });
});

describe("reroll and lock", () => {
  const catalog: EncounterCandidate[] = [
    monster({ id: "boss", name: "Ogre", cr: 2, xp: 200, type: "giant" }),
    monster({ id: "a", name: "Goblin", cr: 0.25, xp: 50, type: "humanoid", dex: 14 }),
    monster({ id: "b", name: "Kobold", cr: 0.125, xp: 50, type: "humanoid", dex: 15 }),
    monster({ id: "c", name: "Bandit", cr: 0.125, xp: 50, type: "humanoid", dex: 12 }),
  ];

  it("keeps a locked monster and can replace an unlocked one", () => {
    const input = baseInput({ catalog, seed: 11, shape: "boss-minions" });
    const first = generateRandomEncounter(input);
    assert.ok(first.slots.length >= 3);
    const locked = { ...first, slots: first.slots.map((slot, index) => ({ ...slot, locked: index === 0 })) };
    let changed = false;
    for (let seed = 1; seed <= 30; seed++) {
      const next = rerollRandomEncounter(locked, { ...input, seed }, { kind: "unlocked" });
      assert.equal(next.slots[0].monsterId, first.slots[0].monsterId);
      assert.equal(next.slots[0].locked, true);
      assert.equal(next.slots.length, first.slots.length);
      assert.ok(next.slots.slice(1).every((slot) => slot.locked === false));
      if (next.slots.some((slot, index) => index > 0 && slot.monsterId !== first.slots[index].monsterId)) changed = true;
    }
    assert.equal(changed, true);
  });

  it("rerolls one slot and leaves the others in place", () => {
    const input = baseInput({ catalog, seed: 8, shape: "boss-minions" });
    const first = generateRandomEncounter(input);
    const index = 1;
    let changed = false;
    for (let seed = 1; seed <= 30; seed++) {
      const next = rerollRandomEncounter(first, { ...input, seed }, { kind: "slot", index });
      assert.equal(next.slots.length, first.slots.length);
      for (let i = 0; i < first.slots.length; i++) {
        if (i === index) continue;
        assert.equal(next.slots[i].monsterId, first.slots[i].monsterId);
      }
      if (next.slots[index].monsterId !== first.slots[index].monsterId) changed = true;
    }
    assert.equal(changed, true);
  });

  it("refuses to reroll a locked slot", () => {
    const input = baseInput({ catalog, seed: 2, shape: "single", partyLevels: [1, 1, 1, 1], difficulty: "hard" });
    const first = generateRandomEncounter(input);
    const locked = { ...first, slots: first.slots.map((slot) => ({ ...slot, locked: true })) };
    const next = rerollRandomEncounter(locked, { ...input, seed: 99 }, { kind: "slot", index: 0 });
    assert.equal(next.slots[0].monsterId, first.slots[0].monsterId);
    assert.ok(next.warnings.some((warning) => warning.includes("locked")));
  });
});

describe("monster initiative", () => {
  it("rolls d20 plus the Dexterity modifier", () => {
    assert.equal(monsterInitiativeFormula(10), "1d20");
    assert.equal(monsterInitiativeFormula(14), "1d20+2");
    assert.equal(monsterInitiativeFormula(8), "1d20-1");
  });
});
