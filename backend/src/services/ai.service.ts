// AI backends for the character sheet: backstory prose via an OpenAI-compatible chat
// completions endpoint (moneta's Strata llama-server), and portrait images via a ComfyUI
// server's prompt API (bigscreen). Both are LAN services; URLs/models are env-overridable
// with the fleet defaults baked in so a fresh deploy works without extra config.
//
// Design notes:
// - Generation is synchronous request/response from the caller's perspective (the frontend
//   shows a spinner). ComfyUI runs through the shared server client, including a custom workflow.
import { DEFAULT_NEGATIVE_PROMPT } from "shared";
import { getCharacterRow } from "./characters.service.js";
import { getAiSecrets } from "./settings.service.js";
import { completeChat, LlmError } from "./llm/client.js";
import { ComfyUnavailable, generateComfyImage } from "./comfy/client.js";
import { portraitConnection } from "./comfy/runtime.js";
import { savePortrait } from "../lib/portraits.js";
import { attachStudioUse, indexImageBuffer } from "./studio/library.js";

// Backends are resolved per-call through the settings service (admin Settings page), with env
// vars as the never-saved fallback.

const LLM_TIMEOUT_MS = 180_000;

export class AiUnavailableError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.status = status;
  }
}

/** The character facts both generators condition on. Built from the row + (for dnd5e) the
 * sheet payload; empty strings are dropped so the prompt never carries placeholder noise. */
export interface CharacterFacts {
  name: string;
  system: string;
  race?: string;
  subrace?: string;
  class?: string;
  subclass?: string;
  background?: string;
  alignment?: string;
  level?: number;
  personality?: string;
  backstory?: string;
  notes?: string;
}

export function buildFacts(
  row: NonNullable<ReturnType<typeof getCharacterRow>>,
  sheetData?: unknown,
): CharacterFacts {
  const facts: CharacterFacts = {
    name: row.name,
    system: row.system,
    backstory: row.backstory ?? undefined,
    notes: row.notes ?? undefined,
  };
  if (row.system === "dnd5e" && sheetData && typeof sheetData === "object") {
    const s = sheetData as Record<string, unknown>;
    const str = (k: string) => (typeof s[k] === "string" && s[k] ? (s[k] as string) : undefined);
    const classRows = Array.isArray(s.classes) ? s.classes : [];
    const breakdown = classRows
      .filter((row): row is { name: string; level: number } => {
        if (!row || typeof row !== "object") return false;
        const entry = row as { name?: unknown; level?: unknown };
        return typeof entry.name === "string" && entry.name.length > 0 && typeof entry.level === "number";
      })
      .map((row) => `${row.name} ${row.level}`)
      .join(" / ");
    facts.class = classRows.length > 1 && breakdown ? breakdown : str("class");
    facts.subclass = str("subclass");
    facts.race = str("race");
    facts.subrace = str("subrace");
    facts.background = str("background");
    facts.alignment = str("alignment");
    facts.personality = str("personalityText");
    if (typeof s.level === "number") facts.level = s.level;
  }
  return facts;
}

function factsBlock(f: CharacterFacts): string {
  const label: Record<string, string> = {
    name: "Name",
    race: "Race",
    subrace: "Subrace",
    class: "Class",
    subclass: "Subclass",
    background: "Background",
    alignment: "Alignment",
    level: "Level",
    personality: "Personality traits",
    backstory: "Existing backstory",
    notes: "Player notes",
  };
  return Object.entries(f)
    .filter(([k, v]) => k !== "system" && v !== undefined && v !== "")
    .map(([k, v]) => `${label[k] ?? k}: ${v}`)
    .join("\n");
}

async function chatCompletion(messages: { role: string; content: string }[]): Promise<string> {
  const settings = getAiSecrets();
  try {
    const result = await completeChat(
      {
        baseUrl: settings.llmUrl,
        model: settings.llmModel,
        apiKey: settings.llmApiKey,
        basicUser: settings.llmBasicUser,
        basicPassword: settings.llmBasicPassword,
      },
      messages,
      // Reasoning models spend part of the budget on thinking before answering; keep this
      // generous or the answer gets truncated mid-thought.
      { temperature: 0.9, maxTokens: 4000, timeoutMs: LLM_TIMEOUT_MS },
    );
    const text = result.content.trim() ? result.content : result.reasoning;
    if (!text.trim()) throw new AiUnavailableError("LLM backend returned an empty completion", 502);
    return text.trim();
  } catch (err) {
    if (err instanceof AiUnavailableError) throw err;
    if (err instanceof LlmError) throw new AiUnavailableError(err.message, err.status === 504 ? 504 : err.status >= 500 ? err.status : 502);
    throw new AiUnavailableError("LLM backend unreachable", 503);
  }
}

/** Generate backstory prose for a character. `instructions` is an optional player steering
 * line ("grimmer tone", "give her a debt to a hag coven") appended to the prompt. */
export async function generateBackstory(facts: CharacterFacts, instructions?: string): Promise<string> {
  const system =
    "You are a tabletop RPG character backstory writer. Write vivid, specific, playable " +
    "backstory prose in the character's voice-appropriate register: 150-250 words, plain " +
    "paragraphs, no markdown headings, no bullet points, no stat-block mechanics. Invent " +
    "concrete details (names, places, debts, scars) rather than generic filler, but never " +
    "contradict the provided facts.";
  const user =
    `Write a backstory for this character:\n\n${factsBlock(facts)}` +
    (instructions ? `\n\nPlayer instructions (take priority): ${instructions}` : "");
  return chatCompletion([
    { role: "system", content: system },
    { role: "user", content: user },
  ]);
}

/** Build the image prompt for a portrait: appearance-focused, conditioned on the sheet facts. */
export function buildPortraitPrompt(facts: CharacterFacts, instructions?: string): string {
  const parts = [
    "character portrait",
    `${facts.level ? `level ${facts.level} ` : ""}${[facts.race, facts.subrace].filter(Boolean).join(" ") || "humanoid"}`,
    facts.class ? `${facts.class}${facts.subclass ? ` ${facts.subclass}` : ""}` : "",
    facts.background ? `${facts.background} background` : "",
    facts.personality ? `personality showing through expression: ${facts.personality}` : "",
    instructions ?? "",
    "detailed fantasy character art, head and shoulders, dramatic lighting, painted, high detail",
  ]
    .filter(Boolean)
    .join(", ");
  return parts;
}

/** Queue a txt2img job on ComfyUI and wait for the output image bytes. */
export async function generateImage(prompt: string, seed?: number): Promise<Buffer> {
  const connection = portraitConnection();
  if (!connection) throw new AiUnavailableError("ComfyUI is not configured", 503);
  if (!connection.checkpoint) throw new AiUnavailableError("ComfyUI has no checkpoint selected", 503);
  try {
    return await generateComfyImage({
      connection,
      values: {
        positive: prompt,
        negative: DEFAULT_NEGATIVE_PROMPT,
        seed: seed ?? Math.floor(Math.random() * 2 ** 52),
        width: 896,
        height: 1152,
        steps: 30,
        checkpoint: connection.checkpoint,
      },
    });
  } catch (err) {
    if (err instanceof ComfyUnavailable) throw new AiUnavailableError(err.message, err.status);
    throw new AiUnavailableError("ComfyUI is unreachable", 503);
  }
}

/** Generate a portrait and save it as the character's portrait (same storage path as uploads). */
export async function generatePortrait(
  characterId: number,
  facts: CharacterFacts,
  opts: {
    instructions?: string;
    seed?: number;
    userId?: number;
    campaignId?: number | null;
    setPortrait: (id: number, filename: string) => void | Promise<void>;
  },
): Promise<string> {
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 52);
  const prompt = buildPortraitPrompt(facts, opts.instructions);
  const buffer = await generateImage(prompt, seed);
  const filename = savePortrait(characterId, buffer); // magic-byte validated, replaces any existing file
  await opts.setPortrait(characterId, filename);
  if (opts.userId) {
    const secrets = getAiSecrets();
    const image = indexImageBuffer({
      userId: opts.userId,
      buffer,
      prompt,
      negativePrompt: DEFAULT_NEGATIVE_PROMPT,
      seed,
      style: "portrait",
      checkpoint: secrets.portraitCheckpoint.trim() || secrets.comfyCheckpoint,
      workflow: "default",
      feature: "character",
      campaignId: opts.campaignId ?? null,
    });
    attachStudioUse(image.id, "character", characterId);
  }
  return filename;
}

// --- NPC generation ------------------------------------------------------------------------
// The LLM returns a JSON object; reasoning models often wrap it in prose or markdown fences,
// so extraction scans for the outermost {...} block before parsing.

export interface NpcProse {
  name: string;
  role: string;
  appearance: string;
  personality: string;
  voice: string;
  motivation: string;
  secret: string;
  hooks: string;
}

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("no JSON object in completion");
  return JSON.parse(text.slice(start, end + 1));
}

/** Generate a full NPC card. `seed` is an optional steering line ("a treacherous lighthouse
 * keeper", "dragonborn merchant who owes the party"). Existing fields act as canon hints. */
export async function generateNpc(
  campaignName: string,
  hints: Partial<NpcProse> & { notes?: string },
): Promise<NpcProse> {
  const system =
    "You are a tabletop RPG NPC generator. Respond with ONLY a JSON object with exactly these " +
    "string keys: name, role, appearance, personality, voice, motivation, secret, hooks. voice covers " +
    "voice and mannerisms. hooks are ways the party might meet them. Invent vivid, " +
    "specific, playable details; keep each field under 60 words; appearance must be a concrete " +
    "visual description usable as an art prompt. If a field is already provided in the request, " +
    "keep it unchanged. No markdown fences, no commentary.";
  const provided = Object.entries(hints).filter(([, v]) => v);
  const user =
    `Generate an NPC for the campaign "${campaignName}".` +
    (provided.length ? `\nAlready decided (keep these):\n${provided.map(([k, v]) => `${k}: ${v}`).join("\n")}` : "");
  const raw = await chatCompletion([
    { role: "system", content: system },
    { role: "user", content: user },
  ]);
  const obj = extractJson(raw) as Record<string, unknown>;
  const str = (k: keyof NpcProse) => (typeof obj[k] === "string" ? (obj[k] as string).trim() : (hints[k] ?? ""));
  return {
    name: str("name") || hints.name || "Unnamed NPC",
    role: str("role"),
    appearance: str("appearance"),
    personality: str("personality"),
    voice: str("voice"),
    motivation: str("motivation"),
    secret: str("secret"),
    hooks: str("hooks"),
  };
}

/** One-line narration for a dice roll, for campaigns with flavor rolls enabled. */
export async function generateRollFlavor(
  context: { roller: string; label?: string; formula: string; total: number },
): Promise<string> {
  const system =
    "You write one-line tabletop RPG narration for dice rolls. One sentence, max 25 words, " +
    "present tense, vivid but grounded — no stat-block mechanics, no roll totals restated.";
  const user =
    `Roll: ${context.formula} → ${context.total}, rolled by ${context.roller}` +
    (context.label ? ` for "${context.label}"` : "") +
    ". Narrate it.";
  return chatCompletion([
    { role: "system", content: system },
    { role: "user", content: user },
  ]);
}
