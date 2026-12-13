import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SRD_SPELLS } from "./srd-spells.js";
import { SRD_SPELL_RULES, spellComponentMark, withSpellRules } from "./srd-spell-details.js";
import type { SrdSpell } from "./srd-spells.js";

function srd(id: string): SrdSpell {
  const spell = SRD_SPELLS.find((s) => s.id === id);
  assert.ok(spell, id);
  return spell;
}

describe("SRD 5.1 spell rules text", () => {
  it("has a description and components for every spell already in the app", () => {
    assert.equal(Object.keys(SRD_SPELL_RULES).length, SRD_SPELLS.length);
    for (const spell of SRD_SPELLS) {
      const rules = SRD_SPELL_RULES[spell.id];
      assert.ok(rules, spell.id);
      assert.ok(rules.description.length > 40, spell.id);
      assert.equal(rules.description.includes("'range'"), false, spell.id);
      const full = withSpellRules(spell);
      assert.equal(full.description, rules.description);
      assert.ok(full.components);
      assert.equal(spell.description, undefined);
      // Casting math stays on the mechanical row. Rules text must not rewrite it.
      assert.equal(full.damageDice, spell.damageDice);
      assert.equal(full.requiresAttackRoll, spell.requiresAttackRoll);
      assert.equal(full.saveAbility, spell.saveAbility);
      assert.deepEqual(full.classes, spell.classes);
    }
  });

  it("carries Fireball's SRD text, components, save, area, and upcast note", () => {
    const full = withSpellRules(srd("fireball"));
    assert.match(full.description ?? "", /Dexterity saving throw/);
    assert.match(full.description ?? "", /8d6 fire damage on a failed save, or half as much damage/);
    assert.match(full.description ?? "", /The fire spreads around corners/);
    assert.equal(full.components?.verbal, true);
    assert.equal(full.components?.somatic, true);
    assert.equal(full.components?.material, true);
    assert.match(full.components?.materialCost ?? "", /bat guano and sulfur/);
    assert.equal(full.components?.materialConsumed, false);
    assert.equal(full.saveEffect, "half");
    assert.equal(full.areaOfEffect, "20-foot-radius sphere");
    assert.match(full.higherLevel ?? "", /increases by 1d6 for each slot level above 3rd/);
    assert.equal(spellComponentMark(full), "V, S, M");
  });

  it("marks a successful save that avoids the effect, and a consumed material component", () => {
    const hold = withSpellRules(srd("hold-person"));
    assert.match(hold.description ?? "", /Wisdom saving throw or be paralyzed/);
    assert.equal(hold.saveEffect, "negates");
    assert.equal(hold.concentration, true);
    const revivify = withSpellRules(srd("revivify"));
    assert.equal(revivify.components?.materialConsumed, true);
    assert.match(revivify.components?.materialCost ?? "", /300gp/);
    assert.equal(spellComponentMark(revivify), "V, S, M (consumed)");
  });

  it("does not label a square as a cube when the rules text says square", () => {
    const grease = withSpellRules(srd("grease"));
    assert.match(grease.description ?? "", /10-foot square/);
    assert.equal(grease.areaOfEffect, undefined);
  });

  it("leaves an ordinary word like intelligence alone when it is not an ability check", () => {
    const contact = withSpellRules(srd("contact-other-plane"));
    assert.match(contact.description ?? "", /extraplanar intelligence/);
  });

  it("keeps a custom spell's own text and does not borrow an SRD entry", () => {
    const custom: SrdSpell = {
      id: "custom-9",
      name: "Homebrew Spark",
      level: 1,
      school: "Evocation",
      castingTime: "1 action",
      range: "30 feet",
      duration: "Instantaneous",
      classes: ["wizard"],
      description: "Only the homebrew text.",
      components: { verbal: true, somatic: false, material: false, materialConsumed: false, materialCost: "" },
    };
    const full = withSpellRules(custom);
    assert.equal(full, custom);
    assert.equal(full.description, "Only the homebrew text.");
    assert.equal(full.higherLevel, undefined);
  });

  it("fills missing SRD fields without replacing a house-ruled description", () => {
    const patched: SrdSpell = { ...srd("shield"), description: "House rule: +4 AC instead." };
    const full = withSpellRules(patched);
    assert.equal(full.description, "House rule: +4 AC instead.");
    assert.equal(full.components?.verbal, true);
    assert.equal(full.components?.somatic, true);
    assert.equal(full.components?.material, false);
    assert.match(SRD_SPELL_RULES.shield.description, /invisible barrier of magical force/);
  });

  it("does not invent damage dice for a buff spell while still attaching its rules text", () => {
    const branding = withSpellRules(srd("branding-smite"));
    assert.equal(branding.damageDice, undefined);
    assert.match(branding.description ?? "", /next time you hit a creature with a weapon attack/);
  });
});
