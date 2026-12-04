/**
 * Polyhedral dice meshes and the orientation that lays a chosen face up.
 *
 * The number on that face is the value the roller already stored. Nothing here
 * picks a new result — `orientationForValue` only turns the matching face toward +Z.
 *
 * Coordinates match CSS: +X right, +Y down, +Z toward the viewer. After the tray's
 * tilt, +Z is up off the table and +Y runs away from the camera.
 */

export type V3 = { x: number; y: number; z: number };
export type Quat = { x: number; y: number; z: number; w: number };

export const UP: V3 = { x: 0, y: 0, z: 1 };
/** CSS +Y. With the tray tilted, this is the bottom of a number that reads upright. */
export const NUMBER_BOTTOM: V3 = { x: 0, y: 1, z: 0 };

export type DieFaceMesh = {
  value: number;
  normal: V3;
  /** Face center, mesh units. Distance from the origin is the inradius after normalize. */
  center: V3;
  /** In-plane axes. +Y is the bottom of the numeral. */
  tangent: V3;
  bitangent: V3;
  /** Polygon around the center, in tangent / bitangent units. */
  polygon: { x: number; y: number }[];
};

export type DieMesh = {
  sides: number;
  faces: DieFaceMesh[];
  /** Bounding-sphere radius in the same units (inradius is 1). */
  circumradius: number;
};

const STANDARD = [4, 6, 8, 10, 12, 20] as const;
export type StandardSides = (typeof STANDARD)[number];

export function isStandardDie(sides: number): sides is StandardSides {
  return (STANDARD as readonly number[]).includes(sides);
}

export function vadd(a: V3, b: V3): V3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
export function vsub(a: V3, b: V3): V3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
export function vscale(a: V3, s: number): V3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
export function vdot(a: V3, b: V3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
export function vcross(a: V3, b: V3): V3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
export function vlen(a: V3): number {
  return Math.hypot(a.x, a.y, a.z);
}
export function vnorm(a: V3): V3 {
  const l = vlen(a) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

export const Q_ID: Quat = { x: 0, y: 0, z: 0, w: 1 };

export function qmul(a: Quat, b: Quat): Quat {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

export function qconj(q: Quat): Quat {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

export function qnorm(q: Quat): Quat {
  const l = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l };
}

export function qrot(q: Quat, v: V3): V3 {
  const p: Quat = { x: v.x, y: v.y, z: v.z, w: 0 };
  const r = qmul(qmul(q, p), qconj(q));
  return { x: r.x, y: r.y, z: r.z };
}

export function quatAxisAngle(axis: V3, angle: number): Quat {
  const h = angle / 2;
  const n = vnorm(axis);
  const s = Math.sin(h);
  return { x: n.x * s, y: n.y * s, z: n.z * s, w: Math.cos(h) };
}

export function quatFromTo(from: V3, to: V3): Quat {
  const a = vnorm(from);
  const b = vnorm(to);
  const d = vdot(a, b);
  if (d > 0.999999) return Q_ID;
  if (d < -0.999999) {
    const axis = Math.abs(a.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    const c = vnorm(vcross(a, axis));
    return { x: c.x, y: c.y, z: c.z, w: 0 };
  }
  const c = vcross(a, b);
  return qnorm({ x: c.x, y: c.y, z: c.z, w: 1 + d });
}

/** Rotation-only CSS matrix3d. Same convention as `qrot`. */
export function quatToCss(q: Quat): string {
  const { x, y, z, w } = qnorm(q);
  const xx = x * x;
  const yy = y * y;
  const zz = z * z;
  const xy = x * y;
  const xz = x * z;
  const yz = y * z;
  const wx = w * x;
  const wy = w * y;
  const wz = w * z;
  const m = [
    1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy), 0,
    2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx), 0,
    2 * (xz + wy), 2 * (yz - wx), 1 - 2 * (xx + yy), 0,
    0, 0, 0, 1,
  ];
  return `matrix3d(${m.map((n) => n.toFixed(5)).join(",")})`;
}

export function slerp(a: Quat, b: Quat, t: number): Quat {
  let bx = b.x;
  let by = b.y;
  let bz = b.z;
  let bw = b.w;
  let dot = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (dot < 0) {
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
    dot = -dot;
  }
  if (dot > 0.9995) return qnorm({
    x: a.x + t * (bx - a.x),
    y: a.y + t * (by - a.y),
    z: a.z + t * (bz - a.z),
    w: a.w + t * (bw - a.w),
  });
  const theta = Math.acos(Math.min(1, dot));
  const s = Math.sin(theta);
  const w1 = Math.sin((1 - t) * theta) / s;
  const w2 = Math.sin(t * theta) / s;
  return {
    x: a.x * w1 + bx * w2,
    y: a.y * w1 + by * w2,
    z: a.z * w1 + bz * w2,
    w: a.w * w1 + bw * w2,
  };
}

const PHI = (1 + Math.sqrt(5)) / 2;

function cubeVerts(): V3[] {
  const v: V3[] = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) v.push({ x, y, z });
  return v;
}

function octaVerts(): V3[] {
  return [
    { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 },
    { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 },
  ];
}

function tetraVerts(): V3[] {
  return [
    { x: 1, y: 1, z: 1 },
    { x: 1, y: -1, z: -1 },
    { x: -1, y: 1, z: -1 },
    { x: -1, y: -1, z: 1 },
  ];
}

function icosaVerts(): V3[] {
  const t = PHI;
  const raw = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ];
  return raw.map(([x, y, z]) => ({ x, y, z }));
}

function dodecaVerts(): V3[] {
  const p = PHI;
  const inv = 1 / PHI;
  const v: V3[] = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) v.push({ x, y, z });
  for (const y of [-inv, inv]) for (const z of [-p, p]) v.push({ x: 0, y, z });
  for (const x of [-inv, inv]) for (const y of [-p, p]) v.push({ x, y, z: 0 });
  for (const x of [-p, p]) for (const z of [-inv, inv]) v.push({ x, y: 0, z });
  return v;
}

/**
 * Pentagonal trapezohedron. Ring radius 1, ring offset ±1, poles at ±(5+2√5)
 * makes each kite planar (the convex hull is then 10 faces, not 20 triangles).
 */
function d10Verts(): V3[] {
  const zig = 1;
  const pole = 5 + 2 * Math.sqrt(5);
  const v: V3[] = [{ x: 0, y: 0, z: pole }, { x: 0, y: 0, z: -pole }];
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5;
    v.push({ x: Math.cos(a), y: Math.sin(a), z: zig });
    const b = a + Math.PI / 5;
    v.push({ x: Math.cos(b), y: Math.sin(b), z: -zig });
  }
  return v;
}

function average(vs: V3[]): V3 {
  const s = vs.reduce((a, p) => vadd(a, p), { x: 0, y: 0, z: 0 });
  return vscale(s, 1 / vs.length);
}

/** Faces of a convex hull: maximal coplanar vertex sets with every other point on one side. */
function hullFaces(verts: V3[]): V3[][] {
  const n = verts.length;
  const found: V3[][] = [];
  const seen = new Set<string>();
  const eps = 1e-5;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        const nrm = vcross(vsub(verts[j], verts[i]), vsub(verts[k], verts[i]));
        if (vlen(nrm) < 1e-8) continue;
        const nn = vnorm(nrm);
        const d = vdot(nn, verts[i]);
        let min = 0;
        let max = 0;
        const on: number[] = [];
        let ok = true;
        for (let p = 0; p < n; p++) {
          const dist = vdot(nn, verts[p]) - d;
          if (dist < min) min = dist;
          if (dist > max) max = dist;
          if (Math.abs(dist) <= eps) on.push(p);
          else if (min < -eps && max > eps) {
            ok = false;
            break;
          }
        }
        if (!ok || min < -eps && max > eps) continue;
        if (on.length < 3) continue;
        const key = on.slice().sort((a, b) => a - b).join(",");
        if (seen.has(key)) continue;
        seen.add(key);
        found.push(on.map((idx) => verts[idx]));
      }
    }
  }
  return found;
}

function faceFromVerts(verts: V3[]): Omit<DieFaceMesh, "value"> {
  const center = average(verts);
  let normal = vnorm(vcross(vsub(verts[1], verts[0]), vsub(verts[2], verts[0])));
  if (vdot(normal, center) < 0) normal = vscale(normal, -1);

  let ref: V3 = { x: 0, y: 1, z: 0 };
  let tangent = vsub(ref, vscale(normal, vdot(ref, normal)));
  if (vlen(tangent) < 1e-4) {
    ref = { x: 1, y: 0, z: 0 };
    tangent = vsub(ref, vscale(normal, vdot(ref, normal)));
  }
  tangent = vnorm(tangent);
  const bitangent = vnorm(vcross(normal, tangent));

  const polygon = verts
    .map((p) => {
      const d = vsub(p, center);
      return { x: vdot(d, tangent), y: vdot(d, bitangent), p };
    })
    .sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x))
    .map(({ x, y }) => ({ x, y }));

  return { normal, center, tangent, bitangent, polygon };
}

function numberFaces(raw: Omit<DieFaceMesh, "value">[]): DieFaceMesh[] {
  const sides = raw.length;
  const paired = new Array(sides).fill(-1);
  const pairs: [number, number][] = [];
  for (let i = 0; i < sides; i++) {
    if (paired[i] !== -1) continue;
    let best = -1;
    let bestDot = -0.5;
    for (let j = i + 1; j < sides; j++) {
      if (paired[j] !== -1) continue;
      const d = vdot(raw[i].normal, raw[j].normal);
      if (d < bestDot) {
        bestDot = d;
        best = j;
      }
    }
    if (best !== -1 && bestDot < -0.85) {
      paired[i] = best;
      paired[best] = i;
      pairs.push([i, best]);
    }
  }
  pairs.sort((a, b) => raw[a[0]].normal.z - raw[b[0]].normal.z || raw[a[0]].normal.x - raw[b[0]].normal.x);
  const values = new Array(sides).fill(0);
  let low = 1;
  for (const [a, b] of pairs) {
    values[a] = low;
    values[b] = sides + 1 - low;
    low++;
  }
  let next = 1;
  for (let i = 0; i < sides; i++) {
    if (values[i] !== 0) continue;
    while (values.includes(next)) next++;
    values[i] = next++;
  }
  return raw.map((face, i) => ({ ...face, value: values[i] }));
}

function buildMesh(sides: number, verts: V3[]): DieMesh {
  const raw = hullFaces(verts).map(faceFromVerts);
  if (raw.length !== sides) {
    throw new Error(`d${sides} hull produced ${raw.length} faces`);
  }
  let faces = numberFaces(raw);
  const inradius = Math.min(...faces.map((f) => Math.abs(vdot(f.center, f.normal))));
  const scale = 1 / inradius;
  faces = faces.map((f) => ({
    ...f,
    normal: f.normal,
    center: vscale(f.center, scale),
    polygon: f.polygon.map((p) => ({ x: p.x * scale, y: p.y * scale })),
  }));
  let circum = 0;
  for (const v of verts) circum = Math.max(circum, vlen(v) * scale);
  return { sides, faces, circumradius: circum };
}

const CACHE = new Map<number, DieMesh>();

export function getDieMesh(sides: number): DieMesh {
  const cached = CACHE.get(sides);
  if (cached) return cached;
  let mesh: DieMesh;
  switch (sides) {
    case 4:
      mesh = buildMesh(4, tetraVerts());
      break;
    case 6:
      mesh = buildMesh(6, cubeVerts());
      break;
    case 8:
      mesh = buildMesh(8, octaVerts());
      break;
    case 10:
      mesh = buildMesh(10, d10Verts());
      break;
    case 12:
      mesh = buildMesh(12, dodecaVerts());
      break;
    case 20:
      mesh = buildMesh(20, icosaVerts());
      break;
    default:
      throw new Error(`No polyhedron for d${sides}`);
  }
  CACHE.set(sides, mesh);
  return mesh;
}

export function faceByValue(mesh: DieMesh, value: number): DieFaceMesh {
  const face = mesh.faces.find((f) => f.value === value);
  if (!face) throw new Error(`d${mesh.sides} has no face ${value}`);
  return face;
}

/** Turns `value` to +Z and stands the numeral upright (+Y down the glyph). */
export function orientationForValue(sides: number, value: number): Quat {
  const mesh = getDieMesh(sides);
  const face = faceByValue(mesh, value);
  const align = quatFromTo(face.normal, UP);
  const bottom = qrot(align, face.bitangent);
  // atan2(x, y) is the angle from +Y toward +X. Rotating by that angle
  // brings the glyph's bottom edge onto +Y (see quatAxisAngle tests).
  const current = Math.atan2(bottom.x, bottom.y);
  const target = Math.atan2(NUMBER_BOTTOM.x, NUMBER_BOTTOM.y);
  const twist = quatAxisAngle(UP, current - target);
  return qnorm(qmul(twist, align));
}

/** CSS for one face, in pixels, with the die's origin at the face's parent origin. */
export function faceLayout(face: DieFaceMesh, scale: number): {
  transform: string;
  width: number;
  height: number;
  clipPath: string;
  fontSize: number;
} {
  let maxX = 0.001;
  let maxY = 0.001;
  for (const p of face.polygon) {
    maxX = Math.max(maxX, Math.abs(p.x));
    maxY = Math.max(maxY, Math.abs(p.y));
  }
  // Inset so a dark gap reads as the edge between faces.
  const inset = 0.9;
  const width = 2 * maxX * scale;
  const height = 2 * maxY * scale;
  const clip = face.polygon
    .map((p) => {
      const x = ((p.x * inset) / maxX) * 50 + 50;
      const y = ((p.y * inset) / maxY) * 50 + 50;
      return `${x.toFixed(2)}% ${y.toFixed(2)}%`;
    })
    .join(", ");
  const { tangent: t, bitangent: b, normal: n, center: c } = face;
  const m = [
    t.x, t.y, t.z, 0,
    b.x, b.y, b.z, 0,
    n.x, n.y, n.z, 0,
    c.x * scale, c.y * scale, c.z * scale, 1,
  ];
  const shortest = Math.min(width, height);
  return {
    transform: `matrix3d(${m.map((v) => v.toFixed(4)).join(",")})`,
    width,
    height,
    clipPath: `polygon(${clip})`,
    fontSize: shortest * (face.polygon.length > 4 ? 0.34 : 0.42),
  };
}

export function dieCssTransform(x: number, y: number, z: number, q: Quat): string {
  return `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) ${quatToCss(q)}`;
}

/** Which printed face is most upward under `q`. */
export function faceValueUp(sides: number, q: Quat): number {
  const mesh = getDieMesh(sides);
  let best = mesh.faces[0];
  let bestDot = -Infinity;
  for (const face of mesh.faces) {
    const d = vdot(qrot(q, face.normal), UP);
    if (d > bestDot) {
      bestDot = d;
      best = face;
    }
  }
  return best.value;
}
