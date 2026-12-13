import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CLASS_PROGRESSION } from "./class-progression.js";
import { dnd5eSheetSchema, type Dnd5eSheetData } from "./dnd5e.js";
import { buildLevelUpSummary } from "./level-up.js";
import { classFeatureDescription as catalogDescription } from "./srd-class-features.js";
import { SRD_SUBCLASSES } from "./srd-subclasses.js";

function sheet(partial: Record<string, unknown>): Dnd5eSheetData {
  return dnd5eSheetSchema.parse({ abilities: {}, ...partial });
}

function section(summary: ReturnType<typeof buildLevelUpSummary>, id: string) {
  const found = summary.sections.find((item) => item.id === id);
  assert.ok(found, `missing section ${id}`);
  return found;
}

function row(summary: ReturnType<typeof buildLevelUpSummary>, sectionId: string, label: string) {
  const found = section(summary, sectionId).rows.find((item) => item.label === label);
  assert.ok(found, `missing row ${sectionId}/${label}`);
  return found;
}

describe("class feature catalog", () => {
  it("describes every SRD class and subclass feature with real rules text", () => {
    const names = new Set<string>();
    for (const levels of Object.values(CLASS_PROGRESSION)) {
      for (const entry of levels) for (const name of entry.features ?? []) names.add(name);
    }
    for (const subclass of SRD_SUBCLASSES) {
      for (const entry of subclass.levels) for (const name of entry.features ?? []) names.add(name);
    }
    for (const name of names) {
      const text = catalogDescription(name);
      assert.ok(text.length >= 40, `${name} has no description`);
      assert.notEqual(text.trim().toLowerCase(), name.trim().toLowerCase());
    }
    assert.ok(names.size > 100);
  });
});

describe("buildLevelUpSummary", () => {
  it("reports a fighter's extra attack, proficiency bump, and hit points", () => {
    const before = sheet({
      class: "Fighter",
      subclass: "Champion",
      level: 4,
      abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 8 },
      saveProficiencies: ["str", "con"],
      skillProficiencies: ["athletics", "perception"],
      hitDiceTotal: 4,
      hitDiceAvailable: 3,
      hpDiceHistory: [6, 6, 6, 6],
      attacks: [{ id: "longsword", name: "Longsword", ability: "str" }],
    });
    const after = sheet({
      ...before,
      level: 5,
      hitDiceTotal: 5,
      hitDiceAvailable: 4,
      hpDiceHistory: [6, 6, 6, 6, 6],
      features: [{ id: "ea", name: "Extra Attack" }],
    });
    const summary = buildLevelUpSummary({
      before,
      after,
      hp: { beforeMax: 32, afterMax: 40, diceGain: 6, method: "average", breakdown: "average (6)" },
    });

    assert.equal(summary.headline, "Level 4 → Level 5");
    assert.equal(summary.complete, true);
    assert.equal(row(summary, "level", "Level").after, "5");
    assert.equal(row(summary, "level", "Hit dice").before, "4 × d10");
    assert.equal(row(summary, "level", "Hit dice").after, "5 × d10");
    assert.equal(row(summary, "hp", "Max HP").before, "32");
    assert.equal(row(summary, "hp", "Max HP").after, "40 (+8)");
    assert.match(section(summary, "hp").notes?.join(" ") ?? "", /Constitution \+2/);
    assert.equal(row(summary, "derived", "Proficiency bonus").before, "+2");
    assert.equal(row(summary, "derived", "Proficiency bonus").after, "+3");
    assert.equal(row(summary, "derived", "Longsword attack").before, "+5");
    assert.equal(row(summary, "derived", "Longsword attack").after, "+6");
    assert.equal(row(summary, "derived", "Athletics").after, "+6");
    assert.equal(row(summary, "derived", "Perception").after, "+3");
    assert.equal(row(summary, "derived", "Passive Perception").before, "12");
    assert.equal(row(summary, "derived", "Passive Perception").after, "13");
    assert.equal(row(summary, "derived", "Strength save").after, "+6");
    assert.equal(row(summary, "derived", "Constitution save").after, "+5");
    assert.equal(section(summary, "derived").rows.some((item) => item.label === "Dexterity save"), false);
    assert.equal(row(summary, "resources", "Extra Attacks").before, "—");
    assert.equal(row(summary, "resources", "Extra Attacks").after, "1");

    const extra = section(summary, "features").features?.find((feature) => feature.name === "Extra Attack");
    assert.ok(extra);
    assert.equal(extra.kind, "new");
    assert.equal(extra.source, "class");
    assert.match(extra.description, /Attack action/);
    assert.match(extra.description, /twice/);
    assert.ok(summary.highlights.some((item) => item.includes("+8")));
    assert.ok(summary.highlights.some((item) => item.includes("+3")));
  });

  it("keeps max HP pending until the hit die is chosen", () => {
    const before = sheet({ class: "Fighter", level: 4, hpDiceHistory: [6, 6, 6, 6], hitDiceTotal: 4 });
    const after = sheet({ ...before, level: 5, hitDiceTotal: 5 });
    const summary = buildLevelUpSummary({
      before,
      after,
      hp: { beforeMax: 32, afterMax: 32 },
      pending: { hp: true },
    });
    assert.equal(summary.complete, false);
    assert.equal(summary.pending.hp, true);
    assert.equal(row(summary, "hp", "Max HP").after, "Pending");
    assert.match(section(summary, "hp").notes?.join(" ") ?? "", /d10/);
    assert.match(section(summary, "hp").notes?.join(" ") ?? "", /average roll is 6/);
  });

  it("explains a Constitution increase retroactively across earlier levels", () => {
    const history = Array.from({ length: 8 }, () => 7);
    const before = sheet({
      class: "Barbarian",
      level: 8,
      abilities: { str: 16, dex: 14, con: 14, int: 8, wis: 10, cha: 10 },
      hpDiceHistory: history,
      hitDiceTotal: 8,
      features: [{ id: "rage", name: "Rage" }],
    });
    const after = sheet({
      ...before,
      level: 9,
      abilities: { ...before.abilities, con: 16 },
      hpDiceHistory: [...history, 7],
      hitDiceTotal: 9,
      features: [...before.features, { id: "bc", name: "Brutal Critical (1 die)" }],
    });
    const summary = buildLevelUpSummary({
      before,
      after,
      hp: { beforeMax: 72, afterMax: 90, diceGain: 7, method: "average" },
    });
    const notes = section(summary, "hp").notes?.join(" ") ?? "";
    assert.match(notes, /Constitution changed from \+2 to \+3/);
    assert.match(notes, /retroactively across your previous 8 levels/);
    assert.equal(row(summary, "hp", "Max HP").after, "90 (+18)");
    assert.equal(row(summary, "hp", "Constitution modifier").before, "+2");
    assert.equal(row(summary, "abilities", "Constitution").before, "14 (+2)");
    assert.equal(row(summary, "abilities", "Constitution").after, "16 (+3)");
    assert.equal(row(summary, "derived", "Proficiency bonus").after, "+4");
    assert.equal(row(summary, "resources", "Rage").before, "4 (+2 dmg)");
    assert.equal(row(summary, "resources", "Rage").after, "4 (+3 dmg)");
    assert.equal(row(summary, "resources", "Brutal Critical").after, "+1 dice");
    const brutal = section(summary, "features").features?.find((feature) => feature.name.startsWith("Brutal Critical"));
    assert.ok(brutal);
    assert.equal(brutal.kind, "new");
    assert.match(brutal.description, /additional weapon damage die/);
  });

  it("scales a wizard's cantrips, spell slots, and save DC", () => {
    const before = sheet({
      class: "Wizard",
      level: 4,
      abilities: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10 },
      spellcastingAbility: "int",
      hitDiceTotal: 4,
      hpDiceHistory: [4, 4, 4, 4],
      spellSlots: [
        { level: 1, total: 4, available: 4 },
        { level: 2, total: 3, available: 3 },
      ],
      spells: [{ id: "fb", srdId: "fire-bolt", name: "Fire Bolt", level: 0 }],
    });
    const after = sheet({
      ...before,
      level: 5,
      hitDiceTotal: 5,
      hpDiceHistory: [4, 4, 4, 4, 4],
      spellSlots: [
        { level: 1, total: 4, available: 4 },
        { level: 2, total: 3, available: 3 },
        { level: 3, total: 2, available: 2 },
      ],
      spells: [
        ...before.spells,
        { id: "fb2", srdId: "fireball", name: "Fireball", level: 3 },
      ],
    });
    const summary = buildLevelUpSummary({ before, after, pending: { wizardSpells: true } });
    assert.equal(summary.complete, false);
    assert.equal(row(summary, "spellcasting", "3rd-level slots").before, "—");
    assert.equal(row(summary, "spellcasting", "3rd-level slots").after, "2");
    assert.equal(row(summary, "spellcasting", "Spells you can prepare").before, "7");
    assert.equal(row(summary, "spellcasting", "Spells you can prepare").after, "8");
    assert.equal(row(summary, "spellcasting", "Fire Bolt damage").before, "1d10");
    assert.equal(row(summary, "spellcasting", "Fire Bolt damage").after, "2d10");
    assert.equal(row(summary, "spellcasting", "Fireball").after, "3rd-level");
    assert.equal(row(summary, "derived", "Spell save DC").before, "13");
    assert.equal(row(summary, "derived", "Spell save DC").after, "14");
    assert.equal(row(summary, "derived", "Spell attack bonus").before, "+5");
    assert.equal(row(summary, "derived", "Spell attack bonus").after, "+6");
    assert.match(section(summary, "spellcasting").notes?.join(" ") ?? "", /Add 2 wizard spells/);
    assert.match(section(summary, "spellcasting").notes?.join(" ") ?? "", /3rd-level spells/);
  });

  it("shows an Intelligence increase separately from proficiency when they don't move together", () => {
    const before = sheet({
      class: "Wizard",
      level: 3,
      abilities: { int: 16, con: 14 },
      spellcastingAbility: "int",
      spellSlots: [
        { level: 1, total: 4, available: 4 },
        { level: 2, total: 2, available: 2 },
      ],
    });
    const after = sheet({
      ...before,
      level: 4,
      abilities: { ...before.abilities, int: 18 },
      spellSlots: [
        { level: 1, total: 4, available: 4 },
        { level: 2, total: 3, available: 1 },
      ],
    });
    const summary = buildLevelUpSummary({ before, after });
    assert.equal(section(summary, "derived").rows.some((item) => item.label === "Proficiency bonus"), false);
    assert.equal(row(summary, "abilities", "Intelligence").before, "16 (+3)");
    assert.equal(row(summary, "abilities", "Intelligence").after, "18 (+4)");
    assert.equal(row(summary, "derived", "Spell save DC").before, "13");
    assert.equal(row(summary, "derived", "Spell save DC").after, "14");
    assert.equal(row(summary, "spellcasting", "2nd-level slots").before, "2");
    assert.equal(row(summary, "spellcasting", "2nd-level slots").after, "3");
    assert.equal(row(summary, "spellcasting", "Cantrips known").before, "3");
    assert.equal(row(summary, "spellcasting", "Cantrips known").after, "4");
  });

  it("replaces a warlock's pact slots and records the chosen boon", () => {
    const before = sheet({
      class: "Warlock",
      level: 2,
      abilities: { cha: 16, con: 14 },
      spellcastingAbility: "cha",
      spellSlots: [{ level: 1, total: 2, available: 2 }],
      spells: [{ id: "eb", srdId: "eldritch-blast", name: "Eldritch Blast", level: 0 }],
    });
    const after = sheet({
      ...before,
      level: 3,
      spellSlots: [{ level: 2, total: 2, available: 2 }],
      features: [{ id: "pact", name: "Pact Boon" }],
      pactBoon: "blade",
    });
    const summary = buildLevelUpSummary({ before, after });
    assert.equal(row(summary, "spellcasting", "1st-level slots").before, "2");
    assert.equal(row(summary, "spellcasting", "1st-level slots").after, "—");
    assert.equal(row(summary, "spellcasting", "2nd-level slots").after, "2");
    assert.equal(row(summary, "spellcasting", "Spells known").before, "3");
    assert.equal(row(summary, "spellcasting", "Spells known").after, "4");
    assert.match(section(summary, "spellcasting").notes?.join(" ") ?? "", /short or long rest/);
    const boon = section(summary, "features").features?.find((feature) => feature.name === "Pact of the Blade");
    assert.ok(boon);
    assert.match(boon.description, /pact weapon/);
    const pact = section(summary, "features").features?.find((feature) => feature.name === "Pact Boon");
    assert.ok(pact);
    assert.match(pact.description, /Book of Shadows/);
  });

  it("asks for a pact boon until one is chosen", () => {
    const before = sheet({ class: "Warlock", level: 2, spellcastingAbility: "cha" });
    const after = sheet({ ...before, level: 3, features: [{ id: "pact", name: "Pact Boon" }] });
    const summary = buildLevelUpSummary({ before, after, pending: { pactBoon: true } });
    assert.equal(summary.complete, false);
    assert.match(section(summary, "features").notes?.join(" ") ?? "", /Pact of the Chain/);
    assert.equal(
      section(summary, "features").features?.some((feature) => feature.name === "Pact of the Blade"),
      false,
    );
  });

  it("treats a repeated Expertise as an upgrade rather than a new feature", () => {
    const before = sheet({
      class: "Rogue",
      level: 5,
      features: [{ id: "ex", name: "Expertise" }],
    });
    const after = sheet({ ...before, level: 6 });
    const summary = buildLevelUpSummary({ before, after });
    const expertise = section(summary, "features").features?.find((feature) => feature.name === "Expertise");
    assert.ok(expertise);
    assert.equal(expertise.kind, "upgraded");
    assert.match(expertise.description, /again at this level/);
    assert.match(expertise.description, /doubled/);
  });

  it("prefers a feature's own description over the catalog", () => {
    const before = sheet({ class: "Fighter", level: 4 });
    const after = sheet({
      ...before,
      level: 5,
      features: [{ id: "ea", name: "Extra Attack", description: "House rule: three attacks, not two." }],
    });
    const summary = buildLevelUpSummary({ before, after });
    const extra = section(summary, "features").features?.find((feature) => feature.name === "Extra Attack");
    assert.match(extra?.description ?? "", /House rule/);
  });

  it("hides a generic subclass placeholder when the real feature was granted", () => {
    const before = sheet({ class: "Barbarian", subclass: "Berserker", level: 5 });
    const after = sheet({
      ...before,
      level: 6,
      features: [
        { id: "placeholder", name: "Path feature" },
        { id: "real", name: "Mindless Rage", description: "You can't be charmed or frightened while raging." },
      ],
    });
    const summary = buildLevelUpSummary({ before, after });
    const names = section(summary, "features").features?.map((feature) => feature.name) ?? [];
    assert.ok(names.includes("Mindless Rage"));
    assert.equal(names.includes("Path feature"), false);
  });

  it("uses caller-supplied resource pools for homebrew scaling", () => {
    const before = sheet({ class: "Warden", level: 2, hitDiceTotal: 2 });
    const after = sheet({ ...before, level: 3, hitDiceTotal: 3 });
    const summary = buildLevelUpSummary({
      before,
      after,
      hitDie: 10,
      resources: {
        before: [{ label: "Oath charges", max: 1 }],
        after: [{ label: "Oath charges", max: 2, note: "recharges on a short rest" }],
      },
      martialLines: { before: ["Companion dice: 1d6"], after: ["Companion dice: 1d8"] },
    });
    assert.equal(row(summary, "level", "Hit dice").before, "2 × d10");
    assert.equal(row(summary, "level", "Hit dice").after, "3 × d10");
    assert.equal(row(summary, "resources", "Oath charges").before, "1");
    assert.equal(row(summary, "resources", "Oath charges").after, "2 (recharges on a short rest)");
    assert.equal(row(summary, "resources", "Companion dice").after, "1d8");
  });

  it("describes a feat chosen in place of an ability-score increase", () => {
    const before = sheet({ class: "Fighter", level: 3, abilities: { str: 16 } });
    const after = sheet({
      ...before,
      level: 4,
      feats: [{ id: "grapple", name: "Grappler" }],
    });
    const summary = buildLevelUpSummary({ before, after, pending: { asi: false } });
    const feat = section(summary, "abilities").features?.find((feature) => feature.name === "Grappler");
    assert.ok(feat);
    assert.equal(feat.source, "feat");
    assert.match(feat.description, /grappling/);
    assert.equal(section(summary, "abilities").notes, undefined);
  });

  it("prompts for the ability-score choice while it is still open", () => {
    const before = sheet({ class: "Fighter", level: 3 });
    const after = sheet({
      ...before,
      level: 4,
      features: [{ id: "asi", name: "Ability Score Improvement" }],
    });
    const summary = buildLevelUpSummary({ before, after, pending: { asi: true } });
    assert.equal(summary.complete, false);
    assert.match(section(summary, "abilities").notes?.join(" ") ?? "", /\+2 to one ability score/);
    const featureNames = summary.sections.find((item) => item.id === "features")?.features?.map((feature) => feature.name) ?? [];
    assert.equal(featureNames.some((name) => /ability score/i.test(name)), false);
  });

  it("lists new armor and weapon lines from proficiencies text", () => {
    const before = sheet({ class: "Fighter", level: 2, proficienciesText: "Armor: light, medium" });
    const after = sheet({
      ...before,
      level: 3,
      proficienciesText: "Armor: light, medium\nSmithing tools",
    });
    const summary = buildLevelUpSummary({ before, after });
    assert.equal(row(summary, "proficiencies", "Proficiencies").after, "Smithing tools");
  });

  it("does not invent a proficiency increase on a level that doesn't have one", () => {
    const before = sheet({
      class: "Cleric",
      level: 2,
      abilities: { wis: 14, con: 14 },
      spellcastingAbility: "wis",
      spellSlots: [{ level: 1, total: 3, available: 3 }],
    });
    const after = sheet({
      ...before,
      level: 3,
      spellSlots: [
        { level: 1, total: 4, available: 4 },
        { level: 2, total: 2, available: 2 },
      ],
    });
    const summary = buildLevelUpSummary({ before, after });
    assert.equal(summary.sections.some((item) => item.id === "derived"), false);
    assert.equal(row(summary, "spellcasting", "2nd-level slots").after, "2");
  });
});
