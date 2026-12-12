import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { DICE_MODEL_IDS, DICE_MODEL_SWATCHES } from "../types.js";
import {
  NUMBER_BOTTOM,
  UP,
  faceLayout,
  faceValueUp,
  getDieMesh,
  orientationForValue,
  qrot,
  quatAxisAngle,
  quatToCss,
  vdot,
  vlen,
} from "./dice-mesh.js";
import { createDiceThrow, stepDiceThrow } from "./dice-sim.js";

function mulberry(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cssRotate(matrix: string, x: number, y: number, z: number) {
  const nums = matrix
    .slice("matrix3d(".length, -1)
    .split(",")
    .map(Number);
  // Column-major: columns are (0,1,2,3), (4,5,6,7), ...
  return {
    x: nums[0] * x + nums[4] * y + nums[8] * z,
    y: nums[1] * x + nums[5] * y + nums[9] * z,
    z: nums[2] * x + nums[6] * y + nums[10] * z,
  };
}

describe("die meshes", () => {
  for (const sides of [4, 6, 8, 10, 12, 20]) {
    it(`d${sides} is a closed polyhedron with values 1..${sides}`, () => {
      const mesh = getDieMesh(sides);
      assert.equal(mesh.faces.length, sides);
      const values = mesh.faces.map((f) => f.value).sort((a, b) => a - b);
      assert.deepEqual(values, Array.from({ length: sides }, (_, i) => i + 1));
      for (const face of mesh.faces) {
        assert.ok(Math.abs(vlen(face.normal) - 1) < 1e-6);
        assert.ok(vdot(face.normal, face.center) > 0.5, "normal points outward");
        assert.ok(face.polygon.length >= 3);
        // Vertices of the polygon lie on the face plane (they were built in-plane).
        assert.ok(face.polygon.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
      }
    });
  }

  it("pairs opposite faces so they sum to one more than the number of sides", () => {
    for (const sides of [6, 8, 10, 12, 20]) {
      const mesh = getDieMesh(sides);
      for (const face of mesh.faces) {
        let opposite = face;
        let best = 1;
        for (const other of mesh.faces) {
          const d = vdot(face.normal, other.normal);
          if (d < best) {
            best = d;
            opposite = other;
          }
        }
        assert.ok(best < -0.9, `d${sides} face ${face.value} has an opposite`);
        assert.equal(face.value + opposite.value, sides + 1);
      }
    }
  });
});

describe("d10 trapezohedron", () => {
  it("is a compact pentagonal trapezohedron with a kite numeral on every face", () => {
    const mesh = getDieMesh(10);
    assert.ok(mesh.circumradius < 2, `spindle circumradius ${mesh.circumradius}`);
    assert.ok(mesh.circumradius > 1.2);

    for (const face of mesh.faces) {
      assert.equal(face.polygon.length, 4);
      const onAxis = face.polygon.filter((p) => Math.abs(p.x) < 1e-6);
      const wings = face.polygon.filter((p) => Math.abs(p.x) >= 1e-6);
      assert.equal(onAxis.length, 2, "long diagonal lies on the numeral's vertical axis");
      assert.equal(wings.length, 2);
      assert.ok(Math.abs(wings[0].x + wings[1].x) < 1e-6, "wings mirror across the kite axis");
      assert.ok(Math.abs(wings[0].y - wings[1].y) < 1e-6);

      const ys = face.polygon.map((p) => p.y);
      const xs = face.polygon.map((p) => p.x);
      const height = Math.max(...ys) - Math.min(...ys);
      const width = Math.max(...xs) - Math.min(...xs);
      assert.ok(height / width > 1.05 && height / width < 2.2, `kite aspect ${height / width}`);

      // +Y is the bottom of the glyph, so the pole (the long point) is negative Y.
      const top = Math.min(...ys);
      const bottom = Math.max(...ys);
      assert.ok(top < 0 && bottom > 0, "anchor is inside the kite");
      assert.ok(-top > bottom, "the sharp end is the top of the numeral");

      const layout = faceLayout(face, 48);
      assert.ok(layout.fontSize > 8 && layout.fontSize < layout.width * 0.4);
    }
  });
});

describe("dice model tokens", () => {
  it("paints every non-default model onto the 3D faces", () => {
    const css = readFileSync(new URL("../../../frontend/src/dice/dice.css", import.meta.url), "utf8");
    for (const id of DICE_MODEL_IDS) {
      if (id === "default") {
        assert.equal(css.includes('data-dice-model="default"'), false);
        continue;
      }
      const swatch = DICE_MODEL_SWATCHES[id];
      const block = css.match(new RegExp(`:root\\[data-dice-model="${id}"\\]\\s*\\{[^}]*\\}`));
      assert.ok(block, `missing token block for ${id}`);
      assert.ok(block[0].includes(`--dice-face: ${swatch.face}`));
      assert.ok(block[0].includes(`--dice-pip: ${swatch.pip}`));
      assert.ok(block[0].includes(`--dice-edge: ${swatch.edge}`));
    }
    assert.match(css, /\.die-face\s*\{[^}]*var\(--dice-face/);
    assert.match(css, /\.die-face\s*\{[^}]*var\(--dice-pip/);
    assert.match(css, /\.die-face\s*\{[^}]*var\(--dice-edge/);
  });
});

describe("multi-attack roll layout", () => {
  it("does not center a tall dialog in a way that clips the first d20", () => {
    const css = readFileSync(new URL("../../../frontend/src/dice/dice.css", import.meta.url), "utf8");
    const modal = readFileSync(new URL("../../../frontend/src/dice/DiceRollModal.tsx", import.meta.url), "utf8");
    const overlay = css.slice(css.indexOf(".dice-overlay {"), css.indexOf(".dice-dialog {"));
    assert.match(overlay, /align-items:\s*safe center/);
    assert.match(overlay, /justify-content:\s*safe center/);
    const phone = css.slice(css.indexOf("@media (max-width: 640px)"));
    assert.match(phone, /align-items:\s*safe flex-end/);
    assert.equal(/\.dice-overlay\s*\{[^}]*align-items:\s*flex-end/.test(phone), false);
    assert.match(css, /\.dice-dialog--multi \.dice-groups\s*\{[^}]*grid-template-columns:\s*1fr 1fr/);
    assert.match(modal, /groups\.length > 1 \? "dice-dialog dice-dialog--multi"/);
    assert.match(modal, /rollFaces\(detail\)/);
  });
});

describe("orientationForValue", () => {
  it("matches the CSS matrix used to draw the die", () => {
    const q = quatAxisAngle({ x: 0, y: 0, z: 1 }, Math.PI / 2);
    const byQuat = qrot(q, { x: 1, y: 0, z: 0 });
    const byCss = cssRotate(quatToCss(q), 1, 0, 0);
    assert.ok(Math.abs(byQuat.x - byCss.x) < 1e-4);
    assert.ok(Math.abs(byQuat.y - byCss.y) < 1e-4);
    assert.ok(Math.abs(byQuat.z - byCss.z) < 1e-4);
    assert.ok(Math.abs(byQuat.y - 1) < 1e-4);
  });

  for (const sides of [4, 6, 8, 10, 12, 20]) {
    it(`lays every d${sides} face upward and upright`, () => {
      for (let value = 1; value <= sides; value++) {
        const q = orientationForValue(sides, value);
        assert.equal(faceValueUp(sides, q), value);
        const face = getDieMesh(sides).faces.find((f) => f.value === value)!;
        const normal = qrot(q, face.normal);
        const bottom = qrot(q, face.bitangent);
        assert.ok(vdot(normal, UP) > 0.999, `d${sides} ${value} normal`);
        assert.ok(vdot(bottom, NUMBER_BOTTOM) > 0.999, `d${sides} ${value} upright`);
      }
    });
  }
});

describe("createDiceThrow", () => {
  it("shows the stored faces immediately when motion is reduced", () => {
    const state = createDiceThrow(
      [
        { sides: 20, value: 17, kept: true },
        { sides: 20, value: 3, kept: false },
      ],
      { width: 360, depth: 200, settled: true },
    );
    assert.equal(state.settled, true);
    assert.equal(faceValueUp(20, state.dice[0].q), 17);
    assert.equal(faceValueUp(20, state.dice[1].q), 3);
    assert.equal(state.dice[0].kept, true);
    assert.equal(state.dice[1].kept, false);
  });

  for (const seed of [1, 7, 42]) {
    it(`seed ${seed} settles every standard die on the stored value`, () => {
      const specs = [4, 6, 8, 10, 12, 20].map((sides, i) => ({
        sides,
        value: ((seed + i * 3) % sides) + 1,
        kept: i !== 1,
      }));
      const state = createDiceThrow(specs, { width: 520, depth: 280, rng: mulberry(seed) });
      let guard = 0;
      while (!state.settled && guard < 400) {
        stepDiceThrow(state, 1 / 60);
        guard++;
      }
      assert.equal(state.settled, true, `still moving after ${state.time.toFixed(2)}s`);
      for (const die of state.dice) {
        assert.equal(faceValueUp(die.sides, die.q), die.value);
        assert.ok(Math.abs(die.z - die.radius) < 0.5);
      }
      // They stay apart: collision kept the spheres from ending inside each other.
      for (let i = 0; i < state.dice.length; i++) {
        for (let j = i + 1; j < state.dice.length; j++) {
          const a = state.dice[i];
          const b = state.dice[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
          assert.ok(dist >= a.radius + b.radius - 1.5);
        }
      }
    });
  }

  it("does not replace a dropped natural 20 with the kept die", () => {
    const state = createDiceThrow(
      [
        { sides: 20, value: 20, kept: false },
        { sides: 20, value: 4, kept: true },
      ],
      { width: 400, depth: 220, rng: mulberry(9) },
    );
    let guard = 0;
    while (!state.settled && guard < 400) {
      stepDiceThrow(state, 1 / 60);
      guard++;
    }
    const dropped = state.dice.find((d) => !d.kept)!;
    const kept = state.dice.find((d) => d.kept)!;
    assert.equal(faceValueUp(20, dropped.q), 20);
    assert.equal(faceValueUp(20, kept.q), 4);
  });
});
