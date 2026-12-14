import type { Character, CharacterAudit, Npc, NpcDraft } from "shared";

async function parseOrThrow(res: Response) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? "Request failed");
  }
  return res.json();
}

export interface StudioStatus {
  llm: boolean;
  comfy: boolean;
  npcs: boolean;
  campaigns: { id: number; name: string; contentPolicy: string }[];
}

export function getStudioStatus(): Promise<StudioStatus> {
  return fetch("/api/studio/status").then(parseOrThrow);
}

export function reviewCharacter(proposal: unknown): Promise<{ audit: CharacterAudit }> {
  return fetch("/api/studio/characters/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ proposal }),
  }).then(parseOrThrow);
}

export function rerollSection(proposal: unknown, section: string, concept?: string): Promise<{ audit: CharacterAudit }> {
  return fetch("/api/studio/characters/reroll", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ proposal, section, concept }),
  }).then(parseOrThrow);
}

export function commitCharacter(body: { proposal: unknown; campaignId?: number | null; portraitImageId?: number }): Promise<{ character: Character }> {
  return fetch("/api/studio/characters/commit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then(parseOrThrow);
}

export async function streamCharacter(
  body: unknown,
  handlers: { onToken: (token: string) => void; signal?: AbortSignal },
): Promise<CharacterAudit> {
  const res = await fetch("/api/studio/characters/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: handlers.signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? "Generation failed");
  }
  return readSse(res, handlers.onToken);
}

export function proposeNpcs(body: {
  prompt: string;
  count: number;
  statMode: "none" | "srd" | "custom";
  cr?: string;
  monster?: string;
  contentPolicy?: string;
}): Promise<{ drafts: NpcDraft[]; issues: string[] }> {
  return fetch("/api/studio/npcs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then(parseOrThrow);
}

export function saveNpcs(campaignId: number, drafts: NpcDraft[], portraitImageIds?: (number | null)[]): Promise<{ npcs: Npc[] }> {
  return fetch("/api/studio/npcs/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ campaignId, drafts, portraitImageIds }),
  }).then(parseOrThrow);
}

export async function streamImages(
  body: Record<string, unknown>,
  handlers: { onProgress: (event: { index: number; value: number; max: number }) => void; onImage: (event: { id: number }) => void; signal?: AbortSignal },
): Promise<{ positive: string }> {
  const res = await fetch("/api/studio/images/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: handlers.signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? "Image generation failed");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let positive = "";
  let failed = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      const event = part.match(/^event: (\w+)/)?.[1];
      const dataLine = part.split("\n").find((line) => line.startsWith("data:"));
      if (!event || !dataLine) continue;
      const data = JSON.parse(dataLine.slice(5));
      if (event === "progress") handlers.onProgress(data);
      if (event === "image") handlers.onImage(data);
      if (event === "done") positive = data.positive ?? "";
      if (event === "error") failed = data.error ?? "Image generation failed";
      if (event === "cancelled") failed = "Cancelled";
    }
  }
  if (failed && failed !== "Cancelled") throw new Error(failed);
  return { positive };
}

export function studioImageUrl(id: number): string {
  return `/api/studio/images/${id}`;
}

export function studioImageDownloadUrl(id: number): string {
  return `/api/studio/images/${id}?download=1`;
}

/** Session handoff from the gallery into the AI Studio image tab. */
export const STUDIO_IMAGE_DRAFT_KEY = "rpg-companion.studio-image-draft";

export interface StudioImageDraft {
  subject: string;
  negative?: string;
  styleId?: string;
  seed?: string;
}

export interface LibraryUse {
  entityType: "character" | "npc" | "monster";
  entityId: number;
  name: string;
  campaignId: number | null;
}

export interface LibraryImage {
  id: number;
  filename: string;
  createdAt: string;
  prompt: string;
  negativePrompt: string;
  checkpoint: string;
  workflow: string;
  seed: number | null;
  style: string;
  feature: string;
  campaignId: number | null;
  favorite: boolean;
  tags: string[];
  uses: LibraryUse[];
}

export interface LibraryTargets {
  campaigns: { id: number; name: string }[];
  characters: { id: number; name: string; campaignId: number | null }[];
  npcs: { id: number; name: string; campaignId: number; campaignName: string }[];
  monsters: { id: number; name: string }[];
}

export function listLibrary(query: {
  campaignId?: number | "";
  kind?: string;
  q?: string;
  sort?: string;
  favorite?: boolean;
} = {}): Promise<{ images: LibraryImage[]; unusedCount: number }> {
  const params = new URLSearchParams();
  if (query.kind && query.kind !== "all") params.set("kind", query.kind);
  if (query.sort) params.set("sort", query.sort);
  if (query.q) params.set("q", query.q);
  if (query.favorite) params.set("favorite", "1");
  if (typeof query.campaignId === "number") params.set("campaignId", String(query.campaignId));
  const qs = params.toString();
  return fetch(`/api/studio/library${qs ? `?${qs}` : ""}`).then(parseOrThrow);
}

export function getLibraryImage(id: number): Promise<{ image: LibraryImage }> {
  return fetch(`/api/studio/library/${id}`).then(parseOrThrow);
}

export function libraryTargets(): Promise<LibraryTargets> {
  return fetch("/api/studio/library/targets").then(parseOrThrow);
}

export function updateLibraryImage(id: number, patch: { favorite?: boolean; tags?: string[] }): Promise<{ image: LibraryImage }> {
  return fetch(`/api/studio/library/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  }).then(parseOrThrow);
}

export function assignLibraryImage(id: number, entityType: LibraryUse["entityType"], entityId: number): Promise<{ image: LibraryImage }> {
  return fetch(`/api/studio/library/${id}/assign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entityType, entityId }),
  }).then(parseOrThrow);
}

export function deleteLibraryImages(ids: number[]): Promise<{ deleted: number[]; cleared: LibraryUse[] }> {
  return fetch("/api/studio/library/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  }).then(parseOrThrow);
}

export function deleteUnusedLibraryImages(): Promise<{ deleted: number[]; cleared: LibraryUse[] }> {
  return fetch("/api/studio/library/delete-unused", { method: "POST" }).then(parseOrThrow);
}

export function getHistory(): Promise<{ generations: { id: number; kind: string; prompt: string; resultJson: string; createdAt: string }[] }> {
  return fetch("/api/studio/history").then(parseOrThrow);
}

export function buildPrompt(body: { proposal?: unknown; subject?: string; styleId?: string }): Promise<{ positive: string; negative: string; styleId: string }> {
  return fetch("/api/studio/prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then(parseOrThrow);
}

async function readSse(res: Response, onToken: (token: string) => void): Promise<CharacterAudit> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let audit: CharacterAudit | null = null;
  let failed = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      const event = part.match(/^event: (\w+)/)?.[1];
      const dataLine = part.split("\n").find((line) => line.startsWith("data:"));
      if (!event || !dataLine) continue;
      const data = JSON.parse(dataLine.slice(5));
      if (event === "token") onToken(data.token ?? "");
      if (event === "result") audit = data.audit;
      if (event === "error") failed = data.error ?? "Generation failed";
      if (event === "cancelled") failed = "Cancelled";
    }
  }
  if (failed && failed !== "Cancelled") throw new Error(failed);
  if (!audit) throw new Error(failed || "The model did not return a character.");
  return audit;
}
