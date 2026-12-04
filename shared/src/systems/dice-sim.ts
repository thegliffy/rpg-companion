/**
 * A small rigid-body throw for the dice tray.
 *
 * Dice are spheres for collision (so they bounce off the box and each other) and
 * carry the polyhedron's orientation for drawing. The printed face that ends on
 * top is `die.value` — the number the server stored — never a new roll.
 */

import {
  UP,
  faceValueUp,
  getDieMesh,
  orientationForValue,
  qmul,
  qnorm,
  qrot,
  slerp,
  vcross,
  vdot,
  vlen,
  type Quat,
  type V3,
} from "./dice-mesh.js";

export type ThrowDieSpec = {
  sides: number;
  value: number;
  kept: boolean;
};

export type DieBody = {
  sides: number;
  value: number;
  kept: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  q: Quat;
  wx: number;
  wy: number;
  wz: number;
  /** Inradius in pixels. The center rests this far above the floor. */
  radius: number;
};

export type ThrowState = {
  dice: DieBody[];
  width: number;
  depth: number;
  time: number;
  /** Seconds spent easing onto the stored face. -1 until that phase starts. */
  blend: number;
  settled: boolean;
};

const GRAVITY = 3200;
const RESTITUTION = 0.42;
const MAX_TIME = 1.65;

function randomQuat(rng: () => number): Quat {
  const u1 = rng();
  const u2 = rng() * Math.PI * 2;
  const u3 = rng() * Math.PI * 2;
  const s = Math.sqrt(1 - u1);
  const c = Math.sqrt(u1);
  return { x: s * Math.sin(u2), y: s * Math.cos(u2), z: c * Math.sin(u3), w: c * Math.cos(u3) };
}

export function diePixelRadius(sides: number, count: number, width: number): number {
  const kind = 24 + Math.min(sides, 20) * 0.45;
  const fit = width / Math.max(count, 1) / 2.6;
  return Math.max(14, Math.min(kind, fit));
}

export function createDiceThrow(
  specs: ThrowDieSpec[],
  opts: { width: number; depth: number; rng?: () => number; settled?: boolean },
): ThrowState {
  const rng = opts.rng ?? Math.random;
  const n = specs.length;
  const dice: DieBody[] = specs.map((spec, i) => {
    const radius = diePixelRadius(spec.sides, n, opts.width);
    const span = Math.min(opts.width * 0.78, n * radius * 2.3);
    const x = n === 1 ? (rng() - 0.5) * opts.width * 0.25 : -span / 2 + (span * i) / Math.max(1, n - 1);
    if (opts.settled) {
      return {
        ...spec,
        x,
        y: 0,
        z: radius,
        vx: 0, vy: 0, vz: 0,
        q: orientationForValue(spec.sides, spec.value),
        wx: 0, wy: 0, wz: 0,
        radius,
      };
    }
    return {
      ...spec,
      x: Math.max(-opts.width / 2 + radius, Math.min(opts.width / 2 - radius, x + (rng() - 0.5) * 16)),
      y: (rng() - 0.5) * opts.depth * 0.35,
      z: radius + 36 + rng() * 48,
      vx: (rng() - 0.5) * 340,
      vy: (rng() - 0.5) * 280,
      vz: 40 + rng() * 160,
      q: randomQuat(rng),
      wx: (rng() - 0.5) * 16,
      wy: (rng() - 0.5) * 16,
      wz: (rng() - 0.5) * 16,
      radius,
    };
  });
  return {
    dice,
    width: opts.width,
    depth: opts.depth,
    time: 0,
    blend: opts.settled ? 1 : -1,
    settled: !!opts.settled,
  };
}

function integrateOrientation(die: DieBody, dt: number) {
  const w: Quat = { x: die.wx, y: die.wy, z: die.wz, w: 0 };
  const dq = qmul(w, die.q);
  die.q = qnorm({
    x: die.q.x + dq.x * 0.5 * dt,
    y: die.q.y + dq.y * 0.5 * dt,
    z: die.q.z + dq.z * 0.5 * dt,
    w: die.q.w + dq.w * 0.5 * dt,
  });
}

function pullTowardValue(die: DieBody, dt: number, gain: number) {
  const face = getDieMesh(die.sides).faces.find((f) => f.value === die.value);
  if (!face) return;
  const normal = qrot(die.q, face.normal);
  const axis = vcross(normal, UP);
  die.wx += axis.x * gain * dt;
  die.wy += axis.y * gain * dt;
  die.wz += axis.z * gain * dt;
  if (vlen(axis) < 0.18) {
    const bottom = qrot(die.q, face.bitangent);
    const yaw = Math.atan2(bottom.x, bottom.y);
    die.wz -= yaw * gain * 0.35 * dt;
  }
}

function substep(state: ThrowState, dt: number) {
  const { width, depth } = state;
  for (let index = 0; index < state.dice.length; index++) {
    const die = state.dice[index];
    die.vz -= GRAVITY * dt;
    die.x += die.vx * dt;
    die.y += die.vy * dt;
    die.z += die.vz * dt;
    integrateOrientation(die, dt);

    // Inradius is the resting height; vertices stick out past it, so the walls
    // sit a little further in than the sphere or the corners clip the rim.
    const hx = width / 2 - die.radius * 1.45;
    const hy = depth / 2 - die.radius * 1.45;
    if (die.x < -hx) {
      die.x = -hx;
      if (die.vx < 0) die.vx = -die.vx * RESTITUTION;
    } else if (die.x > hx) {
      die.x = hx;
      if (die.vx > 0) die.vx = -die.vx * RESTITUTION;
    }
    if (die.y < -hy) {
      die.y = -hy;
      if (die.vy < 0) die.vy = -die.vy * RESTITUTION;
    } else if (die.y > hy) {
      die.y = hy;
      if (die.vy > 0) die.vy = -die.vy * RESTITUTION;
    }

    if (die.z < die.radius) {
      die.z = die.radius;
      if (die.vz < 0) {
        die.vz = -die.vz * RESTITUTION;
        if (Math.abs(die.vz) < 40) die.vz = 0;
      }
      const drag = Math.min(1, 6 * dt);
      die.vx *= 1 - drag;
      die.vy *= 1 - drag;
      die.wx *= 1 - drag * 0.65;
      die.wy *= 1 - drag * 0.65;
      die.wz *= 1 - drag * 0.65;
      if (state.time > 0.32) pullTowardValue(die, dt, faceValueUp(die.sides, die.q) === die.value ? 10 : 28);
      // Drift toward a spaced row in the middle so they finish in the box, not glued to a wall.
      if (state.time > 0.6) {
        const n = state.dice.length;
        const goalX = (index - (n - 1) / 2) * die.radius * 2.2;
        die.vx += (goalX - die.x) * 2.2 * dt;
        die.vy += (0 - die.y) * 2.2 * dt;
      }
    }
  }

  for (let i = 0; i < state.dice.length; i++) {
    for (let j = i + 1; j < state.dice.length; j++) {
      const a = state.dice[i];
      const b = state.dice[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dy, dz) || 0.0001;
      const min = a.radius + b.radius;
      if (dist >= min) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      const nz = dz / dist;
      const overlap = min - dist;
      a.x -= nx * overlap * 0.5;
      a.y -= ny * overlap * 0.5;
      a.z -= nz * overlap * 0.5;
      b.x += nx * overlap * 0.5;
      b.y += ny * overlap * 0.5;
      b.z += nz * overlap * 0.5;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny + (b.vz - a.vz) * nz;
      if (rel < 0) {
        const impulse = (-(1 + RESTITUTION) * rel) / 2;
        a.vx -= impulse * nx;
        a.vy -= impulse * ny;
        a.vz -= impulse * nz;
        b.vx += impulse * nx;
        b.vy += impulse * ny;
        b.vz += impulse * nz;
        // A glancing hit adds spin, so they don't just slide apart.
        a.wx += ny * impulse * 0.01;
        a.wy -= nx * impulse * 0.01;
        b.wx -= ny * impulse * 0.01;
        b.wy += nx * impulse * 0.01;
      }
    }
  }
}

function kinetic(die: DieBody): number {
  return die.vx * die.vx + die.vy * die.vy + die.vz * die.vz + (die.wx * die.wx + die.wy * die.wy + die.wz * die.wz) * 40;
}

export function stepDiceThrow(state: ThrowState, dt: number): void {
  if (state.settled) return;
  // One fixed step. The renderer feeds real elapsed time in pieces of this size,
  // so a slow frame still advances the throw instead of dropping the extra time.
  const step = Math.min(Math.max(dt, 0), 1 / 50);
  substep(state, step);
  state.time += step;

  const calm = state.dice.every((d) => d.z <= d.radius + 1.5 && kinetic(d) < 1400);
  const ready = state.time > 0.55 && calm && state.dice.every((d) => faceValueUp(d.sides, d.q) === d.value);
  if (ready || state.time > 1.05) {
    if (state.blend < 0) state.blend = 0;
    state.blend += step;
    const t = Math.min(1, state.blend / 0.28);
    let span = 0;
    const gaps: number[] = [];
    for (let i = 1; i < state.dice.length; i++) {
      const g = state.dice[i - 1].radius + state.dice[i].radius + 10;
      gaps.push(g);
      span += g;
    }
    let cursor = -span / 2;
    const goals = [cursor];
    for (const g of gaps) {
      cursor += g;
      goals.push(cursor);
    }
    state.dice.forEach((die, i) => {
      const goalX = goals[i];
      const k = Math.min(1, step * 8);
      die.x += (goalX - die.x) * (t >= 1 ? 1 : k);
      die.y += (0 - die.y) * (t >= 1 ? 1 : k);
      die.q = slerp(die.q, orientationForValue(die.sides, die.value), t >= 1 ? 1 : Math.min(1, step * 8));
      die.vx = die.vy = die.vz = 0;
      die.wx = die.wy = die.wz = 0;
      die.z = die.radius;
    });
    if (t >= 1) state.settled = true;
  }
  if (state.time > MAX_TIME) {
    for (const die of state.dice) {
      die.q = orientationForValue(die.sides, die.value);
      die.vx = die.vy = die.vz = 0;
      die.wx = die.wy = die.wz = 0;
      die.z = die.radius;
    }
    state.settled = true;
  }
}

export function throwUpVector(q: Quat): V3 {
  return qrot(q, UP);
}
