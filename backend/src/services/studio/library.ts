import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../../db/client.js";
import { characters, customContent, npcs, studioGenerations, studioImages, studioImageUses } from "../../db/schema.js";
import { isSafeImageFilename, resolveInsideDir } from "../../lib/safePath.js";
import {
  detectImageMime,
  portraitsDir,
  removeGeneratedImage,
  removePortraitFile,
  saveGeneratedImage,
  savePortrait,
} from "../../lib/portraits.js";
import { removeStudioImageFile, saveStudioImage, studioImagePath } from "./images.js";
import { studioImageDir } from "../comfy/runtime.js";
import { getMembership, listAllCampaigns, listCampaignsForUser } from "../campaigns.service.js";
import { findUserById, isGlobalAdmin, isGlobalDmOrAdmin } from "../users.service.js";

export type ImageFeature = "character" | "npc" | "image" | "monster";
export type LibraryEntityType = "character" | "npc" | "monster";
export type LibraryKind = "all" | "character" | "npc" | "monster" | "unused";

export interface LibraryUse {
  entityType: LibraryEntityType;
  entityId: number;
  name: string;
  campaignId: number | null;
}

export interface LibraryImage {
  id: number;
  filename: string;
  createdAt: string;
  prompt: string;
  negativePrompt: string;
  checkpoint: string;
  workflow: string;
  seed: number | null;
  style: string;
  feature: string;
  campaignId: number | null;
  favorite: boolean;
  tags: string[];
  uses: LibraryUse[];
}

export interface IndexImageInput {
  userId: number;
  buffer: Buffer;
  prompt: string;
  negativePrompt?: string;
  seed?: number | null;
  style?: string;
  checkpoint?: string;
  workflow?: string;
  feature?: ImageFeature | "";
  campaignId?: number | null;
  generationId?: number | null;
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;
const TAG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,31}$/;
const PORTRAIT_NAME = /^(?:(?:npc|content)-)?(\d+)\.(png|jpe?g|webp|gif)$/i;

let linkSignature = "";

/** Tests call this so a later case still re-scans files written after the previous backfill. */
export function resetStudioBackfillCache() {
  linkSignature = "";
}

function sqliteTimestamp(date: Date): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

export function parseImageTags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return parsed.filter((tag): tag is string => typeof tag === "string");
  } catch {
    // Older or hand-edited rows may be a comma list.
  }
  return raw.split(",").map((tag) => tag.trim()).filter(Boolean);
}

export function normalizeImageTags(tags: string[]): string[] {
  const out: string[] = [];
  for (const tag of tags) {
    const trimmed = tag.trim().replace(/\s+/g, " ");
    if (!TAG_PATTERN.test(trimmed)) continue;
    if (!out.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) out.push(trimmed);
    if (out.length >= 12) break;
  }
  return out;
}

function toLibraryImage(row: typeof studioImages.$inferSelect, uses: LibraryUse[]): LibraryImage {
  return {
    id: row.id,
    filename: row.filename,
    createdAt: row.createdAt,
    prompt: row.prompt,
    negativePrompt: row.negativePrompt,
    checkpoint: row.checkpoint,
    workflow: row.workflow,
    seed: row.seed,
    style: row.style,
    feature: row.feature,
    campaignId: row.campaignId,
    favorite: row.favorite,
    tags: parseImageTags(row.tags),
    uses,
  };
}

/** Write a generated image into `data/studio/` and the index. Callers that also attach it
 * as a portrait record that separately with `attachStudioUse`. */
export function indexImageBuffer(input: IndexImageInput) {
  const filename = saveStudioImage(input.buffer);
  return db
    .insert(studioImages)
    .values({
      userId: input.userId,
      filename,
      prompt: input.prompt.slice(0, 4000),
      negativePrompt: (input.negativePrompt ?? "").slice(0, 2000),
      seed: input.seed ?? null,
      style: input.style ?? "",
      checkpoint: (input.checkpoint ?? "").slice(0, 300),
      workflow: (input.workflow ?? "").slice(0, 80),
      feature: input.feature ?? "",
      campaignId: input.campaignId ?? null,
      generationId: input.generationId ?? null,
      tags: "[]",
    })
    .returning()
    .get();
}

export function ownedStudioImage(userId: number, id: number) {
  if (!Number.isInteger(id)) return undefined;
  const row = db.select().from(studioImages).where(eq(studioImages.id, id)).get();
  return row?.userId === userId ? row : undefined;
}

/** Drop every "used by" row for an entity. Portrait setters call this so a manual upload
 * or a replacement no longer claims the previous studio file is on that sheet. */
export function detachStudioUses(entityType: LibraryEntityType, entityId: number) {
  db.delete(studioImageUses)
    .where(and(eq(studioImageUses.entityType, entityType), eq(studioImageUses.entityId, entityId)))
    .run();
}

export function attachStudioUse(imageId: number, entityType: LibraryEntityType, entityId: number) {
  const existing = db
    .select()
    .from(studioImageUses)
    .where(
      and(
        eq(studioImageUses.imageId, imageId),
        eq(studioImageUses.entityType, entityType),
        eq(studioImageUses.entityId, entityId),
      ),
    )
    .get();
  if (existing) return existing;
  return db.insert(studioImageUses).values({ imageId, entityType, entityId }).returning().get();
}

function linkGenerationIds() {
  const generations = db.select().from(studioGenerations).all();
  for (const generation of generations) {
    let ids: number[] = [];
    try {
      const parsed = JSON.parse(generation.resultJson) as { ids?: unknown };
      if (Array.isArray(parsed.ids)) ids = parsed.ids.filter((id): id is number => Number.isInteger(id));
    } catch {
      continue;
    }
    for (const id of ids) {
      db.update(studioImages)
        .set({ generationId: generation.id })
        .where(and(eq(studioImages.id, id), isNull(studioImages.generationId)))
        .run();
    }
  }
}

function hashFile(file: string): string | null {
  try {
    return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}

/** Match portrait copies to studio originals by bytes. Assignment used to copy the file
 * without recording which studio row it came from; identical bytes are the link we can still recover. */
function linkUsesByHash(userId: number): number {
  const images = db.select().from(studioImages).where(eq(studioImages.userId, userId)).all();
  const byHash = new Map<string, typeof images>();
  for (const image of images) {
    const file = resolveInsideDir(studioImageDir(), image.filename);
    if (!file) continue;
    const hash = hashFile(file);
    if (!hash) continue;
    const list = byHash.get(hash) ?? [];
    list.push(image);
    byHash.set(hash, list);
  }
  if (byHash.size === 0) return 0;

  let dir: string;
  try {
    dir = portraitsDir();
    if (!fs.existsSync(dir)) return 0;
  } catch {
    return 0;
  }

  let linked = 0;
  for (const name of fs.readdirSync(dir)) {
    const match = PORTRAIT_NAME.exec(name);
    if (!match || !isSafeImageFilename(name)) continue;
    const file = resolveInsideDir(dir, name);
    if (!file) continue;
    const hash = hashFile(file);
    if (!hash) continue;
    const candidates = byHash.get(hash);
    if (!candidates?.length) continue;

    const id = Number(match[1]);
    let entityType: LibraryEntityType | null = null;
    let campaignId: number | null = null;
    if (name.startsWith("npc-")) {
      const npc = db.select().from(npcs).where(eq(npcs.id, id)).get();
      if (!npc || npc.imageFilename !== name) continue;
      entityType = "npc";
      campaignId = npc.campaignId;
    } else if (name.startsWith("content-")) {
      const content = db.select().from(customContent).where(eq(customContent.id, id)).get();
      if (!content || content.type !== "monster" || content.imageFilename !== name) continue;
      entityType = "monster";
    } else {
      const character = db.select().from(characters).where(eq(characters.id, id)).get();
      if (!character || character.portraitFilename !== name) continue;
      entityType = "character";
      campaignId = character.campaignId;
    }

    const already = db
      .select()
      .from(studioImageUses)
      .where(and(eq(studioImageUses.entityType, entityType), eq(studioImageUses.entityId, id)))
      .get();
    if (already) continue;

    const image = candidates[0];
    attachStudioUse(image.id, entityType, id);
    if (image.campaignId == null && campaignId != null) {
      db.update(studioImages).set({ campaignId }).where(eq(studioImages.id, image.id)).run();
      image.campaignId = campaignId;
    }
    linked += 1;
  }
  return linked;
}

function claimOrphanFiles(userId: number): number {
  const user = findUserById(userId);
  if (user?.role !== "admin") return 0;
  const dir = studioImageDir();
  fs.mkdirSync(dir, { recursive: true });
  const known = new Set(db.select({ filename: studioImages.filename }).from(studioImages).all().map((row) => row.filename));
  let added = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!isSafeImageFilename(name) || !IMAGE_EXT.test(name) || known.has(name)) continue;
    const file = resolveInsideDir(dir, name);
    if (!file) continue;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    const bytes = fs.readFileSync(file);
    if (!detectImageMime(bytes)) continue;
    db.insert(studioImages)
      .values({
        userId,
        filename: name,
        prompt: "",
        negativePrompt: "",
        style: "",
        checkpoint: "",
        workflow: "",
        feature: "",
        tags: "[]",
        createdAt: sqliteTimestamp(stat.mtime),
      })
      .run();
    known.add(name);
    added += 1;
  }
  return added;
}

/** Index files already sitting in `data/studio/` and reconnect portrait copies when the bytes match.
 * Orphan files are claimed by the admin who opens the library — that is the owner of this install. */
export function backfillStudioImages(userId: number): { added: number; linked: number } {
  const added = claimOrphanFiles(userId);
  linkGenerationIds();
  const dir = studioImageDir();
  const studioCount = fs.existsSync(dir) ? fs.readdirSync(dir).length : 0;
  const portraits = portraitsDir();
  const portraitCount = fs.existsSync(portraits) ? fs.readdirSync(portraits).length : 0;
  const useCount = db.select({ id: studioImageUses.id }).from(studioImageUses).all().length;
  const signature = `${userId}:${studioCount}:${portraitCount}:${useCount}`;
  if (signature === linkSignature) return { added, linked: 0 };
  const linked = linkUsesByHash(userId);
  linkSignature = `${userId}:${studioCount}:${portraitCount}:${useCount + linked}`;
  return { added, linked };
}

function describeUses(rows: (typeof studioImageUses.$inferSelect)[]): Map<number, LibraryUse[]> {
  const byImage = new Map<number, LibraryUse[]>();
  if (rows.length === 0) return byImage;

  const characterIds = rows.filter((row) => row.entityType === "character").map((row) => row.entityId);
  const npcIds = rows.filter((row) => row.entityType === "npc").map((row) => row.entityId);
  const monsterIds = rows.filter((row) => row.entityType === "monster").map((row) => row.entityId);
  const characterMap = new Map(
    (characterIds.length
      ? db
          .select({ id: characters.id, name: characters.name, campaignId: characters.campaignId })
          .from(characters)
          .where(inArray(characters.id, characterIds))
          .all()
      : []
    ).map((row) => [row.id, row]),
  );
  const npcMap = new Map(
    (npcIds.length
      ? db
          .select({ id: npcs.id, name: npcs.name, campaignId: npcs.campaignId })
          .from(npcs)
          .where(inArray(npcs.id, npcIds))
          .all()
      : []
    ).map((row) => [row.id, row]),
  );
  const monsterMap = new Map(
    (monsterIds.length
      ? db
          .select({ id: customContent.id, name: customContent.name, type: customContent.type })
          .from(customContent)
          .where(inArray(customContent.id, monsterIds))
          .all()
      : []
    ).map((row) => [row.id, row]),
  );

  for (const row of rows) {
    let use: LibraryUse | null = null;
    if (row.entityType === "character") {
      const character = characterMap.get(row.entityId);
      if (character) use = { entityType: "character", entityId: character.id, name: character.name, campaignId: character.campaignId };
    } else if (row.entityType === "npc") {
      const npc = npcMap.get(row.entityId);
      if (npc) use = { entityType: "npc", entityId: npc.id, name: npc.name, campaignId: npc.campaignId };
    } else if (row.entityType === "monster") {
      const monster = monsterMap.get(row.entityId);
      if (monster && monster.type === "monster") use = { entityType: "monster", entityId: monster.id, name: monster.name, campaignId: null };
    }
    if (!use) {
      db.delete(studioImageUses).where(eq(studioImageUses.id, row.id)).run();
      continue;
    }
    const list = byImage.get(row.imageId) ?? [];
    list.push(use);
    byImage.set(row.imageId, list);
  }
  return byImage;
}

function imagesForUser(userId: number): LibraryImage[] {
  const rows = db.select().from(studioImages).where(eq(studioImages.userId, userId)).all();
  const ids = rows.map((row) => row.id);
  const uses = ids.length
    ? db.select().from(studioImageUses).where(inArray(studioImageUses.imageId, ids)).all()
    : [];
  const described = describeUses(uses);
  return rows.map((row) => toLibraryImage(row, described.get(row.id) ?? []));
}

export function listLibrary(
  userId: number,
  query: { campaignId?: number | null; kind?: LibraryKind; q?: string; sort?: "newest" | "oldest"; favorite?: boolean } = {},
): { images: LibraryImage[]; unusedCount: number } {
  backfillStudioImages(userId);
  let images = imagesForUser(userId);
  const unusedCount = images.filter((image) => image.uses.length === 0).length;
  const kind = query.kind ?? "all";
  if (kind === "unused") images = images.filter((image) => image.uses.length === 0);
  else if (kind === "character" || kind === "npc" || kind === "monster") {
    images = images.filter((image) => image.uses.some((use) => use.entityType === kind));
  }
  if (query.favorite) images = images.filter((image) => image.favorite);
  if (query.campaignId != null) {
    const campaignId = query.campaignId;
    images = images.filter((image) => image.campaignId === campaignId || image.uses.some((use) => use.campaignId === campaignId));
  }
  const q = (query.q ?? "").trim().toLowerCase();
  if (q) {
    images = images.filter(
      (image) =>
        image.prompt.toLowerCase().includes(q) ||
        image.negativePrompt.toLowerCase().includes(q) ||
        image.tags.some((tag) => tag.toLowerCase().includes(q)),
    );
  }
  images.sort((a, b) => {
    const byTime = a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id - b.id;
    return query.sort === "oldest" ? byTime : -byTime;
  });
  return { images: images.slice(0, 500), unusedCount };
}

export function getLibraryImage(userId: number, id: number): LibraryImage | null {
  const row = ownedStudioImage(userId, id);
  if (!row) return null;
  const uses = db.select().from(studioImageUses).where(eq(studioImageUses.imageId, row.id)).all();
  return toLibraryImage(row, describeUses(uses).get(row.id) ?? []);
}

export function updateLibraryMeta(
  userId: number,
  id: number,
  patch: { favorite?: boolean; tags?: string[] },
): LibraryImage | null {
  const row = ownedStudioImage(userId, id);
  if (!row) return null;
  const values: { favorite?: boolean; tags?: string } = {};
  if (typeof patch.favorite === "boolean") values.favorite = patch.favorite;
  if (patch.tags) values.tags = JSON.stringify(normalizeImageTags(patch.tags));
  if (Object.keys(values).length > 0) {
    db.update(studioImages).set(values).where(eq(studioImages.id, id)).run();
  }
  return getLibraryImage(userId, id);
}

function canEditCharacter(userId: number, row: { ownerUserId: number; campaignId: number | null }) {
  if (row.ownerUserId === userId || isGlobalAdmin(userId)) return true;
  if (row.campaignId != null && getMembership(row.campaignId, userId)?.role === "dm") return true;
  return false;
}

function readStudioBuffer(filename: string): Buffer | null {
  const file = resolveInsideDir(studioImageDir(), filename);
  if (!file || !fs.existsSync(file)) return null;
  return fs.readFileSync(file);
}

export function assignLibraryImage(
  userId: number,
  imageId: number,
  entityType: LibraryEntityType,
  entityId: number,
): { ok: true } | { ok: false; status: number; error: string } {
  if (!Number.isInteger(entityId)) return { ok: false, status: 400, error: "Unknown target." };
  const image = ownedStudioImage(userId, imageId);
  if (!image) return { ok: false, status: 404, error: "Image not found." };
  const buffer = readStudioBuffer(image.filename);
  if (!buffer) return { ok: false, status: 404, error: "Image file is missing." };

  if (entityType === "character") {
    const character = db.select().from(characters).where(eq(characters.id, entityId)).get();
    if (!character) return { ok: false, status: 404, error: "Character not found." };
    if (!canEditCharacter(userId, character)) return { ok: false, status: 403, error: "Only the character's owner or the DM can set this portrait." };
    const filename = savePortrait(character.id, buffer);
    detachStudioUses("character", character.id);
    db.update(characters)
      .set({ portraitFilename: filename, updatedAt: new Date().toISOString() })
      .where(eq(characters.id, character.id))
      .run();
    attachStudioUse(image.id, "character", character.id);
    if (image.campaignId == null && character.campaignId != null) {
      db.update(studioImages).set({ campaignId: character.campaignId }).where(eq(studioImages.id, image.id)).run();
    }
    return { ok: true };
  }

  if (entityType === "npc") {
    const npc = db.select().from(npcs).where(eq(npcs.id, entityId)).get();
    if (!npc) return { ok: false, status: 404, error: "NPC not found." };
    const membership = getMembership(npc.campaignId, userId);
    if (membership?.role !== "dm" && !isGlobalAdmin(userId)) {
      return { ok: false, status: 403, error: "Only the DM can set this portrait." };
    }
    const filename = saveGeneratedImage(`npc-${npc.id}`, buffer);
    detachStudioUses("npc", npc.id);
    db.update(npcs)
      .set({ imageFilename: filename, updatedAt: new Date().toISOString() })
      .where(eq(npcs.id, npc.id))
      .run();
    attachStudioUse(image.id, "npc", npc.id);
    if (image.campaignId == null) {
      db.update(studioImages).set({ campaignId: npc.campaignId }).where(eq(studioImages.id, image.id)).run();
    }
    return { ok: true };
  }

  const monster = db.select().from(customContent).where(eq(customContent.id, entityId)).get();
  if (!monster || monster.type !== "monster") return { ok: false, status: 404, error: "Custom monster not found." };
  if (monster.createdByUserId !== userId && !isGlobalDmOrAdmin(userId)) {
    return { ok: false, status: 403, error: "Only the creator, a DM, or an admin can set this portrait." };
  }
  const filename = saveGeneratedImage(`content-${monster.id}`, buffer);
  detachStudioUses("monster", monster.id);
  db.update(customContent).set({ imageFilename: filename }).where(eq(customContent.id, monster.id)).run();
  attachStudioUse(image.id, "monster", monster.id);
  return { ok: true };
}

function clearUse(use: LibraryUse) {
  if (use.entityType === "character") {
    removePortraitFile(use.entityId);
    db.update(characters)
      .set({ portraitFilename: null, updatedAt: new Date().toISOString() })
      .where(eq(characters.id, use.entityId))
      .run();
    return;
  }
  if (use.entityType === "npc") {
    const npc = db.select().from(npcs).where(eq(npcs.id, use.entityId)).get();
    if (npc?.imageFilename) removeGeneratedImage(npc.imageFilename);
    db.update(npcs)
      .set({ imageFilename: null, updatedAt: new Date().toISOString() })
      .where(eq(npcs.id, use.entityId))
      .run();
    return;
  }
  const monster = db.select().from(customContent).where(eq(customContent.id, use.entityId)).get();
  if (monster?.imageFilename) removeGeneratedImage(monster.imageFilename);
  db.update(customContent).set({ imageFilename: null }).where(eq(customContent.id, use.entityId)).run();
}

export function deleteLibraryImages(userId: number, ids: number[]): { deleted: number[]; cleared: LibraryUse[] } {
  const deleted: number[] = [];
  const cleared: LibraryUse[] = [];
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id)))];
  for (const id of unique) {
    const row = ownedStudioImage(userId, id);
    if (!row) continue;
    const uses = db.select().from(studioImageUses).where(eq(studioImageUses.imageId, row.id)).all();
    const described = describeUses(uses).get(row.id) ?? [];
    for (const use of described) {
      clearUse(use);
      cleared.push(use);
    }
    db.delete(studioImageUses).where(eq(studioImageUses.imageId, row.id)).run();
    removeStudioImageFile(row.filename);
    db.delete(studioImages).where(eq(studioImages.id, row.id)).run();
    deleted.push(row.id);
  }
  resetStudioBackfillCache();
  return { deleted, cleared };
}

export function deleteUnusedLibraryImages(userId: number): { deleted: number[]; cleared: LibraryUse[] } {
  backfillStudioImages(userId);
  const unused = imagesForUser(userId)
    .filter((image) => image.uses.length === 0)
    .map((image) => image.id);
  return deleteLibraryImages(userId, unused);
}

export function libraryTargets(userId: number) {
  const visibleCampaigns = isGlobalAdmin(userId) ? listAllCampaigns() : listCampaignsForUser(userId);
  const dmCampaignIds = new Set(visibleCampaigns.filter((campaign) => campaign.role === "dm").map((campaign) => campaign.id));
  const characterRows = db
    .select({ id: characters.id, name: characters.name, campaignId: characters.campaignId, ownerUserId: characters.ownerUserId })
    .from(characters)
    .all();
  const characterList = characterRows.filter(
    (row) => row.ownerUserId === userId || (row.campaignId != null && dmCampaignIds.has(row.campaignId)) || isGlobalAdmin(userId),
  );
  const npcRows = dmCampaignIds.size
    ? db
        .select({ id: npcs.id, name: npcs.name, campaignId: npcs.campaignId })
        .from(npcs)
        .where(inArray(npcs.campaignId, [...dmCampaignIds]))
        .all()
    : [];
  const campaignNames = new Map(visibleCampaigns.map((campaign) => [campaign.id, campaign.name]));
  const privileged = isGlobalDmOrAdmin(userId);
  const monsters = db
    .select({ id: customContent.id, name: customContent.name, type: customContent.type, createdByUserId: customContent.createdByUserId, status: customContent.status })
    .from(customContent)
    .all()
    .filter((row) => row.type === "monster" && (privileged || row.createdByUserId === userId) && (row.status === "approved" || row.createdByUserId === userId));

  return {
    campaigns: visibleCampaigns.map((campaign) => ({ id: campaign.id, name: campaign.name })),
    characters: characterList.map((row) => ({ id: row.id, name: row.name, campaignId: row.campaignId })),
    npcs: npcRows.map((row) => ({ id: row.id, name: row.name, campaignId: row.campaignId, campaignName: campaignNames.get(row.campaignId) ?? "" })),
    monsters: monsters.map((row) => ({ id: row.id, name: row.name })),
  };
}

/** Resolved path for a stored filename, or null when it is missing or would leave the studio directory. */
export function openStudioImageFile(filename: string): string | null {
  const file = studioImagePath(filename);
  if (!file || path.basename(file) === ".rejected" || !fs.existsSync(file)) return null;
  const root = path.resolve(studioImageDir());
  if (!path.resolve(file).startsWith(root + path.sep)) return null;
  return file;
}
