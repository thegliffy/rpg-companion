import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { proficiencyBonus, dnd5eSheetSchema, type ClassLevel, type Dnd5eSheetData } from "./dnd5e.js";
import { buildLevelUpSummary } from "./level-up.js";
import { martialFeatureLines, martialResourcePools } from "./class-progression.js";
import {
  advanceCharacterClass,
  aggregateMartial,
  casterShare,
  formatHitDicePools,
  multiclassCasterLevel,
  multiclassPrerequisites,
  multiclassProficiencyLines,
  pactMagicForLevel,
  rebuildSpellSlots,
  spellcastingForClasses,
} from "./multiclass.js";

function sheet(partial: Record<string, unknown> = {}): Dnd5eSheetData {
  return dnd5eSheetSchema.parse({ abilities: {}, ...partial });
}

function levels(...entries: ClassLevel[]): ClassLevel[] {
  return entries;
}

describe("single-class compatibility", () => {
  it("migrates a legacy sheet that only has class and level", () => {
    const parsed = dnd5eSheetSchema.parse({
      class: "Fighter",
      subclass: "Champion",
      level: 5,
      abilities: { str: 16, con: 14 },
      hitDiceTotal: 5,
      hitDiceAvailable: 4,
    });
    assert.equal(parsed.class, "Fighter");
    assert.equal(parsed.subclass, "Champion");
    assert.equal(parsed.level, 5);
    assert.deepEqual(parsed.classes, [{ name: "Fighter", subclass: "Champion", level: 5 }]);
    assert.equal(proficiencyBonus(parsed.level), 3);
  });

  it("lets a direct level edit win over a stale single class row", () => {
    const parsed = sheet({
      class: "Wizard",
      subclass: "Evocation",
      level: 4,
      classes: [{ name: "Wizard", subclass: "", level: 1 }],
    });
    assert.equal(parsed.level, 4);
    assert.equal(parsed.classes[0]?.level, 4);
    assert.equal(parsed.classes[0]?.subclass, "Evocation");
  });

  it("keeps a single-class paladin on the paladin slot table", () => {
    const slots = spellcastingForClasses(levels({ name: "Paladin", subclass: "Devotion", level: 5 }));
    assert.deepEqual(slots.spell, { 1: 4, 2: 2 });
    assert.equal(slots.pact, null);
  });

  it("tags a pure warlock's saved slots as Pact Magic", () => {
    const parsed = sheet({
      class: "Warlock",
      level: 3,
      spellSlots: [{ level: 2, total: 2, available: 1 }],
    });
    assert.equal(parsed.spellSlots[0]?.pool, "pact");
    assert.equal(parsed.spellSlots[0]?.available, 1);
    const summary = buildLevelUpSummary({
      before: sheet({
        class: "Warlock",
        level: 2,
        spellcastingAbility: "cha",
        abilities: { cha: 16 },
        spellSlots: [{ level: 1, total: 2, available: 2 }],
      }),
      after: sheet({
        class: "Warlock",
        level: 3,
        spellcastingAbility: "cha",
        abilities: { cha: 16 },
        spellSlots: [{ level: 2, total: 2, available: 2 }],
        features: [{ id: "pact", name: "Pact Boon" }],
        pactBoon: "blade",
      }),
    });
    const slots = summary.sections.find((section) => section.id === "spellcasting");
    assert.equal(slots?.rows.find((row) => row.label === "1st-level slots")?.after, "—");
    assert.equal(slots?.rows.find((row) => row.label === "2nd-level slots")?.after, "2");
  });
});

describe("multiclass spell slots", () => {
  it("combines full casters on the shared table and leaves warlock slots out of it", () => {
    assert.equal(multiclassCasterLevel(levels({ name: "Fighter", subclass: "", level: 5 }, { name: "Wizard", subclass: "", level: 2 })), 2);
    assert.deepEqual(
      spellcastingForClasses(levels({ name: "Fighter", subclass: "Champion", level: 5 }, { name: "Wizard", subclass: "", level: 2 })).spell,
      { 1: 3 },
    );

    assert.equal(
      multiclassCasterLevel(levels({ name: "Bard", subclass: "", level: 3 }, { name: "Sorcerer", subclass: "", level: 3 })),
      6,
    );
    assert.deepEqual(
      spellcastingForClasses(levels({ name: "Bard", subclass: "", level: 3 }, { name: "Sorcerer", subclass: "", level: 3 })).spell,
      { 1: 4, 2: 3, 3: 3 },
    );

    assert.equal(
      multiclassCasterLevel(levels({ name: "Paladin", subclass: "", level: 5 }, { name: "Wizard", subclass: "", level: 1 })),
      3,
    );
    assert.deepEqual(
      spellcastingForClasses(levels({ name: "Paladin", subclass: "", level: 5 }, { name: "Wizard", subclass: "", level: 1 })).spell,
      { 1: 4, 2: 2 },
    );
  });

  it("counts Eldritch Knight and Arcane Trickster as third casters and ignores other fighter subclasses", () => {
    assert.equal(casterShare("Fighter", "Eldritch Knight"), "third");
    assert.equal(casterShare("Rogue", "Arcane Trickster"), "third");
    assert.equal(casterShare("Fighter", "Champion"), "none");
    assert.equal(
      multiclassCasterLevel(
        levels({ name: "Fighter", subclass: "Eldritch Knight", level: 7 }, { name: "Wizard", subclass: "", level: 2 }),
      ),
      4,
    );
    assert.deepEqual(
      spellcastingForClasses(
        levels({ name: "Fighter", subclass: "Eldritch Knight", level: 7 }, { name: "Wizard", subclass: "", level: 2 }),
      ).spell,
      { 1: 4, 2: 3 },
    );
    assert.deepEqual(
      spellcastingForClasses(levels({ name: "Fighter", subclass: "Champion", level: 7 }, { name: "Wizard", subclass: "", level: 2 })).spell,
      { 1: 3 },
    );
  });

  it("tracks Pact Magic separately from multiclass spell slots", () => {
    assert.deepEqual(pactMagicForLevel(1), { slotLevel: 1, total: 1 });
    assert.deepEqual(pactMagicForLevel(2), { slotLevel: 1, total: 2 });
    assert.deepEqual(pactMagicForLevel(3), { slotLevel: 2, total: 2 });
    assert.deepEqual(pactMagicForLevel(5), { slotLevel: 3, total: 2 });
    assert.deepEqual(pactMagicForLevel(9), { slotLevel: 5, total: 2 });
    assert.deepEqual(pactMagicForLevel(11), { slotLevel: 5, total: 3 });
    assert.equal(pactMagicForLevel(0), null);

    const fighterWarlock = spellcastingForClasses(
      levels({ name: "Warlock", subclass: "Fiend", level: 5 }, { name: "Fighter", subclass: "", level: 3 }),
    );
    assert.deepEqual(fighterWarlock.spell, {});
    assert.deepEqual(fighterWarlock.pact, { slotLevel: 3, total: 2 });

    const wizardWarlock = spellcastingForClasses(
      levels({ name: "Wizard", subclass: "Evocation", level: 5 }, { name: "Warlock", subclass: "Fiend", level: 3 }),
    );
    assert.deepEqual(wizardWarlock.spell, { 1: 4, 2: 3, 3: 2 });
    assert.deepEqual(wizardWarlock.pact, { slotLevel: 2, total: 2 });

    const rebuilt = rebuildSpellSlots(
      [
        { level: 1, total: 4, available: 1, pool: "spell" },
        { level: 2, total: 2, available: 0, pool: "pact" },
      ],
      levels({ name: "Wizard", subclass: "", level: 5 }, { name: "Warlock", subclass: "", level: 3 }),
    );
    const spell2 = rebuilt.find((slot) => slot.pool === "spell" && slot.level === 2);
    const pact = rebuilt.find((slot) => slot.pool === "pact");
    assert.equal(spell2?.total, 3);
    assert.equal(spell2?.available, 3);
    assert.equal(pact?.level, 2);
    assert.equal(pact?.total, 2);
    assert.equal(pact?.available, 0);
    assert.equal(rebuilt.filter((slot) => slot.level === 2).length, 2);
  });

  it("replaces pact slots when the warlock slot level changes and keeps spent spell slots", () => {
    const rebuilt = rebuildSpellSlots(
      [{ level: 1, total: 2, available: 0, pool: "pact" }],
      levels({ name: "Warlock", subclass: "", level: 3 }, { name: "Fighter", subclass: "", level: 1 }),
    );
    assert.equal(rebuilt.length, 1);
    assert.equal(rebuilt[0]?.pool, "pact");
    assert.equal(rebuilt[0]?.level, 2);
    assert.equal(rebuilt[0]?.available, 2);
  });
});

describe("hit dice, proficiency, resources", () => {
  it("groups hit dice by die and bases proficiency on total level", () => {
    const fighter = sheet({
      class: "Fighter",
      level: 5,
      abilities: { str: 16, dex: 14, con: 14, int: 14, wis: 10, cha: 10 },
      hitDiceTotal: 5,
      hitDiceAvailable: 3,
      hpDiceHistory: [6, 6, 6, 6, 6],
    });
    assert.equal(proficiencyBonus(fighter.level), 3);
    const wizard = advanceCharacterClass(fighter, "Wizard", 6);
    assert.equal(wizard.level, 6);
    assert.equal(proficiencyBonus(wizard.level), 3);
    assert.equal(formatHitDicePools(wizard.hitDicePools), "5d10 + 1d6");
    assert.equal(wizard.hitDiceTotal, 6);
    assert.equal(wizard.hitDiceAvailable, 4);
    assert.deepEqual(
      wizard.classes.map((entry) => `${entry.name} ${entry.level}`),
      ["Fighter 5", "Wizard 1"],
    );

    const higher = advanceCharacterClass(
      sheet({
        classes: [
          { name: "Fighter", subclass: "Champion", level: 4 },
          { name: "Wizard", subclass: "", level: 4 },
        ],
        class: "Fighter",
        level: 8,
        abilities: { str: 16, int: 16, con: 14 },
      }),
      "Fighter",
      10,
    );
    assert.equal(higher.level, 9);
    assert.equal(proficiencyBonus(8), 3);
    assert.equal(proficiencyBonus(higher.level), 4);
  });

  it("aggregates class resources at each class's own level", () => {
    const classes = levels(
      { name: "Barbarian", subclass: "Berserker", level: 5 },
      { name: "Fighter", subclass: "", level: 2 },
    );
    const martial = aggregateMartial(classes);
    const pools = martialResourcePools(martial);
    assert.equal(pools.find((pool) => pool.label === "Rage")?.max, 3);
    assert.equal(pools.find((pool) => pool.label === "Action Surge")?.max, 1);
    const fighterMartial = aggregateMartial(
      levels({ name: "Fighter", subclass: "Champion", level: 5 }, { name: "Rogue", subclass: "", level: 1 }),
    );
    assert.ok(martialFeatureLines(fighterMartial).includes("Extra Attacks: 1"));

    const stacked = aggregateMartial(
      levels({ name: "Fighter", subclass: "", level: 5 }, { name: "Barbarian", subclass: "", level: 5 }),
    );
    assert.equal(stacked?.extraAttacks, 1);
  });
});

describe("multiclass level-up", () => {
  it("notes prerequisites and grants only the multiclass proficiencies", () => {
    const fighter = sheet({
      class: "Fighter",
      level: 5,
      abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 12, cha: 8 },
      saveProficiencies: ["str", "con"],
    });
    const unmet = multiclassPrerequisites(
      sheet({ class: "Fighter", level: 1, abilities: { str: 16, int: 10 } }),
      "Wizard",
    );
    assert.equal(unmet.find((note) => note.className === "Wizard")?.met, false);
    assert.match(unmet.find((note) => note.className === "Wizard")?.requirement ?? "", /Intelligence 13/);

    const advanced = advanceCharacterClass(fighter, "Wizard", 6);
    assert.equal(advanced.prerequisites.find((note) => note.className === "Fighter")?.met, true);
    assert.equal(advanced.prerequisites.find((note) => note.className === "Wizard")?.met, false);
    assert.match(advanced.proficiencyGrants.join(" "), /no added armor, weapon, or tool proficiencies/);
    assert.match(advanced.proficiencyGrants.join(" "), /Saving throw proficiencies are not gained/);
    assert.match(multiclassProficiencyLines("Bard").join(" "), /Light armor/);
    assert.match(multiclassProficiencyLines("Bard").join(" "), /Saving throw proficiencies are not gained/);
    assert.equal(advanced.spellSlots.find((slot) => slot.pool === "spell" && slot.level === 1)?.total, 2);
  });

  it("describes the class that actually gained the level", () => {
    const before = sheet({
      class: "Fighter",
      subclass: "Champion",
      level: 5,
      abilities: { str: 16, dex: 14, con: 14, int: 16, wis: 10, cha: 8 },
      spellcastingAbility: "int",
      hitDiceTotal: 5,
      hitDiceAvailable: 5,
      hpDiceHistory: [6, 6, 6, 6, 6],
      features: [{ id: "ea", name: "Extra Attack" }],
    });
    const advanced = advanceCharacterClass(before, "Wizard", 6);
    const after = sheet({
      ...before,
      class: advanced.className,
      subclass: advanced.subclass,
      level: advanced.level,
      classes: advanced.classes,
      spellSlots: advanced.spellSlots,
      hitDicePools: advanced.hitDicePools,
      hitDice: advanced.hitDice,
      hitDiceTotal: advanced.hitDiceTotal,
      hitDiceAvailable: advanced.hitDiceAvailable,
      proficienciesText: advanced.proficienciesText,
      features: [
        ...before.features,
        { id: "spell", name: "Spellcasting: Wizard" },
        { id: "recover", name: "Arcane Recovery" },
      ],
    });
    const summary = buildLevelUpSummary({
      before,
      after,
      hitDie: 6,
      hp: { beforeMax: 44, afterMax: 49, diceGain: 4, method: "average", breakdown: "average (4)" },
    });

    assert.equal(summary.className, "Fighter 5 / Wizard 1");
    assert.equal(summary.fromLevel, 5);
    assert.equal(summary.toLevel, 6);
    const level = summary.sections.find((section) => section.id === "level");
    assert.equal(level?.rows.find((row) => row.label === "Classes")?.before, "Fighter 5");
    assert.equal(level?.rows.find((row) => row.label === "Classes")?.after, "Fighter 5 / Wizard 1");
    assert.equal(level?.rows.find((row) => row.label === "Hit dice")?.before, "5 × d10");
    assert.equal(level?.rows.find((row) => row.label === "Hit dice")?.after, "5d10 + 1d6");
    const features = summary.sections.find((section) => section.id === "features");
    assert.ok(features?.features?.some((feature) => feature.name === "Spellcasting: Wizard"));
    assert.equal(features?.features?.some((feature) => feature.name === "Extra Attack"), false);
    const casting = summary.sections.find((section) => section.id === "spellcasting");
    assert.equal(casting?.rows.find((row) => row.label === "1st-level slots")?.after, "2");
    assert.match(casting?.notes?.join(" ") ?? "", /multiclass spellcaster table/);
    const training = summary.sections.find((section) => section.id === "proficiencies");
    assert.match(training?.rows.map((row) => row.after).join(" ") ?? "", /Saving throw proficiencies are not gained/);
    assert.equal(summary.sections.some((section) => section.id === "derived" && section.rows.some((row) => row.label === "Proficiency bonus")), false);
  });

  it("raises proficiency from total level when a second class crosses the threshold", () => {
    const before = sheet({
      classes: [
        { name: "Fighter", subclass: "Champion", level: 4 },
        { name: "Wizard", subclass: "Evocation", level: 4 },
      ],
      abilities: { str: 16, int: 16, con: 14 },
      spellcastingAbility: "int",
      hitDicePools: [
        { sides: 10, total: 4, available: 4 },
        { sides: 6, total: 4, available: 4 },
      ],
      hitDiceTotal: 8,
      hitDiceAvailable: 8,
    });
    assert.equal(before.level, 8);
    assert.equal(before.class, "Fighter");
    const advanced = advanceCharacterClass(before, "Fighter", 10);
    const after = sheet({
      ...before,
      classes: advanced.classes,
      level: advanced.level,
      hitDicePools: advanced.hitDicePools,
      hitDiceTotal: advanced.hitDiceTotal,
      hitDiceAvailable: advanced.hitDiceAvailable,
      features: [{ id: "ea", name: "Extra Attack" }],
    });
    const summary = buildLevelUpSummary({ before, after, hitDie: 10 });
    assert.equal(summary.className, "Fighter 5 / Wizard 4");
    const derived = summary.sections.find((section) => section.id === "derived");
    assert.equal(derived?.rows.find((row) => row.label === "Proficiency bonus")?.before, "+3");
    assert.equal(derived?.rows.find((row) => row.label === "Proficiency bonus")?.after, "+4");
    const features = summary.sections.find((section) => section.id === "features");
    assert.ok(features?.features?.some((feature) => feature.name === "Extra Attack"));
    assert.equal(features?.features?.some((feature) => feature.name.startsWith("Arcane Tradition")), false);
    const level = summary.sections.find((section) => section.id === "level");
    assert.equal(level?.rows.find((row) => row.label === "Hit dice")?.after, "5d10 + 4d6");
  });

  it("levels an existing wizard without touching the fighter's features", () => {
    const before = sheet({
      classes: [
        { name: "Fighter", subclass: "Champion", level: 5 },
        { name: "Wizard", subclass: "Evocation", level: 1 },
      ],
      abilities: { str: 16, int: 16, con: 14 },
      spellcastingAbility: "int",
      spellSlots: [{ level: 1, total: 2, available: 2, pool: "spell" }],
      hitDicePools: [
        { sides: 10, total: 5, available: 5 },
        { sides: 6, total: 1, available: 1 },
      ],
      hitDiceTotal: 6,
      features: [{ id: "ea", name: "Extra Attack" }, { id: "sc", name: "Spellcasting: Wizard" }],
    });
    const advanced = advanceCharacterClass(before, "Wizard", 6);
    const after = sheet({
      ...before,
      classes: advanced.classes,
      spellSlots: advanced.spellSlots,
      hitDicePools: advanced.hitDicePools,
      hitDiceTotal: advanced.hitDiceTotal,
      hitDiceAvailable: advanced.hitDiceAvailable,
      features: [...before.features, { id: "trad", name: "Arcane Tradition" }],
    });
    assert.equal(after.level, 7);
    assert.equal(after.classes[1]?.level, 2);
    assert.equal(advanced.proficiencyGrants.length, 0);
    const summary = buildLevelUpSummary({ before, after, hitDie: 6 });
    const casting = summary.sections.find((section) => section.id === "spellcasting");
    assert.equal(casting?.rows.find((row) => row.label === "1st-level slots")?.before, "2");
    assert.equal(casting?.rows.find((row) => row.label === "1st-level slots")?.after, "3");
    const features = summary.sections.find((section) => section.id === "features");
    assert.ok(features?.features?.some((feature) => feature.name === "Arcane Tradition"));
    assert.equal(features?.features?.some((feature) => feature.name === "Extra Attack"), false);
  });
});
