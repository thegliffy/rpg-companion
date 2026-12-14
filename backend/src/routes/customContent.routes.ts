import { Router } from "express";
import {
  createCustomContentSchema,
  updateCustomContentSchema,
  importCustomContentSchema,
  customContentDataSchemaFor as dataSchemaFor,
  CUSTOM_CONTENT_TYPES_BY_SYSTEM,
} from "shared";
import type { BookSource, CustomContentType } from "shared";
import { requireAuth, requireGlobalRole, requireAdmin } from "../middleware/auth.js";
import { requireCustomContentOwnerOrManager } from "../middleware/customContent.js";
import { describeSchemaIssues } from "../lib/schemaErrors.js";
import {
  createCustomContent,
  getCustomContent,
  listVisibleCustomContent,
  listPendingCustomContent,
  listAllCustomContent,
  updateCustomContent,
  approveCustomContent,
  unapproveCustomContent,
  deleteCustomContent,
  importCustomContentBatch,
} from "../services/customContent.service.js";
import { findDuplicateContent } from "../services/contentDedupe.service.js";
import { generateImage, AiUnavailableError } from "../services/ai.service.js";
import { saveGeneratedImage, portraitFilePath, mimeTypeForFilename } from "../lib/portraits.js";
import { DEFAULT_NEGATIVE_PROMPT } from "shared";
import { attachStudioUse, indexImageBuffer } from "../services/studio/library.js";
import { getAiSecrets } from "../services/settings.service.js";
import { rateLimit } from "../middleware/rateLimit.js";
import fs from "node:fs";

export const customContentRouter = Router();

customContentRouter.use(requireAuth);

// Static routes first, before the /:id param routes.
customContentRouter.get("/pending", requireAdmin, (_req, res) => {
  res.json({ items: listPendingCustomContent() });
});

// Site-wide, every item regardless of status or owner (moved from /api/admin/content) -- DM or
// admin, matching requireCustomContentOwnerOrManager's "any DM/admin can manage any item" below.
customContentRouter.get("/all", requireGlobalRole("dm", "admin"), (_req, res) => {
  res.json({ items: listAllCustomContent() });
});

// Candidate near-duplicate pairs (name similarity and/or mechanically-identical data), same
// dm/admin gating as /all -- a companion view to that table, not an approval-only concern.
customContentRouter.get("/duplicates", requireGlobalRole("dm", "admin"), (_req, res) => {
  res.json({ pairs: findDuplicateContent() });
});

customContentRouter.get("/", (req, res) => {
  res.json({ items: listVisibleCustomContent(req.authUserId!) });
});

customContentRouter.post("/", requireGlobalRole("dm", "admin"), async (req, res) => {
  const parsed = createCustomContentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  if (!CUSTOM_CONTENT_TYPES_BY_SYSTEM[parsed.data.system].includes(parsed.data.type)) {
    res.status(400).json({ error: `"${parsed.data.type}" is not a valid custom-content type for ${parsed.data.system}` });
    return;
  }

  const dataSchema = dataSchemaFor(parsed.data.type);
  const dataParsed = dataSchema.safeParse(parsed.data.data);
  if (!dataParsed.success) {
    res.status(400).json({
      error: "Invalid data",
      messages: describeSchemaIssues(dataSchema, dataParsed.error.issues),
      issues: dataParsed.error.issues,
    });
    return;
  }

  const created = await createCustomContent(
    req.authUserId!,
    parsed.data.type,
    parsed.data.system,
    parsed.data.name,
    dataParsed.data,
    parsed.data.bookSource,
  );
  res.status(201).json({ item: getCustomContent(created.id) });
});

// Bulk upload (#123) -- static route, must stay above the /:id routes below.
customContentRouter.post("/import", requireGlobalRole("dm", "admin"), async (req, res) => {
  const parsed = importCustomContentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  const results = await importCustomContentBatch(req.authUserId!, parsed.data.system, parsed.data.items);
  res.json({ results });
});

// Single-item fetch with the full `data` payload (#134) -- same owner-or-manager gate as
// PATCH/DELETE below, since a pending item that's neither the requester's own nor approved
// shouldn't be fetchable just by guessing an id. Needed so a DM/admin can open the full editor
// for an item that only shows up in their site-wide summary list (GET /all above), not the
// approved-plus-own-pending set GET / already returns.
customContentRouter.get("/:id", requireCustomContentOwnerOrManager, (req, res) => {
  res.json({ item: getCustomContent(req.customContentRow!.id) });
});

customContentRouter.patch("/:id", requireCustomContentOwnerOrManager, async (req, res) => {
  const parsed = updateCustomContentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const updates: { name?: string; data?: unknown; bookSource?: BookSource | null } = { name: parsed.data.name };
  if (parsed.data.bookSource !== undefined) updates.bookSource = parsed.data.bookSource;
  if (parsed.data.data !== undefined) {
    const patchSchema = dataSchemaFor(req.customContentRow!.type as CustomContentType);
    const dataParsed = patchSchema.safeParse(parsed.data.data);
    if (!dataParsed.success) {
      res.status(400).json({
        error: "Invalid data",
        messages: describeSchemaIssues(patchSchema, dataParsed.error.issues),
        issues: dataParsed.error.issues,
      });
      return;
    }
    updates.data = dataParsed.data;
  }

  const updated = await updateCustomContent(req.customContentRow!.id, updates);
  res.json({ item: getCustomContent(updated.id) });
});

customContentRouter.delete("/:id", requireCustomContentOwnerOrManager, async (req, res) => {
  await deleteCustomContent(req.customContentRow!.id);
  res.status(204).send();
});

customContentRouter.post("/:id/approve", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }

  const updated = await approveCustomContent(id, req.authUserId!);
  if (!updated) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json({ item: getCustomContent(updated.id) });
});

// Reverses approve (#131) -- e.g. an item shouldn't have been published yet. The frontend is
// responsible for warning that anything already resolving custom-${id} against this item (a
// spell's srdId, a background's grantedFeats, a race trait's grantedSpells) stops resolving for
// everyone but the author the moment it leaves "approved".
customContentRouter.post("/:id/unapprove", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }

  const updated = await unapproveCustomContent(id);
  if (!updated) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json({ item: getCustomContent(updated.id) });
});

// --- Generated art ---------------------------------------------------------------------------
// ComfyUI txt2img conditioned on the item's own name/type/description. Same rate limiter
// namespace as the character AI Studio.

const aiLimit = rateLimit({ name: "ai-generate", windowMs: 60_000, max: 6 });

function buildContentArtPrompt(row: { type: string; name: string; data: unknown }, instructions?: string): string {
  const data = (row.data ?? {}) as Record<string, unknown>;
  const desc = typeof data.description === "string" ? data.description : "";
  const parts = [
    `${row.type} card art: ${row.name}`,
    desc ? `description: ${desc.slice(0, 300)}` : "",
    instructions ?? "",
    "detailed fantasy illustration, painted, dramatic lighting, high detail",
  ]
    .filter(Boolean)
    .join(", ");
  return parts;
}

customContentRouter.post("/:id/generate-art", requireCustomContentOwnerOrManager, aiLimit, async (req, res, next) => {
  const instructions = typeof req.body?.instructions === "string" ? req.body.instructions.trim().slice(0, 500) : "";
  const row = req.customContentRow!;
  try {
    const prompt = buildContentArtPrompt(row, instructions || undefined);
    const buffer = await generateImage(prompt);
    const filename = saveGeneratedImage(`content-${row.id}`, buffer);
    await updateCustomContent(row.id, { imageFilename: filename });
    const secrets = getAiSecrets();
    const image = indexImageBuffer({
      userId: req.authUserId!,
      buffer,
      prompt,
      negativePrompt: DEFAULT_NEGATIVE_PROMPT,
      style: "painted",
      checkpoint: secrets.comfyCheckpoint,
      workflow: "default",
      feature: row.type === "monster" ? "monster" : "image",
    });
    if (row.type === "monster") attachStudioUse(image.id, "monster", row.id);
    res.status(201).json({ content: getCustomContent(row.id) });
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

customContentRouter.get("/:id/image", requireCustomContentOwnerOrManager, (req, res) => {
  const filename = req.customContentRow!.imageFilename;
  if (!filename) {
    res.status(404).json({ error: "No image" });
    return;
  }
  const filePath = portraitFilePath(filename);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: "No image" });
    return;
  }
  res.setHeader("Content-Type", mimeTypeForFilename(filename));
  res.setHeader("Cache-Control", "private, max-age=60");
  fs.createReadStream(filePath).pipe(res);
});
