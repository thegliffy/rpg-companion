import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import express from "express";
import type { Server } from "node:http";
import { setupTestDatabase } from "../test/harness.js";
import { createSessionMiddleware } from "../middleware/session.js";
import { resolveAuth } from "../middleware/auth.js";
import { authRouter } from "./auth.routes.js";
import { grimoireRouter } from "./grimoire.routes.js";
import { createUser, updateUserRole } from "../services/users.service.js";
import { getCustomContent } from "../services/customContent.service.js";
import { setGrimoireFetchForTests } from "../services/grimoire/client.js";

process.env.SESSION_SECRET = process.env.SESSION_SECRET ?? "test-session-secret";

const API_KEY = "grim_supersecretvalue1234";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function spell(id: string, name: string) {
  return {
    entry_id: id,
    source: "SRD",
    name,
    content_type: "spell",
    data: {
      level: 0,
      school: "Evocation",
      casting_time: "1 action",
      range: "120 feet",
      components: "V, S",
      duration: "Instantaneous",
      classes: "Wizard",
      description: `${name} is a beam of fire.`,
    },
  };
}

let server: Server;
let baseUrl: string;
let adminCookie = "";
let dmCookie = "";
let playerCookie = "";
const seenKeys: string[] = [];

before(async () => {
  setupTestDatabase();
  const admin = await createUser("grim-admin", "password-1");
  const player = await createUser("grim-player", "password-1");
  const dm = await createUser("grim-dm", "password-1");
  assert.equal(admin.role, "admin");
  assert.equal(player.role, "player");
  await updateUserRole(dm.id, "dm");

  const app = express();
  app.use(express.json());
  app.use(createSessionMiddleware());
  app.use(resolveAuth);
  app.use("/api/auth", authRouter);
  app.use("/api/integrations/grimoire", grimoireRouter);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("no port");
  baseUrl = `http://127.0.0.1:${addr.port}`;

  adminCookie = await login("grim-admin", "password-1");
  dmCookie = await login("grim-dm", "password-1");
  playerCookie = await login("grim-player", "password-1");

  setGrimoireFetchForTests(async (input, init) => {
    const url = String(input);
    const key = new Headers(init?.headers).get("X-API-Key") ?? "";
    seenKeys.push(key);
    assert.equal(url.includes(key), false);
    if (key === "grim_bad") return jsonResponse(401, { detail: "Invalid or expired API key" });
    if (url.endsWith("/api/content/packs") || url.includes("/api/content/packs?")) {
      return jsonResponse(200, {
        packs: [{ pack_id: "srd", schema_id: "dnd-5e-2014", name: "SRD 5.1", version: "1.12.0", description: "", license: "CC-BY-4.0", attribution: "", entry_count: 2 }],
      });
    }
    if (url.includes("/types")) {
      return jsonResponse(200, { content_types: [{ name: "spell", label: "Spell", label_plural: "Spells", entry_count: 2 }] });
    }
    if (url.includes("/resolve")) {
      const ids = new URL(url).searchParams.get("ids")?.split(",") ?? [];
      const entries = Object.fromEntries(ids.map((id) => [id, spell(id, id === "spell-ray" ? "Ray of Frost" : "Fire Bolt")]));
      return jsonResponse(200, { entries });
    }
    if (url.includes("/spell")) {
      return jsonResponse(200, { entries: [spell("spell-fire-bolt", "Fire Bolt")], total: 1, page: 1, page_size: 50 });
    }
    return jsonResponse(404, { detail: "not found" });
  });
});

after(async () => {
  setGrimoireFetchForTests(null);
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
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

function authed(cookie: string, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("cookie", cookie);
  return fetch(`${baseUrl}${path}`, { ...init, headers });
}

describe("Grimoire route auth and key masking", () => {
  it("rejects anonymous and player callers", async () => {
    assert.equal((await fetch(`${baseUrl}/api/integrations/grimoire/config`)).status, 401);
    assert.equal((await authed(playerCookie, "/api/integrations/grimoire/config")).status, 403);
    assert.equal((await authed(playerCookie, "/api/integrations/grimoire/packs")).status, 403);
    const dmPut = await authed(dmCookie, "/api/integrations/grimoire/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: "http://grimoire.local:9481" }),
    });
    assert.equal(dmPut.status, 403);
  });

  it("rejects a malformed server URL", async () => {
    const res = await authed(adminCookie, "/api/integrations/grimoire/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: "ftp://grimoire.local", apiKey: API_KEY }),
    });
    assert.equal(res.status, 400);
    const body = await res.json() as { error: string };
    assert.match(body.error, /http and https/);
  });

  it("stores the key and never returns it", async () => {
    const saved = await authed(adminCookie, "/api/integrations/grimoire/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: "http://grimoire.local:9481/", apiKey: API_KEY, autoApprove: false }),
    });
    assert.equal(saved.status, 200);
    const savedText = await saved.text();
    assert.equal(savedText.includes("supersecret"), false);
    assert.equal(savedText.includes(API_KEY), false);
    const savedBody = JSON.parse(savedText) as { config: { configured: boolean; baseUrl: string; apiKeySet: boolean; apiKeyMasked: string; apiKey?: string } };
    assert.equal(savedBody.config.configured, true);
    assert.equal(savedBody.config.baseUrl, "http://grimoire.local:9481");
    assert.equal(savedBody.config.apiKeySet, true);
    assert.equal(savedBody.config.apiKeyMasked.endsWith("1234"), true);
    assert.equal("apiKey" in savedBody.config, false);

    const got = await authed(dmCookie, "/api/integrations/grimoire/config");
    assert.equal(got.status, 200);
    const gotText = await got.text();
    assert.equal(gotText.includes(API_KEY), false);
    assert.equal(gotText.includes("supersecret"), false);
  });

  it("tests a connection without echoing the submitted key", async () => {
    const res = await authed(adminCookie, "/api/integrations/grimoire/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: "http://grimoire.local:9481", apiKey: "grim_bad" }),
    });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.equal(text.includes("grim_bad"), false);
    const body = JSON.parse(text) as { ok: boolean; detail: string; permissions: { catalog: string } };
    assert.equal(body.ok, false);
    assert.match(body.detail, /Invalid or expired/);

    const ok = await authed(adminCookie, "/api/integrations/grimoire/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const okBody = await ok.json() as { ok: boolean; schemas: string[]; packs: { name: string }[] };
    assert.equal(okBody.ok, true);
    assert.deepEqual(okBody.schemas, ["dnd-5e-2014"]);
    assert.equal(okBody.packs[0]?.name, "SRD 5.1");
    assert.ok(seenKeys.includes(API_KEY));
  });

  it("lets a DM browse and import, and only an admin auto-approve", async () => {
    const packs = await authed(dmCookie, "/api/integrations/grimoire/packs");
    assert.equal(packs.status, 200);

    const browse = await authed(dmCookie, "/api/integrations/grimoire/browse?schemaId=dnd-5e-2014&contentType=spell&search=fire");
    assert.equal(browse.status, 200);
    const browseBody = await browse.json() as { entries: { name: string; entryId: string }[] };
    assert.equal(browseBody.entries[0]?.name, "Fire Bolt");

    const dmImport = await authed(dmCookie, "/api/integrations/grimoire/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ schemaId: "dnd-5e-2014", entryIds: ["spell-ray"], autoApprove: true }),
    });
    assert.equal(dmImport.status, 200);
    const dmBody = await dmImport.json() as { results: { status: string; id?: number; name: string }[] };
    assert.equal(dmBody.results[0]?.status, "created");
    assert.equal(dmBody.results[0]?.name, "Ray of Frost");
    const pending = getCustomContent(dmBody.results[0]!.id!);
    assert.equal(pending?.status, "pending");

    const adminImport = await authed(adminCookie, "/api/integrations/grimoire/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ schemaId: "dnd-5e-2014", entryIds: ["spell-fire-bolt"], autoApprove: true }),
    });
    const adminBody = await adminImport.json() as { results: { status: string; id?: number }[] };
    assert.equal(adminBody.results[0]?.status, "created");
    assert.equal(getCustomContent(adminBody.results[0]!.id!)?.status, "approved");

    const again = await authed(adminCookie, "/api/integrations/grimoire/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ schemaId: "dnd-5e-2014", entryIds: ["spell-fire-bolt"], autoApprove: true }),
    });
    const againBody = await again.json() as { results: { status: string }[] };
    assert.equal(againBody.results[0]?.status, "updated");
  });
});
