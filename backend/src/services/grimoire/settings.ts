import { eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import { appSettings } from "../../db/schema.js";
import { normalizeGrimoireBaseUrl } from "./url.js";

const URL_KEY = "grimoire_base_url";
const PUBLIC_URL_KEY = "grimoire_public_url";
const KEY_KEY = "grimoire_api_key";
const AUTO_KEY = "grimoire_auto_approve";

export interface GrimoireSecrets {
  baseUrl: string;
  /** Optional origin shown in reader links. Empty means links use `baseUrl`. */
  publicUrl: string;
  apiKey: string;
  autoApprove: boolean;
}

/** What the browser is allowed to see. `apiKey` is never included. */
export interface GrimoirePublicConfig {
  configured: boolean;
  baseUrl: string;
  publicUrl: string;
  apiKeySet: boolean;
  apiKeyMasked: string;
  autoApprove: boolean;
}

export function maskApiKey(secret: string): string {
  if (!secret) return "";
  if (secret.length < 8) return "••••••••";
  return `••••${secret.slice(-4)}`;
}

export function toPublicConfig(secrets: GrimoireSecrets): GrimoirePublicConfig {
  return {
    configured: secrets.baseUrl !== "" && secrets.apiKey !== "",
    baseUrl: secrets.baseUrl,
    publicUrl: secrets.publicUrl,
    apiKeySet: secrets.apiKey !== "",
    apiKeyMasked: maskApiKey(secrets.apiKey),
    autoApprove: secrets.autoApprove,
  };
}

export function getGrimoireSecrets(): GrimoireSecrets {
  const rows = db.select().from(appSettings).all();
  const byKey = new Map(rows.map((row) => [row.key, row.value]));
  return {
    baseUrl: byKey.get(URL_KEY) ?? "",
    publicUrl: byKey.get(PUBLIC_URL_KEY) ?? "",
    apiKey: byKey.get(KEY_KEY) ?? "",
    autoApprove: byKey.get(AUTO_KEY) === "true",
  };
}

async function upsert(key: string, value: string) {
  const updatedAt = new Date().toISOString();
  await db
    .insert(appSettings)
    .values({ key, value, updatedAt })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt } });
}

export async function clearGrimoireKey() {
  await db.delete(appSettings).where(eq(appSettings.key, KEY_KEY));
}

export async function setGrimoireSettings(input: {
  baseUrl?: string;
  publicUrl?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  autoApprove?: boolean;
}): Promise<GrimoirePublicConfig> {
  if (input.baseUrl !== undefined) {
    const trimmed = input.baseUrl.trim();
    await upsert(URL_KEY, trimmed === "" ? "" : normalizeGrimoireBaseUrl(trimmed));
  }
  if (input.publicUrl !== undefined) {
    const trimmed = input.publicUrl.trim();
    await upsert(PUBLIC_URL_KEY, trimmed === "" ? "" : normalizeGrimoireBaseUrl(trimmed));
  }
  if (input.clearApiKey) {
    await clearGrimoireKey();
  } else if (input.apiKey !== undefined && input.apiKey.trim() !== "") {
    await upsert(KEY_KEY, input.apiKey.trim());
  }
  if (input.autoApprove !== undefined) {
    await upsert(AUTO_KEY, input.autoApprove ? "true" : "false");
  }
  return toPublicConfig(getGrimoireSecrets());
}
