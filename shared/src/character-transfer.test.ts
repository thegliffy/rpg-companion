import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CHARACTER_EXPORT_FORMAT,
  CHARACTER_EXPORT_VERSION,
  applyExportMigrations,
  buildCharacterExport,
  characterExportFilename,
  duplicateCharacterName,
  importCharacterExport,
  sheetForTransfer,
  type CharacterExportSource,
  type CharacterImportResult,
} from "./character-transfer.js";
import { emptyDnd5eSheet, type Dnd5eSheetData } from "./systems/dnd5e.js";
import { emptyPf2eSheet, type Pf2eSheetData } from "./systems/pf2e.js";
import type { SheetField } from "./types.js";

function expectImported(result: CharacterImportResult) {
  if (!result.ok) {
    throw new Error(`${result.error} ${(result.issues ?? []).join(" | ")}`);
  }
  return result;
}

function expectRejected(result: CharacterImportResult): string {
  if (result.ok) throw new Error("expected the file to be rejected");
  return `${result.error} ${(result.issues ?? []).join(" ")}`;
}

function sourceWithSecrets(sheetData: unknown, system: CharacterExportSource["system"]): CharacterExportSource & {
  shareToken: string;
  ownerUserId: number;
  ownerUsername: string;
  campaignId: number;
  campaignName: string;
  id: number;
  portraitFilename: string;
} {
  return {
    name: "Mira",
    system,
    hpCurrent: 12,
    hpMax: 18,
    notes: "visible notes",
    backstory: "born in a tower",
    sheetData,
    shareToken: "share-token-do-not-leak",
    ownerUserId: 41,
    ownerUsername: "other-player-name",
    campaignId: 9,
    campaignName: "secret-campaign-name",
    id: 99,
    portraitFilename: "99.png",
  };
}

describe("buildCharacterExport", () => {
  it("writes a versioned file and leaves out identity, campaign, share links, and portraits", () => {
    const doc = buildCharacterExport(
      sourceWithSecrets({ ...emptyDnd5eSheet(), class: "Rogue", privateNotes: "private-diary-do-not-leak" }, "dnd5e"),
      { includePrivateNotes: false, exportedAt: "2026-12-14T00:00:00.000Z" },
    );
    const serialized = JSON.stringify(doc);

    assert.equal(doc.format, CHARACTER_EXPORT_FORMAT);
    assert.equal(doc.version, CHARACTER_EXPORT_VERSION);
    assert.equal(doc.exportedAt, "2026-12-14T00:00:00.000Z");
    assert.equal(doc.character.name, "Mira");
    assert.equal(doc.character.system, "dnd5e");
    assert.equal(doc.character.notes, "visible notes");
    assert.equal(doc.character.backstory, "born in a tower");
    assert.equal((doc.character.sheetData as Dnd5eSheetData).privateNotes, "");
    assert.equal((doc.character.sheetData as Dnd5eSheetData).class, "Rogue");

    for (const secret of [
      "share-token-do-not-leak",
      "other-player-name",
      "secret-campaign-name",
      "private-diary-do-not-leak",
      "99.png",
      "shareToken",
      "ownerUserId",
      "ownerUsername",
      "campaignId",
      "campaignName",
      "portraitFilename",
    ]) {
      assert.equal(serialized.includes(secret), false, secret);
    }
  });

  it("keeps the owner's private notes when the export is for them", () => {
    const doc = buildCharacterExport(
      sourceWithSecrets({ ...emptyDnd5eSheet(), privateNotes: "private-diary-do-not-leak" }, "dnd5e"),
      { includePrivateNotes: true, exportedAt: "2026-12-14T00:00:00.000Z" },
    );
    assert.equal((doc.character.sheetData as Dnd5eSheetData).privateNotes, "private-diary-do-not-leak");
  });

  it("does not invent private notes on a generic sheet", () => {
    const fields: SheetField[] = [{ id: "home", label: "Homeland", type: "text", value: "Waterdeep" }];
    const doc = buildCharacterExport(sourceWithSecrets(fields, "generic"), {
      includePrivateNotes: false,
      exportedAt: "2026-12-14T00:00:00.000Z",
    });
    assert.deepEqual(doc.character.sheetData, fields);
  });
});

describe("characterExportFilename", () => {
  it("slugs a display name into a safe download name", () => {
    assert.equal(characterExportFilename("Mira the Bold"), "Mira-the-Bold.json");
  });

  it("strips path pieces, quotes, and control characters", () => {
    assert.equal(characterExportFilename('../etc/passwd'), "etc-passwd.json");
    assert.equal(characterExportFilename('Mira "the" Bold\r\n'), "Mira-the-Bold.json");
    assert.equal(characterExportFilename(".."), "character.json");
    assert.equal(characterExportFilename("   "), "character.json");
  });

  it("caps the length and does not double the extension", () => {
    assert.equal(characterExportFilename(`${"a".repeat(80)}.json`).length <= 65, true);
    assert.match(characterExportFilename("already.json"), /^already\.json$/);
  });
});

describe("duplicateCharacterName", () => {
  it("appends (copy)", () => {
    assert.equal(duplicateCharacterName("Mira"), "Mira (copy)");
    assert.equal(duplicateCharacterName("  Mira   the  Bold  "), "Mira the Bold (copy)");
  });

  it("keeps a 100-character name inside the column limit", () => {
    const copy = duplicateCharacterName("A".repeat(100));
    assert.equal(copy.length, 100);
    assert.match(copy, / \(copy\)$/);
    assert.notEqual(copy, "A".repeat(100));
  });

  it("still produces a name when the original is blank", () => {
    assert.equal(duplicateCharacterName("   "), "Character (copy)");
  });
});

describe("importCharacterExport", () => {
  it("round-trips 5e, PF2e, and generic sheets", () => {
    const dnd = buildCharacterExport(
      {
        name: "Mira",
        system: "dnd5e",
        hpCurrent: 20,
        hpMax: 30,
        notes: "n",
        backstory: "b",
        sheetData: { ...emptyDnd5eSheet(), class: "Wizard", level: 5, privateNotes: "diary" },
      },
      { includePrivateNotes: true, exportedAt: "2026-12-14T00:00:00.000Z" },
    );
    const importedDnd = expectImported(importCharacterExport(dnd));
    assert.equal(importedDnd.migratedFrom, null);
    assert.equal(importedDnd.character.name, "Mira");
    assert.equal(importedDnd.character.hpCurrent, 20);
    assert.equal((importedDnd.character.sheetData as Dnd5eSheetData).class, "Wizard");
    assert.equal((importedDnd.character.sheetData as Dnd5eSheetData).level, 5);
    assert.equal((importedDnd.character.sheetData as Dnd5eSheetData).privateNotes, "diary");

    const pf2e = buildCharacterExport(
      {
        name: "Valeros",
        system: "pf2e",
        hpCurrent: 16,
        hpMax: 16,
        notes: null,
        backstory: null,
        sheetData: { ...emptyPf2eSheet(), class: "Fighter", ancestry: "Human" },
      },
      { includePrivateNotes: true, exportedAt: "2026-12-14T00:00:00.000Z" },
    );
    const importedPf2e = expectImported(importCharacterExport(pf2e));
    assert.equal((importedPf2e.character.sheetData as Pf2eSheetData).class, "Fighter");
    assert.equal((importedPf2e.character.sheetData as Pf2eSheetData).ancestry, "Human");

    const generic = buildCharacterExport(
      {
        name: "Note",
        system: "generic",
        hpCurrent: null,
        hpMax: null,
        notes: null,
        backstory: null,
        sheetData: [{ id: "home", label: "Homeland", type: "text", value: "Waterdeep" }],
      },
      { exportedAt: "2026-12-14T00:00:00.000Z" },
    );
    const importedGeneric = expectImported(importCharacterExport(generic));
    assert.deepEqual(importedGeneric.character.sheetData, [
      { id: "home", label: "Homeland", type: "text", value: "Waterdeep" },
    ]);
  });

  it("fills defaults on an older 5e sheet that predates later fields", () => {
    const result = expectImported(
      importCharacterExport({
        format: CHARACTER_EXPORT_FORMAT,
        version: CHARACTER_EXPORT_VERSION,
        character: {
          name: "Old Wizard",
          system: "dnd5e",
          sheetData: { abilities: { int: 16 }, class: "Wizard" },
        },
      }),
    );
    const sheet = result.character.sheetData as Dnd5eSheetData;
    assert.equal(sheet.class, "Wizard");
    assert.equal(sheet.abilities.int, 16);
    assert.equal(sheet.privateNotes, "");
    assert.equal(sheet.level, 1);
    assert.equal(sheet.inspiration, false);
  });

  it("round-trips inspiration and leaves concurrency tokens off the file", () => {
    const source = {
      name: "Mira",
      system: "dnd5e" as const,
      hpCurrent: 10,
      hpMax: 10,
      notes: null,
      backstory: null,
      sheetData: { ...emptyDnd5eSheet(), inspiration: true, privateNotes: "diary" },
      updatedAt: "2026-01-02T00:00:00.000Z",
      expectedUpdatedAt: "2026-01-02T00:00:00.000Z",
      createdAt: "2025-01-01T00:00:00.000Z",
    };
    const doc = buildCharacterExport(source, { includePrivateNotes: true, exportedAt: "2026-12-14T00:00:00.000Z" });
    const serialized = JSON.stringify(doc);
    assert.equal((doc.character.sheetData as Dnd5eSheetData).inspiration, true);
    assert.equal(serialized.includes("expectedUpdatedAt"), false);
    assert.equal(serialized.includes("2026-01-02T00:00:00.000Z"), false);
    assert.equal(serialized.includes("2025-01-01T00:00:00.000Z"), false);

    const imported = expectImported(importCharacterExport(doc));
    assert.equal((imported.character.sheetData as Dnd5eSheetData).inspiration, true);
    assert.equal("updatedAt" in imported.character, false);
    assert.equal("expectedUpdatedAt" in imported.character, false);

    const copied = sheetForTransfer(source.sheetData, false) as Dnd5eSheetData;
    assert.equal(copied.inspiration, true);
    assert.equal(copied.privateNotes, "");
  });

  it("rejects a concurrency token placed on the character instead of storing it", () => {
    const text = expectRejected(
      importCharacterExport({
        format: CHARACTER_EXPORT_FORMAT,
        version: CHARACTER_EXPORT_VERSION,
        character: {
          name: "Mira",
          system: "generic",
          sheetData: [],
          updatedAt: "2026-01-02T00:00:00.000Z",
          expectedUpdatedAt: "2026-01-02T00:00:00.000Z",
        },
      }),
    );
    assert.match(text, /updatedAt/);
    assert.match(text, /expectedUpdatedAt/);
  });

  it("rejects a file that is not an export", () => {
    assert.match(expectRejected(importCharacterExport(null)), /JSON object/);
    assert.match(expectRejected(importCharacterExport([])), /JSON object/);
    assert.match(expectRejected(importCharacterExport({ name: "Mira" })), /not an RPG Companion character export/);
  });

  it("names a missing, fractional, or unsupported schema version", () => {
    const base = {
      format: CHARACTER_EXPORT_FORMAT,
      character: { name: "Mira", system: "generic", sheetData: [] },
    };
    assert.match(expectRejected(importCharacterExport(base)), /missing a schema version/);
    assert.match(expectRejected(importCharacterExport({ ...base, version: "1" })), /missing a schema version/);
    assert.match(expectRejected(importCharacterExport({ ...base, version: 1.5 })), /missing a schema version/);
    assert.match(expectRejected(importCharacterExport({ ...base, version: 0 })), /does not support/);
  });

  it("rejects a newer schema before reading the sheet, even when the sheet is nonsense", () => {
    const result = importCharacterExport({
      format: CHARACTER_EXPORT_FORMAT,
      version: CHARACTER_EXPORT_VERSION + 1,
      futureField: true,
      character: { name: "Mira", system: "dnd5e", sheetData: { level: "nope" } },
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.error, /schema version 2/);
      assert.match(result.error, /version 1/);
      assert.equal(result.issues, undefined);
      assert.doesNotMatch(result.error, /level/);
    }
  });

  it("rejects identity fields and share tokens instead of storing them", () => {
    const result = importCharacterExport({
      format: CHARACTER_EXPORT_FORMAT,
      version: CHARACTER_EXPORT_VERSION,
      shareToken: "share-token-do-not-leak",
      character: {
        name: "Mira",
        system: "generic",
        ownerUserId: 4,
        sheetData: [],
      },
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      const text = `${result.error} ${(result.issues ?? []).join(" ")}`;
      assert.match(text, /shareToken/);
      assert.match(text, /ownerUserId/);
    }
  });

  it("explains a bad number and an invalid sheet", () => {
    const fractionalHp = expectRejected(
      importCharacterExport({
        format: CHARACTER_EXPORT_FORMAT,
        version: CHARACTER_EXPORT_VERSION,
        character: { name: "Mira", system: "generic", hpCurrent: 1.5, sheetData: [] },
      }),
    );
    assert.match(fractionalHp, /hpCurrent/);

    const badSheet = importCharacterExport({
      format: CHARACTER_EXPORT_FORMAT,
      version: CHARACTER_EXPORT_VERSION,
      character: { name: "Mira", system: "dnd5e", sheetData: { level: "nope" } },
    });
    assert.equal(badSheet.ok, false);
    if (!badSheet.ok) {
      assert.match(badSheet.error, /isn't valid/);
      assert.match((badSheet.issues ?? []).join(" "), /level/);
    }
  });

  it("names an unknown game system", () => {
    const result = importCharacterExport({
      format: CHARACTER_EXPORT_FORMAT,
      version: CHARACTER_EXPORT_VERSION,
      character: { name: "Mira", system: "starfinder", sheetData: {} },
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(`${result.error} ${(result.issues ?? []).join(" ")}`, /starfinder|system/);
    }
  });

  it("rejects a character block with no sheet data", () => {
    const result = importCharacterExport({
      format: CHARACTER_EXPORT_FORMAT,
      version: CHARACTER_EXPORT_VERSION,
      character: { name: "Mira", system: "generic", sheetData: null },
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /no sheet data/);
  });
});

describe("applyExportMigrations", () => {
  it("leaves the current version untouched", () => {
    const document = { format: CHARACTER_EXPORT_FORMAT, version: 1, character: { name: "Mira" } };
    const result = applyExportMigrations(document, 1, {}, 1);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.migratedFrom, null);
      assert.equal(result.document, document);
    }
  });

  it("rewrites an older version one step at a time and records where it started", () => {
    const result = applyExportMigrations(
      { format: CHARACTER_EXPORT_FORMAT, version: 1, character: { name: "Mira", hitPoints: 4 } },
      1,
      {
        1: (document) => {
          const character = document.character as Record<string, unknown>;
          const { hitPoints, ...rest } = character;
          return { ...document, character: { ...rest, hpCurrent: hitPoints } };
        },
      },
      2,
    );
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.migratedFrom, 1);
      assert.equal(result.document.version, 2);
      assert.equal((result.document.character as { hpCurrent: number }).hpCurrent, 4);
      assert.equal("hitPoints" in (result.document.character as object), false);
    }
  });

  it("refuses a newer file and a gap in the upgrade path", () => {
    const newer = applyExportMigrations({ version: 3 }, 3, {}, 1);
    assert.equal(newer.ok, false);
    if (!newer.ok) assert.match(newer.error, /newer than this app supports \(version 1\)/);

    const gap = applyExportMigrations({ version: 1 }, 1, { 1: (document) => document }, 3);
    assert.equal(gap.ok, false);
    if (!gap.ok) assert.match(gap.error, /cannot upgrade it to version 3/);
  });
});
