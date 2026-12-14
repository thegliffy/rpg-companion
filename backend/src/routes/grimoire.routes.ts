import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireAdmin, requireGlobalRole } from "../middleware/auth.js";
import { findUserById } from "../services/users.service.js";
import { GrimoireClient, GrimoireHttpError } from "../services/grimoire/client.js";
import { importGrimoireEntries, previewGrimoireEntries, entrySummary } from "../services/grimoire/import.js";
import { getGrimoireSecrets, setGrimoireSettings, toPublicConfig } from "../services/grimoire/settings.js";
import { GrimoireUrlError, assertEntryId, assertPathToken, normalizeGrimoireBaseUrl } from "../services/grimoire/url.js";

export const grimoireRouter = Router();

grimoireRouter.use(requireAuth);

const dmOrAdmin = requireGlobalRole("dm", "admin");

const settingsBody = z.object({
  baseUrl: z.string().max(300).optional(),
  publicUrl: z.string().max(300).optional(),
  apiKey: z.string().max(500).optional(),
  clearApiKey: z.boolean().optional(),
  autoApprove: z.boolean().optional(),
}).strict();

const testBody = z.object({
  baseUrl: z.string().max(300).optional(),
  apiKey: z.string().max(500).optional(),
}).strict();

const idList = z.array(z.string().trim().min(1).max(128)).min(1).max(200);

grimoireRouter.get("/config", dmOrAdmin, (_req, res) => {
  res.json({ config: toPublicConfig(getGrimoireSecrets()) });
});

grimoireRouter.put("/config", requireAdmin, async (req, res) => {
  const parsed = settingsBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  try {
    const config = await setGrimoireSettings(parsed.data);
    res.json({ config });
  } catch (err) {
    if (err instanceof GrimoireUrlError) {
      res.status(400).json({ error: err.message });
      return;
    }
    throw err;
  }
});

grimoireRouter.post("/test", requireAdmin, async (req, res) => {
  const parsed = testBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  const stored = getGrimoireSecrets();
  const baseUrlRaw = parsed.data.baseUrl?.trim() || stored.baseUrl;
  const apiKey = parsed.data.apiKey?.trim() || stored.apiKey;
  if (!baseUrlRaw || !apiKey) {
    res.status(400).json({ error: "Set a server URL and API key before testing the connection." });
    return;
  }
  let baseUrl: string;
  try {
    baseUrl = normalizeGrimoireBaseUrl(baseUrlRaw);
  } catch (err) {
    res.status(400).json({ error: err instanceof GrimoireUrlError ? err.message : "Invalid server URL." });
    return;
  }
  const result = await new GrimoireClient(baseUrl, apiKey).testConnection();
  res.json(result);
});

grimoireRouter.get("/packs", dmOrAdmin, async (req, res) => {
  const client = clientOrReject(res);
  if (!client) return;
  const schemaId = optionalToken(req.query.schemaId, "Schema", res);
  if (schemaId === undefined) return;
  try {
    const packs = await client.packs(schemaId || undefined);
    res.json({
      packs: packs.map((pack) => ({
        packId: pack.pack_id,
        schemaId: pack.schema_id,
        name: pack.name,
        version: pack.version,
        description: pack.description,
        license: pack.license,
        attribution: pack.attribution,
        entryCount: pack.entry_count,
      })),
    });
  } catch (err) {
    sendUpstream(res, err);
  }
});

grimoireRouter.get("/types", dmOrAdmin, async (req, res) => {
  const client = clientOrReject(res);
  if (!client) return;
  const schemaId = requiredToken(req.query.schemaId, "Schema", res);
  if (!schemaId) return;
  try {
    const types = await client.types(schemaId);
    res.json({
      contentTypes: types.map((type) => ({
        name: type.name,
        label: type.label,
        labelPlural: type.label_plural,
        entryCount: type.entry_count,
      })),
    });
  } catch (err) {
    sendUpstream(res, err);
  }
});

grimoireRouter.get("/rulesets", dmOrAdmin, async (_req, res) => {
  const client = clientOrReject(res);
  if (!client) return;
  try {
    res.json({ rulesets: await client.rulesets() });
  } catch (err) {
    sendUpstream(res, err);
  }
});

grimoireRouter.get("/browse", dmOrAdmin, async (req, res) => {
  const client = clientOrReject(res);
  if (!client) return;
  const page = positiveInt(req.query.page, 1);
  const pageSize = Math.min(200, positiveInt(req.query.pageSize, 50));
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 200) : "";
  const source = typeof req.query.source === "string" ? req.query.source.trim() : "";
  const rulesetId = typeof req.query.rulesetId === "string" ? req.query.rulesetId.trim() : "";
  try {
    if (rulesetId) {
      assertPathToken(rulesetId, "Ruleset");
      const contentType = typeof req.query.contentType === "string" && req.query.contentType.trim()
        ? assertPathToken(req.query.contentType, "Content type")
        : undefined;
      const all = await client.rulesetEntries(rulesetId, contentType);
      const filtered = source ? all.filter((entry) => sourceMatches(entry.source, entry.ruleset_name, source)) : all;
      const start = (page - 1) * pageSize;
      res.json({
        entries: filtered.slice(start, start + pageSize).map(slimEntry),
        total: filtered.length,
        page,
        pageSize,
        sourceFiltered: source !== "",
      });
      return;
    }
    const schemaId = requiredToken(req.query.schemaId, "Schema", res);
    if (!schemaId) return;
    const contentType = requiredToken(req.query.contentType, "Content type", res);
    if (!contentType) return;
    const pageResult = await client.browse(schemaId, contentType, { search, page, pageSize });
    const entries = source
      ? pageResult.entries.filter((entry) => sourceMatches(entry.source, entry.ruleset_name, source))
      : pageResult.entries;
    res.json({
      entries: entries.map(slimEntry),
      total: pageResult.total,
      page: pageResult.page,
      pageSize: pageResult.page_size,
      sourceFiltered: source !== "",
    });
  } catch (err) {
    if (err instanceof GrimoireUrlError) {
      res.status(400).json({ error: err.message });
      return;
    }
    sendUpstream(res, err);
  }
});

const idsBody = z.object({
  schemaId: z.string().trim().min(1).max(80),
  entryIds: idList,
}).strict();

grimoireRouter.post("/preview", dmOrAdmin, async (req, res) => {
  const client = clientOrReject(res);
  if (!client) return;
  const parsed = idsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  try {
    const schemaId = assertPathToken(parsed.data.schemaId, "Schema");
    const entryIds = parsed.data.entryIds.map(assertEntryId);
    const items = await previewGrimoireEntries(client, schemaId, entryIds);
    res.json({ items });
  } catch (err) {
    if (err instanceof GrimoireUrlError) {
      res.status(400).json({ error: err.message });
      return;
    }
    sendUpstream(res, err);
  }
});

const importBody = idsBody.extend({
  autoApprove: z.boolean().optional(),
});

grimoireRouter.post("/import", dmOrAdmin, async (req, res) => {
  const client = clientOrReject(res);
  if (!client) return;
  const parsed = importBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  const user = findUserById(req.authUserId!);
  const isAdmin = user?.role === "admin";
  const stored = getGrimoireSecrets();
  const autoApprove = isAdmin && (parsed.data.autoApprove ?? stored.autoApprove);
  try {
    const schemaId = assertPathToken(parsed.data.schemaId, "Schema");
    const entryIds = parsed.data.entryIds.map(assertEntryId);
    const results = await importGrimoireEntries({
      client,
      schemaId,
      entryIds,
      userId: req.authUserId!,
      autoApprove,
    });
    res.json({ results });
  } catch (err) {
    if (err instanceof GrimoireUrlError) {
      res.status(400).json({ error: err.message });
      return;
    }
    sendUpstream(res, err);
  }
});

function clientOrReject(res: import("express").Response): GrimoireClient | null {
  const secrets = getGrimoireSecrets();
  if (!secrets.baseUrl || !secrets.apiKey) {
    res.status(400).json({ error: "Grimoire is not configured. An admin can connect it under Admin → Settings." });
    return null;
  }
  return new GrimoireClient(secrets.baseUrl, secrets.apiKey);
}

function requiredToken(value: unknown, label: string, res: import("express").Response): string | null {
  if (typeof value !== "string" || !value.trim()) {
    res.status(400).json({ error: `${label} is required.` });
    return null;
  }
  try {
    return assertPathToken(value, label);
  } catch (err) {
    res.status(400).json({ error: err instanceof GrimoireUrlError ? err.message : `Invalid ${label}.` });
    return null;
  }
}

function optionalToken(value: unknown, label: string, res: import("express").Response): string | null | undefined {
  if (value == null || value === "") return "";
  if (typeof value !== "string") {
    res.status(400).json({ error: `Invalid ${label}.` });
    return undefined;
  }
  try {
    return assertPathToken(value, label);
  } catch (err) {
    res.status(400).json({ error: err instanceof GrimoireUrlError ? err.message : `Invalid ${label}.` });
    return undefined;
  }
}

function positiveInt(value: unknown, fallback: number): number {
  const n = typeof value === "string" ? Number(value) : typeof value === "number" ? value : NaN;
  if (!Number.isInteger(n) || n < 1) return fallback;
  return n;
}

function sourceMatches(source: string | undefined, rulesetName: string | null | undefined, want: string): boolean {
  const needle = want.toLowerCase();
  return (source ?? "").toLowerCase() === needle || (rulesetName ?? "").toLowerCase() === needle;
}

function slimEntry(entry: import("../services/grimoire/client.js").GrimoireEntry) {
  return {
    entryId: entry.entry_id,
    source: entry.source ?? "",
    name: entry.name,
    contentType: entry.content_type,
    ruleset: entry.ruleset === true,
    rulesetName: entry.ruleset_name ?? "",
    summary: entrySummary(entry),
  };
}

function sendUpstream(res: import("express").Response, err: unknown) {
  if (err instanceof GrimoireHttpError) {
    const status = err.status === 401 || err.status === 403 ? 502 : err.status >= 400 ? 502 : 502;
    res.status(status).json({ error: err.message });
    return;
  }
  if (err instanceof GrimoireUrlError) {
    res.status(400).json({ error: err.message });
    return;
  }
  throw err;
}
