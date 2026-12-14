import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import express from "express";
import type { Server } from "node:http";
import { eq } from "drizzle-orm";
import { setupTestDatabase } from "../../test/harness.js";
import { db } from "../../db/client.js";
import { characters, customContent, npcs, studioImages } from "../../db/schema.js";
import { isSafeImageFilename, resolveInsideDir } from "../../lib/safePath.js";
import { portraitFilePath, portraitsDir, savePortrait } from "../../lib/portraits.js";
import { requireSameSiteOrigin } from "../../middleware/csrf.js";
import { createSessionMiddleware } from "../../middleware/session.js";
import { resolveAuth } from "../../middleware/auth.js";
import { authRouter } from "../../routes/auth.routes.js";
import { studioRouter } from "../../routes/studio.routes.js";
import { createUser } from "../users.service.js";
import { createCharacter } from "../characters.service.js";
import { createCampaign } from "../campaigns.service.js";
import { createNpc } from "../npcs.service.js";
import { createCustomContent } from "../customContent.service.js";
import { studioImageDir } from "../comfy/runtime.js";
import { studioImagePath } from "./images.js";
import {
  assignLibraryImage,
  backfillStudioImages,
  deleteLibraryImages,
  indexImageBuffer,
  listLibrary,
  resetStudioBackfillCache,
} from "./library.js";

process.env.SESSION_SECRET = process.env.SESSION_SECRET ?? "test-session-secret";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00]);

let dbPath = "";
let previousDatabasePath: string | undefined;
let server: Server;
let baseUrl = "";
let adminId = 0;
let adminCookie = "";

before(async () => {
  previousDatabasePath = process.env.DATABASE_PATH;
  dbPath = setupTestDatabase();
  process.env.DATABASE_PATH = dbPath;
  resetStudioBackfillCache();
  const admin = await createUser("library-admin", "password-1");
  adminId = admin.id;
  assert.equal(admin.role, "admin");

  const app = express();
  app.use(express.json());
  app.use(createSessionMiddleware());
  app.use((req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
    return requireSameSiteOrigin()(req, res, next);
  });
  app.use(resolveAuth);
  app.use("/api/auth", authRouter);
  app.use("/api/studio", studioRouter);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("no port");
  baseUrl = `http://127.0.0.1:${addr.port}`;
  adminCookie = await login("library-admin", "password-1");
});

after(async () => {
  resetStudioBackfillCache();
  if (previousDatabasePath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = previousDatabasePath;
  if (server) {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

describe("studio image paths", () => {
  it("rejects traversal, absolute paths, and nested names", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpg-safe-"));
    assert.equal(isSafeImageFilename("../secret.txt"), false);
    assert.equal(isSafeImageFilename(".."), false);
    assert.equal(isSafeImageFilename("/etc/passwd"), false);
    assert.equal(isSafeImageFilename("foo/bar.png"), false);
    assert.equal(isSafeImageFilename("ok.png"), true);
    assert.equal(resolveInsideDir(dir, "../secret.txt"), null);
    assert.equal(resolveInsideDir(dir, ".."), null);
    assert.equal(resolveInsideDir(dir, "/etc/passwd"), null);
    assert.equal(resolveInsideDir(dir, "a/b.png"), null);
    assert.equal(resolveInsideDir(dir, "ok.png"), path.join(dir, "ok.png"));

    assert.equal(path.basename(portraitFilePath("../secret.txt")), ".rejected");
    assert.equal(path.basename(portraitFilePath("..")), ".rejected");
    assert.equal(path.basename(studioImagePath("/etc/passwd")), ".rejected");
    assert.equal(path.basename(studioImagePath("..")), ".rejected");
    const portrait = path.resolve(portraitFilePath("12.png"));
    const studio = path.resolve(studioImagePath("ok.png"));
    assert.ok(portrait.startsWith(path.resolve(portraitsDir()) + path.sep));
    assert.ok(studio.startsWith(path.resolve(studioImageDir()) + path.sep));
    assert.equal(path.basename(studio), "ok.png");
  });
});

describe("image library index", () => {
  it("backfills files already in data/studio and links portrait copies by bytes", async () => {
    const orphan = "11111111-1111-4111-8111-111111111111.png";
    const file = path.join(studioImageDir(), orphan);
    fs.mkdirSync(studioImageDir(), { recursive: true });
    fs.writeFileSync(file, PNG);
    const past = new Date("2020-01-02T03:04:05Z");
    fs.utimesSync(file, past, past);

    const indexed = indexImageBuffer({
      userId: adminId,
      buffer: PNG,
      prompt: "a dwarf cleric with a chipped shield",
      negativePrompt: "blurry",
      seed: 42,
      style: "portrait",
      checkpoint: "dreamshaper.safetensors",
      workflow: "default",
      feature: "character",
    });
    const character = await createCharacter(adminId, { name: "Bram", system: "dnd5e", sheetData: {} });
    const filename = savePortrait(character.id, PNG);
    const { setCharacterPortrait } = await import("../characters.service.js");
    await setCharacterPortrait(character.id, filename);

    resetStudioBackfillCache();
    const first = backfillStudioImages(adminId);
    assert.equal(first.added, 1);
    assert.equal(first.linked, 1);
    const again = backfillStudioImages(adminId);
    assert.equal(again.added, 0);

    const recovered = db.select().from(studioImages).where(eq(studioImages.filename, orphan)).get();
    assert.ok(recovered);
    assert.equal(recovered.prompt, "");
    assert.equal(recovered.userId, adminId);
    assert.equal(recovered.createdAt, "2020-01-02 03:04:05");

    const listed = listLibrary(adminId, { q: "dwarf", sort: "oldest" });
    assert.equal(listed.images.length, 1);
    assert.equal(listed.images[0].id, indexed.id);
    assert.equal(listed.images[0].negativePrompt, "blurry");
    assert.equal(listed.images[0].seed, 42);
    assert.equal(listed.images[0].checkpoint, "dreamshaper.safetensors");
    assert.equal(listed.images[0].uses[0]?.entityType, "character");
    assert.equal(listed.images[0].uses[0]?.name, "Bram");
  });

  it("clears character, NPC, and monster portraits when the studio file is deleted", async () => {
    const campaign = await createCampaign(adminId, "Library campaign");
    const character = await createCharacter(adminId, { name: "Sera", system: "dnd5e", campaignId: campaign.id, sheetData: {} });
    const npc = await createNpc(campaign.id, { name: "Innkeep", role: "barkeep" });
    const monster = await createCustomContent(adminId, "monster", "dnd5e", "Ash wolf", {
      cr: 1,
      hp: 22,
      str: 12,
      dex: 14,
      con: 12,
      int: 6,
      wis: 10,
      cha: 6,
    });
    const characterImage = indexImageBuffer({ userId: adminId, buffer: PNG, prompt: "sera portrait", feature: "character", campaignId: campaign.id });
    const npcImage = indexImageBuffer({ userId: adminId, buffer: PNG, prompt: "innkeep portrait", feature: "npc", campaignId: campaign.id });
    const monsterImage = indexImageBuffer({ userId: adminId, buffer: PNG, prompt: "ash wolf", feature: "monster" });
    const spare = indexImageBuffer({ userId: adminId, buffer: PNG, prompt: "unused landscape", feature: "image" });

    assert.equal(assignLibraryImage(adminId, characterImage.id, "character", character.id).ok, true);
    assert.equal(assignLibraryImage(adminId, npcImage.id, "npc", npc.id).ok, true);
    assert.equal(assignLibraryImage(adminId, monsterImage.id, "monster", monster.id).ok, true);

    const characterFile = portraitFilePath(db.select().from(characters).where(eq(characters.id, character.id)).get()!.portraitFilename!);
    const npcRow = db.select().from(npcs).where(eq(npcs.id, npc.id)).get()!;
    const npcFile = portraitFilePath(npcRow.imageFilename!);
    assert.equal(fs.existsSync(characterFile), true);
    assert.equal(fs.existsSync(npcFile), true);

    const byKind = listLibrary(adminId, { kind: "npc" });
    assert.ok(byKind.images.some((image) => image.id === npcImage.id));
    const unusedBefore = listLibrary(adminId, { kind: "unused" });
    assert.ok(unusedBefore.images.some((image) => image.id === spare.id));
    assert.equal(unusedBefore.images.some((image) => image.id === npcImage.id), false);

    const removed = deleteLibraryImages(adminId, [characterImage.id, npcImage.id, monsterImage.id]);
    assert.deepEqual(removed.deleted.sort((a, b) => a - b), [characterImage.id, npcImage.id, monsterImage.id].sort((a, b) => a - b));
    assert.equal(db.select().from(characters).where(eq(characters.id, character.id)).get()?.portraitFilename, null);
    assert.equal(db.select().from(npcs).where(eq(npcs.id, npc.id)).get()?.imageFilename, null);
    assert.equal(db.select().from(customContent).where(eq(customContent.id, monster.id)).get()?.imageFilename, null);
    assert.equal(fs.existsSync(characterFile), false);
    assert.equal(fs.existsSync(npcFile), false);
    assert.equal(fs.existsSync(studioImagePath(characterImage.filename)), false);
    assert.equal(fs.existsSync(studioImagePath(spare.filename)), true);

    const outsider = await createUser("library-player", "password-1");
    const denied = deleteLibraryImages(outsider.id, [spare.id]);
    assert.deepEqual(denied.deleted, []);
    assert.equal(fs.existsSync(studioImagePath(spare.filename)), true);
  });
});

describe("studio image routes", () => {
  it("serves images only to the owner and refuses path traversal and cross-site deletes", async () => {
    const image = indexImageBuffer({ userId: adminId, buffer: PNG, prompt: "route portrait", feature: "image" });
    const secret = path.join(path.dirname(dbPath), "secret.txt");
    fs.writeFileSync(secret, "TOP SECRET");
    db.insert(studioImages).values({ userId: adminId, filename: "../secret.txt", prompt: "escape", tags: "[]" }).run();
    const escaped = db.select().from(studioImages).where(eq(studioImages.filename, "../secret.txt")).get();
    assert.ok(escaped);

    const anonymous = await fetch(`${baseUrl}/api/studio/images/${image.id}`);
    assert.equal(anonymous.status, 401);

    const ok = await fetch(`${baseUrl}/api/studio/images/${image.id}`, { headers: { cookie: adminCookie } });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("cache-control"), "private, max-age=3600");
    const bytes = Buffer.from(await ok.arrayBuffer());
    assert.equal(bytes[0], 0x89);

    const traversal = await fetch(`${baseUrl}/api/studio/images/${escaped.id}`, { headers: { cookie: adminCookie } });
    assert.equal(traversal.status, 404);
    const body = await traversal.text();
    assert.equal(body.includes("TOP SECRET"), false);

    const crossSite = await fetch(`${baseUrl}/api/studio/library/${image.id}`, {
      method: "DELETE",
      headers: { cookie: adminCookie, origin: "https://evil.example" },
    });
    assert.equal(crossSite.status, 403);
    assert.equal(fs.existsSync(studioImagePath(image.filename)), true);

    const removed = await fetch(`${baseUrl}/api/studio/library/${escaped.id}`, {
      method: "DELETE",
      headers: { cookie: adminCookie, origin: baseUrl },
    });
    assert.equal(removed.status, 200);
    assert.equal(fs.readFileSync(secret, "utf8"), "TOP SECRET");
    assert.equal(db.select().from(studioImages).where(eq(studioImages.id, escaped.id)).get(), undefined);
  });
});

async function login(username: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200);
  return res.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
}
