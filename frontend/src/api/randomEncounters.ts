import type { EncounterCandidate, EncounterSnapshot, SavedEncounter, SpawnMonstersInput, SrdMonster, StoredEncounter } from "shared";

async function parseOrThrow(res: Response) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? "Request failed");
  }
  if (res.status === 204) return null;
  return res.json();
}

export async function listPackMonsters(): Promise<EncounterCandidate[]> {
  const res = await fetch("/api/monster-packs");
  const data = await parseOrThrow(res);
  return data.monsters;
}

export async function getPackMonster(id: string): Promise<SrdMonster> {
  const res = await fetch(`/api/monster-packs/${encodeURIComponent(id)}`);
  const data = await parseOrThrow(res);
  return data.monster;
}

export async function spawnMonsters(campaignId: number | null, input: SpawnMonstersInput): Promise<EncounterSnapshot> {
  const url = campaignId === null ? "/api/encounters/personal/spawn" : `/api/campaigns/${campaignId}/encounter/spawn`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseOrThrow(res);
  return data.encounter;
}

export async function listSavedEncounters(campaignId: number): Promise<SavedEncounter[]> {
  const res = await fetch(`/api/campaigns/${campaignId}/saved-encounters`);
  const data = await parseOrThrow(res);
  return data.encounters;
}

export async function saveEncounter(campaignId: number, name: string, encounter: StoredEncounter): Promise<SavedEncounter> {
  const res = await fetch(`/api/campaigns/${campaignId}/saved-encounters`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, encounter }),
  });
  const data = await parseOrThrow(res);
  return data.encounter;
}

export async function deleteSavedEncounter(campaignId: number, id: number): Promise<void> {
  const res = await fetch(`/api/campaigns/${campaignId}/saved-encounters/${id}`, { method: "DELETE" });
  await parseOrThrow(res);
}
