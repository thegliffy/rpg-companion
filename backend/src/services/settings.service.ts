import { db } from "../db/client.js";
import { appSettings } from "../db/schema.js";
import type { AiSettingsInput, AiSettingsPublic, ContentPolicy } from "shared";
import { CONTENT_POLICIES, toPublicAiSettings } from "shared";

// Admin-configurable settings, stored in the app_settings key/value table. Env vars are the
// fallback when a key has never been saved, so a fresh deploy behaves exactly as before.
// Only the keys listed here can be read/written through the API (no arbitrary-key writes).
// API keys and basic-auth passwords are stored here and never returned to the browser.
// An explicit empty save sticks, so clearing a secret does not fall back to the env var.

export interface AiSettings {
  llmUrl: string;
  llmModel: string;
  llmBasicUser: string;
  comfyUrl: string;
  comfyCheckpoint: string;
  portraitCheckpoint: string;
  comfyBasicUser: string;
}

export interface AiSecrets extends AiSettings {
  llmApiKey: string;
  llmBasicPassword: string;
  comfyApiKey: string;
  comfyBasicPassword: string;
  comfyExtraHeaders: Record<string, string>;
}

const DEFAULTS: AiSettings = {
  llmUrl: process.env.AI_LLM_URL ?? "http://10.0.0.10:18280/v1",
  llmModel: process.env.AI_LLM_MODEL ?? "orcarouter-qwen3.8-flash-next-uncensored-iq4_xs",
  llmBasicUser: "",
  comfyUrl: process.env.AI_COMFY_URL ?? "http://10.1.202.26:8188",
  comfyCheckpoint: process.env.AI_COMFY_CHECKPOINT ?? "juggernautXL_version4NSFW.safetensors",
  portraitCheckpoint: process.env.AI_PORTRAIT_CHECKPOINT ?? "NoobAI-XL-v1.1.safetensors",
  comfyBasicUser: "",
};

const KEY_MAP: Record<keyof AiSettings, string> = {
  llmUrl: "ai_llm_url",
  llmModel: "ai_llm_model",
  llmBasicUser: "ai_llm_basic_user",
  comfyUrl: "ai_comfy_url",
  comfyCheckpoint: "ai_comfy_checkpoint",
  portraitCheckpoint: "ai_portrait_checkpoint",
  comfyBasicUser: "ai_comfy_basic_user",
};

const API_KEY = "ai_llm_api_key";
const BASIC_PASSWORD = "ai_llm_basic_password";
const COMFY_API_KEY = "ai_comfy_api_key";
const COMFY_BASIC_PASSWORD = "ai_comfy_basic_password";
const COMFY_HEADERS = "ai_comfy_extra_headers";

const STICKY_EMPTY = new Set<keyof AiSettings>(["llmUrl", "comfyUrl", "llmBasicUser", "comfyBasicUser"]);

function readRows(): Map<string, string> {
  const rows = db.select().from(appSettings).all();
  return new Map(rows.map((row) => [row.key, row.value]));
}

function storedOrEnv(byKey: Map<string, string>, key: string, envValue: string | undefined): string {
  if (byKey.has(key)) return byKey.get(key) ?? "";
  return envValue ?? "";
}

export function getAiSecrets(): AiSecrets {
  const byKey = readRows();
  const out: AiSettings = { ...DEFAULTS };
  for (const [field, key] of Object.entries(KEY_MAP) as [keyof AiSettings, string][]) {
    if (!byKey.has(key)) {
      if (field === "llmBasicUser") out.llmBasicUser = process.env.AI_LLM_BASIC_USER ?? "";
      if (field === "comfyBasicUser") out.comfyBasicUser = process.env.AI_COMFY_BASIC_USER ?? "";
      continue;
    }
    const value = byKey.get(key) ?? "";
    if (value === "" && !STICKY_EMPTY.has(field)) continue;
    out[field] = value;
  }
  return {
    ...out,
    llmApiKey: storedOrEnv(byKey, API_KEY, process.env.AI_LLM_API_KEY),
    llmBasicPassword: storedOrEnv(byKey, BASIC_PASSWORD, process.env.AI_LLM_BASIC_PASSWORD),
    comfyApiKey: storedOrEnv(byKey, COMFY_API_KEY, process.env.AI_COMFY_API_KEY),
    comfyBasicPassword: storedOrEnv(byKey, COMFY_BASIC_PASSWORD, process.env.AI_COMFY_BASIC_PASSWORD),
    comfyExtraHeaders: parseHeaderMap(byKey.get(COMFY_HEADERS)),
  };
}

function parseHeaderMap(raw: string | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const out: Record<string, string> = {};
    for (const [key, header] of Object.entries(value)) {
      if (typeof header === "string" && /^[A-Za-z0-9-]{1,40}$/.test(key)) out[key] = header;
    }
    return out;
  } catch {
    return {};
  }
}

export function getAiSettings(): AiSettings {
  const {
    llmApiKey: _key,
    llmBasicPassword: _password,
    comfyApiKey: _comfyKey,
    comfyBasicPassword: _comfyPassword,
    comfyExtraHeaders: _headers,
    ...settings
  } = getAiSecrets();
  return settings;
}

export function getPublicAiSettings(): AiSettingsPublic {
  return toPublicAiSettings(getAiSecrets());
}

async function upsert(key: string, value: string) {
  const updatedAt = new Date().toISOString();
  await db
    .insert(appSettings)
    .values({ key, value, updatedAt })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt } });
}

export async function setAiSettings(partial: AiSettingsInput): Promise<AiSettingsPublic> {
  const publicFields: (keyof AiSettings)[] = ["llmUrl", "llmModel", "llmBasicUser", "comfyUrl", "comfyCheckpoint", "portraitCheckpoint", "comfyBasicUser"];
  for (const field of publicFields) {
    const value = partial[field];
    if (value !== undefined) await upsert(KEY_MAP[field], value);
  }
  if (partial.clearLlmApiKey) await upsert(API_KEY, "");
  else if (partial.llmApiKey !== undefined && partial.llmApiKey.trim() !== "") await upsert(API_KEY, partial.llmApiKey.trim());
  if (partial.clearLlmBasicPassword) await upsert(BASIC_PASSWORD, "");
  else if (partial.llmBasicPassword !== undefined && partial.llmBasicPassword !== "") await upsert(BASIC_PASSWORD, partial.llmBasicPassword);
  if (partial.clearComfyApiKey) await upsert(COMFY_API_KEY, "");
  else if (partial.comfyApiKey !== undefined && partial.comfyApiKey.trim() !== "") await upsert(COMFY_API_KEY, partial.comfyApiKey.trim());
  if (partial.clearComfyBasicPassword) await upsert(COMFY_BASIC_PASSWORD, "");
  else if (partial.comfyBasicPassword !== undefined && partial.comfyBasicPassword !== "") await upsert(COMFY_BASIC_PASSWORD, partial.comfyBasicPassword);
  if (partial.comfyExtraHeaders !== undefined) await upsert(COMFY_HEADERS, JSON.stringify(sanitizeHeaders(partial.comfyExtraHeaders)));
  return getPublicAiSettings();
}

export function campaignContentPolicy(campaignId: number): ContentPolicy {
  const key = `studio_content_campaign_${campaignId}`;
  const value = readRows().get(key);
  return (CONTENT_POLICIES as readonly string[]).includes(value ?? "") ? (value as ContentPolicy) : "srd-and-homebrew";
}

export async function setCampaignContentPolicy(campaignId: number, policy: ContentPolicy) {
  await upsert(`studio_content_campaign_${campaignId}`, policy);
  return campaignContentPolicy(campaignId);
}

function sanitizeHeaders(headers: Record<string, string>): Record<string, string> {
  const blocked = new Set(["authorization", "x-llm-authorization", "host", "cookie", "content-length"]);
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!/^[A-Za-z0-9-]{1,40}$/.test(key) || blocked.has(key.toLowerCase())) continue;
    if (Object.keys(out).length >= 8) break;
    out[key] = value.slice(0, 500);
  }
  return out;
}
