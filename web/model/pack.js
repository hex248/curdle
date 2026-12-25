// turns what bake.js wrote into the page's light map. run with: bun pack.js <folder> <size> <out.ppm>...
// each output is half the size of the one before it.
import { readFileSync, writeFileSync } from "node:fs";

const [dir, side, ...outs] = process.argv.slice(2);
const size = Number(side);
const { rects } = JSON.parse(readFileSync(`${dir}/index.json`, "utf8"));
/** The brightest value each channel can hold. The page has the same numbers. */
const MOST = [4, 2.5, 1];
const planes = ["window", "candle", "blood"].map((name) => { const b = readFileSync(`${dir}/${name}.f32`); return new Float32Array(b.buffer, b.byteOffset, size * size); });

const covered = new Uint8Array(size * size);
for (const [x, y, w, h] of rects) for (let j = Math.floor(y * size) - 1; j <= Math.ceil((y + h) * size); j++) covered.fill(1, j * size + Math.floor(x * size) - 1, j * size + Math.ceil((x + w) * size) + 1);

/** spreads colour from the pieces into the gaps, so smaller versions don't pick up black edges. */
function fill(level, mask, n) {
  if (n === 1) return;
  const half = n >> 1;
  const small = new Float32Array(half * half), some = new Uint8Array(half * half);
  for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
    let sum = 0, count = 0;
    for (const k of [0, 1, n, n + 1]) { const at = y * 2 * n + x * 2 + k; if (mask[at]) { sum += level[at]; count++; } }
    if (count) { small[y * half + x] = sum / count; some[y * half + x] = 1; }
  }
  fill(small, some, half);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!mask[y * n + x]) level[y * n + x] = small[(y >> 1) * half + (x >> 1)];
}
for (const plane of planes) fill(plane, covered, size);

let now = planes, n = size;
for (const out of outs) {
  const bytes = Buffer.alloc(n * n * 3);
  // roots keep more steps for the shadows. blender's first row is the bottom one.
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let c = 0; c < 3; c++) bytes[((n - 1 - y) * n + x) * 3 + c] = Math.round(255 * Math.sqrt(Math.min(1, Math.max(0, now[c][y * n + x] / MOST[c]))));
  writeFileSync(out, Buffer.concat([Buffer.from(`P6 ${n} ${n} 255\n`), bytes]));
  const half = n >> 1;
  now = now.map((p) => { const q = new Float32Array(half * half); for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) { const k = y * 2 * n + x * 2; q[y * half + x] = (p[k] + p[k + 1] + p[k + n] + p[k + n + 1]) / 4; } return q; });
  n = half;
}
