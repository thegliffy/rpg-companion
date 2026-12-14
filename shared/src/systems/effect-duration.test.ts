import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  activeEffectAcBonus,
  activeEffectAttackDice,
  dnd5eSheetSchema,
} from "./dnd5e.js";
import {
  advanceEffectDurations,
  clearRestDurations,
  combatRoundsAdvanced,
  formatDurationEnded,
  formatEffectDuration,
  makeEffectDuration,
  ROUNDS_PER_HOUR,
  ROUNDS_PER_MINUTE,
  spellDurationFromText,
} from "./effect-duration.js";
import { SRD_SPELLS } from "./srd-spells.js";

function spell(id: string): string {
  const found = SRD_SPELLS.find((s) => s.id === id);
  assert.ok(found, id);
  return found.duration;
}

describe("spellDurationFromText", () => {
  it("reads SRD durations, including the concentration 'Up to' prefix", () => {
    assert.deepEqual(spellDurationFromText(spell("shield")), makeEffectDuration("rounds", 1));
    assert.deepEqual(spellDurationFromText(spell("bless")), makeEffectDuration("minutes", 1));
    assert.equal(spellDurationFromText(spell("bless"))!.remainingRounds, ROUNDS_PER_MINUTE);
    assert.deepEqual(spellDurationFromText(spell("mage-armor")), makeEffectDuration("hours", 8));
    assert.equal(spellDurationFromText(spell("mage-armor"))!.remainingRounds, 8 * ROUNDS_PER_HOUR);
    assert.deepEqual(spellDurationFromText(spell("longstrider")), makeEffectDuration("hours", 1));
    assert.deepEqual(spellDurationFromText("Up to 10 minutes"), makeEffectDuration("minutes", 10));
    assert.deepEqual(spellDurationFromText("Up to 1 round"), makeEffectDuration("rounds", 1));
  });

  it("turns days into hours", () => {
    assert.deepEqual(spellDurationFromText(spell("contagion")), makeEffectDuration("hours", 7 * 24));
  });

  it("leaves instantaneous, special, and until dispelled unset", () => {
    assert.equal(spellDurationFromText(spell("fireball") || "Instantaneous"), undefined);
    assert.equal(spellDurationFromText("Instantaneous"), undefined);
    assert.equal(spellDurationFromText("Special"), undefined);
    assert.equal(spellDurationFromText("Until dispelled"), undefined);
    assert.equal(spellDurationFromText(""), undefined);
    assert.equal(spellDurationFromText(null), undefined);
  });
});

describe("formatEffectDuration", () => {
  it("names rest units and counts time", () => {
    assert.equal(formatEffectDuration(undefined), null);
    assert.equal(formatEffectDuration(makeEffectDuration("short-rest")), "until short rest");
    assert.equal(formatEffectDuration(makeEffectDuration("long-rest")), "until long rest");
    assert.equal(formatEffectDuration(makeEffectDuration("rounds", 1)), "1 round");
    assert.equal(formatEffectDuration(makeEffectDuration("rounds", 4)), "4 rounds");
    assert.equal(formatEffectDuration(makeEffectDuration("minutes", 1)), "1 minute");
    assert.equal(formatEffectDuration(makeEffectDuration("minutes", 10)), "10 minutes");
    assert.equal(formatEffectDuration(makeEffectDuration("hours", 8)), "8 hours");
  });

  it("keeps an hour spell readable after a single round, then drops an hour after 600", () => {
    const start = makeEffectDuration("hours", 8);
    const afterOne = advanceEffectDurations([{ name: "Aid", duration: start }], null, 1);
    assert.equal(formatEffectDuration(afterOne.effects[0]!.duration), "8 hours");
    const afterHour = advanceEffectDurations([{ name: "Aid", duration: start }], null, ROUNDS_PER_HOUR);
    assert.equal(formatEffectDuration(afterHour.effects[0]!.duration), "7 hours");
  });

  it("shows leftover rounds once a minute spell is under a minute", () => {
    const start = makeEffectDuration("minutes", 1);
    const after = advanceEffectDurations([{ name: "Bless", duration: start }], null, 1);
    assert.equal(formatEffectDuration(after.effects[0]!.duration), "9 rounds");
  });
});

describe("older sheets without durations", () => {
  it("parse an effect and concentration that never had a duration field", () => {
    const sheet = dnd5eSheetSchema.parse({
      abilities: {},
      activeEffects: [{ id: "e", name: "Bless", attackDice: "1d4" }],
      concentratingOn: { spellId: "bless", spellName: "Bless" },
    });
    assert.equal(sheet.activeEffects[0]!.duration, undefined);
    assert.equal(sheet.concentratingOn?.duration, undefined);
    assert.equal(activeEffectAttackDice(sheet)[0], "1d4");

    const tick = advanceEffectDurations(sheet.activeEffects, sheet.concentratingOn, 10);
    assert.equal(tick.changed, false);
    assert.equal(tick.effects.length, 1);
    assert.equal(tick.concentration?.spellName, "Bless");
  });
});

describe("advanceEffectDurations", () => {
  it("expires a 1-round effect and drops its AC bonus", () => {
    const sheet = dnd5eSheetSchema.parse({
      abilities: {},
      activeEffects: [{ id: "shield", name: "Shield", acBonus: 5, duration: makeEffectDuration("rounds", 1) }],
    });
    assert.equal(activeEffectAcBonus(sheet), 5);
    const tick = advanceEffectDurations(sheet.activeEffects, null, 1);
    assert.equal(tick.changed, true);
    assert.deepEqual(tick.expired, ["Shield"]);
    assert.equal(formatDurationEnded(tick.expired), "Shield ended.");
    const next = dnd5eSheetSchema.parse({ ...sheet, activeEffects: tick.effects });
    assert.equal(activeEffectAcBonus(next), 0);
  });

  it("a minute is 10 rounds: still up after 9, gone after 10, and the attack dice leave", () => {
    const sheet = dnd5eSheetSchema.parse({
      abilities: {},
      activeEffects: [
        {
          id: "bless",
          name: "Bless",
          attackDice: "1d4",
          duration: makeEffectDuration("minutes", 1),
          endsWithConcentration: true,
          sourceSpellId: "bless",
        },
      ],
      concentratingOn: { spellId: "bless", spellName: "Bless", duration: makeEffectDuration("minutes", 1) },
    });
    const nine = advanceEffectDurations(sheet.activeEffects, sheet.concentratingOn, 9);
    assert.equal(nine.effects.length, 1);
    assert.equal(nine.effects[0]!.duration!.remainingRounds, 1);
    assert.equal(nine.concentration?.spellName, "Bless");

    const ten = advanceEffectDurations(sheet.activeEffects, sheet.concentratingOn, 10);
    assert.equal(ten.effects.length, 0);
    assert.equal(ten.concentration, null);
    assert.equal(formatDurationEnded(ten.expired), "Bless ended.");
    const next = dnd5eSheetSchema.parse({ ...sheet, activeEffects: ten.effects, concentratingOn: ten.concentration });
    assert.equal(activeEffectAttackDice(next).length, 0);
  });

  it("does not expire an hour spell, or a rest duration, in a short combat", () => {
    const effects = [
      { name: "Mage Armor", duration: makeEffectDuration("hours", 8) },
      { name: "Ration", duration: makeEffectDuration("short-rest") },
    ];
    const tick = advanceEffectDurations(effects, { spellName: "Fly", duration: makeEffectDuration("long-rest") }, 10);
    assert.equal(tick.changed, true);
    assert.equal(tick.expired.length, 0);
    assert.equal(tick.effects[1]!.duration, effects[1]!.duration);
    assert.equal(tick.concentration?.spellName, "Fly");
    assert.equal(tick.effects[0]!.duration!.remainingRounds, 8 * ROUNDS_PER_HOUR - 10);
  });

  it("when concentration runs out, linked effects go even if they had time left", () => {
    const effects = [
      { name: "Bless", attackDice: "1d4", endsWithConcentration: true, duration: makeEffectDuration("minutes", 10) },
      { name: "Shield", acBonus: 5, duration: makeEffectDuration("hours", 1) },
    ];
    const tick = advanceEffectDurations(effects, { spellName: "Bless", duration: makeEffectDuration("rounds", 1) }, 1);
    assert.equal(tick.concentration, null);
    assert.equal(tick.effects.length, 1);
    assert.equal(tick.effects[0]!.name, "Shield");
    assert.equal(formatDurationEnded(tick.expired), "Bless ended.");
  });

  it("a multi-round jump catches up", () => {
    const tick = advanceEffectDurations([{ name: "Color Spray", duration: makeEffectDuration("rounds", 3) }], null, 3);
    assert.equal(tick.effects.length, 0);
    assert.equal(tick.expired[0], "Color Spray");
  });
});

describe("clearRestDurations", () => {
  it("a short rest drops until-short-rest and its concentration, and leaves long-rest and timed effects", () => {
    const effects = [
      { name: "Mage Armor", duration: makeEffectDuration("short-rest"), endsWithConcentration: true },
      { name: "Aid", duration: makeEffectDuration("long-rest") },
      { name: "Shield", duration: makeEffectDuration("rounds", 2) },
      { name: "Old", attackDice: "1d4" },
    ];
    const tick = clearRestDurations(
      effects,
      { spellName: "Mage Armor", duration: makeEffectDuration("short-rest") },
      "short",
    );
    assert.equal(tick.concentration, null);
    assert.deepEqual(tick.effects.map((e) => e.name), ["Aid", "Shield", "Old"]);
    assert.equal(formatDurationEnded(tick.expired), "Mage Armor ended.");
  });

  it("a long rest drops both rest units and leaves a timed effect that still has rounds", () => {
    const tick = clearRestDurations(
      [
        { name: "Short", duration: makeEffectDuration("short-rest") },
        { name: "Long", duration: makeEffectDuration("long-rest") },
        { name: "Aid", duration: makeEffectDuration("hours", 8) },
      ],
      null,
      "long",
    );
    assert.deepEqual(tick.effects.map((e) => e.name), ["Aid"]);
    assert.equal(formatDurationEnded(tick.expired), "Short and Long ended.");
  });

  it("does nothing when nothing is tied to that rest", () => {
    const effects = [{ name: "Shield", duration: makeEffectDuration("rounds", 1) }];
    const tick = clearRestDurations(effects, null, "short");
    assert.equal(tick.changed, false);
    assert.equal(tick.effects, effects);
  });
});

describe("combatRoundsAdvanced", () => {
  it("baselines the first active snapshot, then ticks when the same encounter's round rises", () => {
    const first = combatRoundsAdvanced(null, { id: 4, isActive: true, round: 1 });
    assert.equal(first.advanced, 0);
    assert.deepEqual(first.anchor, { encounterId: 4, round: 1 });
    const next = combatRoundsAdvanced(first.anchor, { id: 4, isActive: true, round: 2 });
    assert.equal(next.advanced, 1);
    const jump = combatRoundsAdvanced(first.anchor, { id: 4, isActive: true, round: 4 });
    assert.equal(jump.advanced, 3);
  });

  it("ignores a stale lower round, and resets on an inactive or new encounter", () => {
    const anchor = { encounterId: 4, round: 3 };
    assert.equal(combatRoundsAdvanced(anchor, { id: 4, isActive: true, round: 2 }).advanced, 0);
    assert.equal(combatRoundsAdvanced(anchor, { id: 4, isActive: true, round: 2 }).anchor?.round, 3);
    assert.equal(combatRoundsAdvanced(anchor, { id: 4, isActive: false, round: 3 }).anchor, null);
    const started = combatRoundsAdvanced(null, { id: 9, isActive: true, round: 1 });
    assert.equal(started.advanced, 0);
    assert.equal(started.anchor?.encounterId, 9);
  });
});
