import { db } from "../db/client.js";
import { appSettings } from "../db/schema.js";
import type { AiSettingsInput, AiSettingsPublic } from "shared";
import { toPublicAiSettings } from "shared";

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
}

export interface AiSecrets extends AiSettings {
  llmApiKey: string;
  llmBasicPassword: string;
}

const DEFAULTS: AiSettings = {
  llmUrl: process.env.AI_LLM_URL ?? "http://10.0.0.10:18280/v1",
  llmModel: process.env.AI_LLM_MODEL ?? "orcarouter-qwen3.8-flash-next-uncensored-iq4_xs",
  llmBasicUser: "",
  comfyUrl: process.env.AI_COMFY_URL ?? "http://10.1.202.26:8188",
  comfyCheckpoint: process.env.AI_COMFY_CHECKPOINT ?? "juggernautXL_version4NSFW.safetensors",
};

const KEY_MAP: Record<keyof AiSettings, string> = {
  llmUrl: "ai_llm_url",
  llmModel: "ai_llm_model",
  llmBasicUser: "ai_llm_basic_user",
  comfyUrl: "ai_comfy_url",
  comfyCheckpoint: "ai_comfy_checkpoint",
};

const API_KEY = "ai_llm_api_key";
const BASIC_PASSWORD = "ai_llm_basic_password";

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
    if (field === "llmBasicUser") {
      if (byKey.has(key)) out.llmBasicUser = byKey.get(key) ?? "";
      else out.llmBasicUser = process.env.AI_LLM_BASIC_USER ?? "";
      continue;
    }
    const value = byKey.get(key);
    if (value !== undefined && value !== "") out[field] = value;
  }
  return {
    ...out,
    llmApiKey: storedOrEnv(byKey, API_KEY, process.env.AI_LLM_API_KEY),
    llmBasicPassword: storedOrEnv(byKey, BASIC_PASSWORD, process.env.AI_LLM_BASIC_PASSWORD),
  };
}

export function getAiSettings(): AiSettings {
  const { llmApiKey: _key, llmBasicPassword: _password, ...settings } = getAiSecrets();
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
  const publicFields: (keyof AiSettings)[] = ["llmUrl", "llmModel", "llmBasicUser", "comfyUrl", "comfyCheckpoint"];
  for (const field of publicFields) {
    const value = partial[field];
    if (value !== undefined) await upsert(KEY_MAP[field], value);
  }
  if (partial.clearLlmApiKey) await upsert(API_KEY, "");
  else if (partial.llmApiKey !== undefined && partial.llmApiKey.trim() !== "") await upsert(API_KEY, partial.llmApiKey.trim());
  if (partial.clearLlmBasicPassword) await upsert(BASIC_PASSWORD, "");
  else if (partial.llmBasicPassword !== undefined && partial.llmBasicPassword !== "") await upsert(BASIC_PASSWORD, partial.llmBasicPassword);
  return getPublicAiSettings();
}
