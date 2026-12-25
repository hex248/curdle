// surfaces are grids of points with a size in metres, so each one is already flat and unstretched for baking.
// y is up, as on the page.

export const surfaces = [];

/** the viewer barely moves, so surfaces it can't see still cast shadows but take no room in the light map. */
const EYES = [[0, 1.62, 5.3], [0.6, 1.7, 5.3], [-0.6, 1.7, 5.3], [0, -1.62, 5.3]];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const long = (a) => Math.hypot(...a);
const unit = (a) => a.map((x) => x / (long(a) || 1));

/** `at(i, j)` gives points for i across and j up. faces point along cross(across, up). */
export function grid(kind, across, up, at, { flip = false } = {}) {
  const points = [];
  for (let j = 0; j <= up; j++) for (let i = 0; i <= across; i++) points.push(at(i, j));
  const p = (i, j) => points[j * (across + 1) + i];
  let [left, right, low, high] = [across, -1, up, -1];
  for (let j = 0; j < up; j++) {
    for (let i = 0; i < across; i++) {
      const facing = cross(sub(p(i + 1, j), p(i, j)), sub(p(i, j + 1), p(i, j))).map((x) => (flip ? -x : x));
      const other = cross(sub(p(i + 1, j + 1), p(i, j + 1)), sub(p(i + 1, j + 1), p(i + 1, j))).map((x) => (flip ? -x : x));
      const seen = kind === "pool" || EYES.some((eye) => p(i, j)[2] < 4.6 && Math.max(dot(facing, sub(eye, p(i, j))), dot(other, sub(eye, p(i + 1, j + 1)))) > 0);
      if (!seen) continue;
      left = Math.min(left, i); right = Math.max(right, i); low = Math.min(low, j); high = Math.max(high, j);
    }
  }
  const total = (n, f) => { let s = 0; for (let k = 0; k < n; k++) s += f(k); return s; };
  surfaces.push({ kind, across, up, points, flip, seen: right >= left ? [left, right + 1, low, high + 1] : null, p, total });
}

export function sweep(kind, path, profile, { side, out, flip = false }) {
  grid(kind, path.length - 1, profile.length - 1, (i, j) => {
    const [a, b] = profile[j];
    const s = side(i), o = out(i);
    return path[i].map((x, k) => x + s[k] * a + o[k] * b);
  }, { flip });
}

/** a turned shape. starts at the back, where nobody looks. */
export function lathe(kind, [cx, cy, cz], profile, sides, { from = Math.PI * 1.5, sweep: angle = Math.PI * 2, squash = 0 } = {}) {
  grid(kind, sides, profile.length - 1, (i, j) => {
    const t = from - (i / sides) * angle;
    const [r, y] = profile[j];
    // squash pulls a circle out towards a square.
    const c = Math.cos(t), s = Math.sin(t);
    const k = 1 + squash * (1 / Math.max(Math.abs(c), Math.abs(s)) - 1);
    return [cx + c * r * k, cy + y, cz - s * r * k];
  }, { flip: true });
}

/** a box with softened edges: x, y and z are its middle. */
export function box(kind, [x, y, z], [w, h, d], { chamfer = 0.02, taper = 0, cells = 0.25 } = {}) {
  const c = chamfer;
  const ring = [[-w / 2 + c, d / 2], [w / 2 - c, d / 2], [w / 2, d / 2 - c], [w / 2, -d / 2 + c], [w / 2 - c, -d / 2], [-w / 2 + c, -d / 2], [-w / 2, -d / 2 + c], [-w / 2, d / 2 - c]];
  const heights = [[-h / 2, 1], [h / 2 - c, 1], [h / 2, 1 - c / Math.min(w, d)]];
  for (let s = 0; s < 8; s++) {
    const a = ring[s], b = ring[(s + 1) % 8];
    const n = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / cells));
    grid(kind, n, 2, (i, j) => {
      const [dy, k] = heights[j];
      const thin = k * (1 + taper * (dy / h));
      const t = i / n;
      return [x + (a[0] + (b[0] - a[0]) * t) * thin, y + dy, z + (a[1] + (b[1] - a[1]) * t) * thin];
    });
  }
  const k = (1 - c / Math.min(w, d)) * (1 + taper * 0.5);
  const nx = Math.max(1, Math.ceil(w / cells)), nz = Math.max(1, Math.ceil(d / cells));
  grid(kind, nx, nz, (i, j) => [x + (i / nx - 0.5) * w * k, y + h / 2, z + (0.5 - j / nz) * d * k]);
}

/** a moulding as a row of rolls, seen in section: how far it stands out at each point across. */
export function moulding(half, rolls, slope, count) {
  const points = [];
  for (let n = 0; n <= count; n++) {
    const w = -half + (2 * half * n) / count;
    let d = slope(Math.abs(w));
    for (const [x, y, r] of rolls) for (const m of x ? [-x, x] : [0]) if (Math.abs(w - m) < r) d = Math.max(d, y + Math.sqrt(r * r - (w - m) ** 2));
    points.push([w, d]);
  }
  return points;
}

export const vec = { sub, cross, dot, long, unit };
