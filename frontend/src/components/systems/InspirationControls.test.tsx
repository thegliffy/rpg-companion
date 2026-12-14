import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { InspirationToggle, UseInspirationCheckbox } from "./InspirationControls.tsx";

describe("inspiration controls", () => {
  it("renders an off and on token the player can press", () => {
    const off = renderToStaticMarkup(<InspirationToggle variant="vital" value={false} onChange={() => {}} />);
    assert.match(off, /aria-pressed="false"/);
    assert.match(off, /Inspiration off/);
    assert.match(off, /◇/);

    const on = renderToStaticMarkup(<InspirationToggle variant="stat" value={true} onChange={() => {}} />);
    assert.match(on, /aria-pressed="true"/);
    assert.match(on, /Inspiration granted/);
    assert.match(on, /◆/);
    assert.match(on, /is-on/);
  });

  it("offers Use Inspiration as the spend control", () => {
    const box = renderToStaticMarkup(<UseInspirationCheckbox checked={true} onChange={() => {}} />);
    assert.match(box, /Use Inspiration/);
    assert.match(box, /checked/);
  });

  it("can be disabled, which is how a retired sheet locks the token", () => {
    const locked = renderToStaticMarkup(
      <InspirationToggle variant="paper" value={false} disabled onChange={() => {}} />,
    );
    assert.match(locked, /disabled/);
    assert.match(locked, /aria-pressed="false"/);
  });
});
