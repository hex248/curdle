// builds the crypt's stonework. run with: bun crypt.js out.bin
// proportions come from Worcester and Canterbury's crypts, the Basilica Cistern and Lindfield's east window.
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { CANDLES } from "../candles";
import { ShapeUtils, Vector2 } from "three";
import { box, grid, lathe, moulding, surfaces, sweep, vec } from "./shapes.js";

const PIER_X = 3.15;
const AISLE_X = 6.3;
const PIERS = [1.6, -1.9, -5.4, -8.9];
const BAY = 3.5;
const WALL_Z = -12.4;
const SPRING = 3.1;
const RISE = 3.4;

/** t runs 0..1 across an arch. points bunch up at the springing, where a pointed arch turns fastest. */
const pointed = (t) => {
  const s = t < 0.5 ? t * 2 : (1 - t) * 2;
  const angle = (s * Math.PI) / 3;
  const u = 1 - Math.cos(angle);
  return { along: t < 0.5 ? u : 1 - u, up: Math.sin(angle) / Math.sin(Math.PI / 3) };
};

/** closes the back of a moulding, which shows where ribs part from the vault. */
const rooted = (points) => [[points[0][0], -0.3], ...points, [points.at(-1)[0], -0.3], [points[0][0], -0.3]];
const ORDER = rooted(moulding(0.32, [[0, 0.27, 0.095], [0.165, 0.16, 0.06], [0.265, 0.05, 0.045]], (w) => Math.max(0, 0.27 - w * 0.85), 44));
const RIB = rooted(moulding(0.15, [[0, 0.12, 0.07], [0.1, 0.05, 0.04]], (w) => Math.max(0, 0.12 - w * 0.8), 22));

function arch(from, to, profile, lift = 0, steps = 40) {
  const path = [];
  for (let n = 0; n <= steps; n++) {
    const { along, up } = pointed(n / steps);
    path.push([from[0] + (to[0] - from[0]) * along, SPRING + 0.1 + up * RISE + lift, from[1] + (to[1] - from[1]) * along]);
  }
  const flat = vec.unit([to[0] - from[0], 0, to[1] - from[1]]);
  const side = [-flat[2], 0, flat[0]];
  const tangent = (i) => vec.unit(vec.sub(path[Math.min(i + 1, steps)], path[Math.max(i - 1, 0)]));
  sweep("stone", path, profile, { side: () => side, out: (i) => vec.cross(tangent(i), side).map((x) => -x), flip: true });
}

function pier(x, z) {
  box("stone", [x, 0.02, z], [1.18, 0.52, 1.18], { chamfer: 0.03 });
  lathe("stone", [x, 0.28, z], [[0.58, 0], [0.58, 0.05], [0.565, 0.075], [0.535, 0.09], [0.5, 0.1], [0.475, 0.125], [0.47, 0.155], [0.485, 0.18], [0.5, 0.2], [0.505, 0.225], [0.495, 0.25], [0.46, 0.27], [0.4, 0.29], [0.3, 0.3]], 48, { squash: 0.12 });
  lathe("stone", [x, 0.5, z], Array.from({ length: 9 }, (_, n) => [0.3, (n / 8) * 2.02]), 40);
  for (let n = 0; n < 8; n++) {
    const a = (n / 8) * Math.PI * 2 + Math.PI / 8;
    const c = [x + Math.cos(a) * 0.335, 0.5, z - Math.sin(a) * 0.335];
    const r = n % 2 ? 0.085 : 0.085;
    lathe("stone", c, [[r * 1.55, 0.05], [r * 1.6, 0.09], [r * 1.45, 0.12], [r * 1.15, 0.13], [r, 0.16], [r, 0.7], [r, 1.18], [r * 1.35, 1.2], [r * 1.42, 1.23], [r * 1.35, 1.26], [r, 1.28], [r, 1.7], [r, 1.96], [r * 1.3, 1.975], [r * 1.35, 1.995], [r * 1.2, 2.015]], 14, { from: a + Math.PI * 0.72, sweep: Math.PI * 1.44 });
  }
  // a bell wrapped in two rows of curling leaves, under a heavy square slab.
  lathe("stone", [x, 2.5, z], [[0.4, 0], [0.4, 0.06], [0.41, 0.18], [0.44, 0.28], [0.49, 0.36], [0.54, 0.4]], 40, { squash: 0.15 });
  for (const [count, y, tall, r, turn] of [[12, 2.51, 0.2, 0.41, 0], [12, 2.62, 0.27, 0.43, 0.5]]) {
    for (let n = 0; n < count; n++) {
      const a = ((n + turn) / count) * Math.PI * 2;
      const out = [Math.cos(a), 0, -Math.sin(a)];
      const across = [Math.sin(a), 0, Math.cos(a)];
      grid("stone", 6, 9, (i, j) => {
        const s = i / 3 - 1, t = j / 9;
        const wide = 0.088 * Math.sin(Math.min(1, 0.32 + t * 1.1) * Math.PI * 0.62) * (t > 0.75 ? 1 - (t - 0.75) * 2.6 : 1) * (1 + 0.16 * Math.sin(t * 22));
        const curl = t < 0.6 ? 0.03 * t : 0.018 + 0.36 * (t - 0.6) ** 1.45;
        const droop = t > 0.78 ? (t - 0.78) * 0.62 : 0;
        const bow = 0.034 * (1 - s * s) + 0.012;
        return [0, 1, 2].map((k) => [x, y, z][k] + across[k] * s * wide + out[k] * (r + curl + bow + 0.06 * t) + (k === 1 ? t * tall - droop * tall : 0));
      }, { flip: true });
    }
  }
  lathe("stone", [x, 2.9, z], [[0.5, 0], [0.57, 0.015], [0.6, 0.045], [0.6, 0.075], [0.56, 0.09], [0.56, 0.105], [0.62, 0.12], [0.62, 0.2], [0.2, 0.202]], 48, { squash: 0.8 });
}

/** a slim shaft against a wall, carrying the other end of an aisle's arch. */
function respond(x, z) {
  const inward = x > 0 ? Math.PI : 0;
  for (const dz of [-0.17, 0, 0.17]) {
    const r = dz ? 0.075 : 0.1;
    lathe("stone", [x, 0, z + dz], [[r * 1.6, 0], [r * 1.6, 0.42], [r * 1.35, 0.48], [r, 0.52], [r, 1.3], [r, 2.1], [r, 2.66], [r * 1.3, 2.68], [r * 1.3, 2.71], [r, 2.73], [r * 1.25, 2.85], [r * 1.9, 2.96]], 14, { from: inward + Math.PI * 0.55, sweep: Math.PI * 1.1 });
  }
  box("stone", [x, 3.03, z], [0.5, 0.16, 0.7], { chamfer: 0.035 });
}

const STEPS = 16;
/** each quarter runs from its corner to the crown, so the creases fall on the edges of triangles. */
function web(x0, x1, z0, z1) {
  for (const [xa, xb] of [[x0, x1], [x1, x0]]) {
    for (const [za, zb] of [[z0, z1], [z1, z0]]) {
      grid("vault", STEPS, STEPS, (i, j) => {
        const a = pointed(i / STEPS / 2), b = pointed(j / STEPS / 2);
        return [xa + (xb - xa) * a.along, SPRING + 0.13 + RISE * Math.max(a.up, b.up), za + (zb - za) * b.along];
      }, { flip: (xb - xa) * (zb - za) < 0 });
    }
  }
}

for (const z of PIERS) for (const s of [-1, 1]) { pier(s * PIER_X, z); respond(s * AISLE_X, z); }
const LINES = [5.1, ...PIERS, WALL_Z];
for (let n = 0; n < LINES.length; n++) {
  const z = LINES[n];
  if (n > 0 && n < LINES.length - 1) {
    arch([-PIER_X, z], [PIER_X, z], ORDER);
    for (const s of [-1, 1]) arch([s * PIER_X, z], [s * AISLE_X, z], ORDER);
  }
  if (n === LINES.length - 1) continue;
  const next = LINES[n + 1];
  for (const s of [-1, 1]) arch([s * PIER_X, z], [s * PIER_X, next], ORDER);
  for (const [a, b] of [[-PIER_X, PIER_X], [PIER_X, AISLE_X], [-AISLE_X, -PIER_X]]) {
    web(a, b, z, next);
    arch([a, z], [b, next], RIB, 0.02);
    arch([b, z], [a, next], RIB, 0.02);
    lathe("stone", [(a + b) / 2, SPRING + RISE - 0.12, (z + next) / 2], [[0.02, 0], [0.1, 0.004], [0.15, 0.03], [0.165, 0.07], [0.15, 0.12], [0.17, 0.16], [0.17, 0.25]], 20);
  }
}

// corbels hold up the arches that end at the east wall.
for (const x of [-PIER_X, PIER_X]) lathe("stone", [x, SPRING - 0.62, WALL_Z], [[0.02, 0], [0.09, 0.03], [0.1, 0.08], [0.07, 0.12], [0.14, 0.26], [0.24, 0.42], [0.36, 0.52], [0.4, 0.54], [0.44, 0.6], [0.44, 0.72], [0.02, 0.73]], 20, { from: Math.PI * 2, sweep: Math.PI, squash: 0.3 });

/** the outline of a pointed opening, from its left foot over the top to its right. */
function opening(x, foot, half, spring, steps = 18) {
  const points = [[x - half, foot], [x - half, foot + (spring - foot) * 0.5]];
  for (let n = 0; n <= steps; n++) { const a = Math.PI - (n / steps) * (Math.PI / 3); points.push([x + half + 2 * half * Math.cos(a), spring + 2 * half * Math.sin(a)]); }
  for (let n = 1; n <= steps; n++) { const a = Math.PI / 3 - (n / steps) * (Math.PI / 3); points.push([x - half + 2 * half * Math.cos(a), spring + 2 * half * Math.sin(a)]); }
  points.push([x + half, foot + (spring - foot) * 0.5], [x + half, foot]);
  return points;
}

/** a flat wall with openings. `place` turns wall coordinates into the room's. */
export const flats = [];
function wall(kind, corners, holes, place, facing) {
  const cut = holes.map((points) => points.map(([x, y]) => new Vector2(x, y)));
  const outline = corners.map(([x, y]) => new Vector2(x, y));
  if (ShapeUtils.isClockWise(outline)) outline.reverse();
  for (const hole of cut) if (!ShapeUtils.isClockWise(hole)) hole.reverse();
  const faces = ShapeUtils.triangulateShape(outline, cut);
  const flat = [...outline, ...cut.flat()];
  flats.push({ kind, points: flat.map(({ x, y }) => place(x, y, 0)), uv: flat.map(({ x, y }) => [x, y]), faces, facing });
}

/** the angled sides of an opening, and a roll of moulding around its edge. */
function reveal(outline, inner, place, depth) {
  const closed = [...outline, outline[0]], within = [...inner, inner[0]];
  grid("stone", closed.length - 1, 4, (i, j) => {
    const t = j / 4;
    return place(closed[i][0] + (within[i][0] - closed[i][0]) * t, closed[i][1] + (within[i][1] - closed[i][1]) * t, -depth * t);
  }, { flip: place(0, 0, 1)[0] <= place(0, 0, 0)[0] });
}
function hood(outline, place, size = 1) {
  const middle = outline.length >> 1;
  const profile = moulding(0.1 * size, [[0, 0.05 * size, 0.05 * size], [0.07 * size, 0.01, 0.03 * size]], () => 0, 14);
  grid("stone", outline.length - 1, profile.length - 1, (i, j) => {
    const a = outline[Math.max(i - 1, 0)], b = outline[Math.min(i + 1, outline.length - 1)];
    const t = vec.unit([b[0] - a[0], b[1] - a[1], 0]);
    const n = i === middle ? [0, 1] : [-t[1], t[0]];
    const [w, d] = profile[j];
    return place(outline[i][0] + n[0] * (w + 0.1 * size), outline[i][1] + n[1] * (w + 0.1 * size), d);
  }, { flip: place(0, 0, 1)[2] !== place(0, 0, 0)[2] ? false : place(0, 0, 1)[0] > place(0, 0, 0)[0] });
}

const east = (x, y, d) => [x, y, WALL_Z + d];
const main = opening(0, 1.55, 1.74, 3.42), mainIn = opening(0, 1.8, 1.5, 3.5);
const sides = [-4.72, 4.72].map((x) => [opening(x, 1.7, 0.62, 3.25), opening(x, 1.9, 0.44, 3.35)]);
wall("wall", [[-6.5, -0.3], [6.5, -0.3], [6.5, 6.9], [-6.5, 6.9]], [main, ...sides.map((s) => s[0])], east, 1);
reveal(main, mainIn, east, 0.5);
hood(main, east, 1.3);
for (const [o, i] of sides) { reveal(o, i, east, 0.45); hood(o, east); }
for (const s of [-1, 1]) {
  // looking at each side wall, x runs along it.
  const place = (x, y, d) => [s * (AISLE_X - d), y, x];
  const windows = LINES.slice(1).map((z, n) => (z + LINES[n]) / 2).map((z) => [opening(z, 1.75, 0.52, 3.0), opening(z, 1.95, 0.36, 3.1)]);
  wall("wall", [[WALL_Z - 0.2, -0.3], [5.4, -0.3], [5.4, 6.9], [WALL_Z - 0.2, 6.9]], windows.map((w) => w[0]), place, -s);
  for (const [o, i] of windows) { reveal(o, i, place, 0.42); hood(o, place); }
}

/** a stone bar along a path in the plane of the east window. */
const BAR = Array.from({ length: 9 }, (_, n) => { const a = Math.PI * (n / 8); return [-Math.cos(a), Math.sin(a) ** 0.8]; });
function bar(points, half, closed = false) {
  const n = points.length;
  grid("stone", n - 1, 8, (i, j) => {
    const a = points[closed ? (i - 1 + n - 1) % (n - 1) : Math.max(i - 1, 0)], b = points[closed ? (i + 1) % (n - 1) : Math.min(i + 1, n - 1)];
    const t = vec.unit([b[0] - a[0], b[1] - a[1], 0]);
    const [w, d] = BAR[j];
    return [points[i][0] - t[1] * w * half, points[i][1] + t[0] * w * half, WALL_Z - 0.5 + d * half * 1.5];
  }, { flip: false });
}
const ring = (x, y, r, steps = 32) => Array.from({ length: steps + 1 }, (_, n) => [x + r * Math.cos((n / steps) * Math.PI * 2), y + r * Math.sin((n / steps) * Math.PI * 2)]);
for (const x of [-1, 0, 1]) bar(opening(x, 1.8, 0.46, 3.12, 10), 0.05);
for (const x of [-0.5, 0.5]) bar([[x, 1.75], [x, 2.6], [x, 3.4], [x, 3.75]], 0.07);
bar(ring(0, 4.82, 0.82), 0.065, true);
bar(ring(0, 4.82, 0.2, 20), 0.035, true);
for (let n = 0; n < 6; n++) { const a = (n / 6) * Math.PI * 2 + Math.PI / 6; bar(ring(Math.cos(a) * 0.49, 4.82 + Math.sin(a) * 0.49, 0.25, 20), 0.032, true); }
for (const x of [-1, 1]) bar(ring(x, 4.18, 0.21, 20), 0.035, true);
bar(mainIn, 0.075);

// the altar, on its steps.
box("stone", [0, 0.0, -11.0], [4.4, 0.42, 2.6], { chamfer: 0.025 });
box("stone", [0, 0.3, -11.2], [3.5, 0.24, 2.1], { chamfer: 0.025 });
box("stone", [0, 0.52, -11.35], [2.8, 0.22, 1.6], { chamfer: 0.025 });
box("stone", [0, 1.0, -11.55], [1.9, 0.76, 0.72], { chamfer: 0.03 });
box("stone", [0, 1.44, -11.55], [2.16, 0.13, 0.9], { chamfer: 0.035 });
for (let n = 0; n < 5; n++) bar2([-0.72 + n * 0.36, 0]);
function bar2([x]) {
  const points = opening(x, 0.68, 0.15, 1.02, 7);
  grid("stone", points.length - 1, 8, (i, j) => {
    const a = points[Math.max(i - 1, 0)], b = points[Math.min(i + 1, points.length - 1)];
    const t = vec.unit([b[0] - a[0], b[1] - a[1], 0]);
    const [w, d] = BAR[j];
    return [points[i][0] - t[1] * w * 0.025, points[i][1] + t[0] * w * 0.025, -11.19 + d * 0.035];
  });
}
// a cloth hanging over the front, with soft folds.
grid("cloth", 60, 22, (i, j) => {
  const s = i / 30 - 1, t = j / 22;
  const fold = Math.sin(s * 19) * 0.5 + Math.sin(s * 31 + 1) * 0.3;
  if (t > 0.62) { const u = (t - 0.62) / 0.38; return [s * 0.52, 1.513 + 0.004 * fold * (1 - u), -11.09 - u * 0.75]; }
  const u = t / 0.62;
  return [s * (0.52 + 0.03 * (1 - u)), 0.86 + 0.02 * Math.cos(s * 40) + u * 0.65, -11.075 + 0.028 * fold * (1 - u) ** 0.7 + 0.012];
});
const stick = [[0.17, 0], [0.17, 0.03], [0.12, 0.06], [0.05, 0.1], [0.03, 0.16], [0.045, 0.2], [0.06, 0.23], [0.045, 0.26], [0.025, 0.3], [0.022, 0.62], [0.045, 0.66], [0.055, 0.69], [0.045, 0.72], [0.022, 0.76], [0.022, 1.12], [0.04, 1.16], [0.1, 1.2], [0.13, 1.24], [0.13, 1.26], [0.03, 1.262]];
for (const x of [-1.75, 1.75]) lathe("iron", [x, 0.42, -10.6], stick, 20);

// two tombs, half drowned.
for (const s of [-1, 1]) {
  const at = [s * 4.75, s > 0 ? -3.4 : -0.1];
  box("stone", [at[0], 0.18, at[1]], [0.95, 0.7, 2.15], { chamfer: 0.03, taper: -0.04 });
  box("stone", [at[0], 0.56, at[1]], [1.1, 0.12, 2.3], { chamfer: 0.04 });
  for (const side of [-1, 1]) grid("stone", 4, 12, (i, j) => { const w = i / 4, t = j / 12 - 0.5; return [at[0] + side * 0.5 * (1 - w), 0.62 + w * 0.2, at[1] - side * t * 2.16 * (1 - w * 0.12)]; }, { flip: true });
  for (const end of [-1, 1]) grid("stone", 6, 1, (i, j) => { const w = i / 3 - 1; return [at[0] + end * w * 0.5, 0.62 + (j ? 0.2 * (1 - Math.abs(w)) : 0), at[1] + end * (1.08 - (j ? 0.13 * (1 - Math.abs(w)) : 0))]; });
}

// the surface of the blood, which catches light from the windows.
grid("pool", 1, 1, (i, j) => [(i ? 1 : -1) * AISLE_X, 0, j ? WALL_Z : 5.2]);

// write everything out: what can be seen, laid flat for baking, and the rest just to block light.
const kinds = ["stone", "wall", "vault", "iron", "cloth", "pool"];
const all = { positions: [], faces: [] };
const shown = kinds.map(() => ({ positions: [], faces: [], uvs: [] }));
const charts = [];
const far = (p) => Math.max(1.2, Math.hypot(p[0], p[1] - 1.6, p[2] - 5.3));
let area = 0;
const texel = (x) => Math.round((x / size) * 65535);
for (const s of surfaces) {
  const start = all.positions.length / 3;
  for (const p of s.points) all.positions.push(...p);
  const pair = (i, j, w) => { const [a, b, c, d] = [j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i]; return s.flip ? [[a, c, b], [a, d, c]] : [[a, b, c], [a, c, d]]; };
  for (let j = 0; j < s.up; j++) for (let i = 0; i < s.across; i++) { if (s.seen && i >= s.seen[0] && i < s.seen[1] && j >= s.seen[2] && j < s.seen[3]) continue; for (const t of pair(i, j, s.across + 1)) all.faces.push(t.map((v) => v + start)); }
  if (!s.seen) continue;
  const [l, r, b, t] = s.seen;
  const w = r - l, h = t - b;
  // lengths along the middle and the longest edge keep the picture on it even.
  const gap = (i, j, di, dj) => vec.long(vec.sub(s.p(i + di, j + dj), s.p(i, j)));
  const us = [0], vs = [0];
  for (let i = l; i < r; i++) us.push(us.at(-1) + Math.max(gap(i, b, 1, 0), gap(i, t, 1, 0), gap(i, (b + t) >> 1, 1, 0)));
  for (let j = b; j < t; j++) vs.push(vs.at(-1) + Math.max(gap(l, j, 0, 1), gap(r, j, 0, 1), gap((l + r) >> 1, j, 0, 1)));
  let near = 99;
  for (let j = b; j <= t; j++) for (let i = l; i <= r; i++) near = Math.min(near, far(s.p(i, j)));
  const scale = s.kind === "pool" ? 0.25 : Math.min(1, 4.5 / near);
  const out = shown[kinds.indexOf(s.kind)];
  charts.push({ out, pool: s.kind === "pool", w: us.at(-1) * scale, h: vs.at(-1) * scale, save(x, y, turned) {
    const [u0, v0] = turned ? [y, x] : [x, y];
    const flat = [w, h, (s.flip ? 1 : 0) + (turned ? 2 : 0)];
    for (const u of us) flat.push(texel(u0 + u * scale));
    for (const v of vs) flat.push(texel(v0 + v * scale));
    return [flat, Array.from({ length: h + 1 }, (_, j) => Array.from({ length: w + 1 }, (_, i) => s.p(l + i, b + j))).flat()];
  }, put(x, y, turned) {
    const first = out.positions.length / 3;
    for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) { out.positions.push(...s.p(l + i, b + j)); const [u, v] = [us[i] * scale, vs[j] * scale]; out.uvs.push(turned ? [x + v, y + u] : [x + u, y + v]); }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (const t of pair(i, j, w + 1)) out.faces.push(t.map((v) => v + first));
  } });
}
for (const f of flats) {
  // turn each face towards the room.
  const faces = f.faces.map((t) => { const [a, b, c] = t.map((v) => f.points[v]); const n = vec.cross(vec.sub(b, a), vec.sub(c, a)); const toward = Math.abs(n[2]) > Math.abs(n[0]) ? n[2] : n[0]; return toward * f.facing > 0 ? t : [t[0], t[2], t[1]]; });
  const xs = f.uv.map((p) => p[0]), ys = f.uv.map((p) => p[1]);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const scale = 0.5;
  const out = shown[kinds.indexOf(f.kind)];
  charts.push({ out, w: (Math.max(...xs) - x0) * scale, h: (Math.max(...ys) - y0) * scale, save(x, y, turned) {
    // a width of zero marks a list of triangles.
    const flat = [0, f.points.length, faces.length];
    for (const [a, b] of f.uv) { const [u, v] = [(a - x0) * scale, (b - y0) * scale]; flat.push(texel(turned ? x + v : x + u), texel(turned ? y + u : y + v)); }
    return [[...flat, ...faces.flat()], f.points];
  }, put(x, y, turned) {
    const first = out.positions.length / 3;
    f.points.forEach((p, n) => { out.positions.push(...p); const [u, v] = [(f.uv[n][0] - x0) * scale, (f.uv[n][1] - y0) * scale]; out.uvs.push(turned ? [x + v, y + u] : [x + u, y + v]); });
    for (const t of faces) out.faces.push(t.map((v) => v + first));
  } });
}
// pack the pieces in rows, tallest first, into the smallest square that holds them.
const GAP = 0.022;
for (const c of charts) { c.turned = c.h > c.w; if (c.turned) [c.w, c.h] = [c.h, c.w]; area += c.w * c.h; }
charts.sort((a, b) => b.h - a.h);
function pack(size) {
  // each shelf remembers its free space, so short pieces fill gaps beside tall ones.
  const shelves = []; let top = GAP;
  for (const c of charts) {
    let shelf = shelves.find((s) => s.x + c.w + GAP <= size && c.h <= s.h);
    if (!shelf) { if (top + c.h + GAP > size || c.w + 2 * GAP > size) return false; shelf = { x: GAP, y: top, h: c.h }; shelves.push(shelf); top += c.h + GAP; }
    c.x = shelf.x; c.y = shelf.y; shelf.x += c.w + GAP;
  }
  return true;
}
let size = Math.sqrt(area); while (!pack(size)) size *= 1.01;
for (const c of charts) c.put(c.x, c.y, c.turned);
const index = { size, candles: CANDLES };
index.rects = charts.map((c) => [c.x, c.y, c.w, c.h].map((x) => x / size));

// what the page loads: whole numbers of 16 bits, with each point stored as its distance from the one before.
const words = [];
const pool = charts.find((c) => c.pool);
{ const { x, y, w, h, turned } = pool; words.push(...(turned ? [x, y, x, y + h, x + w, y] : [x, y, x + w, y, x, y + h]).map(texel)); }
const points = [];
for (const c of charts) if (c !== pool) { const [flat, at] = c.save(c.x, c.y, c.turned); words.push(...flat); points.push(...at); }
const [LOW, REACH] = [[-7, -1, -14], 20];
const last = [0, 0, 0];
const whole = points.map((p) => p.map((x, k) => { const v = Math.round(((x - LOW[k]) / REACH) * 65535); const d = ((v - last[k] + 32768) & 65535) - 32768; last[k] = v; return d; }));
const stream = Uint16Array.from([words.length & 65535, words.length >> 16, whole.length & 65535, whole.length >> 16, ...words, ...[0, 1, 2].flatMap((k) => whole.map((p) => p[k] * 2 ^ (p[k] >> 31)))]);
// low bytes first and then high ones, which compresses far better.
const split = new Uint8Array(stream.length * 2);
stream.forEach((x, n) => { split[n] = x & 255; split[n + stream.length] = x >> 8; });

const files = { all, ...Object.fromEntries(kinds.map((k, n) => [k, shown[n]])) };
const dir = process.argv[2];
writeFileSync(`${dir}/crypt.bin`, gzipSync(split, { level: 9 }));
for (const [name, m] of Object.entries(files)) {
  writeFileSync(`${dir}/${name}.pos`, new Uint8Array(new Float32Array(m.positions).buffer));
  writeFileSync(`${dir}/${name}.idx`, new Uint8Array(new Int32Array(m.faces.flat()).buffer));
  writeFileSync(`${dir}/${name}.len`, new Uint8Array(new Int32Array(m.faces.map((f) => f.length)).buffer));
  if (m.uvs) writeFileSync(`${dir}/${name}.uv`, new Uint8Array(new Float32Array(m.faces.flat().flatMap((v) => m.uvs[v].map((x) => x / size))).buffer));
  index[name] = { points: m.positions.length / 3, faces: m.faces.length };
}
writeFileSync(`${dir}/index.json`, JSON.stringify(index));
delete index.candles;
delete index.rects;
console.log(index, "charts", charts.length, "used", (area / size ** 2).toFixed(2), "texels per metre at 4096:", Math.round(4096 / size));
