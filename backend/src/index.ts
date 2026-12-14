import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type { ErrorRequestHandler } from "express";
import { closeDb, db } from "./db/client.js";
import { sql } from "drizzle-orm";
import { createSessionMiddleware } from "./middleware/session.js";
import { requireSameSiteOrigin } from "./middleware/csrf.js";
import { resolveAuth } from "./middleware/auth.js";
import { authRouter } from "./routes/auth.routes.js";
import { campaignsRouter } from "./routes/campaigns.routes.js";
import { charactersRouter } from "./routes/characters.routes.js";
import { notesRouter } from "./routes/notes.routes.js";
import { encountersRouter } from "./routes/encounters.routes.js";
import { rollsRouter } from "./routes/rolls.routes.js";
import { adminRouter } from "./routes/admin.routes.js";
import { customContentRouter } from "./routes/customContent.routes.js";
import { grimoireRouter } from "./routes/grimoire.routes.js";
import { libraryRouter } from "./routes/library.routes.js";
import { monsterPacksRouter } from "./routes/monsterPacks.routes.js";
import { tokensRouter } from "./routes/tokens.routes.js";
import { sharedCharactersRouter } from "./routes/sharedCharacters.routes.js";
import { studioRouter } from "./routes/studio.routes.js";
import { createSocketServer } from "./sockets/index.js";

const app = express();
const port = process.env.PORT ? Number(process.env.PORT) : 3001;

app.set("trust proxy", 1);

const sessionMiddleware = createSessionMiddleware();

// 100kb default is too small for bulk-import packs (#123): a 200-row pack of full book
// entries (descriptions, actions) easily runs 300kb+.
app.use(express.json({ limit: "2mb" }));
app.use(sessionMiddleware);
// Same-site guard for cookie-riding state changes (see middleware/csrf.ts for the threat model).
// Mounted app-wide so no future router forgets it; GETs are exempt since they never mutate.
app.use((req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  // The CSRF check compares Origin against the request's own host. Behind the Vite dev proxy
  // those always differ (:5173 vs :3001) even though nothing cross-origin happened, so dev
  // trusts Sec-Fetch-Site alone (production is same-origin end-to-end behind Caddy). The
  // exemption additionally requires `Sec-Fetch-Site: same-origin` — an unforgeable header a real
  // browser only sends for genuine same-site requests — so it can't be used to smuggle a
  // cross-site POST. DEV_VITE_PROXY is set in backend/.env (dev only; never in the image).
  if (
    process.env.DEV_VITE_PROXY &&
    req.get("sec-fetch-site") === "same-origin" &&
    req.get("origin")?.includes(":5173")
  ) {
    return next();
  }
  return requireSameSiteOrigin()(req, res, next);
});
// Resolves caller identity from a bearer token or the session cookie into req.authUserId (#147).
// Must run after sessionMiddleware (it reads req.session) and before every router.
app.use(resolveAuth);

app.get("/api/health", (_req, res) => {
  const version = process.env.APP_VERSION ?? "dev";
  const commit = process.env.GIT_SHA ?? "dev";
  try {
    db.run(sql`select 1`);
    res.json({ status: "ok", db: "ok", version, commit });
  } catch (err) {
    console.error("Health check DB error:", err);
    res.status(500).json({ status: "error", error: "database unavailable", version, commit });
  }
});

app.use("/api/auth", authRouter);
app.use("/api/campaigns", campaignsRouter);
app.use("/api/characters", charactersRouter);
app.use("/api/notes", notesRouter);
app.use("/api/encounters", encountersRouter);
app.use("/api/rolls", rollsRouter);
app.use("/api/admin", adminRouter);
app.use("/api/custom-content", customContentRouter);
app.use("/api/integrations/grimoire", grimoireRouter);
app.use("/api/library", libraryRouter);
app.use("/api/monster-packs", monsterPacksRouter);
app.use("/api/tokens", tokensRouter);
app.use("/api/studio", studioRouter);
// Deliberately NOT behind requireAuth -- see sharedCharacters.routes.ts for why this is safe.
app.use("/api/shared/characters", sharedCharactersRouter);

if (process.env.NODE_ENV === "production") {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const frontendDist = path.join(__dirname, "../../frontend-dist");
  app.use(express.static(frontendDist));
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.sendFile(path.join(frontendDist, "index.html"));
  });
}

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
};
app.use(errorHandler);

const server = http.createServer(app);
createSocketServer(server, sessionMiddleware);

server.listen(port, () => {
  console.log(`Backend listening on http://localhost:${port}`);
});

function shutdown(signal: string) {
  console.log(`Shutting down (${signal})`);
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => {
    closeDb();
    process.exit(0);
  }, 5_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
