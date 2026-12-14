import { Router } from "express";
import { eq } from "drizzle-orm";
import {
  auditCharacter,
  characterProposalSchema,
  npcDraftSchema,
  STUDIO_SECTIONS,
  type StudioSection,
} from "shared";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { db } from "../db/client.js";
import { studioGenerations, studioImages } from "../db/schema.js";
import { LlmError } from "../services/llm/client.js";
import { ComfyCancelled, ComfyUnavailable, generateComfyImage } from "../services/comfy/client.js";
import { campaignContentPolicy, getAiSecrets, setCampaignContentPolicy } from "../services/settings.service.js";
import { listCampaignsForUser, listAllCampaigns, getMembership } from "../services/campaigns.service.js";
import { isGlobalAdmin, findUserById } from "../services/users.service.js";
import { createCharacter, getCharacter } from "../services/characters.service.js";
import { createNpc } from "../services/npcs.service.js";
import {
  catalogFor,
  imageRequestFromDescription,
  listHistory,
  listImages,
  proposeCharacter,
  proposeNpcs,
  rerollSection,
  reviewCharacter,
  subjectFromProposal,
} from "../services/studio/generate.js";
import { activeWorkflow, comfyConnection } from "../services/comfy/runtime.js";
import {
  assignLibraryImage,
  deleteLibraryImages,
  deleteUnusedLibraryImages,
  getLibraryImage,
  indexImageBuffer,
  libraryTargets,
  listLibrary,
  openStudioImageFile,
  ownedStudioImage,
  updateLibraryMeta,
  type LibraryKind,
} from "../services/studio/library.js";

export const studioRouter = Router();
studioRouter.use(requireAuth);

const slow = rateLimit({
  name: "studio-ai",
  windowMs: 60_000,
  max: 8,
  key: (req) => `studio:${req.authUserId ?? "anon"}`,
  message: "Too many studio generations at once. Wait a moment and try again.",
});

function canRunNpcs(userId: number): boolean {
  const user = findUserById(userId);
  if (user?.role === "admin" || user?.role === "dm") return true;
  return listCampaignsForUser(userId).some((campaign) => campaign.role === "dm");
}

function dmCampaigns(userId: number) {
  const rows = isGlobalAdmin(userId) ? listAllCampaigns() : listCampaignsForUser(userId).filter((campaign) => campaign.role === "dm");
  return rows.map((campaign) => ({ id: campaign.id, name: campaign.name, contentPolicy: campaignContentPolicy(campaign.id) }));
}

studioRouter.get("/status", (req, res) => {
  const settings = getAiSecrets();
  res.json({
    llm: settings.llmUrl.trim() !== "" && settings.llmModel.trim() !== "",
    comfy: settings.comfyUrl.trim() !== "",
    npcs: canRunNpcs(req.authUserId!),
    campaigns: dmCampaigns(req.authUserId!),
  });
});

studioRouter.put("/campaigns/:id/content", async (req, res) => {
  const campaignId = Number(req.params.id);
  const membership = getMembership(campaignId, req.authUserId!);
  if (!Number.isInteger(campaignId) || (membership?.role !== "dm" && !isGlobalAdmin(req.authUserId!))) {
    res.status(403).json({ error: "Only a campaign DM can set the content sources." });
    return;
  }
  const policy = req.body?.contentPolicy;
  if (!["srd", "srd-and-homebrew", "homebrew", "homebrew-preferred"].includes(policy)) {
    res.status(400).json({ error: "Unknown content policy." });
    return;
  }
  res.json({ contentPolicy: await setCampaignContentPolicy(campaignId, policy) });
});

studioRouter.get("/history", (req, res) => {
  res.json({ generations: listHistory(req.authUserId!), images: listImages(req.authUserId!) });
});

studioRouter.post("/characters/review", async (req, res) => {
  res.json({ audit: await reviewCharacter(req.body?.proposal ?? req.body, req.authUserId) });
});

studioRouter.post("/characters/stream", slow, async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.flushHeaders?.();
  const ctrl = new AbortController();
  // Abort on CLIENT disconnect. Note: on modern Node, the *request* stream closes as
  // soon as the JSON body is parsed, so listening on `req` would abort generation
  // immediately; `res` closes only when the connection (or the reply) ends.
  const onClose = () => {
    if (!res.writableEnded) ctrl.abort();
  };
  res.on("close", onClose);
  const send = (event: string, data: unknown) => {
    if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  try {
    const audit = await proposeCharacter(req.body, {
      signal: ctrl.signal,
      userId: req.authUserId,
      onToken: (token) => send("token", { token }),
    });
    send("result", { audit });
  } catch (err) {
    const cancelled = ctrl.signal.aborted || (err instanceof LlmError && err.status === 499);
    send(cancelled ? "cancelled" : "error", { error: err instanceof Error ? err.message : "Generation failed" });
  } finally {
    res.off("close", onClose);
    res.end();
  }
});

studioRouter.post("/characters/reroll", slow, async (req, res) => {
  const section = req.body?.section as StudioSection;
  if (!STUDIO_SECTIONS.includes(section)) {
    res.status(400).json({ error: "Unknown section" });
    return;
  }
  try {
    const audit = await rerollSection({ proposal: req.body?.proposal, section, concept: req.body?.concept, userId: req.authUserId });
    res.json({ audit });
  } catch (err) {
    sendLlmError(res, err);
  }
});

studioRouter.post("/characters/commit", async (req, res) => {
  const policy = req.body?.proposal?.contentPolicy ?? "srd-and-homebrew";
  const audit = auditCharacter(req.body?.proposal, catalogFor(req.authUserId!, policy));
  if (!audit.legal || !audit.sheet || !audit.proposal) {
    res.status(400).json({ error: "This character still breaks the rules.", audit });
    return;
  }
  const campaignId = typeof req.body?.campaignId === "number" ? req.body.campaignId : null;
  if (campaignId !== null && !getMembership(campaignId, req.authUserId!) && !isGlobalAdmin(req.authUserId!)) {
    res.status(403).json({ error: "You are not in that campaign." });
    return;
  }
  const { createCustomContent, approveCustomContent } = await import("../services/customContent.service.js");
  const savedHomebrew = [];
  for (const draft of audit.homebrewToSave) {
    const created = await createCustomContent(req.authUserId!, draft.kind, "dnd5e", draft.name, draft.data);
    if (isGlobalAdmin(req.authUserId!)) await approveCustomContent(created.id, req.authUserId!);
    savedHomebrew.push({ id: created.id, name: draft.name, kind: draft.kind, status: isGlobalAdmin(req.authUserId!) ? "approved" : "pending" });
  }
  const character = await createCharacter(req.authUserId!, {
    campaignId,
    name: audit.proposal.name,
    system: "dnd5e",
    hpCurrent: audit.hpMax,
    hpMax: audit.hpMax,
    notes: audit.appearance || null,
    backstory: audit.backstory || null,
    sheetData: audit.sheet,
  });
  const imageId = Number(req.body?.portraitImageId);
  if (Number.isInteger(imageId)) {
    assignLibraryImage(req.authUserId!, imageId, "character", character.id);
  }
  res.status(201).json({ character: await getCharacter(character.id), audit, homebrew: savedHomebrew });
});

studioRouter.post("/npcs", slow, async (req, res) => {
  if (!canRunNpcs(req.authUserId!)) {
    res.status(403).json({ error: "NPC generation is for DMs." });
    return;
  }
  const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
  if (prompt.length < 2) {
    res.status(400).json({ error: "Describe the NPCs you want." });
    return;
  }
  try {
    const result = await proposeNpcs({
      prompt,
      count: Number(req.body?.count) || 1,
      statMode: req.body?.statMode,
      cr: req.body?.cr,
      monster: req.body?.monster,
      userId: req.authUserId,
      contentPolicy: req.body?.contentPolicy,
    });
    db.insert(studioGenerations)
      .values({
        userId: req.authUserId!,
        kind: "npc",
        prompt: prompt.slice(0, 2000),
        resultJson: JSON.stringify({ count: result.drafts.length, names: result.drafts.map((draft) => draft.name) }),
        status: "complete",
      })
      .run();
    res.json(result);
  } catch (err) {
    sendLlmError(res, err);
  }
});

studioRouter.post("/npcs/save-monster", async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const block = req.body?.statBlock;
  if (!name || !block || typeof block.hp !== "number" || typeof block.ac !== "number") {
    res.status(400).json({ error: "A name and a stat block are required." });
    return;
  }
  const { createCustomContent, approveCustomContent } = await import("../services/customContent.service.js");
  const data = {
    size: "Medium",
    type: "humanoid",
    alignment: "any",
    cr: Number(block.cr) || 0,
    ac: block.ac,
    hp: block.hp,
    str: block.abilities?.str ?? 10,
    dex: block.abilities?.dex ?? 10,
    con: block.abilities?.con ?? 10,
    int: block.abilities?.int ?? 10,
    wis: block.abilities?.wis ?? 10,
    cha: block.abilities?.cha ?? 10,
    actions: [{ name: "Attack", desc: String(block.actions ?? "") }],
  };
  const created = await createCustomContent(req.authUserId!, "monster", "dnd5e", name, data);
  if (isGlobalAdmin(req.authUserId!)) await approveCustomContent(created.id, req.authUserId!);
  res.status(201).json({ id: created.id, status: isGlobalAdmin(req.authUserId!) ? "approved" : "pending" });
});

studioRouter.post("/npcs/save", async (req, res) => {
  const campaignId = Number(req.body?.campaignId);
  const membership = Number.isInteger(campaignId) ? getMembership(campaignId, req.authUserId!) : undefined;
  if (!Number.isInteger(campaignId) || (membership?.role !== "dm" && !isGlobalAdmin(req.authUserId!))) {
    res.status(403).json({ error: "Only a campaign DM can save these NPCs." });
    return;
  }
  const drafts = Array.isArray(req.body?.drafts) ? req.body.drafts.slice(0, 8) : [];
  const portraitImageIds = Array.isArray(req.body?.portraitImageIds) ? req.body.portraitImageIds : [];
  const saved = [];
  for (let index = 0; index < drafts.length; index += 1) {
    const parsed = npcDraftSchema.safeParse(drafts[index]);
    if (!parsed.success) continue;
    const npc = await createNpc(campaignId, parsed.data);
    const imageId = Number(portraitImageIds[index]);
    if (Number.isInteger(imageId) && imageId > 0) {
      assignLibraryImage(req.authUserId!, imageId, "npc", npc.id);
    }
    saved.push(npc);
  }
  res.status(201).json({ npcs: saved });
});

studioRouter.post("/images/stream", slow, async (req, res) => {
  const connection = comfyConnection();
  if (!connection || !connection.checkpoint) {
    res.status(503).json({ error: "ComfyUI is not configured." });
    return;
  }
  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
  if (!subject) {
    res.status(400).json({ error: "Write an image prompt first." });
    return;
  }
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.flushHeaders?.();
  const ctrl = new AbortController();
  // Abort on CLIENT disconnect (see /characters/stream: `req` closes as soon as
  // the body is parsed on modern Node, so it can't be the disconnect signal).
  const onClose = () => {
    if (!res.writableEnded) ctrl.abort();
  };
  res.on("close", onClose);
  const send = (event: string, data: unknown) => {
    if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const count = Math.min(4, Math.max(1, Number(req.body?.count) || 1));
  const built = imageRequestFromDescription({
    subject,
    styleId: req.body?.styleId,
    extra: req.body?.extra,
    negative: req.body?.negative,
    width: Number(req.body?.width),
    height: Number(req.body?.height),
  });
  const requestedCampaign = Number(req.body?.campaignId);
  const campaignId =
    Number.isInteger(requestedCampaign) && (getMembership(requestedCampaign, req.authUserId!) || isGlobalAdmin(req.authUserId!))
      ? requestedCampaign
      : null;
  const workflow = activeWorkflow();
  try {
    const ids: number[] = [];
    for (let index = 0; index < count; index += 1) {
      const seed = Number.isInteger(req.body?.seed) ? Number(req.body.seed) + index : Math.floor(Math.random() * 2 ** 52);
      const buffer = await generateComfyImage({
        connection,
        signal: ctrl.signal,
        onProgress: (progress) => send("progress", { index, ...progress }),
        values: {
          positive: built.positive,
          negative: built.negative,
          seed,
          width: built.width,
          height: built.height,
          steps: Math.min(60, Math.max(1, Number(req.body?.steps) || 30)),
          checkpoint: connection.checkpoint,
        },
      });
      const row = indexImageBuffer({
        userId: req.authUserId!,
        buffer,
        prompt: built.positive,
        negativePrompt: built.negative,
        seed,
        style: built.styleId,
        checkpoint: connection.checkpoint,
        workflow: workflow.source,
        feature: imageFeature(req.body?.feature),
        campaignId,
      });
      ids.push(row.id);
      send("image", { id: row.id, seed, style: built.styleId });
    }
    const generation = db
      .insert(studioGenerations)
      .values({
        userId: req.authUserId!,
        kind: "image",
        prompt: built.positive.slice(0, 2000),
        resultJson: JSON.stringify({ ids }),
        status: "complete",
      })
      .returning()
      .get();
    for (const id of ids) {
      db.update(studioImages).set({ generationId: generation.id }).where(eq(studioImages.id, id)).run();
    }
    send("done", { ids, positive: built.positive, negative: built.negative });
  } catch (err) {
    const cancelled = ctrl.signal.aborted || err instanceof ComfyCancelled;
    send(cancelled ? "cancelled" : "error", { error: err instanceof ComfyUnavailable ? err.message : err instanceof Error ? err.message : "Image generation failed" });
  } finally {
    res.off("close", onClose);
    res.end();
  }
});

studioRouter.get("/library", (req, res) => {
  const kindRaw = typeof req.query.kind === "string" ? req.query.kind : "all";
  const kind: LibraryKind = kindRaw === "character" || kindRaw === "npc" || kindRaw === "monster" || kindRaw === "unused" ? kindRaw : "all";
  const campaignId = Number(req.query.campaignId);
  res.json(
    listLibrary(req.authUserId!, {
      kind,
      sort: req.query.sort === "oldest" ? "oldest" : "newest",
      q: typeof req.query.q === "string" ? req.query.q : "",
      favorite: req.query.favorite === "1" || req.query.favorite === "true",
      campaignId: Number.isInteger(campaignId) ? campaignId : null,
    }),
  );
});

studioRouter.get("/library/targets", (req, res) => {
  res.json(libraryTargets(req.authUserId!));
});

studioRouter.post("/library/delete", (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter((id: number) => Number.isInteger(id)).slice(0, 200) : [];
  if (ids.length === 0) {
    res.status(400).json({ error: "Choose at least one image." });
    return;
  }
  res.json(deleteLibraryImages(req.authUserId!, ids));
});

studioRouter.post("/library/delete-unused", (req, res) => {
  res.json(deleteUnusedLibraryImages(req.authUserId!));
});

studioRouter.get("/library/:id", (req, res) => {
  const image = getLibraryImage(req.authUserId!, Number(req.params.id));
  if (!image) {
    res.status(404).json({ error: "Image not found." });
    return;
  }
  res.json({ image });
});

studioRouter.patch("/library/:id", (req, res) => {
  if (req.body?.tags !== undefined && !Array.isArray(req.body.tags)) {
    res.status(400).json({ error: "Tags must be a list of words." });
    return;
  }
  const image = updateLibraryMeta(req.authUserId!, Number(req.params.id), {
    favorite: typeof req.body?.favorite === "boolean" ? req.body.favorite : undefined,
    tags: Array.isArray(req.body?.tags) ? req.body.tags.map(String) : undefined,
  });
  if (!image) {
    res.status(404).json({ error: "Image not found." });
    return;
  }
  res.json({ image });
});

studioRouter.post("/library/:id/assign", (req, res) => {
  const entityType = req.body?.entityType;
  if (entityType !== "character" && entityType !== "npc" && entityType !== "monster") {
    res.status(400).json({ error: "Choose a character, NPC, or custom monster." });
    return;
  }
  const result = assignLibraryImage(req.authUserId!, Number(req.params.id), entityType, Number(req.body?.entityId));
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ image: getLibraryImage(req.authUserId!, Number(req.params.id)) });
});

studioRouter.delete("/library/:id", (req, res) => {
  const result = deleteLibraryImages(req.authUserId!, [Number(req.params.id)]);
  if (result.deleted.length === 0) {
    res.status(404).json({ error: "Image not found." });
    return;
  }
  res.json(result);
});

studioRouter.get("/images/:id", (req, res) => {
  const image = ownedStudioImage(req.authUserId!, Number(req.params.id));
  if (!image) {
    res.status(404).end();
    return;
  }
  const file = openStudioImageFile(image.filename);
  if (!file) {
    res.status(404).end();
    return;
  }
  if (req.query.download === "1") {
    res.setHeader("Content-Disposition", `attachment; filename="${image.filename}"`);
  }
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.sendFile(file);
});

studioRouter.post("/images/:id/character/:characterId", async (req, res) => {
  const result = assignLibraryImage(req.authUserId!, Number(req.params.id), "character", Number(req.params.characterId));
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ character: await getCharacter(Number(req.params.characterId)) });
});

studioRouter.post("/images/:id/npc/:npcId", async (req, res) => {
  const result = assignLibraryImage(req.authUserId!, Number(req.params.id), "npc", Number(req.params.npcId));
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ ok: true });
});

studioRouter.post("/prompt", (req, res) => {
  const proposal = characterProposalSchema.safeParse(req.body?.proposal);
  const subject = proposal.success
    ? subjectFromProposal(proposal.data)
    : typeof req.body?.subject === "string"
      ? req.body.subject
      : "";
  const built = imageRequestFromDescription({ subject, styleId: req.body?.styleId, extra: req.body?.extra });
  res.json(built);
});

function imageFeature(value: unknown): "character" | "npc" | "image" | "monster" {
  if (value === "character" || value === "npc" || value === "monster") return value;
  return "image";
}

function sendLlmError(res: import("express").Response, err: unknown) {
  if (err instanceof LlmError) {
    res.status(err.status === 499 ? 499 : err.status >= 400 && err.status < 600 ? err.status : 502).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: err instanceof Error ? err.message : "Generation failed" });
}
