import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadDnd5eViewMode, parseDnd5eViewMode, saveDnd5eViewMode, DND5E_VIEW_MODE_KEY } from "./dnd5eViewMode.ts";

describe("dnd5e view mode", () => {
  it("keeps Edit as the default for a missing or unknown value", () => {
    assert.equal(parseDnd5eViewMode(null), "edit");
    assert.equal(parseDnd5eViewMode(undefined), "edit");
    assert.equal(parseDnd5eViewMode(""), "edit");
    assert.equal(parseDnd5eViewMode("roll20"), "edit");
    assert.equal(parseDnd5eViewMode("Simplified"), "edit");
  });

  it("accepts the paper sheet and the simplified layout", () => {
    assert.equal(parseDnd5eViewMode("sheet"), "sheet");
    assert.equal(parseDnd5eViewMode("simplified"), "simplified");
  });

  it("round-trips through storage and ignores a storage that throws", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (key: string) => mem.get(key) ?? null,
      setItem: (key: string, value: string) => {
        mem.set(key, value);
      },
    };
    assert.equal(loadDnd5eViewMode(storage), "edit");
    saveDnd5eViewMode(storage, "simplified");
    assert.equal(mem.get(DND5E_VIEW_MODE_KEY), "simplified");
    assert.equal(loadDnd5eViewMode(storage), "simplified");

    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    assert.equal(loadDnd5eViewMode(broken), "edit");
    saveDnd5eViewMode(broken, "sheet");
  });
});
