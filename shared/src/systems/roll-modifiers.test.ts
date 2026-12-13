import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { d20Formula, dnd5eSheetSchema, computeHpMax, effectiveSpeed, hasArmorStealthDisadvantage } from "./dnd5e.js";
import { createRollSchema } from "../schemas.js";
import {
  adjustHpMax,
  adjustedMovementSpeed,
  movementAdjustment,
  resolveD20Modifier,
  situationalConditionNotes,
  withRollReason,
  type ConditionSource,
  type D20Context,
  type D20Modifier,
} from "./roll-modifiers.js";
import type { RollMode } from "./dnd5e.js";

function src(partial: Partial<ConditionSource> = {}): ConditionSource {
  return {
    conditions: partial.conditions ?? [],
    exhaustionLevel: partial.exhaustionLevel ?? 0,
    armorStealthDisadvantage: partial.armorStealthDisadvantage ?? false,
  };
}

function roll(
  partial: Partial<ConditionSource>,
  context: D20Context,
  manual: RollMode = "normal",
): D20Modifier {
  return resolveD20Modifier(src(partial), context, manual);
}

describe("resolveD20Modifier — automatic disadvantage and advantage", () => {
  it("leaves a clean sheet on a normal roll", () => {
    const result = roll({}, { kind: "attack" });
    assert.equal(result.mode, "normal");
    assert.equal(result.cancelled, false);
    assert.deepEqual(result.autoFail, []);
    assert.deepEqual(result.tags, []);
  });

  it("gives Poisoned disadvantage on attacks and ability checks, not on saves", () => {
    assert.equal(roll({ conditions: ["poisoned"] }, { kind: "attack" }).mode, "disadvantage");
    assert.deepEqual(roll({ conditions: ["poisoned"] }, { kind: "ability", ability: "str" }).tags, ["Disadv: Poisoned"]);
    assert.equal(roll({ conditions: ["poisoned"] }, { kind: "skill", skillId: "perception" }).mode, "disadvantage");
    assert.equal(roll({ conditions: ["poisoned"] }, { kind: "initiative" }).mode, "disadvantage");
    assert.equal(roll({ conditions: ["poisoned"] }, { kind: "save", ability: "con" }).mode, "normal");
    assert.equal(roll({ conditions: ["poisoned"] }, { kind: "death" }).mode, "normal");
  });

  it("applies attack-only advantage and disadvantage from Invisible, Blinded, Prone, and Unconscious", () => {
    assert.deepEqual(roll({ conditions: ["invisible"] }, { kind: "attack" }).tags, ["Adv: Invisible"]);
    assert.equal(roll({ conditions: ["invisible"] }, { kind: "ability", ability: "dex" }).mode, "normal");
    assert.deepEqual(roll({ conditions: ["blinded"] }, { kind: "attack" }).tags, ["Disadv: Blinded"]);
    assert.equal(roll({ conditions: ["blinded"] }, { kind: "skill", skillId: "perception" }).mode, "normal");
    assert.deepEqual(roll({ conditions: ["prone"] }, { kind: "attack" }).tags, ["Disadv: Prone"]);
    assert.equal(roll({ conditions: ["prone"] }, { kind: "save", ability: "dex" }).mode, "normal");
    assert.deepEqual(roll({ conditions: ["unconscious"] }, { kind: "attack" }).tags, ["Disadv: Unconscious"]);
  });

  it("gives Restrained disadvantage on attacks and Dexterity saves only", () => {
    assert.equal(roll({ conditions: ["restrained"] }, { kind: "attack" }).mode, "disadvantage");
    assert.deepEqual(roll({ conditions: ["restrained"] }, { kind: "save", ability: "dex" }).tags, ["Disadv: Restrained"]);
    assert.equal(roll({ conditions: ["restrained"] }, { kind: "save", ability: "str" }).mode, "normal");
    assert.equal(roll({ conditions: ["restrained"] }, { kind: "initiative" }).mode, "normal");
    assert.equal(roll({ conditions: ["restrained"] }, { kind: "skill", skillId: "acrobatics" }).mode, "normal");
  });

  it("gives noisy armor disadvantage on Stealth and nowhere else", () => {
    const armor = { armorStealthDisadvantage: true };
    assert.deepEqual(roll(armor, { kind: "skill", skillId: "stealth" }).tags, ["Disadv: Armor"]);
    assert.equal(roll(armor, { kind: "skill", skillId: "acrobatics" }).mode, "normal");
    assert.equal(roll(armor, { kind: "ability", ability: "dex" }).mode, "normal");
    assert.equal(roll(armor, { kind: "save", ability: "dex" }).mode, "normal");
    assert.equal(roll(armor, { kind: "attack" }).mode, "normal");
    assert.equal(roll(armor, { kind: "initiative" }).mode, "normal");
  });

  it("does not impose Frightened, Charmed, Deafened, or Grappled on rolls", () => {
    for (const condition of ["frightened", "charmed", "deafened", "grappled"] as const) {
      assert.equal(roll({ conditions: [condition] }, { kind: "attack" }).mode, "normal", condition);
      assert.equal(roll({ conditions: [condition] }, { kind: "ability", ability: "wis" }).mode, "normal", condition);
    }
  });
});

describe("resolveD20Modifier — exhaustion", () => {
  it("imposes no roll penalty at exhaustion 0", () => {
    assert.deepEqual(roll({ exhaustionLevel: 0 }, { kind: "skill", skillId: "stealth" }).tags, []);
  });

  it("gives exhaustion 1 disadvantage on ability checks only", () => {
    assert.deepEqual(roll({ exhaustionLevel: 1 }, { kind: "ability", ability: "int" }).tags, ["Disadv: Exhaustion 1"]);
    assert.equal(roll({ exhaustionLevel: 1 }, { kind: "skill", skillId: "athletics" }).mode, "disadvantage");
    assert.equal(roll({ exhaustionLevel: 1 }, { kind: "initiative" }).mode, "disadvantage");
    assert.equal(roll({ exhaustionLevel: 1 }, { kind: "attack" }).mode, "normal");
    assert.equal(roll({ exhaustionLevel: 1 }, { kind: "save", ability: "wis" }).mode, "normal");
    assert.equal(roll({ exhaustionLevel: 1 }, { kind: "death" }).mode, "normal");
  });

  it("keeps check disadvantage at exhaustion 2, which does not yet touch attacks or saves", () => {
    assert.equal(roll({ exhaustionLevel: 2 }, { kind: "skill", skillId: "stealth" }).mode, "disadvantage");
    assert.equal(roll({ exhaustionLevel: 2 }, { kind: "attack" }).mode, "normal");
    assert.equal(roll({ exhaustionLevel: 2 }, { kind: "death" }).mode, "normal");
  });

  it("adds disadvantage on attacks, saves, and death saves at exhaustion 3+", () => {
    for (const level of [3, 4, 5, 6]) {
      assert.deepEqual(roll({ exhaustionLevel: level }, { kind: "attack" }).tags, [`Disadv: Exhaustion ${level}`]);
      assert.equal(roll({ exhaustionLevel: level }, { kind: "save", ability: "cha" }).mode, "disadvantage");
      assert.equal(roll({ exhaustionLevel: level }, { kind: "death" }).mode, "disadvantage");
      assert.equal(roll({ exhaustionLevel: level }, { kind: "initiative" }).mode, "disadvantage");
    }
  });
});

describe("resolveD20Modifier — automatic failure", () => {
  it("auto-fails Strength and Dexterity saves for paralyzed, petrified, stunned, and unconscious", () => {
    for (const condition of ["paralyzed", "petrified", "stunned", "unconscious"] as const) {
      for (const ability of ["str", "dex"] as const) {
        const result = roll({ conditions: [condition] }, { kind: "save", ability });
        assert.deepEqual(result.autoFail, [condition[0].toUpperCase() + condition.slice(1)]);
        assert.equal(result.mode, "normal");
        assert.equal(result.tags[0], `Auto-fail: ${result.autoFail[0]}`);
      }
      assert.equal(roll({ conditions: [condition] }, { kind: "save", ability: "con" }).autoFail.length, 0);
      assert.equal(roll({ conditions: [condition] }, { kind: "death" }).autoFail.length, 0);
    }
  });

  it("lets auto-fail supersede advantage, disadvantage, and exhaustion", () => {
    const result = roll(
      { conditions: ["paralyzed"], exhaustionLevel: 3 },
      { kind: "save", ability: "dex" },
      "advantage",
    );
    assert.deepEqual(result.tags, ["Auto-fail: Paralyzed"]);
    assert.equal(result.cancelled, false);
    assert.equal(result.mode, "normal");
  });

  it("lists every auto-fail condition when more than one applies", () => {
    const result = roll({ conditions: ["stunned", "paralyzed"] }, { kind: "save", ability: "str" });
    assert.deepEqual(result.autoFail, ["Paralyzed", "Stunned"]);
    assert.deepEqual(result.tags, ["Auto-fail: Paralyzed", "Auto-fail: Stunned"]);
  });
});

describe("resolveD20Modifier — advantage and disadvantage cancel", () => {
  const poisoned = { conditions: ["poisoned"] as const };

  it("does not tag a manual choice that has no automatic source", () => {
    assert.equal(roll({}, { kind: "attack" }, "advantage").mode, "advantage");
    assert.deepEqual(roll({}, { kind: "attack" }, "advantage").tags, []);
    assert.equal(roll({}, { kind: "save", ability: "wis" }, "disadvantage").mode, "disadvantage");
    assert.deepEqual(roll({}, { kind: "save", ability: "wis" }, "disadvantage").tags, []);
  });

  it("cancels one automatic disadvantage with manual advantage", () => {
    const result = roll(poisoned, { kind: "attack" }, "advantage");
    assert.equal(result.mode, "normal");
    assert.equal(result.cancelled, true);
    assert.deepEqual(result.tags, ["Disadv: Poisoned", "Cancels to normal"]);
  });

  it("cancels one automatic advantage with manual disadvantage", () => {
    const result = roll({ conditions: ["invisible"] }, { kind: "attack" }, "disadvantage");
    assert.equal(result.mode, "normal");
    assert.deepEqual(result.tags, ["Adv: Invisible", "Cancels to normal"]);
  });

  it("does not stack a manual disadvantage on top of an automatic one", () => {
    const result = roll(poisoned, { kind: "ability", ability: "cha" }, "disadvantage");
    assert.equal(result.mode, "disadvantage");
    assert.equal(result.cancelled, false);
    assert.deepEqual(result.tags, ["Disadv: Poisoned"]);
  });

  it("does not stack two advantages", () => {
    const result = roll({ conditions: ["invisible"] }, { kind: "attack" }, "advantage");
    assert.equal(result.mode, "advantage");
    assert.equal(result.cancelled, false);
    assert.deepEqual(result.tags, ["Adv: Invisible"]);
  });

  it("cancels many disadvantages against a single advantage", () => {
    const result = roll(
      { conditions: ["poisoned", "prone", "restrained", "invisible"], exhaustionLevel: 3 },
      { kind: "attack" },
    );
    assert.equal(result.mode, "normal");
    assert.equal(result.cancelled, true);
    assert.deepEqual(result.tags, [
      "Adv: Invisible",
      "Disadv: Poisoned",
      "Disadv: Prone",
      "Disadv: Restrained",
      "Disadv: Exhaustion 3",
      "Cancels to normal",
    ]);
  });

  it("stays normal when manual advantage is added on top of an already-cancelled roll", () => {
    const result = roll(
      { conditions: ["invisible", "poisoned"] },
      { kind: "attack" },
      "advantage",
    );
    assert.equal(result.mode, "normal");
    assert.equal(result.cancelled, true);
  });

  it("cancels Stealth's armor disadvantage against manual advantage, and keeps both reasons when exhaustion is there too", () => {
    const cancelled = roll({ armorStealthDisadvantage: true }, { kind: "skill", skillId: "stealth" }, "advantage");
    assert.equal(cancelled.mode, "normal");
    assert.deepEqual(cancelled.tags, ["Disadv: Armor", "Cancels to normal"]);

    const both = roll(
      { armorStealthDisadvantage: true, exhaustionLevel: 1 },
      { kind: "skill", skillId: "stealth" },
    );
    assert.equal(both.mode, "disadvantage");
    assert.deepEqual(both.tags, ["Disadv: Exhaustion 1", "Disadv: Armor"]);
  });

  it("builds the d20 formula from the resolved mode", () => {
    const poisonedAttack = roll(poisoned, { kind: "attack" });
    assert.equal(d20Formula(poisonedAttack.mode, 5), "2d20kl1+5");
    const cancelled = roll(poisoned, { kind: "attack" }, "advantage");
    assert.equal(d20Formula(cancelled.mode, 5), "1d20+5");
    const invisible = roll({ conditions: ["invisible"] }, { kind: "attack" });
    assert.equal(d20Formula(invisible.mode, 0), "2d20kh1");
  });

  it("puts the reasons on the dice-log label", () => {
    assert.equal(withRollReason("Stealth check", ["Disadv: Armor"]), "Stealth check (Disadv: Armor)");
    assert.equal(withRollReason("Stealth check", []), "Stealth check");
  });

  it("keeps a fully tagged label inside the dice API's length limit", () => {
    const stealth = withRollReason("Stealth check", [
      "Disadv: Poisoned",
      "Disadv: Exhaustion 4",
      "Disadv: Armor",
      "Cancels to normal",
    ]);
    const attack = withRollReason("Longsword attack roll", [
      "Adv: Invisible",
      "Disadv: Poisoned",
      "Disadv: Blinded",
      "Disadv: Prone",
      "Disadv: Restrained",
      "Disadv: Unconscious",
      "Disadv: Exhaustion 6",
      "Cancels to normal",
    ]);
    assert.equal(createRollSchema.safeParse({ formula: "1d20+2", label: stealth }).success, true);
    assert.equal(createRollSchema.safeParse({ formula: "2d20kl1+6", label: attack }).success, true);
    assert.equal(createRollSchema.safeParse({ formula: "1d20", label: "x".repeat(321) }).success, false);
  });
});

describe("movementAdjustment and effectiveSpeed", () => {
  it("leaves speed alone below exhaustion 2", () => {
    assert.deepEqual(movementAdjustment(src({ exhaustionLevel: 1 })), { multiplier: 1, tags: [] });
    assert.equal(adjustedMovementSpeed(30, src({ exhaustionLevel: 1 })), 30);
  });

  it("halves speed at exhaustion 2, 3, and 4, rounding down", () => {
    assert.deepEqual(movementAdjustment(src({ exhaustionLevel: 2 })).tags, ["Speed halved: Exhaustion 2"]);
    assert.equal(adjustedMovementSpeed(30, src({ exhaustionLevel: 2 })), 15);
    assert.equal(adjustedMovementSpeed(25, src({ exhaustionLevel: 3 })), 12);
    assert.equal(adjustedMovementSpeed(30, src({ exhaustionLevel: 4 })), 15);
  });

  it("sets speed to 0 at exhaustion 5 and 6 without also saying it is halved", () => {
    assert.deepEqual(movementAdjustment(src({ exhaustionLevel: 5 })), {
      multiplier: 0,
      tags: ["Speed 0: Exhaustion 5"],
    });
    assert.equal(adjustedMovementSpeed(30, src({ exhaustionLevel: 6 })), 0);
  });

  it("sets speed to 0 for grappled, restrained, paralyzed, petrified, stunned, and unconscious", () => {
    for (const condition of ["grappled", "restrained", "paralyzed", "petrified", "stunned", "unconscious"] as const) {
      const adjustment = movementAdjustment(src({ conditions: [condition], exhaustionLevel: 2 }));
      assert.equal(adjustment.multiplier, 0, condition);
      assert.equal(adjustedMovementSpeed(40, src({ conditions: [condition] })), 0);
      assert.equal(adjustment.tags.some((tag) => tag.startsWith("Speed 0:")), true);
      assert.equal(adjustment.tags.some((tag) => tag.startsWith("Speed halved")), false);
    }
  });

  it("names every zero-speed source, including exhaustion 5", () => {
    assert.deepEqual(
      movementAdjustment(src({ conditions: ["grappled", "restrained"], exhaustionLevel: 5 })).tags,
      ["Speed 0: Grappled", "Speed 0: Restrained", "Speed 0: Exhaustion 5"],
    );
  });

  it("halves derived speed and does not write the base speed", () => {
    const sheet = dnd5eSheetSchema.parse({
      abilities: {},
      speed: 30,
      exhaustionLevel: 2,
      activeEffects: [{ id: "longstrider", name: "Longstrider", speedBonus: 10 }],
    });
    assert.equal(effectiveSpeed(sheet), 20);
    assert.equal(sheet.speed, 30);
  });

  it("zeros derived speed after bonuses when grappled or at exhaustion 5", () => {
    const grappled = dnd5eSheetSchema.parse({
      abilities: {},
      speed: 30,
      conditions: ["grappled"],
      activeEffects: [{ id: "longstrider", name: "Longstrider", speedBonus: 10 }],
    });
    assert.equal(effectiveSpeed(grappled), 0);
    assert.equal(grappled.speed, 30);

    const exhausted = dnd5eSheetSchema.parse({ abilities: {}, speed: 30, exhaustionLevel: 5 });
    assert.equal(effectiveSpeed(exhausted), 0);
    assert.equal(exhausted.speed, 30);
  });
});

describe("adjustHpMax", () => {
  it("leaves max HP alone below exhaustion 4", () => {
    assert.deepEqual(adjustHpMax(31, 3), { max: 31, tag: null });
    assert.deepEqual(adjustHpMax(31, 0), { max: 31, tag: null });
  });

  it("halves max HP at exhaustion 4, 5, and 6, rounding down", () => {
    assert.deepEqual(adjustHpMax(31, 4), { max: 15, tag: "Max HP halved: Exhaustion 4" });
    assert.equal(adjustHpMax(30, 5).max, 15);
    assert.equal(adjustHpMax(1, 6).max, 0);
  });

  it("does not change the level-up max-HP formula", () => {
    const sheet = dnd5eSheetSchema.parse({
      abilities: { con: 14 },
      level: 1,
      hpDiceHistory: [10],
      exhaustionLevel: 4,
      speed: 30,
    });
    // 10 + 1 * CON mod (+2) = 12. Exhaustion must not bake the half into that formula.
    assert.equal(computeHpMax(sheet), 12);
    assert.equal(adjustHpMax(computeHpMax(sheet), sheet.exhaustionLevel).max, 6);
    assert.equal(effectiveSpeed(sheet), 15);
    assert.equal(sheet.speed, 30);
  });
});

describe("situationalConditionNotes", () => {
  it("describes effects that depend on visibility, range, or the target", () => {
    const frightened = situationalConditionNotes(["frightened"]);
    assert.equal(frightened.length, 1);
    assert.match(frightened[0], /line of sight/);

    const prone = situationalConditionNotes(["prone"]);
    assert.match(prone[0], /5 feet/);

    const blinded = situationalConditionNotes(["blinded"]);
    assert.match(blinded[0], /sight-based/);
  });

  it("stays quiet for effects the roller already applies", () => {
    assert.deepEqual(situationalConditionNotes(["poisoned", "grappled"]), []);
    assert.deepEqual(situationalConditionNotes([]), []);
  });

  it("says exhaustion 6 kills you", () => {
    assert.deepEqual(situationalConditionNotes([], 6), ["Exhaustion 6: you die."]);
    assert.equal(situationalConditionNotes([], 5).length, 0);
  });
});

describe("hasArmorStealthDisadvantage", () => {
  it("is true only for equipped body armor that says so", () => {
    const shieldAndCarried = dnd5eSheetSchema.parse({
      abilities: {},
      items: [
        {
          id: "shield",
          name: "Shield",
          equipped: true,
          armor: { baseAC: 2, addDex: false, category: "shield", stealthDisadvantage: true },
        },
        {
          id: "mail",
          name: "Chain mail",
          equipped: false,
          armor: { baseAC: 16, addDex: false, category: "heavy", stealthDisadvantage: true },
        },
      ],
    });
    assert.equal(hasArmorStealthDisadvantage(shieldAndCarried), false);

    const worn = dnd5eSheetSchema.parse({
      abilities: {},
      items: [
        {
          id: "mail",
          name: "Chain mail",
          equipped: true,
          armor: { baseAC: 16, addDex: false, category: "heavy", stealthDisadvantage: true },
        },
      ],
    });
    assert.equal(hasArmorStealthDisadvantage(worn), true);
    const stealth = resolveD20Modifier(
      { conditions: worn.conditions, exhaustionLevel: worn.exhaustionLevel, armorStealthDisadvantage: true },
      { kind: "skill", skillId: "stealth" },
    );
    assert.deepEqual(stealth.tags, ["Disadv: Armor"]);
  });
});
