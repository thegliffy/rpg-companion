import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { characterToDraft, type CharacterDraft } from "shared";
import type { Character } from "shared";
import { bootCharacterDraft, clearCharacterDraft, loadCharacterDraft, normalizeDndDraft, saveCharacterDraft, type DraftStore } from "./characterDraft.ts";

function memoryStore(): DraftStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function character(overrides: Partial<Character> = {}): Character {
  return {
    id: 7,
    campaignId: null,
    campaignName: null,
    ownerUserId: 1,
    ownerUsername: "ada",
    name: "Hero",
    system: "dnd5e",
    hpCurrent: 10,
    hpMax: 20,
    notes: null,
    backstory: null,
    sheetData: { abilities: {} },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    ...overrides,
  };
}

function draft(overrides: Partial<CharacterDraft> = {}): CharacterDraft {
  return normalizeDndDraft({
    ...characterToDraft(character()),
    ...overrides,
  });
}

describe("character draft stash", () => {
  it("round-trips a draft and drops a corrupt payload", () => {
    const store = memoryStore();
    const edits = {
      baseUpdatedAt: "t0",
      base: draft(),
      draft: draft({ hpCurrent: 4, name: "Hero" }),
    };
    saveCharacterDraft(7, edits, store);
    const loaded = loadCharacterDraft(7, store);
    assert.equal(loaded?.baseUpdatedAt, "t0");
    assert.equal(loaded?.draft.hpCurrent, 4);
    assert.equal(loaded?.draft.name, "Hero");

    store.setItem("rpg-companion:character-draft:7", "{not json");
    assert.equal(loadCharacterDraft(7, store), null);
    assert.equal(store.getItem("rpg-companion:character-draft:7"), null);
  });

  it("restores unsaved edits when the server revision is unchanged", () => {
    const store = memoryStore();
    const row = character();
    const local = draft({ hpCurrent: 2 });
    saveCharacterDraft(row.id, { baseUpdatedAt: row.updatedAt, base: draft(), draft: local }, store);

    const boot = bootCharacterDraft(row, normalizeDndDraft, { storage: store });
    assert.equal(boot.pending, null);
    assert.equal(boot.draft.hpCurrent, 2);
  });

  it("keeps the local draft and the older base when the server has moved on", () => {
    const store = memoryStore();
    const row = character({ updatedAt: "2026-02-01T00:00:00.000Z", hpCurrent: 9, name: "Server Hero" });
    const base = draft({ hpCurrent: 10, name: "Hero" });
    const local = draft({ hpCurrent: 3, name: "Hero" });
    saveCharacterDraft(row.id, { baseUpdatedAt: "2026-01-02T00:00:00.000Z", base, draft: local }, store);

    const boot = bootCharacterDraft(row, normalizeDndDraft, { storage: store });
    assert.ok(boot.pending);
    assert.equal(boot.draft.hpCurrent, 3);
    assert.equal(boot.draft.name, "Hero");
    assert.equal(boot.pending?.base.hpCurrent, 10);
    assert.equal(boot.pending?.serverDraft.hpCurrent, 9);
    assert.equal(boot.pending?.serverDraft.name, "Server Hero");
    assert.equal(loadCharacterDraft(row.id, store)?.draft.hpCurrent, 3);
  });

  it("clears a stash that already matches the loaded character", () => {
    const store = memoryStore();
    const row = character();
    const same = normalizeDndDraft(characterToDraft(row));
    saveCharacterDraft(row.id, { baseUpdatedAt: "older", base: same, draft: same }, store);
    const boot = bootCharacterDraft(row, normalizeDndDraft, { storage: store });
    assert.equal(boot.pending, null);
    assert.equal(loadCharacterDraft(row.id, store), null);
    clearCharacterDraft(row.id, store);
  });
});
