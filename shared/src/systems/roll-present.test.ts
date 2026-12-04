import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RollDetail } from "../types.js";
import { d20KeepMode, equationChips, equationTotal, formatChipValue, rollBanner } from "./roll-present.js";

function detail(partial: RollDetail): RollDetail {
  return partial;
}

describe("d20KeepMode", () => {
  it("reads advantage and disadvantage off the formula the roller already built", () => {
    assert.equal(d20KeepMode("2d20kh1"), "advantage");
    assert.equal(d20KeepMode("2d20kl1"), "disadvantage");
    assert.equal(d20KeepMode("2d20kh1+1d4+5"), "advantage");
    assert.equal(d20KeepMode("1d4+2d20kl1-2"), "disadvantage");
    assert.equal(d20KeepMode("2D20KH1"), "advantage");
  });

  it("does not treat other keep-high pools, or a plain d20, as advantage", () => {
    assert.equal(d20KeepMode("4d6kh3"), null);
    assert.equal(d20KeepMode("1d20+5"), null);
    assert.equal(d20KeepMode("12d20kh1"), null);
    assert.equal(d20KeepMode("2d6+3"), null);
  });
});

describe("rollBanner", () => {
  it("celebrates a kept natural 20 and flags a kept natural 1", () => {
    assert.equal(
      rollBanner(detail({
        terms: [{ kind: "dice", sides: 20, dice: [{ value: 20, kept: true }], subtotal: 20 }],
        total: 20,
      })),
      "critical",
    );
    assert.equal(
      rollBanner(detail({
        terms: [{ kind: "dice", sides: 20, dice: [{ value: 1, kept: true }], subtotal: 1 }],
        total: 1,
      })),
      "fumble",
    );
  });

  it("ignores a natural 20 or 1 that was dropped", () => {
    assert.equal(
      rollBanner(detail({
        terms: [{
          kind: "dice",
          sides: 20,
          dice: [{ value: 20, kept: false }, { value: 5, kept: true }],
          subtotal: 5,
        }],
        total: 5,
      })),
      null,
    );
    assert.equal(
      rollBanner(detail({
        terms: [{
          kind: "dice",
          sides: 20,
          dice: [{ value: 1, kept: false }, { value: 14, kept: true }],
          subtotal: 14,
        }],
        total: 14,
      })),
      null,
    );
  });

  it("stays quiet when the roll has no d20", () => {
    assert.equal(rollBanner(null), null);
    assert.equal(
      rollBanner(detail({
        terms: [{ kind: "dice", sides: 8, dice: [{ value: 8, kept: true }], subtotal: 8 }],
        total: 8,
      })),
      null,
    );
  });
});

describe("equationChips", () => {
  it("shows the kept subtotal plus the modifier, and the chips sum to the roll total", () => {
    const rolled = detail({
      terms: [
        { kind: "dice", sides: 20, dice: [{ value: 14, kept: true }], subtotal: 14 },
        { kind: "operator", op: "+" },
        { kind: "constant", value: 5 },
      ],
      total: 19,
    });
    const chips = equationChips(rolled);
    assert.deepEqual(chips, [
      { kind: "dice", value: 14, label: "1d20" },
      { kind: "mod", value: 5, label: "Modifier" },
    ]);
    assert.equal(equationTotal(chips), rolled.total);
    assert.equal(formatChipValue(chips[0].value, true), "14");
    assert.equal(formatChipValue(chips[1].value, false), "+5");
  });

  it("applies a minus operator to the following term only", () => {
    const rolled = detail({
      terms: [
        { kind: "dice", sides: 20, dice: [{ value: 8, kept: true }], subtotal: 8 },
        { kind: "operator", op: "-" },
        { kind: "constant", value: 1 },
      ],
      total: 7,
    });
    const chips = equationChips(rolled);
    assert.equal(chips[1].value, -1);
    assert.equal(formatChipValue(chips[1].value, false), "−1");
    assert.equal(equationTotal(chips), 7);
  });

  it("does not add a dropped die back into the total", () => {
    const rolled = detail({
      terms: [
        {
          kind: "dice",
          sides: 20,
          dice: [{ value: 20, kept: false }, { value: 4, kept: true }],
          subtotal: 4,
        },
        { kind: "operator", op: "+" },
        { kind: "constant", value: 5 },
      ],
      total: 9,
    });
    const chips = equationChips(rolled);
    assert.equal(chips[0].value, 4);
    assert.equal(chips[0].label, "2d20");
    assert.equal(equationTotal(chips), rolled.total);
  });

  it("keeps an extra dice term (Bless) as its own chip", () => {
    const rolled = detail({
      terms: [
        { kind: "dice", sides: 20, dice: [{ value: 11, kept: true }], subtotal: 11 },
        { kind: "operator", op: "+" },
        { kind: "dice", sides: 4, dice: [{ value: 3, kept: true }], subtotal: 3 },
        { kind: "operator", op: "+" },
        { kind: "constant", value: 2 },
      ],
      total: 16,
    });
    const chips = equationChips(rolled);
    assert.deepEqual(chips.map((c) => c.label), ["1d20", "1d4", "Modifier"]);
    assert.equal(equationTotal(chips), 16);
  });
});
