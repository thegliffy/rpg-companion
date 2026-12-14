import { eq, and, desc, asc, isNull } from "drizzle-orm";
import { db } from "../db/client.js";
import { encounters, combatants } from "../db/schema.js";
import type { EncounterSnapshot, Combatant, DiceRoll } from "shared";
import { monsterInitiativeFormula } from "shared";
import { createRoll } from "./dice.service.js";

function toCombatant(row: typeof combatants.$inferSelect): Combatant {
  return {
    id: row.id,
    characterId: row.characterId,
    name: row.name,
    initiative: row.initiative,
    hpCurrent: row.hpCurrent,
    hpMax: row.hpMax,
    conditions: JSON.parse(row.conditions) as string[],
    sortOrder: row.sortOrder,
  };
}

function sortedCombatantIds(encounterId: number): number[] {
  return db
    .select({ id: combatants.id })
    .from(combatants)
    .where(eq(combatants.encounterId, encounterId))
    .orderBy(desc(combatants.initiative), asc(combatants.sortOrder))
    .all()
    .map((c) => c.id);
}

/** Combatant currently pointed at by `currentTurnIndex`, if any. */
function combatantIdAtTurn(encounterId: number, turnIndex: number): number | null {
  const ids = sortedCombatantIds(encounterId);
  if (ids.length === 0) return null;
  const clamped = Math.min(Math.max(turnIndex, 0), ids.length - 1);
  return ids[clamped] ?? null;
}

/** After reorder/add/remove, keep the turn on the same combatant when possible. */
function remappedTurnIndex(
  encounterId: number,
  previousCombatantId: number | null,
  fallbackIndex: number,
): number {
  const ids = sortedCombatantIds(encounterId);
  if (ids.length === 0) return 0;
  if (previousCombatantId != null) {
    const idx = ids.indexOf(previousCombatantId);
    if (idx >= 0) return idx;
  }
  return Math.min(Math.max(fallbackIndex, 0), ids.length - 1);
}

function persistTurnIndexIfNeeded(encounterId: number, previousCombatantId: number | null, fallbackIndex: number) {
  const nextIndex = remappedTurnIndex(encounterId, previousCombatantId, fallbackIndex);
  if (nextIndex !== fallbackIndex) {
    db.update(encounters).set({ currentTurnIndex: nextIndex }).where(eq(encounters.id, encounterId)).run();
  }
}

export function getEncounterSnapshot(encounterId: number): EncounterSnapshot | null {
  const encounter = db.select().from(encounters).where(eq(encounters.id, encounterId)).get();
  if (!encounter) return null;

  const combatantRows = db
    .select()
    .from(combatants)
    .where(eq(combatants.encounterId, encounterId))
    .orderBy(desc(combatants.initiative), asc(combatants.sortOrder))
    .all();

  return {
    id: encounter.id,
    campaignId: encounter.campaignId,
    ownerUserId: encounter.ownerUserId,
    name: encounter.name,
    isActive: encounter.isActive,
    round: encounter.round,
    currentTurnIndex: encounter.currentTurnIndex,
    combatants: combatantRows.map(toCombatant),
  };
}

export function getActiveEncounterForCampaign(campaignId: number): EncounterSnapshot | null {
  const encounter = db
    .select()
    .from(encounters)
    .where(and(eq(encounters.campaignId, campaignId), eq(encounters.isActive, true)))
    .get();

  return encounter ? getEncounterSnapshot(encounter.id) : null;
}

export function getEncounterRow(id: number) {
  return db.select().from(encounters).where(eq(encounters.id, id)).get();
}

export async function startEncounter(campaignId: number, name?: string) {
  const created = db.transaction((tx) => {
    tx.update(encounters)
      .set({ isActive: false })
      .where(and(eq(encounters.campaignId, campaignId), eq(encounters.isActive, true)))
      .run();

    return tx
      .insert(encounters)
      .values({ campaignId, name: name ?? "Encounter" })
      .returning()
      .get()!;
  });

  return getEncounterSnapshot(created.id)!;
}

export function getActiveEncounterForOwner(ownerUserId: number): EncounterSnapshot | null {
  const encounter = db
    .select()
    .from(encounters)
    .where(
      and(
        eq(encounters.ownerUserId, ownerUserId),
        isNull(encounters.campaignId),
        eq(encounters.isActive, true),
      ),
    )
    .get();

  return encounter ? getEncounterSnapshot(encounter.id) : null;
}

export async function startPersonalEncounter(ownerUserId: number, name?: string) {
  const created = db.transaction((tx) => {
    tx.update(encounters)
      .set({ isActive: false })
      .where(
        and(
          eq(encounters.ownerUserId, ownerUserId),
          isNull(encounters.campaignId),
          eq(encounters.isActive, true),
        ),
      )
      .run();

    return tx
      .insert(encounters)
      .values({ campaignId: null, ownerUserId, name: name ?? "Encounter" })
      .returning()
      .get()!;
  });

  return getEncounterSnapshot(created.id)!;
}

export async function endEncounter(encounterId: number) {
  await db.update(encounters).set({ isActive: false }).where(eq(encounters.id, encounterId));
  return getEncounterSnapshot(encounterId)!;
}

export async function addCombatant(
  encounterId: number,
  input: {
    characterId?: number | null;
    name: string;
    initiative: number;
    hpCurrent?: number | null;
    hpMax?: number | null;
    conditions?: string[];
  },
) {
  const encounter = getEncounterRow(encounterId);
  if (!encounter) throw new Error("Encounter not found");
  const previousCombatantId = combatantIdAtTurn(encounterId, encounter.currentTurnIndex);

  const existing = db
    .select()
    .from(combatants)
    .where(eq(combatants.encounterId, encounterId))
    .all();
  const nextSortOrder = existing.length > 0 ? Math.max(...existing.map((c) => c.sortOrder)) + 1 : 0;

  await db.insert(combatants).values({
    encounterId,
    characterId: input.characterId ?? null,
    name: input.name,
    initiative: input.initiative,
    hpCurrent: input.hpCurrent ?? null,
    hpMax: input.hpMax ?? null,
    conditions: JSON.stringify(input.conditions ?? []),
    sortOrder: nextSortOrder,
  });

  persistTurnIndexIfNeeded(encounterId, previousCombatantId, encounter.currentTurnIndex);
  return getEncounterSnapshot(encounterId)!;
}

export function getCombatantRow(id: number) {
  return db.select().from(combatants).where(eq(combatants.id, id)).get();
}

/** Finds the combatant row for a character in their campaign's currently active encounter, if any. */
export function findActiveCombatantForCharacter(campaignId: number, characterId: number) {
  const encounter = db
    .select()
    .from(encounters)
    .where(and(eq(encounters.campaignId, campaignId), eq(encounters.isActive, true)))
    .get();
  if (!encounter) return null;

  return (
    db
      .select()
      .from(combatants)
      .where(and(eq(combatants.encounterId, encounter.id), eq(combatants.characterId, characterId)))
      .get() ?? null
  );
}

export async function syncCombatantConditions(combatantId: number, conditions: string[]) {
  await db.update(combatants).set({ conditions: JSON.stringify(conditions) }).where(eq(combatants.id, combatantId));
  const combatant = getCombatantRow(combatantId)!;
  return getEncounterSnapshot(combatant.encounterId)!;
}

export async function updateCombatant(
  id: number,
  updates: { name?: string; initiative?: number; hpCurrent?: number | null; hpMax?: number | null; conditions?: string[] },
) {
  const combatant = getCombatantRow(id);
  if (!combatant) throw new Error("Combatant not found");

  const encounter = getEncounterRow(combatant.encounterId);
  if (!encounter) throw new Error("Encounter not found");
  const previousCombatantId = combatantIdAtTurn(combatant.encounterId, encounter.currentTurnIndex);

  const dbUpdates: Record<string, unknown> = {};
  if (updates.name !== undefined) dbUpdates.name = updates.name;
  if (updates.initiative !== undefined) dbUpdates.initiative = updates.initiative;
  if (updates.hpCurrent !== undefined) dbUpdates.hpCurrent = updates.hpCurrent;
  if (updates.hpMax !== undefined) dbUpdates.hpMax = updates.hpMax;
  if (updates.conditions !== undefined) dbUpdates.conditions = JSON.stringify(updates.conditions);

  await db.update(combatants).set(dbUpdates).where(eq(combatants.id, id));
  persistTurnIndexIfNeeded(combatant.encounterId, previousCombatantId, encounter.currentTurnIndex);
  return getEncounterSnapshot(combatant.encounterId)!;
}

export async function removeCombatant(id: number) {
  const combatant = getCombatantRow(id);
  if (!combatant) throw new Error("Combatant not found");

  const encounter = getEncounterRow(combatant.encounterId);
  if (!encounter) throw new Error("Encounter not found");
  const previousCombatantId = combatantIdAtTurn(combatant.encounterId, encounter.currentTurnIndex);
  // If we're removing the current combatant, fall back by index after delete.
  const keepId = previousCombatantId === id ? null : previousCombatantId;

  await db.delete(combatants).where(eq(combatants.id, id));
  persistTurnIndexIfNeeded(combatant.encounterId, keepId, encounter.currentTurnIndex);
  return getEncounterSnapshot(combatant.encounterId)!;
}

/** Adds each monster to the encounter after rolling initiative (d20 + Dex modifier)
 * through the same dice log as a hand-rolled combatant. */
export async function spawnMonstersIntoEncounter(
  encounterId: number,
  userId: number,
  monsters: { name: string; hp: number; dex: number }[],
): Promise<{ encounter: EncounterSnapshot; rolls: DiceRoll[] }> {
  const encounter = getEncounterRow(encounterId);
  if (!encounter) throw new Error("Encounter not found");

  const rolls: DiceRoll[] = [];
  for (const monster of monsters) {
    const formula = monsterInitiativeFormula(monster.dex);
    const roll = await createRoll(encounter.campaignId, userId, formula, `Initiative — ${monster.name}`);
    rolls.push(roll);
    await addCombatant(encounterId, {
      name: monster.name,
      initiative: roll.total,
      hpCurrent: monster.hp,
      hpMax: monster.hp,
    });
  }

  return { encounter: getEncounterSnapshot(encounterId)!, rolls };
}

export async function advanceTurn(encounterId: number) {
  const encounter = getEncounterRow(encounterId);
  if (!encounter) throw new Error("Encounter not found");

  const count = db
    .select()
    .from(combatants)
    .where(eq(combatants.encounterId, encounterId))
    .all().length;

  if (count === 0) return getEncounterSnapshot(encounterId)!;

  let nextIndex = encounter.currentTurnIndex + 1;
  let nextRound = encounter.round;
  if (nextIndex >= count) {
    nextIndex = 0;
    nextRound += 1;
  }

  await db
    .update(encounters)
    .set({ currentTurnIndex: nextIndex, round: nextRound })
    .where(eq(encounters.id, encounterId));

  return getEncounterSnapshot(encounterId)!;
}
