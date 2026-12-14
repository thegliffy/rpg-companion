import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { CharacterConflictAnalysis, CharacterDraft } from "shared";
import { CharacterConflictDialog } from "./CharacterConflictDialog.tsx";

const draft: CharacterDraft = {
  name: "Hero",
  hpCurrent: 10,
  hpMax: 20,
  notes: null,
  backstory: null,
  sheetData: {},
};

function analysis(conflicts: CharacterConflictAnalysis["conflicts"]): CharacterConflictAnalysis {
  return {
    conflicts,
    adopted: [{ label: "Current HP", from: "local" }],
    resolve: () => draft,
  };
}

describe("CharacterConflictDialog", () => {
  it("offers overwrite, the saved character, and merge, and waits for a pick when both sides changed a field", () => {
    const html = renderToStaticMarkup(
      <CharacterConflictDialog
        analysis={analysis([{ id: "name", label: "Name", localText: "Hero Mine", serverText: "Hero Theirs" }])}
        busy={false}
        error={null}
        onKeepMine={() => {}}
        onTakeServer={() => {}}
        onMerge={() => {}}
      />,
    );
    assert.match(html, /This character was edited elsewhere/);
    assert.match(html, /Your edits are still on this device, including after a reload/);
    assert.match(html, /Keep my version/);
    assert.match(html, /Use the saved version/);
    assert.match(html, />Merge</);
    assert.match(html, /Current HP/);
    assert.match(html, /Name/);
    assert.match(html, /Keep mine: Hero Mine/);
    assert.match(html, /Use saved: Hero Theirs/);
    assert.match(html, /type="radio"/);
    // Merge stays disabled until every overlapping field has a choice.
    assert.match(html, /<button[^>]*disabled[^>]*>Merge<\/button>/);
    assert.equal(html.includes("reload the page"), false);
  });

  it("lets merge proceed immediately when the two sides changed different fields", () => {
    const html = renderToStaticMarkup(
      <CharacterConflictDialog
        analysis={analysis([])}
        busy={false}
        error={null}
        onKeepMine={() => {}}
        onTakeServer={() => {}}
        onMerge={() => {}}
      />,
    );
    assert.match(html, /changed different fields/);
    assert.equal(/<button[^>]*disabled[^>]*>Merge<\/button>/.test(html), false);
    assert.match(html, />Merge<\/button>/);
  });
});