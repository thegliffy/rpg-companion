import { randomUUID } from "node:crypto";
import {
  applyWorkflow,
  type ComfyGraph,
  type WorkflowBinding,
  type WorkflowValues,
} from "shared";
import { llmHeaders } from "../llm/client.js";

// ComfyUI stays on the server. The browser never talks to it, so CORS and exposure
// are not the client's problem. Progress comes from /ws; the image comes from /view.

export interface ComfyConnection {
  baseUrl: string;
  apiKey: string;
  basicUser: string;
  basicPassword: string;
  extraHeaders: Record<string, string>;
  checkpoint: string;
  graph: ComfyGraph;
  binding: WorkflowBinding;
}

export interface ComfyProgress {
  value: number;
  max: number;
  node: string | null;
}

export interface ComfySocket {
  onopen: (() => void) | null;
  onmessage: ((event: { data: string }) => void) | null;
  onerror: ((error: unknown) => void) | null;
  close: () => void;
}

export interface ComfyTestResult {
  ok: boolean;
  detail: string;
  checkpoints: string[];
}

const COMFY_TIMEOUT_MS = 600_000;

let fetchImpl: typeof fetch = globalThis.fetch;
let socketFactory: (url: string) => ComfySocket = (url) => new WebSocket(url) as unknown as ComfySocket;

export function setComfyTransportForTests(fetchFn: typeof fetch | null, sockets?: (url: string) => ComfySocket) {
  fetchImpl = fetchFn ?? globalThis.fetch;
  socketFactory = sockets ?? ((url) => new WebSocket(url) as unknown as ComfySocket);
}

function headers(connection: Pick<ComfyConnection, "apiKey" | "basicUser" | "basicPassword" | "extraHeaders">): Headers {
  const out = llmHeaders(connection);
  for (const [key, value] of Object.entries(connection.extraHeaders)) {
    const name = key.toLowerCase();
    if (name === "authorization" || name === "x-llm-authorization" || name === "host" || name === "cookie") continue;
    out.set(key, value);
  }
  return out;
}

type ComfyHttp = Pick<ComfyConnection, "baseUrl" | "apiKey" | "basicUser" | "basicPassword" | "extraHeaders">;

export async function listCheckpoints(connection: ComfyHttp, signal?: AbortSignal): Promise<string[]> {
  const response = await fetchImpl(`${connection.baseUrl.replace(/\/+$/, "")}/object_info/CheckpointLoaderSimple`, {
    headers: headers(connection),
    signal,
  });
  if (!response.ok) throw new ComfyUnavailable(`ComfyUI returned ${response.status}`);
  const data = (await response.json()) as {
    CheckpointLoaderSimple?: { input?: { required?: { ckpt_name?: [string[]] } } };
  };
  return data.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] ?? [];
}

export async function testComfy(connection: ComfyHttp & { checkpoint: string }, signal?: AbortSignal): Promise<ComfyTestResult> {
  try {
    const timeout = AbortSignal.timeout(10_000);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const root = connection.baseUrl.replace(/\/+$/, "");
    const [info, queue] = await Promise.all([
      listCheckpoints(connection, combined),
      fetchImpl(`${root}/queue`, { headers: headers(connection), signal: combined }),
    ]);
    if (!queue.ok) return { ok: false, detail: `queue endpoint returned ${queue.status}`, checkpoints: info };
    const found = connection.checkpoint ? info.includes(connection.checkpoint) : info.length > 0;
    return {
      ok: found,
      checkpoints: info,
      detail: found
        ? `checkpoint present (${connection.checkpoint || info[0]})`
        : `reachable, but checkpoint missing. Available: ${info.join(", ") || "none"}`,
    };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : "unreachable", checkpoints: [] };
  }
}

export async function generateComfyImage(options: {
  connection: ComfyConnection;
  values: WorkflowValues;
  signal?: AbortSignal;
  onProgress?: (progress: ComfyProgress) => void;
}): Promise<Buffer> {
  const root = options.connection.baseUrl.replace(/\/+$/, "");
  const clientId = randomUUID();
  const graph = applyWorkflow(options.connection.graph, options.connection.binding, options.values);
  const socket = openSocket(root, clientId);
  let finished = false;
  let failed = false;
  const pending: string[] = [];
  const promptIdBox: { id: string | null } = { id: null };
  const handle = (raw: string, promptId: string | null) => {
    const message = parseSocketMessage(raw);
    if (!message) return;
    if (promptId && message.promptId && message.promptId !== promptId) return;
    if (!promptId) {
      pending.push(raw);
      return;
    }
    if (message.progress) options.onProgress?.(message.progress);
    if (message.error) failed = true;
    if (message.done) finished = true;
  };
  if (socket) socket.onmessage = (event) => handle(event.data, promptIdBox.id);
  const queued = await fetchImpl(`${root}/prompt`, {
    method: "POST",
    headers: headers(options.connection),
    body: JSON.stringify({ prompt: graph, client_id: clientId }),
    signal: options.signal,
  });
  if (!queued.ok) {
    socket?.close();
    const body = await queued.text().catch(() => "");
    throw new ComfyUnavailable(`ComfyUI rejected the job (${queued.status}): ${body.slice(0, 300)}`);
  }
  const { prompt_id: promptId } = (await queued.json()) as { prompt_id?: string };
  if (!promptId) {
    socket?.close();
    throw new ComfyUnavailable("ComfyUI did not return a prompt id");
  }
  promptIdBox.id = promptId;
  for (const raw of pending) handle(raw, promptId);

  const deadline = Date.now() + COMFY_TIMEOUT_MS;
  let image: ComfyImageRef | null = null;
  while (Date.now() < deadline) {
    if (options.signal?.aborted) {
      socket?.close();
      throw new ComfyCancelled();
    }
    if (failed) {
      socket?.close();
      throw new ComfyUnavailable("ComfyUI failed to generate the image");
    }
    image = await readHistoryImage(root, options.connection, promptId, options.signal);
    if (image) break;
    if (finished) {
      image = await readHistoryImage(root, options.connection, promptId, options.signal);
      break;
    }
    await delay(finished ? 50 : 1000, options.signal);
  }
  socket?.close();
  if (!image) throw new ComfyUnavailable("ComfyUI generation timed out", 504);
  const view = await fetchImpl(
    `${root}/view?filename=${encodeURIComponent(image.filename)}&subfolder=${encodeURIComponent(image.subfolder)}&type=${encodeURIComponent(image.type)}`,
    { headers: headers(options.connection), signal: options.signal },
  );
  if (!view.ok) throw new ComfyUnavailable("ComfyUI image fetch failed");
  return Buffer.from(await view.arrayBuffer());
}

interface ComfyImageRef {
  filename: string;
  subfolder: string;
  type: string;
}

async function readHistoryImage(
  root: string,
  connection: Pick<ComfyConnection, "apiKey" | "basicUser" | "basicPassword" | "extraHeaders">,
  promptId: string,
  signal?: AbortSignal,
): Promise<ComfyImageRef | null> {
  const response = await fetchImpl(`${root}/history/${promptId}`, { headers: headers(connection), signal });
  if (!response.ok) return null;
  const history = (await response.json()) as Record<
    string,
    { status?: { status_str?: string }; outputs?: Record<string, { images?: { filename?: string; subfolder?: string; type?: string }[] }> }
  >;
  const entry = history[promptId];
  if (!entry) return null;
  const status = entry.status?.status_str;
  if (status === "error" || status === "execution_error") throw new ComfyUnavailable("ComfyUI failed to generate the image");
  const image = Object.values(entry.outputs ?? {})
    .flatMap((output) => output.images ?? [])
    .find((item) => item.filename);
  if (!image?.filename) return null;
  return { filename: image.filename, subfolder: image.subfolder ?? "", type: image.type ?? "output" };
}

function comfySocketUrl(httpUrl: string, clientId: string): string {
  const url = new URL(httpUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/ws`;
  url.search = `?clientId=${encodeURIComponent(clientId)}`;
  url.hash = "";
  return url.toString();
}

function openSocket(root: string, clientId: string): ComfySocket | null {
  try {
    const socket = socketFactory(comfySocketUrl(root, clientId));
    return socket;
  } catch {
    return null;
  }
}

function parseSocketMessage(raw: string): { promptId?: string; progress?: ComfyProgress; done?: boolean; error?: boolean } | null {
  try {
    const message = JSON.parse(raw) as { type?: string; data?: { value?: number; max?: number; node?: string | null; prompt_id?: string } };
    const data = message.data;
    if (!data) return null;
    if (message.type === "progress") {
      return { promptId: data.prompt_id, progress: { value: data.value ?? 0, max: data.max ?? 0, node: data.node ?? null } };
    }
    if (message.type === "executing") {
      return { promptId: data.prompt_id, done: data.node === null };
    }
    if (message.type === "execution_error" || message.type === "execution_interrupted") {
      return { promptId: data.prompt_id, error: true, done: true };
    }
    return null;
  } catch {
    return null;
  }
}

function delay(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new ComfyCancelled());
    }, { once: true });
  });
}

export class ComfyUnavailable extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "ComfyUnavailable";
    this.status = status;
  }
}

export class ComfyCancelled extends Error {
  constructor() {
    super("Image generation cancelled");
    this.name = "ComfyCancelled";
  }
}
