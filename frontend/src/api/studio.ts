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

export function saveNpcs(campaignId: number, drafts: NpcDraft[]): Promise<{ npcs: Npc[] }> {
  return fetch("/api/studio/npcs/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ campaignId, drafts }),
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
