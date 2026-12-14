export interface GrimoirePublicConfig {
  configured: boolean;
  baseUrl: string;
  publicUrl: string;
  apiKeySet: boolean;
  apiKeyMasked: string;
  autoApprove: boolean;
}

export interface GrimoirePack {
  packId: string;
  schemaId: string;
  name: string;
  version: string;
  description: string;
  license: string;
  attribution: string;
  entryCount: number;
}

export interface GrimoireContentType {
  name: string;
  label: string;
  labelPlural: string;
  entryCount: number;
}

export interface GrimoireRuleset {
  id: string;
  name: string;
}

export interface GrimoireBrowseEntry {
  entryId: string;
  source: string;
  name: string;
  contentType: string;
  ruleset: boolean;
  rulesetName: string;
  summary: string;
}

export interface GrimoireBrowsePage {
  entries: GrimoireBrowseEntry[];
  total: number;
  page: number;
  pageSize: number;
  sourceFiltered: boolean;
}

export interface GrimoireTestResult {
  ok: boolean;
  detail: string;
  packs: {
    pack_id: string;
    schema_id: string;
    name: string;
    version: string;
    description: string;
    license: string;
    attribution: string;
    entry_count: number;
  }[];
  schemas: string[];
  permissions: {
    catalog: "ok" | "forbidden" | "error";
    compendium: "ok" | "forbidden" | "skipped" | "error";
  };
  bookCount: number | null;
}

export interface GrimoirePreviewRow {
  entryId: string;
  name: string;
  contentType: string;
  type: string | null;
  summary: string;
  warnings: string[];
  error?: string;
  data?: unknown;
}

export interface GrimoireImportRow {
  index: number;
  entryId: string;
  name: string;
  type: string | null;
  status: "created" | "updated" | "skipped" | "error";
  id?: number;
  error?: string;
  warnings: string[];
}

async function parseOrThrow(res: Response) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? "Request failed");
  }
  return res.json();
}

export async function getGrimoireConfig(): Promise<GrimoirePublicConfig> {
  const data = await parseOrThrow(await fetch("/api/integrations/grimoire/config"));
  return data.config;
}

export async function saveGrimoireConfig(body: {
  baseUrl?: string;
  publicUrl?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  autoApprove?: boolean;
}): Promise<GrimoirePublicConfig> {
  const data = await parseOrThrow(
    await fetch("/api/integrations/grimoire/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return data.config;
}

export async function testGrimoireConnection(body: { baseUrl?: string; apiKey?: string }): Promise<GrimoireTestResult> {
  return parseOrThrow(
    await fetch("/api/integrations/grimoire/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

export async function listGrimoirePacks(schemaId?: string): Promise<GrimoirePack[]> {
  const query = schemaId ? `?schemaId=${encodeURIComponent(schemaId)}` : "";
  const data = await parseOrThrow(await fetch(`/api/integrations/grimoire/packs${query}`));
  return data.packs;
}

export async function listGrimoireTypes(schemaId: string): Promise<GrimoireContentType[]> {
  const data = await parseOrThrow(await fetch(`/api/integrations/grimoire/types?schemaId=${encodeURIComponent(schemaId)}`));
  return data.contentTypes;
}

export async function listGrimoireRulesets(): Promise<GrimoireRuleset[]> {
  const data = await parseOrThrow(await fetch("/api/integrations/grimoire/rulesets"));
  return data.rulesets;
}

export async function browseGrimoire(query: {
  schemaId: string;
  contentType?: string;
  search?: string;
  page?: number;
  pageSize?: number;
  source?: string;
  rulesetId?: string;
}): Promise<GrimoireBrowsePage> {
  const params = new URLSearchParams();
  params.set("schemaId", query.schemaId);
  if (query.contentType) params.set("contentType", query.contentType);
  if (query.search) params.set("search", query.search);
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  if (query.source) params.set("source", query.source);
  if (query.rulesetId) params.set("rulesetId", query.rulesetId);
  return parseOrThrow(await fetch(`/api/integrations/grimoire/browse?${params.toString()}`));
}

export async function previewGrimoire(schemaId: string, entryIds: string[]): Promise<GrimoirePreviewRow[]> {
  const data = await parseOrThrow(
    await fetch("/api/integrations/grimoire/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ schemaId, entryIds }),
    }),
  );
  return data.items;
}

export async function importGrimoire(schemaId: string, entryIds: string[], autoApprove?: boolean): Promise<GrimoireImportRow[]> {
  const data = await parseOrThrow(
    await fetch("/api/integrations/grimoire/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ schemaId, entryIds, autoApprove }),
    }),
  );
  return data.results;
}
