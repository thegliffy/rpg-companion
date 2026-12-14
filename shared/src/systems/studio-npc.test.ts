import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyWorkflow, defaultComfyWorkflow, DEFAULT_WORKFLOW_BINDING, parseApiWorkflow } from "./comfy-workflow.js";
import { buildImagePrompt, clampImageSide } from "./studio-image.js";
import { buildCustomStatBlock, findSrdMonster, statBlockFromMonster, withStatBlock, type NpcDraft } from "./studio-npc.js";

const prose: NpcDraft = {
  name: "Nell",
  role: "tavern patron",
  appearance: "flour on her sleeves",
  personality: "laughs too loud",
  voice: "quick and nasal",
  motivation: "keep the ovens hot",
  secret: "waters the ale",
  hooks: "asks the party to find her missing yeast",
  notes: "",
  statBlock: null,
};

describe("npc stat blocks", () => {
  it("copies an SRD monster instead of trusting model numbers", () => {
    const guard = findSrdMonster("Guard");
    assert.ok(guard);
    const block = statBlockFromMonster(guard);
    assert.equal(block.source, "srd");
    assert.equal(block.ac, guard.ac);
    assert.equal(block.hp, guard.hp);
    assert.equal(block.abilities.dex, guard.dex);
    const attached = withStatBlock(prose, { mode: "srd", monster: "commoner" });
    assert.equal(attached.draft.statBlock?.monsterName, "Commoner");
    assert.equal(attached.draft.statBlock?.hp, 4);
  });

  it("builds a custom block from the CR table, not from invented numbers", () => {
    const built = buildCustomStatBlock("1/4");
    assert.equal(built.block?.source, "custom");
    assert.equal(built.block?.cr, 0.25);
    assert.equal(built.block?.ac, 13);
    assert.equal(built.block?.hp, 42);
    const wrapped = withStatBlock({ ...prose, statBlock: { source: "custom", cr: 99, ac: 30, hp: 1, speed: "0", abilities: { str: 30, dex: 30, con: 30, int: 30, wis: 30, cha: 30 }, actions: "no" } }, { mode: "custom", cr: 1 });
    assert.equal(wrapped.draft.statBlock?.hp, 78);
    assert.notEqual(wrapped.draft.statBlock?.ac, 30);
  });
});

describe("image prompts and comfy graphs", () => {
  it("appends a style preset and snaps dimensions", () => {
    const prompt = buildImagePrompt({ subject: "grey-bearded dwarf cleric", styleId: "token", extra: "scarred cheek" });
    assert.match(prompt.positive, /grey-bearded dwarf cleric/);
    assert.match(prompt.positive, /token/i);
    assert.equal(clampImageSide(900, 896), 896);
    assert.equal(clampImageSide(10, 512), 256);
  });

  it("fills the default API workflow and rejects the editor format", () => {
    const graph = applyWorkflow(defaultComfyWorkflow(), DEFAULT_WORKFLOW_BINDING, {
      positive: "a dwarf",
      negative: "blurry",
      seed: 7,
      width: 896,
      height: 1152,
      steps: 20,
      checkpoint: "sd_xl.safetensors",
    });
    assert.equal(graph["6"].inputs.text, "a dwarf");
    assert.equal(graph["7"].inputs.text, "blurry");
    assert.equal(graph["3"].inputs.seed, 7);
    assert.equal(graph["3"].inputs.steps, 20);
    assert.equal(graph["5"].inputs.width, 896);
    assert.equal(graph["4"].inputs.ckpt_name, "sd_xl.safetensors");
    const ui = parseApiWorkflow({ nodes: [{ id: 1 }] });
    assert.ok("error" in ui);
  });
});
