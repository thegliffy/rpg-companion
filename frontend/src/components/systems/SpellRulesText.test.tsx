import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { CustomContent } from "shared";
import { SRD_SPELLS, emptyDnd5eSheet } from "shared";
import { SpellRulesText } from "./SpellRulesText.tsx";
import { SpellPickerModal } from "./SpellPickerModal.tsx";
import { PrepareSpellsModal } from "./PrepareSpellsModal.tsx";

function srd(id: string) {
  const spell = SRD_SPELLS.find((s) => s.id === id);
  assert.ok(spell, id);
  return spell;
}

const homebrew: CustomContent = {
  id: 9,
  type: "spell",
  system: "dnd5e",
  createdByUserId: 1,
  createdByUsername: "tester",
  name: "Homebrew Spark",
  status: "approved",
  approvedByUserId: null,
  approvedAt: null,
  createdAt: "2026-01-01",
  data: {
    description: "A homemade spark that only the author understands.",
    level: 1,
    school: "Evocation",
    castingTime: "1 action",
    range: "30 feet",
    duration: "Instantaneous",
    classes: ["wizard"],
    components: { verbal: true, somatic: false, material: true, materialConsumed: false, materialCost: "a pinch of salt" },
  },
};

describe("spell rules rendering", () => {
  it("renders an expandable Fireball entry with SRD text, components, and the upcast paragraph", () => {
    const html = renderToStaticMarkup(<SpellRulesText spell={srd("fireball")} mode="sheet" />);
    assert.match(html, /<details class="spell-rules spell-rules--sheet"/);
    assert.match(html, /A bright streak flashes from your pointing finger/);
    assert.match(html, /8d6 fire damage on a failed save, or half as much damage/);
    assert.match(html, /The fire spreads around corners/);
    assert.match(html, /bat guano and sulfur/);
    assert.match(html, /20-foot-radius sphere/);
    assert.match(html, /half on success/);
    assert.match(html, /At higher levels\./);
    assert.match(html, /increases by 1d6 for each slot level above 3rd/);
    // Collapsed summary keeps the opening sentence visible before the reader expands it.
    assert.match(html, /class="spell-rules__preview"/);
  });

  it("renders Animate Objects' statistics table and Druidcraft's effect list", () => {
    const table = renderToStaticMarkup(<SpellRulesText spell={srd("animate-objects")} mode="sheet" />);
    assert.match(table, /<table>/);
    assert.match(table, /Animated Object Statistics/);
    assert.match(table, /<th>Size<\/th>/);
    assert.match(table, /<td>Tiny<\/td>/);
    const list = renderToStaticMarkup(<SpellRulesText spell={srd("druidcraft")} mode="picker" />);
    assert.match(list, /<li>You instantly make a flower bloom/);
    assert.match(list, /1 action · 30 feet/);
    assert.equal(list.includes("'range'"), false);
  });

  it("renders a custom spell's own description in the Add Spell picker beside SRD text", () => {
    const html = renderToStaticMarkup(
      <SpellPickerModal
        characterClass="Wizard"
        characterLevel={5}
        currentSpells={[]}
        customSpells={[homebrew]}
        onToggle={() => {}}
        onClose={() => {}}
      />,
    );
    assert.match(html, />Add spells</);
    assert.match(html, /A homemade spark that only the author understands\./);
    assert.match(html, /a pinch of salt/);
    assert.match(html, /spell-pick__homebrew/);
    assert.match(html, /8d6 fire damage/);
    const fireball = html.slice(html.indexOf("Fireball</span>"));
    const labelEnd = fireball.indexOf("</label>");
    const detailsAt = fireball.indexOf("<details");
    assert.ok(labelEnd > 0 && detailsAt > labelEnd, "description toggle sits outside the checkbox label");
  });

  it("shows Cure Wounds in the prepare list and a spellbook entry's rules text", () => {
    const cleric = renderToStaticMarkup(
      <PrepareSpellsModal
        sheet={{ ...emptyDnd5eSheet(), class: "Cleric", level: 1 }}
        onConfirm={() => {}}
        onClose={() => {}}
      />,
    );
    assert.match(cleric, />Prepare spells</);
    assert.match(cleric, /A creature you touch regains a number of hit points equal to 1d8/);

    const wizard = renderToStaticMarkup(
      <PrepareSpellsModal
        sheet={{
          ...emptyDnd5eSheet(),
          class: "Wizard",
          level: 5,
          spells: [
            { id: "spell-fb", srdId: "fireball", name: "Fireball", level: 3, prepared: false, atWill: false },
            { id: "spell-hb", srdId: "custom-9", name: "Homebrew Spark", level: 1, prepared: false, atWill: false },
          ],
        }}
        customSpells={[homebrew]}
        onConfirm={() => {}}
        onClose={() => {}}
      />,
    );
    assert.match(wizard, /8d6 fire damage/);
    assert.match(wizard, /A homemade spark that only the author understands\./);
    assert.equal(wizard.includes("A creature you touch regains"), false);
  });
});
