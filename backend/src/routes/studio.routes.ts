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
import { comfyConnection } from "../services/comfy/runtime.js";
import { campaignContentPolicy, getAiSecrets, setCampaignContentPolicy } from "../services/settings.service.js";
import { listCampaignsForUser, listAllCampaigns, getMembership } from "../services/campaigns.service.js";
import { isGlobalAdmin, findUserById } from "../services/users.service.js";
import { createCharacter, getCharacter, setCharacterPortrait } from "../services/characters.service.js";
import { createNpc, getNpcRow, updateNpc } from "../services/npcs.service.js";
import { savePortrait, portraitFilePath } from "../lib/portraits.js";
import fs from "node:fs";
import {
  catalogFor,
  imageRequestFromDescription,
  listHistory,
  listImages,
  llmEndpoint,
  proposeCharacter,
  proposeNpcs,
  rerollSection,
  reviewCharacter,
  subjectFromProposal,
} from "../services/studio/generate.js";
import { saveStudioImage, studioImagePath } from "../services/studio/images.js";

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
    const image = ownedImage(req.authUserId!, imageId);
    if (image) {
      const filename = savePortrait(character.id, fs.readFileSync(studioImagePath(image.filename)));
      await setCharacterPortrait(character.id, filename);
    }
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
  const saved = [];
  for (const draft of drafts) {
    const parsed = npcDraftSchema.safeParse(draft);
    if (!parsed.success) continue;
    saved.push(await createNpc(campaignId, parsed.data));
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
      const filename = saveStudioImage(buffer);
      const row = db
        .insert(studioImages)
        .values({ userId: req.authUserId!, filename, prompt: built.positive, seed, style: built.styleId })
        .returning()
        .get();
      ids.push(row.id);
      send("image", { id: row.id, seed, style: built.styleId });
    }
    db.insert(studioGenerations)
      .values({
        userId: req.authUserId!,
        kind: "image",
        prompt: built.positive.slice(0, 2000),
        resultJson: JSON.stringify({ ids }),
        status: "complete",
      })
      .run();
    send("done", { ids, positive: built.positive, negative: built.negative });
  } catch (err) {
    const cancelled = ctrl.signal.aborted || err instanceof ComfyCancelled;
    send(cancelled ? "cancelled" : "error", { error: err instanceof ComfyUnavailable ? err.message : err instanceof Error ? err.message : "Image generation failed" });
  } finally {
    res.off("close", onClose);
    res.end();
  }
});

studioRouter.get("/images/:id", (req, res) => {
  const image = ownedImage(req.authUserId!, Number(req.params.id));
  if (!image) {
    res.status(404).end();
    return;
  }
  const file = studioImagePath(image.filename);
  if (!fs.existsSync(file)) {
    res.status(404).end();
    return;
  }
  res.sendFile(file);
});

studioRouter.post("/images/:id/character/:characterId", async (req, res) => {
  const image = ownedImage(req.authUserId!, Number(req.params.id));
  const character = await getCharacter(Number(req.params.characterId));
  if (!image || !character || character.ownerUserId !== req.authUserId) {
    res.status(404).json({ error: "Image or character not found." });
    return;
  }
  const filename = savePortrait(character.id, fs.readFileSync(studioImagePath(image.filename)));
  await setCharacterPortrait(character.id, filename);
  res.json({ character: await getCharacter(character.id), portrait: portraitFilePath(filename) ? true : false });
});

studioRouter.post("/images/:id/npc/:npcId", async (req, res) => {
  const image = ownedImage(req.authUserId!, Number(req.params.id));
  const npc = getNpcRow(Number(req.params.npcId));
  if (!image || !npc) {
    res.status(404).json({ error: "Image or NPC not found." });
    return;
  }
  const membership = getMembership(npc.campaignId, req.authUserId!);
  if (membership?.role !== "dm" && !isGlobalAdmin(req.authUserId!)) {
    res.status(403).json({ error: "Only the DM can set this portrait." });
    return;
  }
  const { saveGeneratedImage } = await import("../lib/portraits.js");
  const filename = saveGeneratedImage(`npc-${npc.id}`, fs.readFileSync(studioImagePath(image.filename)));
  const updated = await updateNpc(npc.id, { imageFilename: filename });
  res.json({ npc: updated });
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

function ownedImage(userId: number, id: number) {
  if (!Number.isInteger(id)) return undefined;
  const row = db.select().from(studioImages).where(eq(studioImages.id, id)).get();
  return row?.userId === userId ? row : undefined;
}

function sendLlmError(res: import("express").Response, err: unknown) {
  if (err instanceof LlmError) {
    res.status(err.status === 499 ? 499 : err.status >= 400 && err.status < 600 ? err.status : 502).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: err instanceof Error ? err.message : "Generation failed" });
}
