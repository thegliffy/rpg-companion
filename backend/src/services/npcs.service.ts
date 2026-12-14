import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { npcs, campaigns } from "../db/schema.js";
import { DEFAULT_NEGATIVE_PROMPT, type Npc, type CreateNpcInput, type UpdateNpcInput, type NpcStatBlock } from "shared";
import { generateNpc, generateImage, type NpcProse } from "./ai.service.js";
import { saveGeneratedImage, removeGeneratedImage } from "../lib/portraits.js";
import { getAiSecrets } from "./settings.service.js";
import { attachStudioUse, detachStudioUses, indexImageBuffer } from "./studio/library.js";

function parseStatBlock(raw: string | null): NpcStatBlock | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as NpcStatBlock;
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

function toNpc(row: typeof npcs.$inferSelect): Npc {
  return { ...row, statBlock: parseStatBlock(row.statBlock) };
}

export function listNpcs(campaignId: number): Npc[] {
  return db
    .select()
    .from(npcs)
    .where(eq(npcs.campaignId, campaignId))
    .orderBy(npcs.name)
    .all()
    .map(toNpc);
}

export function getNpcRow(id: number) {
  return db.select().from(npcs).where(eq(npcs.id, id)).get();
}

export async function createNpc(campaignId: number, input: CreateNpcInput): Promise<Npc> {
  const [created] = await db
    .insert(npcs)
    .values({
      campaignId,
      name: input.name,
      role: input.role ?? "",
      appearance: input.appearance ?? "",
      personality: input.personality ?? "",
      motivation: input.motivation ?? "",
      secret: input.secret ?? "",
      voice: input.voice ?? "",
      hooks: input.hooks ?? "",
      notes: input.notes ?? "",
      statBlock: input.statBlock ? JSON.stringify(input.statBlock) : null,
    })
    .returning();
  return toNpc(created);
}

export async function updateNpc(id: number, updates: UpdateNpcInput & { imageFilename?: string | null }): Promise<Npc | null> {
  if (updates.imageFilename !== undefined) detachStudioUses("npc", id);
  const { statBlock, ...rest } = updates;
  const values: Record<string, unknown> = { ...rest, updatedAt: new Date().toISOString() };
  if (statBlock !== undefined) values.statBlock = statBlock ? JSON.stringify(statBlock) : null;
  const [updated] = await db.update(npcs).set(values).where(eq(npcs.id, id)).returning();
  return updated ? toNpc(updated) : null;
}

export async function deleteNpc(id: number): Promise<boolean> {
  const row = getNpcRow(id);
  if (!row) return false;
  detachStudioUses("npc", id);
  removeGeneratedImage(row.imageFilename);
  await db.delete(npcs).where(eq(npcs.id, id));
  return true;
}

/** Fills the NPC's prose fields via the LLM (existing fields act as canon hints) and returns
 * the updated NPC. Art is a separate explicit action (generateNpcArt) — generation is billed
 * per feature so the UI can offer them independently. */
export async function generateNpcProse(id: number, instructions?: string): Promise<Npc | null> {
  const row = getNpcRow(id);
  if (!row) return null;
  const campaign = db.select().from(campaigns).where(eq(campaigns.id, row.campaignId)).get();
  const hints: Partial<NpcProse> & { notes?: string } = {
    name: row.name,
    role: row.role,
    appearance: row.appearance,
    personality: row.personality,
    motivation: row.motivation,
    secret: row.secret,
  };
  if (instructions) hints.notes = instructions;
  const prose = await generateNpc(campaign?.name ?? "a campaign", hints);
  return updateNpc(id, prose);
}

/** Builds an art prompt from the NPC's own fields (appearance leads when present). */
export function buildNpcArtPrompt(npc: Npc, instructions?: string): string {
  const parts = [
    npc.appearance || "fantasy character",
    npc.role ? `${npc.role} NPC` : "NPC",
    npc.personality ? `expression reflecting: ${npc.personality.split(/[.;]/)[0]}` : "",
    instructions ?? "",
    "detailed fantasy character art, head and shoulders, dramatic lighting, painted, high detail",
  ]
    .filter(Boolean)
    .join(", ");
  return parts;
}

export async function generateNpcArt(id: number, instructions?: string, userId?: number): Promise<Npc | null> {
  const npc = getNpcRow(id);
  if (!npc) return null;
  const prompt = buildNpcArtPrompt(toNpc(npc), instructions);
  const seed = Math.floor(Math.random() * 2 ** 52);
  const buffer = await generateImage(prompt, seed);
  const filename = saveGeneratedImage(`npc-${id}`, buffer);
  const updated = await updateNpc(id, { imageFilename: filename });
  if (userId && updated) {
    const secrets = getAiSecrets();
    const image = indexImageBuffer({
      userId,
      buffer,
      prompt,
      negativePrompt: DEFAULT_NEGATIVE_PROMPT,
      seed,
      style: "portrait",
      checkpoint: secrets.portraitCheckpoint.trim() || secrets.comfyCheckpoint,
      workflow: "default",
      feature: "npc",
      campaignId: npc.campaignId,
    });
    attachStudioUse(image.id, "npc", id);
  }
  return updated;
}
