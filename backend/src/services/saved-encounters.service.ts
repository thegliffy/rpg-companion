import { and, desc, eq } from "drizzle-orm";
import { generatedEncounterSchema, type SavedEncounter } from "shared";
import { db } from "../db/client.js";
import { savedEncounters } from "../db/schema.js";

function toSaved(row: typeof savedEncounters.$inferSelect): SavedEncounter | null {
  let payload: unknown;
  try {
    payload = JSON.parse(row.payload);
  } catch {
    return null;
  }
  const parsed = generatedEncounterSchema.safeParse(payload);
  if (!parsed.success) return null;
  return {
    id: row.id,
    campaignId: row.campaignId,
    name: row.name,
    encounter: parsed.data,
    createdAt: row.createdAt,
  };
}

export function listSavedEncounters(campaignId: number): SavedEncounter[] {
  const rows = db
    .select()
    .from(savedEncounters)
    .where(eq(savedEncounters.campaignId, campaignId))
    .orderBy(desc(savedEncounters.id))
    .all();
  return rows.flatMap((row) => {
    const saved = toSaved(row);
    return saved ? [saved] : [];
  });
}

export function createSavedEncounter(campaignId: number, name: string, payload: unknown): SavedEncounter {
  const parsed = generatedEncounterSchema.parse(payload);
  const created = db
    .insert(savedEncounters)
    .values({ campaignId, name, payload: JSON.stringify(parsed) })
    .returning()
    .get()!;
  return toSaved(created)!;
}

export function deleteSavedEncounter(campaignId: number, id: number): boolean {
  const deleted = db
    .delete(savedEncounters)
    .where(and(eq(savedEncounters.id, id), eq(savedEncounters.campaignId, campaignId)))
    .returning({ id: savedEncounters.id })
    .all();
  return deleted.length > 0;
}
