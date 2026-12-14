import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getPackStatBlock, listPackCandidates } from "./monster-packs.service.js";

describe("import-pack monster catalog", () => {
  it("loads priced monsters and drops a high-CR creature with 1 HP", () => {
    const monsters = listPackCandidates();
    assert.ok(monsters.length > 100, `expected a real pack catalog, got ${monsters.length}`);
    assert.equal(monsters.some((monster) => monster.name === "Abhorrent Overlord"), false);
    assert.ok(monsters.every((monster) => monster.source === "pack"));
    assert.ok(monsters.every((monster) => !(monster.hp <= 1 && monster.cr >= 1)));
    assert.ok(monsters.every((monster) => Number.isFinite(monster.cr) && monster.xp > 0));

    const sample = monsters[0];
    const block = getPackStatBlock(sample.id);
    assert.ok(block);
    assert.equal(block.name, sample.name);
    assert.equal(block.cr, sample.cr);
    assert.equal(getPackStatBlock("pack:missing:nope"), null);
  });
});
