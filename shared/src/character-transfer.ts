import { z } from "zod";
import { SYSTEMS, type SystemId } from "./systems/index.js";

/**
 * Portable character file. The envelope version is independent of the sheet
 * schemas: bump CHARACTER_EXPORT_VERSION when a file written by this app would
 * import incorrectly on the previous version, and register a step in
 * CHARACTER_EXPORT_MIGRATIONS that rewrites version N into N+1.
 *
 * The file is a backup of one character, not an account or a campaign. It
 * deliberately has no id, owner, campaign, share link, or portrait path.
 * Another person's private notes are blanked before the file is built.
 */
export const CHARACTER_EXPORT_FORMAT = "rpg-companion-character" as const;
export const CHARACTER_EXPORT_VERSION = 1;

const COPY_SUFFIX = " (copy)";
const MAX_CHARACTER_NAME = 100;

export interface CharacterExportSource {
  name: string;
  system: SystemId;
  hpCurrent: number | null;
  hpMax: number | null;
  notes: string | null;
  backstory: string | null;
  sheetData: unknown;
}

export interface CharacterExportDocument {
  format: typeof CHARACTER_EXPORT_FORMAT;
  version: typeof CHARACTER_EXPORT_VERSION;
  exportedAt: string;
  character: {
    name: string;
    system: SystemId;
    hpCurrent: number | null;
    hpMax: number | null;
    notes: string | null;
    backstory: string | null;
    sheetData: unknown;
  };
}

export type CharacterImportSuccess = {
  ok: true;
  /** Set when the file was an older supported version and a migration ran. */
  migratedFrom: number | null;
  character: CharacterExportDocument["character"];
};

export type CharacterImportFailure = {
  ok: false;
  error: string;
  issues?: string[];
};

export type CharacterImportResult = CharacterImportSuccess | CharacterImportFailure;

type ExportMigration = (document: Record<string, unknown>) => Record<string, unknown>;

/**
 * Steps that lift a document from version N to N+1. Empty while version 1 is
 * the first published schema. importCharacterExport always runs this chain
 * before zod, so a newer file is rejected here and never partially applied.
 */
export const CHARACTER_EXPORT_MIGRATIONS: Readonly<Record<number, ExportMigration>> = {};

const characterPayloadSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_CHARACTER_NAME),
    system: z.enum(["generic", "dnd5e", "pf2e"]),
    hpCurrent: z.number().int().nullable().optional(),
    hpMax: z.number().int().nullable().optional(),
    notes: z.string().max(4000).nullable().optional(),
    backstory: z.string().max(8000).nullable().optional(),
    sheetData: z.unknown(),
  })
  .strict();

const currentExportSchema = z
  .object({
    format: z.literal(CHARACTER_EXPORT_FORMAT),
    version: z.literal(CHARACTER_EXPORT_VERSION),
    exportedAt: z.string().max(40).optional(),
    character: characterPayloadSchema,
  })
  .strict();

/** Owner-only scratch space. Blanked unless the file is for the owner themselves. */
export function sheetForTransfer(sheetData: unknown, includePrivateNotes: boolean): unknown {
  if (includePrivateNotes || !sheetData || typeof sheetData !== "object" || Array.isArray(sheetData)) {
    return sheetData;
  }
  if (!("privateNotes" in sheetData)) return sheetData;
  return { ...(sheetData as Record<string, unknown>), privateNotes: "" };
}

export function buildCharacterExport(
  source: CharacterExportSource,
  options?: { includePrivateNotes?: boolean; exportedAt?: string },
): CharacterExportDocument {
  return {
    format: CHARACTER_EXPORT_FORMAT,
    version: CHARACTER_EXPORT_VERSION,
    exportedAt: options?.exportedAt ?? new Date().toISOString(),
    character: {
      name: source.name,
      system: source.system,
      hpCurrent: source.hpCurrent,
      hpMax: source.hpMax,
      notes: source.notes,
      backstory: source.backstory,
      sheetData: sheetForTransfer(source.sheetData, options?.includePrivateNotes ?? false),
    },
  };
}

/** ASCII download name. Slashes, quotes, and control characters never reach Content-Disposition. */
export function characterExportFilename(name: string): string {
  const ascii = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .replace(/\.json$/i, "")
    .slice(0, 60);
  return `${ascii || "character"}.json`;
}

/** "Name (copy)", truncated so the stored name still fits the 100-character column. */
export function duplicateCharacterName(name: string): string {
  const base = name.trim().replace(/\s+/g, " ");
  const room = MAX_CHARACTER_NAME - COPY_SUFFIX.length;
  const trimmed = base.length > room ? base.slice(0, room).trimEnd() : base;
  return `${trimmed || "Character"}${COPY_SUFFIX}`;
}

function formatIssues(issues: z.ZodIssue[]): string[] {
  const lines = issues.slice(0, 8).map((issue) => {
    const where = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
    return `${where}${issue.message}`;
  });
  if (issues.length > 8) lines.push(`…and ${issues.length - 8} more`);
  return lines;
}

function readExportVersion(value: unknown): { ok: true; version: number } | CharacterImportFailure {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    return {
      ok: false,
      error: `This file is missing a schema version. A character export includes "version": ${CHARACTER_EXPORT_VERSION}.`,
    };
  }
  if (value < 1) {
    return { ok: false, error: `This file uses schema version ${value}, which this app does not support.` };
  }
  return { ok: true, version: value };
}

/**
 * Rewrites `document` from `version` up to `targetVersion`. A newer file is
 * rejected before any sheet field is read. A gap in `migrations` is an error,
 * not a best-effort import.
 */
export function applyExportMigrations(
  document: Record<string, unknown>,
  version: number,
  migrations: Readonly<Record<number, ExportMigration>>,
  targetVersion: number,
): { ok: true; document: Record<string, unknown>; migratedFrom: number | null } | CharacterImportFailure {
  if (version > targetVersion) {
    return {
      ok: false,
      error: `This file uses schema version ${version}, which is newer than this app supports (version ${targetVersion}). Update RPG Companion and try again.`,
    };
  }
  if (version === targetVersion) {
    return { ok: true, document, migratedFrom: null };
  }

  let current = document;
  let currentVersion = version;
  while (currentVersion < targetVersion) {
    const step = migrations[currentVersion];
    if (!step) {
      return {
        ok: false,
        error: `This file uses schema version ${currentVersion}, and this app cannot upgrade it to version ${targetVersion}.`,
      };
    }
    current = { ...step(current), version: currentVersion + 1 };
    currentVersion += 1;
  }
  return { ok: true, document: current, migratedFrom: version };
}

function finishImport(
  document: Record<string, unknown>,
  migratedFrom: number | null,
): CharacterImportResult {
  const envelope = currentExportSchema.safeParse(document);
  if (!envelope.success) {
    return {
      ok: false,
      error: "This file doesn't match the character export format.",
      issues: formatIssues(envelope.error.issues),
    };
  }

  const payload = envelope.data.character;
  if (payload.sheetData == null) {
    return { ok: false, error: "This file has no sheet data." };
  }

  const system = SYSTEMS[payload.system];
  const sheet = system.schema.safeParse(payload.sheetData);
  if (!sheet.success) {
    return {
      ok: false,
      error: `This ${system.name} sheet isn't valid, so nothing was imported.`,
      issues: formatIssues(sheet.error.issues),
    };
  }

  return {
    ok: true,
    migratedFrom,
    character: {
      name: payload.name,
      system: payload.system,
      hpCurrent: payload.hpCurrent ?? null,
      hpMax: payload.hpMax ?? null,
      notes: payload.notes ?? null,
      backstory: payload.backstory ?? null,
      sheetData: sheet.data,
    },
  };
}

/** Validate a decoded export. Callers turn JSON parse failures into their own "not valid JSON" error. */
export function importCharacterExport(input: unknown): CharacterImportResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "This file is not a character export. Expected a JSON object." };
  }

  const record = input as Record<string, unknown>;
  if (record.format !== CHARACTER_EXPORT_FORMAT) {
    return {
      ok: false,
      error: 'This file is not an RPG Companion character export. It should include "format": "rpg-companion-character".',
    };
  }

  const version = readExportVersion(record.version);
  if (!version.ok) return version;

  const upgraded = applyExportMigrations(record, version.version, CHARACTER_EXPORT_MIGRATIONS, CHARACTER_EXPORT_VERSION);
  if (!upgraded.ok) return upgraded;

  return finishImport(upgraded.document, upgraded.migratedFrom);
}
