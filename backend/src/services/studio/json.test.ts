import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractJson } from "./json.js";

describe("extractJson", () => {
  it("reads a fenced object and ignores a think block", () => {
    const value = extractJson('<think>planning</think>\n```json\n{"name":"Bram"}\n```');
    assert.deepEqual(value, { name: "Bram" });
  });

  it("reads an array when that is all the model returned", () => {
    const value = extractJson('Here you go:\n[{"name":"Nell"}]');
    assert.equal(Array.isArray(value), true);
  });

  it("refuses prose with no JSON", () => {
    assert.throws(() => extractJson("I cannot do that."), /no JSON/);
  });
});
