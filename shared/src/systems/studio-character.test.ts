import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeHpMax, effectiveAC, pointBuyTotal } from "./dnd5e.js";
import { auditCharacter, applySection, type CharacterProposal } from "./studio-character.js";

function cleric(): CharacterProposal {
  return {
    name: "Bram",
    concept: "grizzled dwarf ex-soldier turned cleric",
    level: 1,
    race: "dwarf",
    subrace: "hill dwarf",
    classes: [{ name: "cleric", subclass: "life", level: 1 }],
    background: "acolyte",
    backgroundSkills: [],
    alignment: "lawful good",
    statMethod: "point-buy",
    baseAbilities: { str: 8, dex: 10, con: 14, int: 10, wis: 15, cha: 12 },
    flexibleAbilities: [],
    draconicAncestry: "",
    skills: ["insight", "religion", "history", "medicine"],
    spells: [
      { name: "Sacred Flame" },
      { name: "Guidance" },
      { name: "Thaumaturgy" },
      { name: "Bless" },
      { name: "Cure Wounds" },
      { name: "Guiding Bolt" },
      { name: "Healing Word" },
    ],
    equipment: ["Mace", "Scale Mail", "Shield", "a lucky coin"],
    personalityTraits: "Speaks in short sentences.",
    ideals: "Protect the living.",
    bonds: "The company he buried.",
    flaws: "Trusts steel more than prayer.",
    backstory: "He put down the axe when the last of his unit did not get back up.",
    appearance: "Grey beard, burn scar, dented holy symbol.",
    partyRole: "support",
  };
}

describe("auditCharacter", () => {
  it("builds a rules-legal hill dwarf life cleric from point buy", () => {
    const audit = auditCharacter(cleric());
    assert.equal(audit.legal, true, audit.issues.map((item) => item.message).join(" | "));
    assert.ok(audit.sheet);
    assert.equal(audit.sheet.race, "Dwarf");
    assert.equal(audit.sheet.subrace, "Hill Dwarf");
    assert.equal(audit.sheet.class, "Cleric");
    assert.equal(audit.sheet.subclass, "Life");
    assert.equal(audit.sheet.abilities.con, 16);
    assert.equal(audit.sheet.abilities.wis, 16);
    assert.equal(pointBuyTotal({ str: 8, dex: 10, con: 14, int: 10, wis: 15, cha: 12 }), 24);
    assert.deepEqual(audit.sheet.saveProficiencies, ["wis", "cha"]);
    assert.equal(audit.sheet.skillProficiencies.length, 4);
    assert.equal(audit.sheet.spells.filter((spell) => spell.level === 0).length, 3);
    assert.equal(audit.sheet.spells.filter((spell) => spell.level > 0 && spell.prepared).length, 4);
    assert.equal(audit.sheet.spellSlots.find((slot) => slot.level === 1)?.total, 2);
    assert.equal(audit.sheet.darkvisionFeet, 60);
    assert.ok(audit.sheet.damageResistances.includes("poison"));
    assert.equal(audit.hpMax, computeHpMax(audit.sheet));
    assert.ok((audit.hpMax ?? 0) > 8);
    assert.ok(effectiveAC(audit.sheet) >= 16);
    assert.ok(audit.issues.some((item) => item.section === "equipment" && item.severity === "warning"));
  });

  it("rejects a point-buy score above 15 and a standard array that is not the array", () => {
    const expensive = cleric();
    expensive.baseAbilities = { str: 15, dex: 15, con: 15, int: 15, wis: 15, cha: 8 };
    const over = auditCharacter(expensive);
    assert.equal(over.legal, false);
    assert.ok(over.issues.some((item) => item.message.includes("Point buy")));

    const array = cleric();
    array.statMethod = "standard-array";
    array.baseAbilities = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 10 };
    const badArray = auditCharacter(array);
    assert.equal(badArray.legal, false);
    assert.ok(badArray.issues.some((item) => item.message.includes("Standard array")));

    array.baseAbilities = { str: 8, dex: 10, con: 13, int: 12, wis: 15, cha: 14 };
    const goodArray = auditCharacter(array);
    assert.equal(
      goodArray.issues.filter((item) => item.section === "abilities" && item.severity === "error").length,
      0,
    );
  });

  it("drops spells the class cannot cast and refuses a short cantrip list", () => {
    const draft = cleric();
    draft.spells = [
      { name: "Fireball" },
      { name: "Sacred Flame" },
      { name: "Bless" },
      { name: "Cure Wounds" },
      { name: "Guiding Bolt" },
      { name: "Healing Word" },
    ];
    const audit = auditCharacter(draft);
    assert.equal(audit.legal, false);
    assert.ok(audit.issues.some((item) => item.message.includes("Fireball") || item.message.includes("cantrips")));
    assert.ok(audit.sheet);
    assert.equal(audit.sheet.spells.some((spell) => spell.name === "Fireball"), false);
    assert.equal(audit.sheet.spellSlots.some((slot) => slot.level === 3), false);
  });

  it("blocks multiclassing when the ability prerequisite is missed", () => {
    const draft = cleric();
    draft.level = 2;
    draft.classes = [
      { name: "Fighter", subclass: "", level: 1 },
      { name: "Wizard", subclass: "", level: 1 },
    ];
    draft.baseAbilities = { str: 14, dex: 12, con: 13, int: 10, wis: 10, cha: 8 };
    draft.statMethod = "standard-array";
    draft.skills = ["athletics", "perception", "insight", "religion"];
    draft.spells = [
      { name: "Fire Bolt", forClass: "Wizard" },
      { name: "Minor Illusion", forClass: "Wizard" },
      { name: "Prestidigitation", forClass: "Wizard" },
      { name: "Mage Armor" },
      { name: "Magic Missile" },
      { name: "Shield" },
      { name: "Detect Magic" },
      { name: "Identify" },
      { name: "Sleep" },
    ];
    draft.equipment = ["Longsword", "Leather Armor"];
    const blocked = auditCharacter(draft);
    assert.equal(blocked.legal, false);
    assert.ok(blocked.issues.some((item) => item.message.includes("Intelligence 13") || item.message.includes("Wizard")));

    draft.baseAbilities = { str: 15, dex: 14, con: 13, int: 13, wis: 12, cha: 8 };
    // 15+14+13+13+12+8 is not the standard array. Use point buy instead.
    draft.statMethod = "point-buy";
    draft.baseAbilities = { str: 14, dex: 12, con: 13, int: 13, wis: 12, cha: 8 };
    const allowed = auditCharacter(draft);
    const abilityErrors = allowed.issues.filter((item) => item.section === "abilities" && item.severity === "error");
    assert.deepEqual(abilityErrors, []);
    assert.ok(allowed.sheet);
    assert.equal(allowed.sheet.classes.length, 2);
    assert.ok((allowed.sheet.spellSlots.find((slot) => slot.level === 1)?.total ?? 0) >= 2);
  });

  it("rerolls one section without touching the rest", () => {
    const base = auditCharacter(cleric()).proposal;
    assert.ok(base);
    const next = applySection(base, "personality", { backstory: "A shorter story.", appearance: "Soot on the collar." });
    assert.equal(next.backstory, "A shorter story.");
    assert.equal(next.classes[0].name, "Cleric");
    assert.equal(next.baseAbilities.wis, 15);
  });
});
