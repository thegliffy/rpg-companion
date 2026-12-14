import { eq, or } from "drizzle-orm";
import { db } from "../db/client.js";
import { customContent, users } from "../db/schema.js";
import {
  CUSTOM_CONTENT_TYPES_BY_SYSTEM,
  bookSourceSchema,
  customContentDataSchemaFor,
  type BookSource,
  type CustomContent,
  type CustomContentType,
  type CustomContentSystem,
  type CustomContentStatus,
  type AdminContentSummary,
  type ImportCustomContentResult,
} from "shared";
import { describeSchemaIssues } from "../lib/schemaErrors.js";
import { removeGeneratedImage } from "../lib/portraits.js";
import { detachStudioUses } from "./studio/library.js";

function parseBookSource(raw: string | null): BookSource | null {
  if (!raw) return null;
  try {
    const parsed = bookSourceSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function toCustomContent(row: typeof customContent.$inferSelect, creatorUsername: string): CustomContent {
  return {
    id: row.id,
    type: row.type as CustomContentType,
    system: row.system as CustomContentSystem,
    createdByUserId: row.createdByUserId,
    createdByUsername: creatorUsername,
    name: row.name,
    data: JSON.parse(row.data),
    imageFilename: row.imageFilename,
    bookSource: parseBookSource(row.bookSource),
    status: row.status as CustomContent["status"],
    approvedByUserId: row.approvedByUserId,
    approvedAt: row.approvedAt,
    createdAt: row.createdAt,
  };
}

export function getCustomContentRow(id: number) {
  return db.select().from(customContent).where(eq(customContent.id, id)).get();
}

export function getCustomContent(id: number): CustomContent | null {
  const row = db
    .select({ content: customContent, username: users.username })
    .from(customContent)
    .innerJoin(users, eq(customContent.createdByUserId, users.id))
    .where(eq(customContent.id, id))
    .get();
  return row ? toCustomContent(row.content, row.username) : null;
}

// Visible to a given user: every approved item, plus their own pending items.
export function listVisibleCustomContent(userId: number): CustomContent[] {
  const rows = db
    .select({ content: customContent, username: users.username })
    .from(customContent)
    .innerJoin(users, eq(customContent.createdByUserId, users.id))
    .where(or(eq(customContent.status, "approved"), eq(customContent.createdByUserId, userId)))
    .all();
  return rows.map((r) => toCustomContent(r.content, r.username));
}

export function listPendingCustomContent(): CustomContent[] {
  const rows = db
    .select({ content: customContent, username: users.username })
    .from(customContent)
    .innerJoin(users, eq(customContent.createdByUserId, users.id))
    .where(eq(customContent.status, "pending"))
    .all();
  return rows.map((r) => toCustomContent(r.content, r.username));
}

// Same rows as listAllCustomContent() below, but with the full parsed `data` payload -- needed by
// contentDedupe.service.ts to compare mechanical fingerprints, unlike the lean admin table view.
export function listAllCustomContentWithData(): CustomContent[] {
  const rows = db
    .select({ content: customContent, username: users.username })
    .from(customContent)
    .innerJoin(users, eq(customContent.createdByUserId, users.id))
    .all();
  return rows.map((r) => toCustomContent(r.content, r.username));
}

// Admin-only, site-wide (#128) -- every item regardless of status or owner, unlike
// listVisibleCustomContent above which feeds the player-facing pickers and must stay
// approved-plus-own-pending. Lean summary (no `data`): an admin list view doesn't need a whole
// class/monster payload per row, only single-item fetches for editing do.
export function listAllCustomContent(): AdminContentSummary[] {
  const rows = db
    .select({
      id: customContent.id,
      type: customContent.type,
      system: customContent.system,
      createdByUserId: customContent.createdByUserId,
      createdByUsername: users.username,
      name: customContent.name,
      bookSource: customContent.bookSource,
      status: customContent.status,
      approvedByUserId: customContent.approvedByUserId,
      approvedAt: customContent.approvedAt,
      createdAt: customContent.createdAt,
    })
    .from(customContent)
    .innerJoin(users, eq(customContent.createdByUserId, users.id))
    .all();
  return rows.map((r) => ({
    ...r,
    type: r.type as CustomContentType,
    system: r.system as CustomContentSystem,
    bookSource: parseBookSource(r.bookSource),
    status: r.status as CustomContentStatus,
  }));
}

export async function createCustomContent(
  userId: number,
  type: CustomContentType,
  system: CustomContentSystem,
  name: string,
  data: unknown,
  bookSource?: BookSource | null,
) {
  const [created] = await db
    .insert(customContent)
    .values({
      type,
      system,
      createdByUserId: userId,
      name,
      data: JSON.stringify(data),
      bookSource: bookSource ? JSON.stringify(bookSource) : null,
    })
    .returning();
  return created;
}

export async function updateCustomContent(id: number, updates: { name?: string; data?: unknown; imageFilename?: string | null; bookSource?: BookSource | null }) {
  if (updates.imageFilename !== undefined && getCustomContentRow(id)?.type === "monster") detachStudioUses("monster", id);
  const values: { name?: string; data?: string; imageFilename?: string | null; bookSource?: string | null } = {};
  if (updates.name !== undefined) values.name = updates.name;
  if (updates.data !== undefined) values.data = JSON.stringify(updates.data);
  if (updates.imageFilename !== undefined) values.imageFilename = updates.imageFilename;
  if (updates.bookSource !== undefined) values.bookSource = updates.bookSource ? JSON.stringify(updates.bookSource) : null;
  const [updated] = await db.update(customContent).set(values).where(eq(customContent.id, id)).returning();
  return updated;
}

export async function approveCustomContent(id: number, approvedByUserId: number) {
  const [updated] = await db
    .update(customContent)
    .set({ status: "approved", approvedByUserId, approvedAt: new Date().toISOString() })
    .where(eq(customContent.id, id))
    .returning();
  return updated;
}

// Reverses approveCustomContent (#131) -- e.g. an admin discovers a published item shouldn't have
// been public yet. Note this is "not public yet", not "this is wrong": anything that already
// resolved a reference to this item as custom-${id} (a spell's srdId, a background's grantedFeats,
// a race trait's grantedSpells) stops resolving for everyone except the author the moment it
// leaves "approved", and renders as a bare unresolved name -- the caller should warn about that,
// not this function, since it has no way to know who references what.
export async function unapproveCustomContent(id: number) {
  const [updated] = await db
    .update(customContent)
    .set({ status: "pending", approvedByUserId: null, approvedAt: null })
    .where(eq(customContent.id, id))
    .returning();
  return updated;
}

export async function deleteCustomContent(id: number) {
  const row = getCustomContentRow(id);
  if (row?.type === "monster") detachStudioUses("monster", id);
  if (row?.imageFilename) removeGeneratedImage(row.imageFilename);
  await db.delete(customContent).where(eq(customContent.id, id));
}

/** Bulk create/update used by JSON pack upload and the Grimoire importer.
 * Dedup is limited to the importer's own rows in this system: a name collision with someone
 * else's content creates a second row rather than overwriting it. One bad row is reported and
 * the rest of the batch continues. `autoApprove` is only for an admin caller the route has
 * already authorized. */
export async function importCustomContentBatch(
  userId: number,
  system: CustomContentSystem,
  items: { type: CustomContentType; name: string; data?: unknown }[],
  options?: { autoApprove?: boolean },
): Promise<ImportCustomContentResult[]> {
  const ownItems = listVisibleCustomContent(userId).filter(
    (i) => i.createdByUserId === userId && i.system === system,
  );

  const results: ImportCustomContentResult[] = [];
  for (let index = 0; index < items.length; index++) {
    const row = items[index];
    if (!CUSTOM_CONTENT_TYPES_BY_SYSTEM[system].includes(row.type)) {
      results.push({
        index,
        name: row.name,
        type: row.type,
        status: "error",
        error: `"${row.type}" is not a valid custom-content type for ${system}`,
      });
      continue;
    }

    const rowSchema = customContentDataSchemaFor(row.type);
    const dataParsed = rowSchema.safeParse(row.data);
    if (!dataParsed.success) {
      const described = describeSchemaIssues(rowSchema, dataParsed.error.issues);
      results.push({
        index,
        name: row.name,
        type: row.type,
        status: "error",
        error: "Invalid data",
        issues: dataParsed.error.issues.map((issue, n) => ({
          path: issue.path,
          message: described[n] ?? issue.message,
        })),
      });
      continue;
    }

    const existing = ownItems.find(
      (i) => i.type === row.type && i.name.trim().toLowerCase() === row.name.trim().toLowerCase(),
    );
    if (existing) {
      await updateCustomContent(existing.id, { name: row.name.trim(), data: dataParsed.data });
      if (options?.autoApprove) await approveCustomContent(existing.id, userId);
      results.push({ index, name: row.name, type: row.type, status: "updated", id: existing.id });
    } else {
      const created = await createCustomContent(userId, row.type, system, row.name.trim(), dataParsed.data);
      if (options?.autoApprove) await approveCustomContent(created.id, userId);
      results.push({ index, name: row.name, type: row.type, status: "created", id: created.id });
      ownItems.push({
        id: created.id,
        type: row.type,
        system,
        createdByUserId: userId,
        createdByUsername: "",
        name: row.name.trim(),
        data: dataParsed.data,
        status: options?.autoApprove ? "approved" : "pending",
        approvedByUserId: options?.autoApprove ? userId : null,
        approvedAt: options?.autoApprove ? new Date().toISOString() : null,
        createdAt: "",
      });
    }
  }
  return results;
}
