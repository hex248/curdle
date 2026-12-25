import { BufferAttribute, BufferGeometry } from "three";

/** Where the surface of the pool sits in the light map: its near left corner, near right corner and far left corner. */
export type Corners = [number, number, number, number, number, number];
export type Room = { stonework: BufferGeometry; pool: Corners };

/** Must match model/crypt.js. */
const LOW = [-7, -1, -14] as const;
const REACH = 20;

/** Rebuilds the crypt from the file model/crypt.js packs it into, which holds grids of points rather than triangles. */
export async function loadRoom(url: string): Promise<Room> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`The crypt answered ${response.status}.`);
  let bytes = new Uint8Array(await response.arrayBuffer());
  // some servers unzip .bin files on the way here, and some don't.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  }
  const half = bytes.length / 2;
  const word = (n: number) => (bytes[n] ?? 0) | ((bytes[n + half] ?? 0) << 8);

  const long = (n: number) => word(n) + word(n + 1) * 65536;
  const body = 4 + long(0);
  const count = long(2);

  const positions = new Float32Array(count * 3);
  for (let axis = 0; axis < 3; axis++) {
    let at = 0;
    for (let n = 0; n < count; n++) {
      const z = word(body + axis * count + n);
      at = (at + ((z >>> 1) ^ -(z & 1))) & 65535;
      positions[n * 3 + axis] = (LOW[axis] ?? 0) + (at / 65535) * REACH;
    }
  }

  const uvs = new Float32Array(count * 2);
  const faces: number[] = [];
  let read = 4;
  const next = () => word(read++);
  const part = () => next() / 65535;
  const pool: Corners = [part(), part(), part(), part(), part(), part()];
  let first = 0;
  while (read < body) {
    const across = next();
    if (across === 0) {
      const points = next();
      const triangles = next();
      for (let n = 0; n < points; n++) uvs.set([part(), part()], (first + n) * 2);
      for (let n = 0; n < triangles * 3; n++) faces.push(first + next());
      first += points;
      continue;
    }
    const up = next();
    const flags = next();
    const us = Array.from({ length: across + 1 }, part);
    const vs = Array.from({ length: up + 1 }, part);
    const wide = across + 1;
    for (let j = 0; j <= up; j++) {
      for (let i = 0; i <= across; i++) {
        const u = us[i] ?? 0;
        const v = vs[j] ?? 0;
        const n = first + j * wide + i;
        uvs[n * 2] = flags & 2 ? v : u;
        uvs[n * 2 + 1] = flags & 2 ? u : v;
        if (i === across || j === up) continue;
        const [b, c, d] = [n + 1, n + wide + 1, n + wide];
        if (flags & 1) faces.push(n, c, b, n, d, c);
        else faces.push(n, b, c, n, c, d);
      }
    }
    first += wide * (up + 1);
  }

  const stonework = new BufferGeometry();
  stonework.setAttribute("position", new BufferAttribute(positions, 3));
  stonework.setAttribute("uv", new BufferAttribute(uvs, 2));
  stonework.setIndex(new BufferAttribute(new Uint32Array(faces), 1));
  stonework.computeVertexNormals();
  return { stonework, pool };
}
