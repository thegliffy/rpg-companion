import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { DEFAULT_WORKFLOW_BINDING, defaultComfyWorkflow } from "shared";
import { generateComfyImage, setComfyTransportForTests, testComfy, type ComfyConnection, type ComfySocket } from "./client.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

function connection(): ComfyConnection {
  return {
    baseUrl: "http://comfy.local:8188",
    apiKey: "comfy-key",
    basicUser: "casa",
    basicPassword: "s3cret",
    extraHeaders: { "X-Trace": "studio" },
    checkpoint: "sd_xl.safetensors",
    graph: defaultComfyWorkflow(),
    binding: DEFAULT_WORKFLOW_BINDING,
  };
}

class FakeSocket implements ComfySocket {
  onopen: (() => void) | null = null;
  onerror: ((error: unknown) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  closed = false;
  close() {
    this.closed = true;
  }
  emit(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}

const history = {
  "prompt-1": {
    status: { status_str: "success", completed: true },
    outputs: {
      "9": { images: [{ filename: "rpgcompanion_00001_.png", subfolder: "", type: "output" }] },
    },
  },
};

after(() => setComfyTransportForTests(null));

describe("ComfyUI client", () => {
  it("tests object_info and queue with basic auth plus the API key header", async () => {
    const seen: string[] = [];
    setComfyTransportForTests(async (input, init) => {
      const url = String(input);
      seen.push(url);
      const headers = new Headers(init?.headers);
      assert.match(headers.get("Authorization") ?? "", /^Basic /);
      assert.equal(headers.get("X-LLM-Authorization"), "Bearer comfy-key");
      assert.equal(headers.get("X-Trace"), "studio");
      if (url.endsWith("/object_info/CheckpointLoaderSimple")) {
        return new Response(
          JSON.stringify({
            CheckpointLoaderSimple: { input: { required: { ckpt_name: [["sd_xl.safetensors", "other.safetensors"]] } } },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ queue_running: [], queue_pending: [] }), { status: 200 });
    });
    const result = await testComfy(connection());
    assert.equal(result.ok, true);
    assert.deepEqual(result.checkpoints, ["sd_xl.safetensors", "other.safetensors"]);
    assert.equal(seen.some((url) => url.endsWith("/queue")), true);
  });

  it("queues a prompt, reports websocket progress, and downloads /view", async () => {
    const socket = new FakeSocket();
    let promptBody = "";
    setComfyTransportForTests(
      async (input, init) => {
        const url = String(input);
        if (url.endsWith("/prompt")) {
          promptBody = String(init?.body ?? "");
          socket.emit({ type: "progress", data: { value: 2, max: 4, prompt_id: "prompt-1", node: "3" } });
          socket.emit({ type: "executing", data: { node: null, prompt_id: "prompt-1" } });
          return new Response(JSON.stringify({ prompt_id: "prompt-1", number: 1, node_errors: {} }), { status: 200 });
        }
        if (url.includes("/history/prompt-1")) return new Response(JSON.stringify(history), { status: 200 });
        if (url.includes("/view?")) {
          assert.match(url, /filename=rpgcompanion_00001_\.png/);
          return new Response(PNG, { status: 200 });
        }
        return new Response("nope", { status: 404 });
      },
      () => socket,
    );
    const progress: number[] = [];
    const image = await generateComfyImage({
      connection: connection(),
      onProgress: (event) => progress.push(event.value),
      values: {
        positive: "a dwarf cleric",
        negative: "blurry",
        seed: 7,
        width: 896,
        height: 1152,
        steps: 20,
        checkpoint: "sd_xl.safetensors",
      },
    });
    const graph = JSON.parse(promptBody) as { prompt: Record<string, { inputs: Record<string, unknown> }> };
    assert.equal(graph.prompt["6"].inputs.text, "a dwarf cleric");
    assert.equal(graph.prompt["4"].inputs.ckpt_name, "sd_xl.safetensors");
    assert.equal(graph.prompt["3"].inputs.seed, 7);
    assert.deepEqual(progress, [2]);
    assert.equal(image[0], 0x89);
    assert.equal(socket.closed, true);
  });
});
