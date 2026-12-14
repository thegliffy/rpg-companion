import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import express from "express";
import type { Server } from "node:http";
import { rawDb, resetDbForTests } from "../db/client.js";
import { setupTestDatabase } from "../test/harness.js";
import { createSessionMiddleware } from "./session.js";
import { resolveAuth } from "./auth.js";
import { authRouter } from "../routes/auth.routes.js";
import { createUser } from "../services/users.service.js";

process.env.SESSION_SECRET = process.env.SESSION_SECRET ?? "test-session-secret";

let dbPath = "";
let first: Server;
let second: Server;

function app() {
  const server = express();
  server.use(express.json());
  server.use(createSessionMiddleware());
  server.use(resolveAuth);
  server.use("/api/auth", authRouter);
  return server;
}

function listen(server: express.Express): Promise<Server> {
  return new Promise((resolve) => {
    const listening = server.listen(0, "127.0.0.1", () => resolve(listening));
  });
}

function baseUrl(server: Server): string {
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("no port");
  return `http://127.0.0.1:${addr.port}`;
}

before(async () => {
  dbPath = setupTestDatabase();
  await createUser("persist-user", "password-1");
  first = await listen(app());
});

after(async () => {
  await Promise.all(
    [first, second].filter(Boolean).map(
      (server) => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
    ),
  );
});

describe("sessions survive a process restart", () => {
  it("keeps the login in SQLite and accepts the same cookie from a new process", async () => {
    const login = await fetch(`${baseUrl(first)}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "persist-user", password: "password-1" }),
    });
    assert.equal(login.status, 200);
    const setCookie = login.headers.getSetCookie().join(";");
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.equal(/;\s*Secure/i.test(setCookie), false);
    const cookie = login.headers.getSetCookie().map((part) => part.split(";")[0]).join("; ");

    const stored = rawDb.prepare("SELECT COUNT(*) AS n FROM sessions").get() as { n: number };
    assert.equal(stored.n, 1);

    // Close and reopen the database file, the way a new container does on the same volume.
    resetDbForTests(dbPath);
    const reopened = rawDb.prepare("SELECT COUNT(*) AS n FROM sessions").get() as { n: number };
    assert.equal(reopened.n, 1);
    second = await listen(app());
    const session = await fetch(`${baseUrl(second)}/api/auth/session`, { headers: { cookie } });
    assert.equal(session.status, 200);
    const body = (await session.json()) as { user: { username: string } };
    assert.equal(body.user.username, "persist-user");
  });
});
