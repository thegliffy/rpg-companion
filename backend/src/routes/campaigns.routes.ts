import { Router, type RequestHandler, type NextFunction } from "express";
import {
  createCampaignSchema,
  updateCampaignSchema,
  joinCampaignSchema,
  createNoteSchema,
  startEncounterSchema,
  createCombatantSchema,
  saveEncounterSchema,
  spawnMonstersSchema,
  describeEncounter,
  createRollSchema,
  updateShopSchema,
  createShopItemSchema,
  updateShopItemSchema,
  buyShopItemSchema,
  sellShopItemSchema,
} from "shared";
import { requireAuth, requireGlobalRole } from "../middleware/auth.js";
import { requireCampaignMember, requireDM } from "../middleware/campaign.js";
import {
  createCampaign,
  listCampaignsForUser,
  listAllCampaigns,
  getCampaignDetail,
  updateCampaign,
  regenerateInviteCode,
  joinCampaignByInviteCode,
  deleteCampaign,
  getCampaignOwnerId,
  getCampaignRow,
  getMembership,
  InviteCodeNotFoundError,
  AlreadyMemberError,
} from "../services/campaigns.service.js";
import { listCharactersForCampaign, getCharacter, redactForCampaignMember } from "../services/characters.service.js";
import { createNote, listNotesForCampaign } from "../services/notes.service.js";
import { emitToCampaign } from "../sockets/index.js";
import {
  getActiveEncounterForCampaign,
  startEncounter,
  endEncounter,
  advanceTurn,
  addCombatant,
  spawnMonstersIntoEncounter,
} from "../services/encounters.service.js";
import { createSavedEncounter, deleteSavedEncounter, listSavedEncounters } from "../services/saved-encounters.service.js";
import { createRoll, listRecentRolls, setRollFlavor } from "../services/dice.service.js";
import { generateRollFlavor, AiUnavailableError } from "../services/ai.service.js";
import { InvalidDiceFormulaError } from "../lib/dice.js";
import { parseLimit } from "../lib/pagination.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { isGlobalAdmin } from "../services/users.service.js";
import { createNpcSchema, updateNpcSchema, generateNpcSchema } from "shared";
import { listNpcs, createNpc, updateNpc, deleteNpc, generateNpcProse, generateNpcArt, getNpcRow } from "../services/npcs.service.js";
import { portraitFilePath, mimeTypeForFilename } from "../lib/portraits.js";
import fs from "node:fs";
import {
  getShop,
  updateShop,
  addShopItem,
  updateShopItem,
  deleteShopItem,
  buyItem,
  sellItem,
  ShopClosedError,
  ShopItemNotFoundError,
  OutOfStockError,
  InsufficientFundsError,
  InventoryItemNotFoundError,
  CharacterNotEligibleError,
} from "../services/shops.service.js";

export const campaignsRouter = Router();

campaignsRouter.use(requireAuth);

campaignsRouter.post("/", requireGlobalRole("dm", "admin"), async (req, res) => {
  const parsed = createCampaignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const campaign = await createCampaign(req.authUserId!, parsed.data.name, parsed.data.description);
  res.status(201).json({ campaign });
});

campaignsRouter.get("/", (req, res) => {
  const campaigns = isGlobalAdmin(req.authUserId!)
    ? listAllCampaigns()
    : listCampaignsForUser(req.authUserId!);
  res.json({ campaigns });
});

campaignsRouter.post(
  "/join",
  rateLimit({
    name: "campaign-join",
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: "Too many join attempts, try again later",
  }),
  async (req, res) => {
    const parsed = joinCampaignSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
      return;
    }

    try {
      const campaign = await joinCampaignByInviteCode(req.authUserId!, parsed.data.inviteCode);
      res.status(200).json({ campaign });
    } catch (err) {
      if (err instanceof InviteCodeNotFoundError) {
        res.status(404).json({ error: err.message });
        return;
      }
      if (err instanceof AlreadyMemberError) {
        res.status(409).json({ error: err.message });
        return;
      }
      throw err;
    }
  },
);

campaignsRouter.get("/:id", requireCampaignMember, (req, res) => {
  const detail = getCampaignDetail(req.campaignMembership!.campaignId, req.authUserId!, {
    bypassMembership: isGlobalAdmin(req.authUserId!),
  });
  if (!detail) {
    res.status(404).json({ error: "Campaign not found" });
    return;
  }
  res.json({ campaign: detail });
});

campaignsRouter.patch("/:id", requireDM, async (req, res) => {
  const parsed = updateCampaignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const campaign = await updateCampaign(req.campaignMembership!.campaignId, parsed.data);
  res.json({ campaign });
});

campaignsRouter.delete("/:id", requireCampaignMember, async (req, res) => {
  const campaignId = req.campaignMembership!.campaignId;
  const ownerUserId = getCampaignOwnerId(campaignId);
  if (ownerUserId === null) {
    res.status(404).json({ error: "Campaign not found" });
    return;
  }
  if (ownerUserId !== req.authUserId! && !isGlobalAdmin(req.authUserId!)) {
    res.status(403).json({ error: "Only the campaign owner or an admin can delete this campaign" });
    return;
  }

  await deleteCampaign(campaignId);
  res.status(204).end();
});

campaignsRouter.post("/:id/invite/regenerate", requireDM, async (req, res) => {
  const campaign = await regenerateInviteCode(req.campaignMembership!.campaignId);
  res.json({ inviteCode: campaign.inviteCode });
});

campaignsRouter.get("/:id/characters", requireCampaignMember, (req, res) => {
  const characters = listCharactersForCampaign(req.campaignMembership!.campaignId).map((c) =>
    redactForCampaignMember(c, req.authUserId!, req.campaignMembership!.role),
  );
  res.json({ characters });
});

campaignsRouter.get("/:id/notes", requireCampaignMember, (req, res) => {
  const notes = listNotesForCampaign(req.campaignMembership!.campaignId);
  res.json({ notes });
});

campaignsRouter.post("/:id/notes", requireCampaignMember, async (req, res) => {
  const parsed = createNoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const campaignId = req.campaignMembership!.campaignId;
  const note = await createNote(campaignId, req.authUserId!, parsed.data.title, parsed.data.contentMd);
  emitToCampaign(campaignId, "notes:changed", { noteId: note.id, action: "created" });
  res.status(201).json({ note });
});

campaignsRouter.get("/:id/encounter", requireCampaignMember, (req, res) => {
  const encounter = getActiveEncounterForCampaign(req.campaignMembership!.campaignId);
  res.json({ encounter });
});

campaignsRouter.post("/:id/encounter/start", requireDM, async (req, res) => {
  const parsed = startEncounterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const campaignId = req.campaignMembership!.campaignId;
  const encounter = await startEncounter(campaignId, parsed.data.name);
  emitToCampaign(campaignId, "initiative:updated", encounter);
  res.status(201).json({ encounter });
});

campaignsRouter.post("/:id/encounter/end", requireDM, async (req, res) => {
  const campaignId = req.campaignMembership!.campaignId;
  const active = getActiveEncounterForCampaign(campaignId);
  if (!active) {
    res.status(404).json({ error: "No active encounter" });
    return;
  }

  const encounter = await endEncounter(active.id);
  emitToCampaign(campaignId, "initiative:updated", encounter);
  res.json({ encounter });
});

campaignsRouter.post("/:id/encounter/advance-turn", requireDM, async (req, res) => {
  const campaignId = req.campaignMembership!.campaignId;
  const active = getActiveEncounterForCampaign(campaignId);
  if (!active) {
    res.status(404).json({ error: "No active encounter" });
    return;
  }

  const encounter = await advanceTurn(active.id);
  emitToCampaign(campaignId, "initiative:updated", encounter);
  res.json({ encounter });
});

campaignsRouter.post("/:id/encounter/combatants", requireDM, async (req, res) => {
  const parsed = createCombatantSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const campaignId = req.campaignMembership!.campaignId;
  const active = getActiveEncounterForCampaign(campaignId);
  if (!active) {
    res.status(404).json({ error: "No active encounter" });
    return;
  }

  const encounter = await addCombatant(active.id, parsed.data);
  emitToCampaign(campaignId, "initiative:updated", encounter);
  res.status(201).json({ encounter });
});

campaignsRouter.post("/:id/encounter/spawn", requireDM, async (req, res) => {
  const parsed = spawnMonstersSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const campaignId = req.campaignMembership!.campaignId;
  let active = getActiveEncounterForCampaign(campaignId);
  if (!active) {
    const fallback = parsed.data.monsters.map((monster) => monster.name).join(", ").slice(0, 100);
    active = await startEncounter(campaignId, parsed.data.name ?? (fallback || "Random encounter"));
  }

  const { encounter, rolls } = await spawnMonstersIntoEncounter(active.id, req.authUserId!, parsed.data.monsters);
  for (const roll of rolls) emitToCampaign(campaignId, "roll:created", roll);
  emitToCampaign(campaignId, "initiative:updated", encounter);
  res.status(201).json({ encounter });
});

campaignsRouter.get("/:id/saved-encounters", requireDM, (req, res) => {
  res.json({ encounters: listSavedEncounters(req.campaignMembership!.campaignId) });
});

campaignsRouter.post("/:id/saved-encounters", requireDM, (req, res) => {
  const parsed = saveEncounterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  const name = parsed.data.name ?? describeEncounter(parsed.data.encounter.slots);
  const saved = createSavedEncounter(req.campaignMembership!.campaignId, name || "Random encounter", parsed.data.encounter);
  res.status(201).json({ encounter: saved });
});

campaignsRouter.delete("/:id/saved-encounters/:savedId", requireDM, (req, res) => {
  const savedId = Number(req.params.savedId);
  if (!Number.isInteger(savedId)) {
    res.status(400).json({ error: "Invalid saved encounter id" });
    return;
  }
  const removed = deleteSavedEncounter(req.campaignMembership!.campaignId, savedId);
  if (!removed) {
    res.status(404).json({ error: "Saved encounter not found" });
    return;
  }
  res.status(204).end();
});

campaignsRouter.get("/:id/rolls", requireCampaignMember, (req, res) => {
  const limit = parseLimit(req.query.limit);
  const rolls = listRecentRolls(req.campaignMembership!.campaignId, limit);
  res.json({ rolls });
});

campaignsRouter.post("/:id/rolls", requireCampaignMember, async (req, res) => {
  const parsed = createRollSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const campaignId = req.campaignMembership!.campaignId;
  try {
    let roll = await createRoll(campaignId, req.authUserId!, parsed.data.formula, parsed.data.label);
    // Best-effort narration: a failed/slow LLM must never block or fail the roll itself.
    if (getCampaignRow(campaignId)?.flavorRolls) {
      try {
        const flavor = await generateRollFlavor({
          roller: roll.username,
          label: parsed.data.label,
          formula: roll.formula,
          total: roll.total,
        });
        roll = await setRollFlavor(roll.id, flavor);
      } catch {
        // leave flavor null
      }
    }
    emitToCampaign(campaignId, "roll:created", roll);
    res.status(201).json({ roll });
  } catch (err) {
    if (err instanceof InvalidDiceFormulaError) {
      res.status(400).json({ error: err.message });
      return;
    }
    throw err;
  }
});

campaignsRouter.get("/:id/shop", requireCampaignMember, async (req, res) => {
  const shop = await getShop(req.campaignMembership!.campaignId);
  res.json({ shop });
});

campaignsRouter.patch("/:id/shop", requireDM, async (req, res) => {
  const parsed = updateShopSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  const shop = await updateShop(req.campaignMembership!.campaignId, parsed.data);
  res.json({ shop });
});

campaignsRouter.post("/:id/shop/items", requireDM, async (req, res) => {
  const parsed = createShopItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  const shop = await addShopItem(req.campaignMembership!.campaignId, parsed.data);
  res.status(201).json({ shop });
});

campaignsRouter.patch("/:id/shop/items/:itemId", requireDM, async (req, res) => {
  const itemId = Number(req.params.itemId);
  if (!Number.isInteger(itemId)) {
    res.status(400).json({ error: "Invalid item id" });
    return;
  }
  const parsed = updateShopItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  try {
    const shop = await updateShopItem(req.campaignMembership!.campaignId, itemId, parsed.data);
    res.json({ shop });
  } catch (err) {
    if (err instanceof ShopItemNotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    throw err;
  }
});

campaignsRouter.delete("/:id/shop/items/:itemId", requireDM, async (req, res) => {
  const itemId = Number(req.params.itemId);
  if (!Number.isInteger(itemId)) {
    res.status(400).json({ error: "Invalid item id" });
    return;
  }
  try {
    const shop = await deleteShopItem(req.campaignMembership!.campaignId, itemId);
    res.json({ shop });
  } catch (err) {
    if (err instanceof ShopItemNotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    throw err;
  }
});

campaignsRouter.post("/:id/shop/buy", requireCampaignMember, async (req, res) => {
  const parsed = buyShopItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const character = getCharacter(parsed.data.characterId);
  const isDm = req.campaignMembership!.role === "dm";
  if (!character || (character.ownerUserId !== req.authUserId! && !isDm)) {
    res.status(403).json({ error: "Not authorized to transact for this character" });
    return;
  }

  try {
    const result = await buyItem(req.campaignMembership!.campaignId, parsed.data.characterId, parsed.data.shopItemId);
    res.json(result);
  } catch (err) {
    if (
      err instanceof ShopClosedError ||
      err instanceof ShopItemNotFoundError ||
      err instanceof OutOfStockError ||
      err instanceof InsufficientFundsError ||
      err instanceof CharacterNotEligibleError
    ) {
      res.status(400).json({ error: err.message });
      return;
    }
    throw err;
  }
});

campaignsRouter.post("/:id/shop/sell", requireCampaignMember, async (req, res) => {
  const parsed = sellShopItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const character = getCharacter(parsed.data.characterId);
  const isDm = req.campaignMembership!.role === "dm";
  if (!character || (character.ownerUserId !== req.authUserId! && !isDm)) {
    res.status(403).json({ error: "Not authorized to transact for this character" });
    return;
  }

  try {
    const result = await sellItem(req.campaignMembership!.campaignId, parsed.data.characterId, parsed.data.itemId);
    res.json(result);
  } catch (err) {
    if (
      err instanceof ShopClosedError ||
      err instanceof InventoryItemNotFoundError ||
      err instanceof CharacterNotEligibleError
    ) {
      res.status(400).json({ error: err.message });
      return;
    }
    throw err;
  }
});

// --- NPC roster (DM-only: the roster holds secrets) ----------------------------------------
// CRUD plus AI generation endpoints; generation is rate-limited like the AI Studio.

declare global {
  namespace Express {
    interface Request {
      npcRow?: typeof import("../db/schema.js").npcs.$inferSelect;
    }
  }
}

// Same DM gate as requireDM, but keyed off the NPC's own campaign instead of a :id param.
function requireDmForNpc(req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1], next: NextFunction) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const row = getNpcRow(id);
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const userId = req.authUserId!;
  const membership = getMembership(row.campaignId, userId);
  if (membership?.role !== "dm" && !isGlobalAdmin(userId)) {
    res.status(403).json({ error: "Only the DM can do this" });
    return;
  }
  req.npcRow = row;
  next();
}

const npcAiLimit = rateLimit({ name: "ai-generate", windowMs: 60_000, max: 6 });

campaignsRouter.get("/:id/npcs", requireDM, async (req, res) => {
  res.json({ npcs: listNpcs(req.campaignMembership!.campaignId) });
});

campaignsRouter.post("/:id/npcs", requireDM, async (req, res) => {
  const parsed = createNpcSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  res.status(201).json({ npc: await createNpc(req.campaignMembership!.campaignId, parsed.data) });
});

campaignsRouter.patch("/npcs/:id", requireDmForNpc, async (req, res) => {
  const parsed = updateNpcSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  const npc = await updateNpc(req.npcRow!.id, parsed.data);
  if (!npc) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json({ npc });
});

campaignsRouter.delete("/npcs/:id", requireDmForNpc, async (req, res) => {
  const ok = await deleteNpc(req.npcRow!.id);
  if (!ok) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.status(204).send();
});

campaignsRouter.post("/npcs/:id/generate", requireDmForNpc, npcAiLimit, async (req, res) => {
  const parsed = generateNpcSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  try {
    const npc = await generateNpcProse(req.npcRow!.id, parsed.data.instructions);
    if (!npc) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json({ npc });
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    throw err;
  }
});

campaignsRouter.post("/npcs/:id/initiative", requireDmForNpc, async (req, res) => {
  const row = req.npcRow!;
  let block: { hp?: number; abilities?: { dex?: number } } | null = null;
  if (row.statBlock) {
    try {
      block = JSON.parse(row.statBlock) as { hp?: number; abilities?: { dex?: number } };
    } catch {
      block = null;
    }
  }
  if (!block || typeof block.hp !== "number") {
    res.status(400).json({ error: "This NPC has no stat block to send to initiative." });
    return;
  }
  const campaignId = row.campaignId;
  let active = getActiveEncounterForCampaign(campaignId);
  if (!active) active = await startEncounter(campaignId, row.name);
  const { encounter, rolls } = await spawnMonstersIntoEncounter(active.id, req.authUserId!, [
    { name: row.name, hp: block.hp, dex: block.abilities?.dex ?? 10 },
  ]);
  for (const roll of rolls) emitToCampaign(campaignId, "roll:created", roll);
  emitToCampaign(campaignId, "initiative:updated", encounter);
  res.status(201).json({ encounter });
});

campaignsRouter.post("/npcs/:id/generate-art", requireDmForNpc, npcAiLimit, async (req, res) => {
  const parsed = generateNpcSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  try {
    const npc = await generateNpcArt(req.npcRow!.id, parsed.data.instructions, req.authUserId);
    if (!npc) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json({ npc });
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    throw err;
  }
});

campaignsRouter.get("/npcs/:id/image", requireDmForNpc, (req, res) => {
  const filename = req.npcRow!.imageFilename;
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
