import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { getPackStatBlock, listPackCandidates } from "../services/monster-packs.service.js";

export const monsterPacksRouter = Router();

monsterPacksRouter.use(requireAuth);

monsterPacksRouter.get("/", (_req, res) => {
  res.json({ monsters: listPackCandidates() });
});

// Ids look like `pack:monster-2:wolf` — one path segment, no slashes.
monsterPacksRouter.get("/:id", (req, res) => {
  const monster = getPackStatBlock(req.params.id);
  if (!monster) {
    res.status(404).json({ error: "Monster not found" });
    return;
  }
  res.json({ monster });
});
