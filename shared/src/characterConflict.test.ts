import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analyzeCharacterConflict,
  characterToDraft,
  conflictChoicesReady,
  draftsEqual,
  type CharacterDraft,
} from "./characterConflict.js";

function draft(overrides: Partial<CharacterDraft> = {}): CharacterDraft {
  return {
    name: "Hero",
    hpCurrent: 10,
    hpMax: 20,
    notes: null,
    backstory: null,
    sheetData: {
      ac: 15,
      abilities: { str: 10, dex: 10, con: 10 },
      attacks: [
        { id: "sword", name: "Sword", bonus: "+5" },
        { id: "bow", name: "Bow", bonus: "+4" },
      ],
    },
    ...overrides,
  };
}

describe("analyzeCharacterConflict", () => {
  it("combines edits to different fields and reports nothing to pick", () => {
    const base = draft();
    const local = draft({ hpCurrent: 4 });
    const server = draft({
      sheetData: {
        ac: 18,
        abilities: { str: 10, dex: 14, con: 10 },
        attacks: [
          { id: "sword", name: "Sword", bonus: "+5" },
          { id: "bow", name: "Bow", bonus: "+4" },
        ],
      },
    });

    const analysis = analyzeCharacterConflict(base, local, server);
    assert.equal(analysis.conflicts.length, 0);
    assert.deepEqual(
      analysis.adopted.map((change) => `${change.label}:${change.from}`).sort(),
      ["Ability scores · Dexterity:server", "Armor Class:server", "Current HP:local"],
    );

    const merged = analysis.resolve({});
    assert.equal(merged.hpCurrent, 4);
    const sheet = merged.sheetData as { ac: number; abilities: { str: number; dex: number } };
    assert.equal(sheet.ac, 18);
    assert.equal(sheet.abilities.dex, 14);
    assert.equal(sheet.abilities.str, 10);
  });

  it("asks for a per-field pick when both sides changed the same field, and keeps the other edits", () => {
    const base = draft();
    const local = draft({ name: "Hero Mine", hpCurrent: 8, backstory: "Left the village" });
    const server = draft({ name: "Hero Theirs", notes: "DM note" });

    const analysis = analyzeCharacterConflict(base, local, server);
    assert.equal(analysis.conflicts.length, 1);
    assert.equal(analysis.conflicts[0].label, "Name");
    assert.equal(analysis.conflicts[0].localText, "Hero Mine");
    assert.equal(analysis.conflicts[0].serverText, "Hero Theirs");
    assert.equal(conflictChoicesReady(analysis.conflicts, {}), false);
    assert.equal(conflictChoicesReady(analysis.conflicts, { [analysis.conflicts[0].id]: "local" }), true);
    assert.throws(() => analysis.resolve({}), /Name/);

    const keptLocal = analysis.resolve({ [analysis.conflicts[0].id]: "local" });
    assert.equal(keptLocal.name, "Hero Mine");
    assert.equal(keptLocal.hpCurrent, 8);
    assert.equal(keptLocal.backstory, "Left the village");
    assert.equal(keptLocal.notes, "DM note");

    const keptServer = analysis.resolve({ [analysis.conflicts[0].id]: "server" });
    assert.equal(keptServer.name, "Hero Theirs");
    assert.equal(keptServer.hpCurrent, 8);
    assert.equal(keptServer.notes, "DM note");
  });

  it("merges list entries by id and conflicts when the same entry field changed on both sides", () => {
    const base = draft();
    const local = draft({
      sheetData: {
        ac: 15,
        abilities: { str: 10, dex: 10, con: 10 },
        attacks: [
          { id: "sword", name: "Longsword", bonus: "+5" },
          { id: "bow", name: "Bow", bonus: "+4" },
          { id: "dagger", name: "Dagger", bonus: "+5" },
        ],
      },
    });
    const server = draft({
      sheetData: {
        ac: 15,
        abilities: { str: 10, dex: 10, con: 10 },
        attacks: [
          { id: "sword", name: "Shortsword", bonus: "+7" },
          { id: "bow", name: "Bow", bonus: "+4" },
        ],
      },
    });

    const analysis = analyzeCharacterConflict(base, local, server);
    const labels = analysis.conflicts.map((conflict) => conflict.label);
    assert.deepEqual(labels, ["Longsword · Name"]);
    assert.ok(analysis.adopted.some((change) => change.label === "Dagger" && change.from === "local"));
    assert.ok(analysis.adopted.some((change) => change.label === "Longsword · Attack bonus" && change.from === "server"));

    const merged = analysis.resolve({ [analysis.conflicts[0].id]: "local" });
    const attacks = (merged.sheetData as { attacks: { id: string; name: string; bonus: string }[] }).attacks;
    assert.deepEqual(
      attacks.map((attack) => `${attack.id}:${attack.name}:${attack.bonus}`),
      ["sword:Longsword:+7", "bow:Bow:+4", "dagger:Dagger:+5"],
    );
  });

  it("treats a delete against an edit of the same entry as a conflict", () => {
    const base = draft();
    const localAttacks = (base.sheetData as { attacks: { id: string }[] }).attacks.filter((attack) => attack.id !== "bow");
    const local = draft({
      sheetData: { ...(base.sheetData as object), attacks: localAttacks },
    });
    const serverAttacks = (base.sheetData as { attacks: { id: string; name: string; bonus: string }[] }).attacks.map((attack) =>
      attack.id === "bow" ? { ...attack, bonus: "+9" } : attack,
    );
    const server = draft({ sheetData: { ...(base.sheetData as object), attacks: serverAttacks } });

    const analysis = analyzeCharacterConflict(base, local, server);
    assert.equal(analysis.conflicts.length, 1);
    assert.equal(analysis.conflicts[0].localText, "Removed");
    assert.match(analysis.conflicts[0].serverText, /\+9/);

    const removed = analysis.resolve({ [analysis.conflicts[0].id]: "local" });
    const removedAttacks = (removed.sheetData as { attacks: { id: string }[] }).attacks;
    assert.deepEqual(removedAttacks.map((attack) => attack.id), ["sword"]);

    const kept = analysis.resolve({ [analysis.conflicts[0].id]: "server" });
    const keptAttacks = (kept.sheetData as { attacks: { id: string; bonus: string }[] }).attacks;
    assert.equal(keptAttacks.find((attack) => attack.id === "bow")?.bonus, "+9");
  });

  it("lets the user pick a list order when both sides reordered it", () => {
    const attacks = (order: string[], bonus: Record<string, string> = {}) =>
      order.map((id) => ({
        id,
        name: id === "sword" ? "Sword" : id === "bow" ? "Bow" : "Dagger",
        bonus: bonus[id] ?? (id === "sword" ? "+5" : id === "bow" ? "+4" : "+3"),
      }));
    const base = draft({
      sheetData: { ac: 15, abilities: { str: 10, dex: 10, con: 10 }, attacks: attacks(["sword", "bow", "dagger"]) },
    });
    const local = draft({
      sheetData: { ac: 15, abilities: { str: 10, dex: 10, con: 10 }, attacks: attacks(["dagger", "bow", "sword"]) },
    });
    const server = draft({
      sheetData: {
        ac: 15,
        abilities: { str: 10, dex: 10, con: 10 },
        attacks: attacks(["bow", "dagger", "sword"], { sword: "+6" }),
      },
    });

    const analysis = analyzeCharacterConflict(base, local, server);
    const order = analysis.conflicts.find((conflict) => conflict.label === "Attacks order");
    assert.ok(order, `expected an order conflict, got ${analysis.conflicts.map((c) => c.label).join(", ")}`);
    const chosen = analysis.resolve({
      [order.id]: "server",
      ...Object.fromEntries(analysis.conflicts.filter((c) => c.id !== order.id).map((c) => [c.id, "local" as const])),
    });
    const merged = (chosen.sheetData as { attacks: { id: string; bonus: string }[] }).attacks;
    assert.deepEqual(merged.map((attack) => attack.id), ["bow", "dagger", "sword"]);
    assert.equal(merged.find((attack) => attack.id === "sword")?.bonus, "+6");
  });

  it("merges generic custom fields by id", () => {
    const base = draft({
      sheetData: [
        { id: "f1", label: "Eyes", type: "text", value: "Green" },
        { id: "f2", label: "Age", type: "number", value: "30" },
      ],
    });
    const local = draft({
      sheetData: [
        { id: "f1", label: "Eyes", type: "text", value: "Gold" },
        { id: "f2", label: "Age", type: "number", value: "30" },
      ],
    });
    const server = draft({
      sheetData: [
        { id: "f1", label: "Eyes", type: "text", value: "Green" },
        { id: "f2", label: "Age", type: "number", value: "41" },
        { id: "f3", label: "Scar", type: "text", value: "Brow" },
      ],
    });
    const analysis = analyzeCharacterConflict(base, local, server);
    assert.equal(analysis.conflicts.length, 0);
    const merged = analysis.resolve({});
    assert.deepEqual(merged.sheetData, [
      { id: "f1", label: "Eyes", type: "text", value: "Gold" },
      { id: "f2", label: "Age", type: "number", value: "41" },
      { id: "f3", label: "Scar", type: "text", value: "Brow" },
    ]);
  });

  it("treats identical drafts as already settled", () => {
    const base = draft({ hpCurrent: 3 });
    const analysis = analyzeCharacterConflict(base, draft({ hpCurrent: 3 }), draft({ hpCurrent: 3 }));
    assert.equal(analysis.conflicts.length, 0);
    assert.equal(analysis.adopted.length, 0);
    assert.equal(analysis.resolve({}).hpCurrent, 3);
  });
});

describe("draftsEqual", () => {
  it("ignores object key order and treats a character row as a draft", () => {
    const fromRow = characterToDraft({
      name: "Hero",
      hpCurrent: 1,
      hpMax: null,
      notes: "  ",
      backstory: "",
      sheetData: { b: 1, a: { z: 1, y: 2 } },
    });
    assert.equal(fromRow.notes, null);
    assert.equal(fromRow.backstory, null);
    assert.equal(
      draftsEqual(fromRow, {
        ...fromRow,
        sheetData: { a: { y: 2, z: 1 }, b: 1 },
      }),
      true,
    );
  });
});
