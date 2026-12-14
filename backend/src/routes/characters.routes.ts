import { Router } from "express";
import multer from "multer";
import fs from "node:fs";
import {
  createCharacterSchema,
  updateCharacterSchema,
  attachCharacterSchema,
  SYSTEMS,
  conditionTags,
  buildCharacterExport,
  characterExportFilename,
  importCharacterExport,
} from "shared";
import type { Dnd5eSheetData } from "shared";
import { requireAuth } from "../middleware/auth.js";
import {
  requireCharacterOwnerOrDM,
  requireCharacterOwner,
  requireCharacterViewable,
} from "../middleware/character.js";
import {
  getCharacter,
  createCharacter,
  updateCharacter,
  deleteCharacter,
  listCharactersForOwner,
  setCharacterCampaign,
  setCharacterPortrait,
  mintShareToken,
  revokeShareToken,
  getShareToken,
  redactPrivateNotesIfNotOwner,
  duplicateCharacter,
  CharacterConflictError,
} from "../services/characters.service.js";
import { getMembership } from "../services/campaigns.service.js";
import { isGlobalAdmin } from "../services/users.service.js";
import { buildFacts, generateBackstory, generatePortrait, AiUnavailableError } from "../services/ai.service.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { findActiveCombatantForCharacter, syncCombatantConditions } from "../services/encounters.service.js";
import { emitToCampaign } from "../sockets/index.js";
import {
  ALLOWED_PORTRAIT_MIME_TYPES,
  MAX_PORTRAIT_BYTES,
  savePortrait,
  portraitFilePath,
  mimeTypeForFilename,
} from "../lib/portraits.js";

const portraitUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PORTRAIT_BYTES },
  fileFilter: (_req, file, cb) => {
    cb(null, Object.prototype.hasOwnProperty.call(ALLOWED_PORTRAIT_MIME_TYPES, file.mimetype));
  },
});

export const charactersRouter = Router();

charactersRouter.use(requireAuth);

charactersRouter.get("/", (req, res) => {
  const characters = listCharactersForOwner(req.authUserId!);
  res.json({ characters });
});

charactersRouter.post("/", async (req, res) => {
  const parsed = createCharacterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const campaignId = parsed.data.campaignId ?? null;
  if (campaignId !== null && !getMembership(campaignId, req.authUserId!)) {
    res.status(403).json({ error: "Not a member of that campaign" });
    return;
  }

  const systemDef = SYSTEMS[parsed.data.system];
  const sheetParsed = systemDef.schema.safeParse(parsed.data.sheetData ?? systemDef.emptySheet());
  if (!sheetParsed.success) {
    res.status(400).json({ error: `Invalid ${systemDef.name} sheet data`, issues: sheetParsed.error.issues });
    return;
  }

  const character = await createCharacter(req.authUserId!, {
    ...parsed.data,
    sheetData: sheetParsed.data,
  });
  res.status(201).json({ character });
});

charactersRouter.get("/:id", requireCharacterOwnerOrDM, (req, res) => {
  const character = getCharacter(req.characterRow!.id);
  if (!character) {
    res.status(404).json({ error: "Character not found" });
    return;
  }
  res.json({ character: redactPrivateNotesIfNotOwner(character, req.authUserId!) });
});

charactersRouter.patch("/:id", requireCharacterOwnerOrDM, async (req, res) => {
  const parsed = updateCharacterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const updates: typeof parsed.data = { ...parsed.data };
  const isOwnerRequester = req.characterRow!.ownerUserId === req.authUserId!;

  // Once created, the owner can no longer rename their character or change class/background
  // (identity-defining fields) -- a DM or admin reaching this route as a non-owner can, since
  // requireCharacterOwnerOrDM already gates that. Silently restore rather than reject.
  if (isOwnerRequester && updates.name !== undefined) {
    updates.name = req.characterRow!.name;
  }

  if (updates.sheetData !== undefined) {
    // system is immutable; validate against the stored character's system
    const systemDef = SYSTEMS[req.characterRow!.system as keyof typeof SYSTEMS] ?? SYSTEMS.generic;
    const sheetParsed = systemDef.schema.safeParse(updates.sheetData);
    if (!sheetParsed.success) {
      res.status(400).json({ error: `Invalid ${systemDef.name} sheet data`, issues: sheetParsed.error.issues });
      return;
    }
    updates.sheetData = sheetParsed.data;

    if (req.characterRow!.system === "dnd5e") {
      const existing = JSON.parse(req.characterRow!.sheetData) as Dnd5eSheetData;

      // The DM (not the owner) can edit the rest of the sheet but can never
      // change the owner's private notes — silently restore the stored value.
      // A global admin is exempt from this, same as the view-side redaction.
      if (req.characterRow!.ownerUserId !== req.authUserId! && !isGlobalAdmin(req.authUserId!)) {
        (updates.sheetData as Dnd5eSheetData).privateNotes = existing.privateNotes ?? "";
      }

      // The owner can no longer change class/background once created — same
      // revert-not-reject as the name field above.
      if (isOwnerRequester) {
        (updates.sheetData as Dnd5eSheetData).class = existing.class;
        (updates.sheetData as Dnd5eSheetData).background = existing.background;
      }
    }
  }

  const { expectedUpdatedAt, ...patch } = updates;
  let character;
  try {
    character = await updateCharacter(req.characterRow!.id, patch, { expectedUpdatedAt });
  } catch (err) {
    if (err instanceof CharacterConflictError) {
      // The write did not land. Hand back the row that won so the client can merge without
      // a second read, and without asking the player to reload and lose their edits.
      const current = getCharacter(req.characterRow!.id);
      if (!current) {
        res.status(404).json({ error: "Character not found" });
        return;
      }
      res.status(409).json({
        error: err.message,
        character: redactPrivateNotesIfNotOwner(current, req.authUserId!),
      });
      return;
    }
    throw err;
  }

  // One-way sync: if this 5e character is currently a combatant in its
  // campaign's active encounter, push its condition tags onto that combatant.
  if (character.system === "dnd5e" && character.campaignId !== null && updates.sheetData !== undefined) {
    const combatant = findActiveCombatantForCharacter(character.campaignId, character.id);
    if (combatant) {
      const encounter = await syncCombatantConditions(combatant.id, conditionTags(character.sheetData as Dnd5eSheetData));
      emitToCampaign(character.campaignId, "initiative:updated", encounter);
    }
  }

  res.json({ character: redactPrivateNotesIfNotOwner(character, req.authUserId!) });
});

charactersRouter.delete("/:id", requireCharacterOwnerOrDM, async (req, res) => {
  await deleteCharacter(req.characterRow!.id);
  res.status(204).send();
});

charactersRouter.post("/:id/attach", requireCharacterOwner, async (req, res) => {
  const parsed = attachCharacterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  if (!getMembership(parsed.data.campaignId, req.authUserId!)) {
    res.status(403).json({ error: "Not a member of that campaign" });
    return;
  }

  const character = await setCharacterCampaign(req.characterRow!.id, parsed.data.campaignId);
  res.json({ character });
});

// Owner can detach their character; the DM of the attached campaign can also
// detach it (remove it from their game) via owner-or-DM.
charactersRouter.post("/:id/detach", requireCharacterOwnerOrDM, async (req, res) => {
  const character = await setCharacterCampaign(req.characterRow!.id, null);
  res.json({ character });
});

charactersRouter.post(
  "/:id/portrait",
  requireCharacterOwnerOrDM,
  (req, res, next) => {
    portraitUpload.single("portrait")(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Invalid image upload" });
        return;
      }
      next();
    });
  },
  async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: "No image uploaded, or unsupported image type (jpeg/png/webp/gif only)" });
      return;
    }

    let filename: string;
    try {
      filename = savePortrait(req.characterRow!.id, req.file.buffer, req.file.mimetype);
    } catch (err) {
      // Magic-byte detection failed -- the client declared an allowed MIME type but the actual
      // bytes aren't a supported image (mislabeled/truncated/corrupt file), so this is bad input,
      // not a server error.
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid image upload" });
      return;
    }
    await setCharacterPortrait(req.characterRow!.id, filename);
    // setCharacterPortrait bumps updatedAt -- return the fresh character so the sheet's
    // optimistic-concurrency token stays in sync instead of every later autosave 409ing.
    const character = getCharacter(req.characterRow!.id)!;
    res.status(201).json({ character: redactPrivateNotesIfNotOwner(character, req.authUserId!) });
  },
);

// Share-link management -- owner/DM only. Minting/revoking never touches the public router;
// it only flips the shareToken column that the public router reads.
charactersRouter.post("/:id/share", requireCharacterOwnerOrDM, async (req, res) => {
  const token = await mintShareToken(req.characterRow!.id);
  res.json({ shareToken: token });
});

charactersRouter.get("/:id/share", requireCharacterOwnerOrDM, (req, res) => {
  res.json({ shareToken: getShareToken(req.characterRow!.id) });
});

charactersRouter.delete("/:id/share", requireCharacterOwnerOrDM, async (req, res) => {
  await revokeShareToken(req.characterRow!.id);
  res.status(204).send();
});

charactersRouter.get("/:id/portrait", requireCharacterViewable, (req, res) => {
  const filename = req.characterRow!.portraitFilename;
  if (!filename) {
    res.status(404).json({ error: "No portrait set" });
    return;
  }

  const filePath = portraitFilePath(filename);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: "No portrait set" });
    return;
  }

  res.setHeader("Content-Type", mimeTypeForFilename(filename));
  res.setHeader("Cache-Control", "private, max-age=60");
  fs.createReadStream(filePath).pipe(res);
});

// --- AI generation (owner/DM only, rate-limited per user) -------------------------------
// Both endpoints condition on the character's own sheet facts; `instructions` is an optional
// free-text steering line. Backstory writes the generated prose to the backstory column;
// portrait queues a ComfyUI txt2img job and saves the result through the same storage path as
// manual uploads. These are long-running (LLM completion / GPU queue), hence the generous
// limiter: a handful of generations per minute per user.

const aiLimit = rateLimit({ name: "ai-generate", windowMs: 60_000, max: 6 });

charactersRouter.post("/:id/ai/backstory", requireCharacterOwnerOrDM, aiLimit, async (req, res, next) => {
  const instructions = typeof req.body?.instructions === "string" ? req.body.instructions.trim().slice(0, 500) : "";
  const facts = buildFacts(req.characterRow!, req.characterRow!.sheetData ? JSON.parse(req.characterRow!.sheetData) : undefined);
  try {
    const backstory = await generateBackstory(facts, instructions || undefined);
    const character = await updateCharacter(req.characterRow!.id, { backstory });
    res.json({ backstory, character: redactPrivateNotesIfNotOwner(character, req.authUserId!) });
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

charactersRouter.post("/:id/ai/portrait", requireCharacterOwnerOrDM, aiLimit, async (req, res, next) => {
  const instructions = typeof req.body?.instructions === "string" ? req.body.instructions.trim().slice(0, 500) : "";
  const seed = typeof req.body?.seed === "number" && Number.isInteger(req.body.seed) ? req.body.seed : undefined;
  const facts = buildFacts(req.characterRow!, req.characterRow!.sheetData ? JSON.parse(req.characterRow!.sheetData) : undefined);
  try {
    await generatePortrait(req.characterRow!.id, facts, {
      instructions: instructions || undefined,
      seed,
      userId: req.authUserId,
      campaignId: req.characterRow!.campaignId,
      setPortrait: setCharacterPortrait,
    });
    const character = getCharacter(req.characterRow!.id)!;
    res.status(201).json({ character: redactPrivateNotesIfNotOwner(character, req.authUserId!) });
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Portable backup. Identity, campaign membership, and share links stay on the
// server. Private notes are included only for the owner — a downloaded file
// leaves the account, so another user's notes are blanked even for an admin.
charactersRouter.get("/:id/export", requireCharacterOwnerOrDM, (req, res) => {
  const character = getCharacter(req.characterRow!.id);
  if (!character) {
    res.status(404).json({ error: "Character not found" });
    return;
  }

  const doc = buildCharacterExport(character, {
    includePrivateNotes: character.ownerUserId === req.authUserId,
  });
  const filename = characterExportFilename(character.name);
  res.set({
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "private, no-store",
  });
  res.send(`${JSON.stringify(doc, null, 2)}\n`);
});

charactersRouter.post("/import", async (req, res) => {
  const result = importCharacterExport(req.body);
  if (!result.ok) {
    res.status(400).json({
      error: result.error,
      ...(result.issues && result.issues.length > 0 ? { issues: result.issues } : {}),
    });
    return;
  }

  const character = await createCharacter(req.authUserId!, {
    campaignId: null,
    name: result.character.name,
    system: result.character.system,
    hpCurrent: result.character.hpCurrent,
    hpMax: result.character.hpMax,
    notes: result.character.notes,
    backstory: result.character.backstory,
    sheetData: result.character.sheetData,
  });
  res.status(201).json({ character });
});

charactersRouter.post("/:id/duplicate", requireCharacterOwnerOrDM, async (req, res) => {
  const character = await duplicateCharacter(req.characterRow!.id, req.authUserId!);
  res.status(201).json({ character });
});
