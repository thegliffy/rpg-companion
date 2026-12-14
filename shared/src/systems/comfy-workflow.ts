// ComfyUI prompt graphs in API format (the "Save (API Format)" export).
// Placeholders are filled on the server. A custom graph is accepted only when every
// placeholder is mapped onto a node input that actually exists.

export interface ComfyNode {
  class_type: string;
  inputs: Record<string, unknown>;
}

export type ComfyGraph = Record<string, ComfyNode>;

export interface WorkflowField {
  node: string;
  field: string;
}

export interface WorkflowBinding {
  positive: WorkflowField;
  negative: WorkflowField;
  seed: WorkflowField;
  width: WorkflowField;
  height: WorkflowField;
  steps: WorkflowField;
  checkpoint: WorkflowField;
}

export interface WorkflowValues {
  positive: string;
  negative: string;
  seed: number;
  width: number;
  height: number;
  steps: number;
  checkpoint: string;
}

export const DEFAULT_WORKFLOW_BINDING: WorkflowBinding = {
  positive: { node: "6", field: "text" },
  negative: { node: "7", field: "text" },
  seed: { node: "3", field: "seed" },
  width: { node: "5", field: "width" },
  height: { node: "5", field: "height" },
  steps: { node: "3", field: "steps" },
  checkpoint: { node: "4", field: "ckpt_name" },
};

/** Core-node SDXL text-to-image graph. Portrait-shaped latent, no custom nodes. */
export function defaultComfyWorkflow(): ComfyGraph {
  return {
    "3": {
      class_type: "KSampler",
      inputs: {
        seed: 0,
        steps: 30,
        cfg: 6,
        sampler_name: "dpmpp_2m",
        scheduler: "karras",
        denoise: 1,
        model: ["4", 0],
        positive: ["6", 0],
        negative: ["7", 0],
        latent_image: ["5", 0],
      },
    },
    "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "model.safetensors" } },
    "5": { class_type: "EmptyLatentImage", inputs: { width: 896, height: 1152, batch_size: 1 } },
    "6": { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["4", 1] } },
    "7": { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["4", 1] } },
    "8": { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
    "9": { class_type: "SaveImage", inputs: { filename_prefix: "rpgcompanion", images: ["8", 0] } },
  };
}

const BINDING_KEYS = ["positive", "negative", "seed", "width", "height", "steps", "checkpoint"] as const;

export function parseWorkflowBinding(value: unknown): WorkflowBinding | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const binding = {} as WorkflowBinding;
  for (const key of BINDING_KEYS) {
    const field = record[key];
    if (!field || typeof field !== "object") return null;
    const node = (field as { node?: unknown }).node;
    const input = (field as { field?: unknown }).field;
    if (typeof node !== "string" || !node.trim() || typeof input !== "string" || !input.trim()) return null;
    binding[key] = { node: node.trim(), field: input.trim() };
  }
  return binding;
}

/** Accepts a raw API graph or `{ prompt: graph }`. Rejects the UI-format workflow (a `nodes` array). */
export function parseApiWorkflow(value: unknown): { graph: ComfyGraph } | { error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { error: "Workflow JSON must be an object in ComfyUI API format." };
  }
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.nodes)) {
    return {
      error: "This is the ComfyUI editor format. In ComfyUI use Save (API Format) and upload that file.",
    };
  }
  const graph = (record.prompt && typeof record.prompt === "object" && !Array.isArray(record.prompt)
    ? record.prompt
    : record) as Record<string, unknown>;
  const nodes: ComfyGraph = {};
  for (const [id, node] of Object.entries(graph)) {
    if (!node || typeof node !== "object" || Array.isArray(node)) {
      return { error: `Node ${id} is not an API-format node.` };
    }
    const classType = (node as { class_type?: unknown }).class_type;
    const inputs = (node as { inputs?: unknown }).inputs;
    if (typeof classType !== "string" || !classType) {
      return { error: `Node ${id} is missing class_type. Upload the API-format workflow.` };
    }
    if (!inputs || typeof inputs !== "object" || Array.isArray(inputs)) {
      return { error: `Node ${id} is missing an inputs object.` };
    }
    nodes[id] = { class_type: classType, inputs: { ...(inputs as Record<string, unknown>) } };
  }
  if (Object.keys(nodes).length === 0) return { error: "The workflow has no nodes." };
  return { graph: nodes };
}

export function bindingErrors(graph: ComfyGraph, binding: WorkflowBinding): string[] {
  const errors: string[] = [];
  for (const key of BINDING_KEYS) {
    const { node, field } = binding[key];
    const found = graph[node];
    if (!found) {
      errors.push(`${key} is mapped to node ${node}, which is not in the workflow.`);
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(found.inputs, field)) {
      errors.push(`${key} is mapped to ${node}.${field}, but that input does not exist.`);
    }
  }
  return errors;
}

export function applyWorkflow(graph: ComfyGraph, binding: WorkflowBinding, values: WorkflowValues): ComfyGraph {
  const errors = bindingErrors(graph, binding);
  if (errors.length > 0) throw new Error(errors[0]);
  const next: ComfyGraph = {};
  for (const [id, node] of Object.entries(graph)) {
    next[id] = { class_type: node.class_type, inputs: { ...node.inputs } };
  }
  const write = (key: keyof WorkflowBinding, value: string | number) => {
    const { node, field } = binding[key];
    next[node].inputs[field] = value;
  };
  write("positive", values.positive);
  write("negative", values.negative);
  write("seed", values.seed);
  write("width", values.width);
  write("height", values.height);
  write("steps", values.steps);
  write("checkpoint", values.checkpoint);
  return next;
}

export interface WorkflowNodeSummary {
  id: string;
  classType: string;
  inputs: string[];
}

export function summarizeWorkflow(graph: ComfyGraph): WorkflowNodeSummary[] {
  return Object.entries(graph).map(([id, node]) => ({
    id,
    classType: node.class_type,
    inputs: Object.keys(node.inputs),
  }));
}
