import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dnd5eSheetSchema, emptyDnd5eSheet } from "./dnd5e.js";
import { resolveD20Modifier, type ConditionSource, type D20Context } from "./roll-modifiers.js";

function src(partial: Partial<ConditionSource> = {}): ConditionSource {
  return {
    conditions: partial.conditions ?? [],
    exhaustionLevel: partial.exhaustionLevel ?? 0,
    armorStealthDisadvantage: partial.armorStealthDisadvantage ?? false,
  };
}

const SPEND = { inspiration: true } as const;

describe("inspiration on the 5e sheet", () => {
  it("defaults to false when an older sheet omits the field", () => {
    const legacy = dnd5eSheetSchema.parse({ abilities: {}, class: "Fighter", level: 3 });
    assert.equal(legacy.inspiration, false);
    assert.equal(legacy.class, "Fighter");
    assert.equal(legacy.level, 3);
    assert.equal(emptyDnd5eSheet().inspiration, false);
    assert.equal(JSON.parse(JSON.stringify(emptyDnd5eSheet())).inspiration, false);
  });

  it("round-trips an explicit token", () => {
    assert.equal(dnd5eSheetSchema.parse({ abilities: {}, inspiration: true }).inspiration, true);
    assert.equal(dnd5eSheetSchema.parse({ abilities: {}, inspiration: false }).inspiration, false);
  });

  it("rejects a non-boolean token", () => {
    const parsed = dnd5eSheetSchema.safeParse({ abilities: {}, inspiration: "yes" });
    assert.equal(parsed.success, false);
  });
});

describe("spending inspiration on a d20", () => {
  const contexts: D20Context[] = [
    { kind: "attack" },
    { kind: "ability", ability: "cha" },
    { kind: "skill", skillId: "persuasion" },
    { kind: "save", ability: "wis" },
    { kind: "death" },
    { kind: "initiative" },
  ];

  it("does nothing until the roll spends the token", () => {
    for (const context of contexts) {
      const idle = resolveD20Modifier(src(), context);
      assert.equal(idle.mode, "normal");
      assert.deepEqual(idle.tags, []);
    }
  });

  it("grants advantage on an attack, check, save, death save, or initiative", () => {
    for (const context of contexts) {
      const spent = resolveD20Modifier(src(), context, "normal", SPEND);
      assert.equal(spent.mode, "advantage", context.kind);
      assert.equal(spent.cancelled, false);
      assert.deepEqual(spent.tags, ["Adv: Inspiration"]);
    }
  });

  it("cancels disadvantage, including a manual disadvantage selector", () => {
    const poisoned = resolveD20Modifier(src({ conditions: ["poisoned"] }), { kind: "attack" }, "normal", SPEND);
    assert.equal(poisoned.mode, "normal");
    assert.equal(poisoned.cancelled, true);
    assert.deepEqual(poisoned.tags, ["Adv: Inspiration", "Disadv: Poisoned", "Cancels to normal"]);

    const manual = resolveD20Modifier(src(), { kind: "save", ability: "dex" }, "disadvantage", SPEND);
    assert.equal(manual.mode, "normal");
    assert.equal(manual.cancelled, true);
    assert.deepEqual(manual.tags, ["Adv: Inspiration", "Cancels to normal"]);

    const exhausted = resolveD20Modifier(src({ exhaustionLevel: 3 }), { kind: "death" }, "normal", SPEND);
    assert.equal(exhausted.mode, "normal");
    assert.equal(exhausted.cancelled, true);
  });

  it("does not stack with advantage the character already has", () => {
    const invisible = resolveD20Modifier(src({ conditions: ["invisible"] }), { kind: "attack" }, "advantage", SPEND);
    assert.equal(invisible.mode, "advantage");
    assert.equal(invisible.cancelled, false);
    assert.deepEqual(invisible.tags, ["Adv: Invisible", "Adv: Inspiration"]);
  });

  it("does not apply to an automatic failure, so the token can stay", () => {
    const paralyzed = resolveD20Modifier(src({ conditions: ["paralyzed"] }), { kind: "save", ability: "str" }, "normal", SPEND);
    assert.deepEqual(paralyzed.autoFail, ["Paralyzed"]);
    assert.equal(paralyzed.mode, "normal");
    assert.deepEqual(paralyzed.tags, ["Auto-fail: Paralyzed"]);
  });
});
