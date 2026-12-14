import { Router } from "express";
import { updateUserRoleSchema, resetUserPasswordSchema, reassignCharacterOwnerSchema, aiSettingsSchema } from "shared";
import { getAiSecrets, getPublicAiSettings, setAiSettings } from "../services/settings.service.js";
import { listModels, LlmError, type LlmEndpoint } from "../services/llm/client.js";
import { testComfy } from "../services/comfy/client.js";
import { activeWorkflow, clearCustomWorkflow, comfyConnection, writeCustomWorkflow } from "../services/comfy/runtime.js";
import { bindingErrors, parseApiWorkflow, parseWorkflowBinding, summarizeWorkflow, DEFAULT_WORKFLOW_BINDING } from "shared";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import {
  listUsers,
  updateUserRole,
  resetUserPassword,
  toPublicUser,
  findUserById,
  countUserDependants,
  hasAnyDependants,
  countAdmins,
  deleteUser,
} from "../services/users.service.js";
import { listAllCharacters, reassignCharacterOwner } from "../services/characters.service.js";

export const adminRouter = Router();

adminRouter.use(requireAuth, requireAdmin);

adminRouter.get("/users", (_req, res) => {
  const users = listUsers().map(toPublicUser);
  res.json({ users });
});

adminRouter.get("/characters", (_req, res) => {
  res.json({ characters: listAllCharacters() });
});

adminRouter.patch("/characters/:id/owner", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid character id" });
    return;
  }

  const parsed = reassignCharacterOwnerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  if (!findUserById(parsed.data.ownerUserId)) {
    res.status(400).json({ error: "Target user not found" });
    return;
  }

  const updated = await reassignCharacterOwner(id, parsed.data.ownerUserId);
  if (!updated) {
    res.status(404).json({ error: "Character not found" });
    return;
  }
  res.json({ character: updated });
});

adminRouter.patch("/users/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid user id" });
    return;
  }

  const parsed = updateUserRoleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const updated = await updateUserRole(id, parsed.data.role);
  if (!updated) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json({ user: toPublicUser(updated) });
});

adminRouter.patch("/users/:id/password", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid user id" });
    return;
  }

  const parsed = resetUserPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }

  const updated = await resetUserPassword(id, parsed.data.password);
  if (!updated) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json({ user: toPublicUser(updated) });
});

// Blocked, not cascading (#135): a bare delete would fail at the DB with an opaque FK constraint
// error (7 of 9 FKs to users.id are NOT NULL, foreign_keys=ON -- api_tokens joined the list in
// #146) or, worse, silently orphan data if that pragma were ever off. Reassigning or deleting
// dependants is a decision the admin makes deliberately -- see #133 for characters, and
// CustomContentManager for content.
adminRouter.delete("/users/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid user id" });
    return;
  }

  if (id === req.authUserId) {
    res.status(400).json({ error: "You can't delete your own account" });
    return;
  }

  const target = findUserById(id);
  if (!target) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  if (target.role === "admin" && countAdmins() <= 1) {
    res.status(400).json({ error: "Can't delete the last remaining admin" });
    return;
  }

  const dependants = countUserDependants(id);
  if (hasAnyDependants(dependants)) {
    res.status(409).json({ error: "This user still owns data -- reassign or delete it first", dependants });
    return;
  }

  await deleteUser(id);
  res.status(204).send();
});

// --- AI settings ---------------------------------------------------------------------------
// Admin-configurable AI backends (see settings.service.ts). GET returns the effective values
// (saved overrides, falling back to env defaults); PUT upserts a subset. The test endpoints
// ping each backend so the Settings page can show which one is broken before you generate.

function llmEndpoint(overrides?: { baseUrl?: string; apiKey?: string; basicUser?: string; basicPassword?: string }): LlmEndpoint {
  const saved = getAiSecrets();
  return {
    baseUrl: overrides?.baseUrl?.trim() || saved.llmUrl,
    model: saved.llmModel,
    apiKey: overrides?.apiKey?.trim() || saved.llmApiKey,
    basicUser: overrides?.basicUser !== undefined ? overrides.basicUser.trim() : saved.llmBasicUser,
    basicPassword: overrides?.basicPassword !== undefined && overrides.basicPassword !== "" ? overrides.basicPassword : saved.llmBasicPassword,
  };
}

adminRouter.get("/settings/ai", (_req, res) => {
  res.json({ settings: getPublicAiSettings() });
});

adminRouter.put("/settings/ai", async (req, res) => {
  const parsed = aiSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  res.json({ settings: await setAiSettings(parsed.data) });
});

const modelProbeBody = aiSettingsSchema.pick({
  llmUrl: true,
  llmApiKey: true,
  llmBasicUser: true,
  llmBasicPassword: true,
}).partial();

adminRouter.post("/settings/ai/models", async (req, res) => {
  const parsed = modelProbeBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  const endpoint = llmEndpoint({
    baseUrl: parsed.data.llmUrl,
    apiKey: parsed.data.llmApiKey,
    basicUser: parsed.data.llmBasicUser,
    basicPassword: parsed.data.llmBasicPassword,
  });
  try {
    const models = await listModels(endpoint, 15_000);
    res.json({ models });
  } catch (err) {
    const detail = err instanceof LlmError ? err.message : "The models endpoint is unreachable.";
    res.status(502).json({ error: detail });
  }
});

adminRouter.get("/settings/ai/test", async (_req, res) => {
  const settings = getAiSecrets();
  const out: { llm: { ok: boolean; detail: string }; comfy: { ok: boolean; detail: string } } = {
    llm: { ok: false, detail: "" },
    comfy: { ok: false, detail: "" },
  };

  try {
    const ids = await listModels(llmEndpoint(), 10_000);
    const found = ids.includes(settings.llmModel);
    const auth = settings.llmBasicUser ? (settings.llmApiKey ? "HTTP basic auth plus API key" : "HTTP basic auth") : settings.llmApiKey ? "bearer token" : "no auth";
    out.llm = {
      ok: found,
      detail: found
        ? `model present (${settings.llmModel}); ${auth}`
        : `reachable, but model not loaded. Loaded: ${ids.join(", ") || "none"}`,
    };
  } catch (err) {
    out.llm = { ok: false, detail: err instanceof LlmError ? err.message : err instanceof Error ? err.message : "unreachable" };
  }

  if (!settings.comfyUrl.trim()) {
    out.comfy = { ok: false, detail: "not configured" };
  } else {
    const connection = comfyConnection();
    const result = connection
      ? await testComfy(connection)
      : { ok: false, detail: "not configured", checkpoints: [] as string[] };
    // The portrait path renders on the built-in graph with its own checkpoint;
    // verify that name exists too so a typo fails here, not mid-generation.
    let detail = result.detail;
    let ok = result.ok;
    const portrait = settings.portraitCheckpoint.trim();
    if (connection && portrait) {
      const found = result.checkpoints.includes(portrait);
      if (!found) ok = false;
      detail += found ? `; portrait checkpoint present (${portrait})` : `; portrait checkpoint MISSING (${portrait})`;
    }
    out.comfy = { ok, detail };
  }

  res.json(out);
});

adminRouter.get("/settings/ai/comfy/checkpoints", async (_req, res) => {
  const connection = comfyConnection();
  if (!connection) {
    res.status(503).json({ error: "ComfyUI is not configured." });
    return;
  }
  try {
    const { listCheckpoints } = await import("../services/comfy/client.js");
    const checkpoints = await listCheckpoints(connection);
    res.json({ checkpoints });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "ComfyUI is unreachable." });
  }
});

adminRouter.get("/settings/ai/comfy/workflow", (_req, res) => {
  const workflow = activeWorkflow();
  res.json({ source: workflow.source, binding: workflow.binding, nodes: summarizeWorkflow(workflow.graph) });
});

adminRouter.put("/settings/ai/comfy/workflow", (req, res) => {
  if (req.body?.reset === true) {
    clearCustomWorkflow();
    const workflow = activeWorkflow();
    res.json({ source: workflow.source, binding: workflow.binding, nodes: summarizeWorkflow(workflow.graph) });
    return;
  }
  const parsed = parseApiWorkflow(req.body?.workflow ?? req.body?.prompt);
  if ("error" in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const binding = parseWorkflowBinding(req.body?.binding ?? req.body?.workflow?.binding) ?? DEFAULT_WORKFLOW_BINDING;
  const errors = bindingErrors(parsed.graph, binding);
  if (errors.length > 0) {
    res.status(400).json({ error: errors[0], errors });
    return;
  }
  writeCustomWorkflow(parsed.graph, binding);
  res.json({ source: "custom", binding, nodes: summarizeWorkflow(parsed.graph) });
});
