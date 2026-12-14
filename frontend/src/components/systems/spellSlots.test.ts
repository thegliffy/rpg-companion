import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { spendSpellSlot, type SpellSlotRow } from "./spellSlots.ts";

const slots: SpellSlotRow[] = [
  { level: 1, available: 2, total: 4, pool: "spell" },
  { level: 2, available: 0, total: 3, pool: "spell" },
  { level: 3, available: 1, total: 2, pool: "spell" },
  { level: 2, available: 1, total: 2, pool: "pact" },
];

describe("spendSpellSlot", () => {
  it("spends the chosen spell-pool slot", () => {
    const next = spendSpellSlot(slots, 1, 1);
    assert.equal(next[0]?.available, 1);
    assert.equal(next[3]?.available, 1);
  });

  it("prefers a spell slot over a pact slot of the same level", () => {
    const both: SpellSlotRow[] = [
      { level: 2, available: 1, pool: "pact" },
      { level: 2, available: 1, pool: "spell" },
    ];
    const next = spendSpellSlot(both, 2, 2);
    assert.equal(next[0]?.available, 1);
    assert.equal(next[1]?.available, 0);
  });

  it("spends a pact slot when that is the chosen level", () => {
    const next = spendSpellSlot(slots, 1, 2);
    assert.equal(next[3]?.available, 0);
    assert.equal(next[0]?.available, 2);
  });

  it("falls back to the lowest slot that can pay for the spell", () => {
    const next = spendSpellSlot(slots, 1, 2);
    // chosen level 2 has a pact slot, so that is the match — not the fallback.
    assert.equal(next.find((slot) => slot.pool === "pact")?.available, 0);

    const noPact = slots.filter((slot) => slot.pool !== "pact");
    const fallen = spendSpellSlot(noPact, 1, 2);
    assert.equal(fallen[0]?.available, 1);
    assert.notEqual(fallen, noPact);
  });

  it("returns the same array when every candidate is empty", () => {
    const empty: SpellSlotRow[] = [{ level: 1, available: 0, pool: "spell" }];
    assert.equal(spendSpellSlot(empty, 1, 1), empty);
  });
});
