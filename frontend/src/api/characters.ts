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

function errorText(body: { error?: unknown; issues?: unknown }, fallback: string): string {
  const base = typeof body.error === "string" && body.error ? body.error : fallback;
  if (!Array.isArray(body.issues)) return base;
  const lines = body.issues.filter((issue): issue is string => typeof issue === "string" && issue.length > 0);
  return lines.length > 0 ? [base, ...lines].join("\n") : base;
}

async function parseOrThrow(res: Response) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(errorText(body, "Request failed"), res.status, body.character);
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

function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const match = /filename="([^"]+)"/.exec(header);
  return match?.[1] ?? null;
}

export async function downloadCharacterExport(id: number): Promise<void> {
  const res = await fetch(`/api/characters/${id}/export`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(errorText(body, "Export failed"), res.status);
  }
  const blob = await res.blob();
  const filename = filenameFromDisposition(res.headers.get("Content-Disposition")) ?? "character.json";
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function importCharacterFile(file: File): Promise<Character> {
  if (file.size > 1_500_000) {
    throw new ApiError("This file is too large to import (limit is 1.5 MB).", 400);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new ApiError("This file is not valid JSON.", 400);
  }
  const res = await fetch("/api/characters/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsed),
  });
  const data = await parseOrThrow(res);
  return data.character;
}

export async function duplicateCharacter(id: number): Promise<Character> {
  const res = await fetch(`/api/characters/${id}/duplicate`, { method: "POST" });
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
