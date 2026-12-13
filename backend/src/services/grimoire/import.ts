import type { CustomContentType } from "shared";
import { importCustomContentBatch } from "../customContent.service.js";
import type { GrimoireClient, GrimoireEntry } from "./client.js";
import { mapGrimoireEntry, referenceIds, type MappedContent } from "./mapper.js";
import { asRecord, asString } from "./text.js";

export interface GrimoirePreviewRow {
  entryId: string;
  name: string;
  contentType: string;
  type: CustomContentType | null;
  summary: string;
  warnings: string[];
  error?: string;
  data?: unknown;
}

export interface GrimoireImportRow {
  index: number;
  entryId: string;
  name: string;
  type: CustomContentType | null;
  status: "created" | "updated" | "skipped" | "error";
  id?: number;
  error?: string;
  warnings: string[];
}

export async function previewGrimoireEntries(
  client: GrimoireClient,
  schemaId: string,
  entryIds: string[],
): Promise<GrimoirePreviewRow[]> {
  const loaded = await loadEntries(client, schemaId, entryIds);
  return entryIds.map((entryId) => {
    const entry = loaded.get(entryId);
    if (!entry) {
      return { entryId, name: entryId, contentType: "", type: null, summary: "", warnings: [], error: "Entry was not found." };
    }
    const mapped = mapGrimoireEntry(entry, loaded);
    if (!mapped.ok) {
      return {
        entryId,
        name: mapped.name,
        contentType: entry.content_type,
        type: null,
        summary: "",
        warnings: mapped.warnings,
        error: mapped.error,
      };
    }
    return {
      entryId,
      name: mapped.item.name,
      contentType: entry.content_type,
      type: mapped.item.type,
      summary: mapped.item.summary,
      warnings: mapped.item.warnings,
      data: mapped.item.data,
    };
  });
}

export async function importGrimoireEntries(options: {
  client: GrimoireClient;
  schemaId: string;
  entryIds: string[];
  userId: number;
  autoApprove: boolean;
}): Promise<GrimoireImportRow[]> {
  const loaded = await loadEntries(options.client, options.schemaId, options.entryIds);
  const mapped: { entryId: string; entry?: GrimoireEntry; item?: MappedContent; failure?: Extract<ReturnType<typeof mapGrimoireEntry>, { ok: false }> }[] = [];
  for (const entryId of options.entryIds) {
    const entry = loaded.get(entryId);
    if (!entry) {
      mapped.push({
        entryId,
        failure: { ok: false, name: entryId, error: "Entry was not found.", skipped: true, warnings: [] },
      });
      continue;
    }
    const result = mapGrimoireEntry(entry, loaded);
    if (!result.ok) mapped.push({ entryId, entry, failure: result });
    else mapped.push({ entryId, entry, item: result.item });
  }

  const importable = mapped.flatMap((row) => (row.item ? [{ type: row.item.type, name: row.item.name, data: row.item.data }] : []));
  const imported = importable.length
    ? await importCustomContentBatch(options.userId, "dnd5e", importable, { autoApprove: options.autoApprove })
    : [];

  let cursor = 0;
  return mapped.map((row, index) => {
    if (!row.item || row.failure) {
      const failure = row.failure!;
      return {
        index,
        entryId: row.entryId,
        name: failure.name,
        type: null,
        status: failure.skipped ? "skipped" : "error",
        error: failure.error,
        warnings: failure.warnings,
      };
    }
    const result = imported[cursor++];
    return {
      index,
      entryId: row.entryId,
      name: row.item.name,
      type: row.item.type,
      status: result?.status === "created" || result?.status === "updated" ? result.status : "error",
      id: result?.id,
      error: result?.error,
      warnings: row.item.warnings,
    };
  });
}

export function entrySummary(entry: GrimoireEntry): string {
  const data = asRecord(entry.data);
  switch (entry.content_type) {
    case "spell":
      return [`Level ${data.level ?? "?"}`, asString(data.school)].filter(Boolean).join(" ");
    case "monster":
      return `CR ${data.cr ?? data.challenge ?? "?"} · ${asString(data.size)} ${asString(data.type)}`.trim();
    case "item":
      return [asString(data.category), asString(data.cost), asString(data.damage)].filter(Boolean).join(" · ");
    case "magic_item":
      return [asString(data.rarity), asString(data.item_type)].filter(Boolean).join(" · ");
    case "class":
      return `d${data.hit_die ?? "?"} · ${asString(data.primary_ability)}`.replace(/ · $/, "");
    case "subclass":
      return [asString(data.class), data.level ? `level ${data.level}` : ""].filter(Boolean).join(" · ");
    case "race":
    case "subrace":
      return [asString(data.size), data.speed ? `${data.speed} ft.` : ""].filter(Boolean).join(" · ");
    case "background":
      return Array.isArray(data.skill_proficiencies) ? data.skill_proficiencies.map(String).join(", ") : "";
    case "feat":
      return asString(data.prerequisite || data.category);
    default:
      return "";
  }
}

async function loadEntries(client: GrimoireClient, schemaId: string, entryIds: string[]): Promise<Map<string, GrimoireEntry>> {
  const map = new Map<string, GrimoireEntry>();
  const absorb = (records: Record<string, GrimoireEntry>) => {
    for (const [id, entry] of Object.entries(records)) {
      if (!entry || entry.missing) continue;
      map.set(entry.entry_id || id, normalizeEntry(entry, id));
      if (entry.entry_id && entry.entry_id !== id) map.set(id, normalizeEntry(entry, id));
    }
  };
  absorb(await client.resolve(schemaId, entryIds));
  const extra: string[] = [];
  for (const id of entryIds) {
    const entry = map.get(id);
    if (!entry) continue;
    for (const ref of referenceIds(entry)) {
      if (!map.has(ref) && !extra.includes(ref)) extra.push(ref);
    }
  }
  if (extra.length > 0) absorb(await client.resolve(schemaId, extra));
  return map;
}

function normalizeEntry(entry: GrimoireEntry, fallbackId: string): GrimoireEntry {
  return {
    ...entry,
    entry_id: entry.entry_id || fallbackId,
    name: entry.name || asString(asRecord(entry.data).name),
    data: asRecord(entry.data),
  };
}
