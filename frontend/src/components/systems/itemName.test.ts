import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { itemPatchForName } from "./itemName.ts";

describe("itemPatchForName", () => {
  it("fills an SRD weapon's weight and damage note", () => {
    const patch = itemPatchForName("Longsword", []);
    assert.equal(patch.name, "Longsword");
    assert.equal(patch.weight, 3);
    assert.match(String(patch.notes), /1d8/);
    assert.equal(patch.armor, undefined);
  });

  it("fills an SRD armor row and clears armor when the name is free text", () => {
    const armor = itemPatchForName("Chain Mail", []);
    assert.equal(armor.weight, 55);
    assert.ok(armor.armor);

    const typed = itemPatchForName("A mug of ale", []);
    assert.equal(typed.name, "A mug of ale");
    assert.equal(typed.armor, undefined);
    assert.equal(typed.weight, undefined);
  });
});
