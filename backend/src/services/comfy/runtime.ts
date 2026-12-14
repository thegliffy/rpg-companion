import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_WORKFLOW_BINDING,
  bindingErrors,
  defaultComfyWorkflow,
  parseApiWorkflow,
  parseWorkflowBinding,
  type ComfyGraph,
  type WorkflowBinding,
} from "shared";
import { getAiSecrets } from "../settings.service.js";
import type { ComfyConnection } from "./client.js";

function dataDir(): string {
  return path.dirname(path.resolve(process.env.DATABASE_PATH ?? "../data/app.db"));
}

export function workflowFilePath(): string {
  return path.join(dataDir(), "comfy-workflow.json");
}

export function studioImageDir(): string {
  return path.join(dataDir(), "studio");
}

interface StoredWorkflow {
  graph: ComfyGraph;
  binding: WorkflowBinding;
}

export function writeCustomWorkflow(graph: ComfyGraph, binding: WorkflowBinding) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(workflowFilePath(), JSON.stringify({ prompt: graph, binding }, null, 2));
}

export function clearCustomWorkflow() {
  const file = workflowFilePath();
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

/** The binding is stored beside the graph. A graph-only file falls back to the default map. */
export function activeWorkflow(): { source: "default" | "custom"; graph: ComfyGraph; binding: WorkflowBinding } {
  const custom = readStored();
  if (custom) return { source: "custom", graph: custom.graph, binding: custom.binding };
  return { source: "default", graph: defaultComfyWorkflow(), binding: DEFAULT_WORKFLOW_BINDING };
}

function readStored(): StoredWorkflow | null {
  const file = workflowFilePath();
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { binding?: unknown; prompt?: unknown };
    const binding = parseWorkflowBinding(raw.binding);
    const { binding: _binding, ...rest } = raw as { binding?: unknown } & Record<string, unknown>;
    const parsed = parseApiWorkflow(rest);
    if ("error" in parsed || !binding) return null;
    if (bindingErrors(parsed.graph, binding).length > 0) return null;
    return { graph: parsed.graph, binding };
  } catch {
    return null;
  }
}

export function comfyConnection(): ComfyConnection | null {
  const settings = getAiSecrets();
  if (!settings.comfyUrl.trim()) return null;
  const workflow = activeWorkflow();
  return {
    baseUrl: settings.comfyUrl,
    checkpoint: settings.comfyCheckpoint,
    apiKey: settings.comfyApiKey,
    basicUser: settings.comfyBasicUser,
    basicPassword: settings.comfyBasicPassword,
    extraHeaders: settings.comfyExtraHeaders,
    graph: workflow.graph,
    binding: workflow.binding,
  };
}

/**
 * The character-portrait path always renders on the built-in CheckpointLoaderSimple
 * graph with its own checkpoint, so a custom studio workflow (e.g. MOSS, whose
 * "checkpoint" is a model directory, not a .safetensors name) never captures it.
 */
export function portraitConnection(): ComfyConnection | null {
  const base = comfyConnection();
  if (!base) return null;
  const settings = getAiSecrets();
  return {
    ...base,
    checkpoint: settings.portraitCheckpoint.trim() || base.checkpoint,
    graph: defaultComfyWorkflow(),
    binding: DEFAULT_WORKFLOW_BINDING,
  };
}
