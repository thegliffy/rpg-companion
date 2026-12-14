import type { Character } from "shared";

export class ApiError extends Error {
  status: number;
  /** Present on a 409 from PATCH /characters/:id — the row that won the race. */
  character?: Character;
  constructor(message: string, status: number, character?: Character) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.character = character;
  }
}

async function parseOrThrow(res: Response) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(body.error ?? "Request failed", res.status, body.character);
  }
  if (res.status === 204) return null;
  return res.json();
}

export interface CharacterInput {
  campaignId?: number | null;
  name: string;
  system?: Character["system"];
  hpCurrent?: number | null;
  hpMax?: number | null;
  notes?: string | null;
  backstory?: string | null;
  sheetData?: unknown;
  expectedUpdatedAt?: string;
}

export async function getCharacter(id: number): Promise<Character> {
  const res = await fetch(`/api/characters/${id}`);
  const data = await parseOrThrow(res);
  return data.character;
}

export async function listMyCharacters(): Promise<Character[]> {
  const res = await fetch("/api/characters");
  const data = await parseOrThrow(res);
  return data.characters;
}

export async function listCampaignCharacters(campaignId: number): Promise<Character[]> {
  const res = await fetch(`/api/campaigns/${campaignId}/characters`);
  const data = await parseOrThrow(res);
  return data.characters;
}

export async function createCharacter(input: CharacterInput): Promise<Character> {
  const res = await fetch("/api/characters", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseOrThrow(res);
  return data.character;
}

export async function updateCharacter(id: number, input: Partial<CharacterInput>): Promise<Character> {
  const res = await fetch(`/api/characters/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseOrThrow(res);
  return data.character;
}

export async function deleteCharacter(id: number): Promise<void> {
  const res = await fetch(`/api/characters/${id}`, { method: "DELETE" });
  await parseOrThrow(res);
}

export async function attachCharacter(id: number, campaignId: number): Promise<Character> {
  const res = await fetch(`/api/characters/${id}/attach`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ campaignId }),
  });
  const data = await parseOrThrow(res);
  return data.character;
}

export async function detachCharacter(id: number): Promise<Character> {
  const res = await fetch(`/api/characters/${id}/detach`, { method: "POST" });
  const data = await parseOrThrow(res);
  return data.character;
}

export function portraitUrl(id: number, version: number): string {
  return `/api/characters/${id}/portrait?v=${version}`;
}

export async function uploadPortrait(id: number, file: File): Promise<Character> {
  const formData = new FormData();
  formData.append("portrait", file);
  const res = await fetch(`/api/characters/${id}/portrait`, { method: "POST", body: formData });
  const data = await parseOrThrow(res);
  return data.character;
}

export async function getShareToken(id: number): Promise<string | null> {
  const res = await fetch(`/api/characters/${id}/share`);
  const data = await parseOrThrow(res);
  return data.shareToken;
}

export async function mintShareToken(id: number): Promise<string> {
  const res = await fetch(`/api/characters/${id}/share`, { method: "POST" });
  const data = await parseOrThrow(res);
  return data.shareToken;
}

export async function revokeShareToken(id: number): Promise<void> {
  const res = await fetch(`/api/characters/${id}/share`, { method: "DELETE" });
  await parseOrThrow(res);
}

// Public, unauthenticated fetch of a shared character -- no credentials/session involved, matches
// the backend's public read-only router (sharedCharacters.routes.ts).
export async function getSharedCharacter(token: string): Promise<Character> {
  const res = await fetch(`/api/shared/characters/${token}`);
  const data = await parseOrThrow(res);
  return data.character;
}

export function sharedPortraitUrl(token: string): string {
  return `/api/shared/characters/${token}/portrait`;
}

// --- AI generation -----------------------------------------------------------------------
// Long-running calls (LLM completion / GPU queue) — callers show a spinner and handle the
// ApiError (502/503/504 when the backend is down or the job fails).

export async function generateBackstory(id: number, instructions?: string): Promise<string> {
  const res = await fetch(`/api/characters/${id}/ai/backstory`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ instructions: instructions ?? "" }),
  });
  const data = await parseOrThrow(res);
  return data.backstory as string;
}

export async function generatePortrait(id: number, instructions?: string): Promise<Character> {
  const res = await fetch(`/api/characters/${id}/ai/portrait`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ instructions: instructions ?? "" }),
  });
  const data = await parseOrThrow(res);
  return data.character;
}
