import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Group,
  HalfFloatType,
  ImageBitmapLoader,
  InstancedMesh,
  LatheGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  NoToneMapping,
  Object3D,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Raycaster,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { CANDLES } from "./candles";
import { loadRoom } from "./room";
import crypt from "./model/crypt.bin" with { type: "file" };
import light from "./model/light.avif" with { type: "file" };
import lightSmall from "./model/light-small.avif" with { type: "file" };

/**
 * A gothic crypt flooded with blood, which never stops dripping.
 *
 * Distances are in metres, with the surface of the blood at y = 0. A small simulation holds the pool seen from above:
 * its height and speed in red and green, and in blue and alpha the two chemicals of a Gray-Scott reaction, which make
 * a clot where each drop lands and then dissolve it.
 */

/** The part of the pool that ripples, and how many cells it has. */
const POOL = { width: 12.6, near: 5.2, depth: 14 };
const CELLS = [640, 704] as const;
const WALL_Z = -12.4;
/** Steps of the simulation a second. */
const STEPS = 240;
/** Seconds of catching up allowed after a slow frame. */
const LONGEST_FRAME = 0.05;
/** Milliseconds between frames that count as struggling, and how long that can go on before the picture stops moving. */
const STRUGGLING = 100;
const PATIENCE = 3000;
/** Names of renderers that don't use a graphics card. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;
/** Where the camera stands before it sways. */
const EYE = new Vector3(0, 1.62, 5.3);
/** The pool's mesh, and the nearest part of it that's ever in view. */
const ACROSS = 400;
const ROWS = 220;
const NEAREST = 3;
/** Corners of stone that are sorted together. */
const RUN = 96;
/** How far above the horizon the reflection is drawn, as a share of its height, for ripples and blur to reach into. */
const SPARE = 0.12;
const MOST_PIXELS = 2_600_000;
/** Places the vault leaks from, how many seconds each takes to drip, and how many drips before it moves. */
const LEAKS = 34;
const DRIP = [1.8, 4.6] as const;
const DRIPS = 5;
/** How high drops fall from, and how fast they speed up. */
const FALL = 5.6;
const GRAVITY = 9.8;
const CLOTS = 3;
/** Pixels to leave between the words and where a drop falls. */
const MARGIN = 50;

/** Light the windows and candles give the stone, and the colour of the air. */
const LIGHT = `
const vec3 WINDOW = vec3(1.0, 0.13, 0.10);
const vec3 FLAME = vec3(1.0, 0.47, 0.17);
const vec3 AIR = vec3(0.030, 0.0035, 0.005);
/** The light map holds roots, of up to 4 for the windows and 2.5 for the candles. */
vec3 unpack(vec3 map) { return map * map * vec3(4.0, 2.5, 1.0); }
vec3 through(vec3 c, float far) { return mix(AIR, c, exp(-pow(far * 0.052, 2.0))); }`;

const COVER = `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const SMOOTH = `
/** Smooth between cells in both directions, so nothing shows the grid. */
vec4 smoothly(sampler2D map, vec2 uv, float level) {
  vec2 size = vec2(textureSize(map, int(level)));
  vec2 p = uv * size - 0.5, i = floor(p), f = p - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w3 = f * f * f / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (i - 0.5 + w1 / g0) / size, b = (i + 1.5 + w3 / g1) / size;
  return g0.y * (g0.x * textureLod(map, a, level) + g1.x * textureLod(map, vec2(b.x, a.y), level))
       + g1.y * (g0.x * textureLod(map, vec2(a.x, b.y), level) + g1.x * textureLod(map, b, level));
}`;

const SIMULATE = `
uniform sampler2D uPool;
uniform vec4 uDrop;
uniform vec4 uSeed;

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 end = textureSize(uPool, 0) - 1;
  #define NEAR(x, y) texelFetch(uPool, clamp(at + ivec2(x, y), ivec2(0), end), 0)
  vec4 here = NEAR(0, 0);
  vec4 sides = NEAR(1, 0) + NEAR(-1, 0) + NEAR(0, 1) + NEAR(0, -1);
  vec4 corners = NEAR(1, 1) + NEAR(-1, 1) + NEAR(1, -1) + NEAR(-1, -1);
  vec4 spread = sides * 0.2 + corners * 0.05 - here;

  // thick liquid: ripples travel, but small ones die first, and clots stop them sooner.
  float clot = smoothstep(0.12, 0.3, here.a);
  float speed = here.g + spread.r * 0.6;
  speed += spread.g * 0.1;
  speed *= 0.9955 - 0.015 * clot;
  float height = (here.r + speed) * 0.9995;
  vec2 toDrop = (gl_FragCoord.xy - uDrop.xy) / uDrop.z;
  float r2 = dot(toDrop, toDrop);
  height -= uDrop.w * (1.0 - r2) * exp(-r2);

  // the feet of the piers stand still, so ripples break around them.
  vec2 metres = vec2(gl_FragCoord.x / float(end.x + 1) - 0.5, gl_FragCoord.y / float(end.y + 1)) * vec2(${POOL.width.toFixed(2)}, ${POOL.depth.toFixed(2)});
  float bay = abs(mod(metres.y - 3.6 + 1.75, 3.5) - 1.75);
  if (max(abs(abs(metres.x) - 3.15), bay) < 0.6) height = speed = 0.0;

  // just past the point where the reaction can feed itself, so clots linger and then dissolve.
  float feed = 0.036;
  float kill = 0.0665;
  float eaten = here.b * here.a * here.a;
  float a = here.b + 0.6 * spread.b - eaten + feed * (1.0 - here.b);
  float b = here.a + 0.3 * spread.a + eaten - (kill + feed) * here.a;
  vec2 toSeed = (gl_FragCoord.xy - uSeed.xy) / uSeed.z;
  b += uSeed.w * exp(-dot(toSeed, toSeed));
  gl_FragColor = vec4(clamp(height, -1.0, 1.0), clamp(speed, -1.0, 1.0), clamp(a, 0.0, 1.0), clamp(b, 0.0, 1.0));
}`;

/** How far the blood stands above or below its usual level. */
const SURFACE = `
float surface(vec4 p) { return p.r * 0.3 + smoothstep(0.08, 0.34, p.a) * 0.024; }`;

const BLOOD_VERTEX = `
uniform sampler2D uPool;
varying vec3 vAt;
varying vec2 vCell;
varying vec2 vMap;
uniform vec2 uCorner;
uniform vec2 uAcross;
uniform vec2 uAway;
${SURFACE}
void main() {
  vec4 at = modelMatrix * vec4(position, 1.0);
  vCell = clamp(vec2(at.x / ${POOL.width.toFixed(2)} + 0.5, (${POOL.near.toFixed(2)} - at.z) / ${POOL.depth.toFixed(2)}), 0.002, 0.998);
  vMap = uCorner + uv.x * uAcross + uv.y * uAway;
  at.y += surface(textureLod(uPool, vCell, 0.0));
  vAt = at.xyz;
  gl_Position = projectionMatrix * viewMatrix * at;
}`;

const MOST_FLAMES = 8;
const BLOOD_FRAGMENT = `
uniform sampler2D uPool;
uniform sampler2D uMirror;
uniform sampler2D uGrain;
uniform mat4 uMirrored;
uniform vec4 uFlames[${MOST_FLAMES}];
uniform vec2 uGround;
uniform float uTime;
uniform float uCalm;
varying vec3 vAt;
varying vec2 vCell;
varying vec2 vMap;
uniform sampler2D uLight;
${LIGHT}
${SMOOTH}
${SURFACE}

void main() {
  vec2 cell = 1.5 / vec2(textureSize(uPool, 0));
  vec4 here = smoothly(uPool, vCell, 0.0);
  vec2 slope = vec2(
    surface(smoothly(uPool, vCell + vec2(cell.x, 0), 0.0)) - surface(smoothly(uPool, vCell - vec2(cell.x, 0), 0.0)),
    surface(smoothly(uPool, vCell - vec2(0, cell.y), 0.0)) - surface(smoothly(uPool, vCell + vec2(0, cell.y), 0.0))
  ) / (2.0 * cell * uGround);

  // a slow swell, so the pool is never quite still.
  float t = uTime * 0.6 * (1.0 - uCalm);
  vec2 p = vAt.xz;
  slope += 0.010 * vec2(sin(p.x * 1.9 + p.y * 0.9 + t) + sin(p.y * 3.1 - t * 0.8), sin(p.y * 2.3 - p.x * 0.7 + t * 0.7) + sin(p.x * 3.7 + p.y + t * 1.1));

  float clot = smoothstep(0.1, 0.32, here.a);
  vec2 along = dFdx(p) * 0.9, away = dFdy(p) * 0.9;
  vec4 skin = clot > 0.0 ? textureGrad(uGrain, p * 0.9, along, away) : vec4(0.5);
  slope += clot * (skin.gb - 0.5) * 0.35;
  vec3 up = normalize(vec3(-slope.x, 1.0, -slope.y));
  vec3 look = normalize(vAt - cameraPosition);
  float facing = clamp(dot(up, -look), 0.0, 1.0);
  float shine = 0.04 + 0.96 * pow(1.0 - facing, 5.0);

  // what the mirror camera saw, bent by the slope and smeared towards the viewer.
  float far = distance(vAt, cameraPosition);
  vec4 m = uMirrored * vec4(vAt.x + up.x * 1.5, 0.0, vAt.z + up.z * 2.6, 1.0);
  vec2 uv = m.xy / m.w * 0.5 + 0.5;
  float rough = 0.6 + clot * 3.0;
  vec3 mirror = vec3(0.0);
  for (int i = -2; i <= 2; i++) mirror += textureLod(uMirror, uv + vec2(0.0, float(i) * 0.004 * (1.0 + 3.0 * clot)), rough).rgb;
  mirror = min(mirror / 5.0, vec3(24.0));

  // light gets through where the blood is thin or stands up in a ridge.
  float edge = smoothstep(0.04, 0.14, here.a) * (1.0 - smoothstep(0.14, 0.3, here.a));
  // the tracery's shadow lies on the blood, and shifts with the ripples.
  vec3 baked = unpack(texture2D(uLight, vMap + slope * 0.004).rgb);
  vec3 lit = WINDOW * baked.r * 5.0 + vec3(0.03, 0.006, 0.006);
  vec3 glint = vec3(0.0);
  float ridge = 1.2 * smoothstep(0.02, 0.4, length(slope));
  float gloss = mix(420.0, 60.0, clot);
  float shade = 1.0;
  for (int i = 0; i < ${MOST_FLAMES}; i++) {
    vec3 to = uFlames[i].xyz - vAt;
    float d2 = dot(to, to);
    vec3 l = to / sqrt(d2);
    float power = uFlames[i].w / (0.25 + d2);
    float through = max(dot(up, l), 0.0) * 0.6 + pow(max(dot(l, look), 0.0), 3.0) * ridge;
    lit += vec3(1.0, 0.62, 0.36) * through * power;
    vec3 h = normalize(l - look);
    glint += vec3(1.0, 0.55, 0.28) * pow(max(dot(up, h), 0.0), gloss) * power;
    // each dish shades the blood it sits in.
    shade *= mix(0.12, 1.0, smoothstep(0.13, 0.27, length(to.xz)));
  }
  vec3 deep = mix(vec3(0.085, 0.0012, 0.003), vec3(0.62, 0.012, 0.02), clamp(length(slope) * 1.4, 0.0, 1.0) * mix(1.0, 0.3, smoothstep(0.03, 0.12, here.a)));
  deep = mix(deep, vec3(0.15, 0.002, 0.004) * (0.5 + 1.0 * skin.r), clot * 0.85) + vec3(0.05, 0.0005, 0.001) * edge;
  vec3 c = deep * lit + mirror * shine * mix(vec3(1.0, 0.8, 0.78), vec3(0.7, 0.3, 0.3), clot) + glint * mix(3.0, 0.5, clot) * shine * 3.0;
  c = through(c * shade, far);
  if (!(c.r < 60.0)) c = vec3(0.0);
  gl_FragColor = vec4(c, 1.0);
}`;

const GLASS = `
varying vec2 vAt;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  // diamond panes held in lead, each its own shade of red.
  vec2 q = vec2(vAt.x + vAt.y * 0.62, vAt.x - vAt.y * 0.62) * 2.6;
  vec2 inside = abs(fract(q) - 0.5);
  float width = fwidth(q.x);
  float lead = 1.0 - smoothstep(0.43 - width, 0.46, max(inside.x, inside.y));
  float shade = hash(floor(q) + 3.0);
  vec3 tint = mix(vec3(1.0, 0.035, 0.03), vec3(1.0, 0.14, 0.05), smoothstep(0.55, 1.0, shade)) * (0.35 + 0.9 * shade);
  float moon = exp(-dot(vAt - vec2(0.35, 4.3), vAt - vec2(0.35, 4.3)) * 0.22);
  gl_FragColor = vec4(tint * (0.25 + 2.6 * moon) * mix(0.03, 1.0, lead), 1.0);
}`;

const SHAFT = `
uniform float uTime;
uniform float uCalm;
uniform float uSeed;
varying vec2 vUv;
varying vec3 vAt;
void main() {
  float across = smoothstep(0.0, 0.35, vUv.x) * smoothstep(1.0, 0.65, vUv.x);
  float along = smoothstep(0.0, 0.08, vUv.y) * pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.6);
  float t = uTime * 0.12 * (1.0 - uCalm);
  float dust = 0.6 + 0.4 * sin(vAt.x * 5.0 + vAt.y * 2.0 + uSeed * 9.0 + t * 3.0) * sin(vAt.z * 1.3 - t * 2.0 + uSeed);
  gl_FragColor = vec4(vec3(1.0, 0.07, 0.05) * across * along * dust * 0.075, 1.0);
}`;

const FLAME_VERTEX = `
varying vec2 vUv;
uniform float uSize;
void main() {
  vUv = position.xy;
  // always faces the viewer, but stays upright. the crypt's mirror image sees it too.
  vec4 base = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec3 to = normalize(vec3(cameraPosition.x - base.x, 0.0, cameraPosition.z - base.z));
  vec3 side = vec3(to.z, 0.0, -to.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(base.xyz + (side * position.x + vec3(0.0, position.y, 0.0)) * uSize, 1.0);
}`;
const FLAME = `
uniform float uTime;
uniform float uCalm;
uniform float uSeed;
varying vec2 vUv;
void main() {
  vec2 p = vUv;
  float t = uTime * (1.0 - uCalm);
  p.x += (sin(t * 7.0 + uSeed * 9.0 + p.y * 5.0) * 0.03 + sin(t * 2.3 + uSeed * 4.0) * 0.04) * max(p.y, 0.0) * 1.4;
  // a teardrop: round at the wick, drawn out to a point.
  float y = clamp(p.y / (0.78 + 0.05 * sin(t * 9.0 + uSeed * 20.0)), 0.0, 1.0);
  float wide = 0.29 * sqrt(y) * pow(1.0 - y, 0.85);
  float flame = smoothstep(0.035, -0.045, abs(p.x) - wide) * step(0.001, p.y) * smoothstep(1.0, 0.9, y);
  float core = smoothstep(wide, 0.0, abs(p.x));
  vec3 hot = mix(vec3(7.0, 2.3, 0.5), vec3(15.0, 9.5, 4.2), core) * mix(0.28, 1.0, smoothstep(0.02, 0.3, y));
  float halo = exp(-dot(p - vec2(0.0, 0.3), p - vec2(0.0, 0.3)) * 7.0);
  halo *= smoothstep(1.0, 0.5, length(p - vec2(0.0, 0.3)));
  gl_FragColor = vec4(hot * flame + vec3(0.5, 0.13, 0.04) * halo * 0.42, 1.0);
}`;

const FINISH = `
uniform sampler2D uScene;
uniform sampler2D uGlow;
uniform sampler2D uSoft;
uniform vec2 uSize;
uniform float uTime;
uniform float uCalm;
${SMOOTH}
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec3 c = texture2D(uScene, uv).rgb;
  vec3 glow = smoothly(uGlow, uv, 1.0).rgb * 0.3 + texture2D(uSoft, uv).rgb;
  c = mix(c, glow, 0.13) * 1.2;
  vec2 v = uv - 0.5;
  c *= 1.0 - dot(v, v) * 1.3;
  // half the curve per channel and half on the brightest, so highlights keep their colour.
  float most = max(max(c.r, c.g), max(c.b, 1e-4));
  c = 0.5 * (1.0 - exp(-c * 1.6)) + 0.5 * c / most * (1.0 - exp(-most * 1.6));
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  c += (hash(gl_FragCoord.xy + fract(uTime) * 61.0 * (1.0 - uCalm)) - 0.5) * 0.02;
  gl_FragColor = vec4(c, 1.0);
}`;

/** The softer layers of the glow, added up at the size of the sharpest one they hold. */
const SOFTEN = `
uniform sampler2D uGlow;
uniform vec2 uSize;
${SMOOTH}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  gl_FragColor = vec4(smoothly(uGlow, uv, 2.0).rgb * 0.3 + smoothly(uGlow, uv, 3.0).rgb * 0.25 + smoothly(uGlow, uv, 4.0).rgb * 0.2 + smoothly(uGlow, uv, 5.0).rgb * 0.15, 1.0);
}`;

const COPY = `
uniform sampler2D uScene;
uniform vec2 uSize;
void main() {
  vec3 c = texture2D(uScene, gl_FragCoord.xy / uSize).rgb;
  gl_FragColor = vec4(min(max(c, 0.0), vec3(20.0)), 1.0);
}`;

async function lightMap(url: string): Promise<Texture> {
  const loader = new ImageBitmapLoader();
  loader.setOptions({ colorSpaceConversion: "none", premultiplyAlpha: "none", imageOrientation: "flipY" });
  const texture = new Texture(await loader.loadAsync(url));
  texture.flipY = false;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Bumpy noise that repeats. Red is height, and green and blue are how steeply it rises across and up. */
function grain(size = 512): DataTexture {
  const height = new Float32Array(size * size);
  let seed = 11;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let cells = 4, strength = 0.5; cells <= 128; cells *= 2, strength *= 0.56) {
    const grid = Float32Array.from({ length: cells * cells }, random);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x / size) * cells;
        const v = (y / size) * cells;
        const i = Math.floor(u);
        const j = Math.floor(v);
        const f = (u - i) ** 2 * (3 - 2 * (u - i));
        const g = (v - j) ** 2 * (3 - 2 * (v - j));
        const at = (a: number, b: number) => grid[(b % cells) * cells + (a % cells)] ?? 0;
        const low = at(i, j) * (1 - f) + at(i + 1, j) * f;
        const high = at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f;
        height[y * size + x] = (height[y * size + x] ?? 0) + (low * (1 - g) + high * g) * strength;
      }
    }
  }
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)] ?? 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = (y * size + x) * 4;
      data[k] = Math.min(255, at(x, y) * 235);
      data[k + 1] = 128 + Math.max(-127, Math.min(127, (at(x + 1, y) - at(x - 1, y)) * 1400));
      data[k + 2] = 128 + Math.max(-127, Math.min(127, (at(x, y + 1) - at(x, y - 1)) * 1400));
      data[k + 3] = 255;
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

const STONE_VERTEX = `
varying vec2 vMap;
varying vec3 vAt;
varying vec3 vFacing;
void main() {
  vMap = uv;
  vAt = position;
  vFacing = normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;
/** Everything slow about the stone is in the light map. This adds fine grain, flicker, and shine where it's wet. */
const STONE = `
uniform sampler2D uLight;
uniform sampler2D uGrain;
uniform vec4 uFlames[${MOST_FLAMES}];
uniform float uFlicker;
varying vec2 vMap;
varying vec3 vAt;
varying vec3 vFacing;
${LIGHT}
void main() {
  vec3 baked = unpack(texture2D(uLight, vMap).rgb);
  vec4 fine = texture2D(uGrain, vMap * 46.0);
  float blood = smoothstep(0.1, 0.38, baked.b);
  float wet = smoothstep(0.45, 0.7, baked.b);
  vec3 tint = mix(vec3(1.0, 0.90, 0.80) * (0.78 + 0.44 * fine.r), vec3(0.42, 0.006, 0.010), blood);
  vec3 c = tint * (WINDOW * pow(baked.r, 1.6) * 0.9 + FLAME * pow(baked.g, 1.35) * 2.1 * uFlicker);
  // the vault is lost in the dark.
  c *= mix(1.0, 0.35, smoothstep(2.6, 6.2, vAt.y));

  if (wet > 0.0) {
    vec3 look = normalize(vAt - cameraPosition);
    vec3 up = normalize(vFacing + (fine.gbg - 0.5) * 0.35);
    if (dot(up, look) > 0.0) up = -up;
    float shine = 0.04 + 0.96 * pow(1.0 - clamp(dot(up, -look), 0.0, 1.0), 5.0);
    for (int i = 0; i < ${MOST_FLAMES}; i++) {
      vec3 to = uFlames[i].xyz - vAt;
      float d2 = dot(to, to);
      c += wet * FLAME * pow(max(dot(up, normalize(to / sqrt(d2) - look)), 0.0), 90.0) * uFlames[i].w / (0.2 + d2) * (0.35 + shine);
    }
    c += wet * shine * WINDOW * 0.12;
  }
  gl_FragColor = vec4(through(c, distance(vAt, cameraPosition)), 1.0);
}`;

const WAX = `
uniform float uFlicker;
varying vec3 vAt;
varying vec3 vFacing;
varying vec3 vWorld;
${LIGHT}
void main() {
  // lit through from the flame down.
  float glow = exp(vAt.y * 13.0);
  float side = 0.55 + 0.45 * max(dot(normalize(vFacing), normalize(cameraPosition - vWorld)), 0.0);
  vec3 c = vec3(1.0, 0.36, 0.11) * (glow * 1.7 + 0.16) * side * uFlicker + vec3(0.06, 0.012, 0.008);
  gl_FragColor = vec4(through(c, distance(vWorld, cameraPosition)), 1.0);
}`;
/** Dark metal, which only shows where its own flame or the windows catch it. */
const BRONZE = `
uniform float uFlicker;
varying vec3 vAt;
varying vec3 vFacing;
varying vec3 vWorld;
${LIGHT}
void main() {
  vec3 up = normalize(vFacing), look = normalize(vWorld - cameraPosition);
  // dishes sit below the flame they're lit by, and are drawn from their own foot.
  vec3 to = vec3(0.0, 0.24, 0.0) - vAt;
  vec3 l = normalize(to);
  float lit = 0.35 + 0.65 * max(dot(up, l), 0.0);
  float glint = pow(max(dot(up, normalize(l - look)), 0.0), 24.0);
  float rim = pow(1.0 - max(dot(up, -look), 0.0), 3.0);
  vec3 c = FLAME * (vec3(0.115, 0.066, 0.036) * lit + glint * 0.55) * uFlicker + WINDOW * rim * 0.12;
  // blood clings to it at the waterline.
  c = mix(c, vec3(0.045, 0.0008, 0.0015), smoothstep(0.024, 0.008, vWorld.y) * smoothstep(0.1, 0.13, length(vAt.xz)));
  gl_FragColor = vec4(through(c, distance(vWorld, cameraPosition)), 1.0);
}`;
const WAX_VERTEX = `
varying vec3 vAt;
varying vec3 vFacing;
varying vec3 vWorld;
void main() {
  vAt = position;
  #ifdef USE_INSTANCING
    mat4 place = modelMatrix * instanceMatrix;
  #else
    mat4 place = modelMatrix;
  #endif
  vec4 at = place * vec4(position, 1.0);
  vWorld = at.xyz;
  vFacing = mat3(place) * normal;
  gl_Position = projectionMatrix * viewMatrix * at;
}`;
const DROP = `
uniform vec4 uFlames[${MOST_FLAMES}];
varying vec3 vFacing;
varying vec3 vWorld;
${LIGHT}
void main() {
  vec3 up = normalize(vFacing), look = normalize(vWorld - cameraPosition);
  float rim = pow(1.0 - max(dot(up, -look), 0.0), 3.0);
  vec3 c = vec3(0.16, 0.002, 0.004) + WINDOW * vec3(1.0, 0.4, 0.4) * rim * 0.25;
  for (int i = 0; i < ${MOST_FLAMES}; i++) {
    vec3 to = uFlames[i].xyz - vWorld;
    c += FLAME * pow(max(dot(up, normalize(normalize(to) - look)), 0.0), 60.0) * uFlames[i].w * 3.0 / (0.2 + dot(to, to));
  }
  gl_FragColor = vec4(c, 1.0);
}`;

/** A burnt-down candle: a hollow round the wick, an uneven lip, and runs of wax down its side. */
function waxShape(radius: number, height: number, seed: number): BufferGeometry {
  const profile = [[1.12, -height], [1.06, -height * 0.85], [1.02, -height * 0.6], [1, -height * 0.35], [1, -height * 0.15], [1, -0.01], [0.95, 0.002], [0.86, 0], [0.72, -0.01], [0.4, -0.014], [0, -0.014]];
  const shape = new LatheGeometry(profile.map(([x = 0, y = 0]) => new Vector2(x * radius, y)), 40);
  const at = shape.getAttribute("position");
  for (let n = 0; n < at.count; n++) {
    const [x, y, z] = [at.getX(n), at.getY(n), at.getZ(n)];
    const angle = Math.atan2(z, x);
    const out = Math.hypot(x, z) / radius;
    const sag = 0.5 + 0.3 * Math.sin(angle * 2 + seed * 30) + 0.2 * Math.sin(angle * 5 + seed * 50);
    // each run is a ridge that ends at its own depth.
    const run = Math.max(0, Math.sin(angle * 4 + seed * 17 + Math.sin(angle * 2))) ** 6;
    const long = height * (0.3 + 0.6 * Math.abs(Math.sin(angle * 1.5 + seed * 23)));
    const wide = 1 + 0.12 * run * Math.min(1, Math.max(0, (long + y) / 0.02)) * (out > 0.9 ? 1 : 0);
    at.setXYZ(n, x * wide, y - (out > 0.6 && y > -height * 0.3 ? sag * 0.012 : 0), z * wide);
  }
  shape.computeVertexNormals();
  return shape;
}

/** A shallow dish with its foot at zero, just deep enough to float. */
function dishShape(radius: number): BufferGeometry {
  const profile = [[0, -0.05], [0.6, -0.045], [0.9, -0.015], [1, 0.022], [1.03, 0.032], [0.99, 0.035], [0.94, 0.026], [0.84, 0.006], [0.6, 0.001], [0, 0]];
  return new LatheGeometry(profile.map(([x = 0, y = 0]) => new Vector2(x * radius, y)), 40);
}

/** The surface of the pool, in rows that look about as tall as each other from where the camera stands. */
function poolShape(): BufferGeometry {
  const shape = new PlaneGeometry(POOL.width, POOL.near - WALL_Z, ACROSS, ROWS).rotateX(-Math.PI / 2);
  const at = shape.getAttribute("position");
  const uv = shape.getAttribute("uv");
  const middle = (POOL.near + WALL_Z) / 2;
  const closest = EYE.z - NEAREST;
  const furthest = EYE.z - WALL_Z;
  for (let n = 0; n < at.count; n++) {
    const row = Math.floor(n / (ACROSS + 1));
    // the last row reaches back under the camera.
    const z = row === ROWS ? POOL.near : EYE.z - 1 / (1 / furthest + (row / (ROWS - 1)) * (1 / closest - 1 / furthest));
    at.setZ(n, z - middle);
    uv.setY(n, (POOL.near - z) / (POOL.near - WALL_Z));
  }
  return shape;
}

/** Puts the nearest stone first, so what it hides is never shaded. Neighbouring triangles stay together. */
function nearestFirst(shape: BufferGeometry): void {
  const index = shape.getIndex();
  if (!index) return;
  const at = shape.getAttribute("position");
  const corners = index.array;
  const runs: { from: number; far: number }[] = [];
  for (let from = 0; from < corners.length; from += RUN) {
    const to = Math.min(from + RUN, corners.length);
    let far = 0;
    for (let n = from; n < to; n++) {
      const corner = corners[n] ?? 0;
      far += Math.hypot(at.getX(corner) - EYE.x, at.getY(corner) - EYE.y, at.getZ(corner) - EYE.z);
    }
    runs.push({ from, far: far / (to - from) });
  }
  runs.sort((a, b) => a.far - b.far);
  const sorted = new Uint32Array(corners.length);
  let next = 0;
  for (const { from } of runs) {
    const run = corners.slice(from, from + RUN);
    sorted.set(run, next);
    next += run.length;
  }
  shape.setIndex(new BufferAttribute(sorted, 1));
}

type Flame = { place: Vector3; power: number; seed: number };
type Splat = { x: number; y: number; size: number; strength: number };
type Falling = { x: number; z: number; age: number };
type Leak = { spot: Vector3 | undefined; wait: number; every: number; left: number };

/**
 * Fills `canvas` with the crypt and lets drops fall where they stay clear of `clear`. Fails if the browser would have
 * to draw it without a graphics card, which takes over a second a frame.
 */
export async function fillPool(canvas: HTMLCanvasElement, clear: Element): Promise<void> {
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
  // some browsers ignore that last setting, but the ones that draw on the processor say so in their name.
  const gl = renderer.getContext();
  const naming = gl.getExtension("WEBGL_debug_renderer_info");
  const drawnBy = String(gl.getParameter(naming ? naming.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  if (SOFTWARE.test(drawnBy)) {
    renderer.dispose();
    renderer.forceContextLoss();
    throw new Error(`The crypt needs a graphics card, and this browser draws with ${drawnBy}.`);
  }
  renderer.toneMapping = NoToneMapping;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const shared = { uTime: { value: 0 }, uCalm: { value: 0 }, uFlicker: { value: 1 } };
  const noise = grain();
  const small = Math.max(innerWidth, innerHeight) * devicePixelRatio < 1300 || renderer.capabilities.maxTextureSize < 4096;
  const [room, map] = await Promise.all([loadRoom(new URL(crypt, document.baseURI).href), lightMap(new URL(small ? lightSmall : light, document.baseURI).href)]);
  map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const uFlames = { value: Array.from({ length: MOST_FLAMES }, () => new Vector4(0, 1, 0, 0)) };
  const scene = new Scene();
  scene.background = new Color(0.008, 0.001, 0.0016);
  const camera = new PerspectiveCamera(44, 1, 0.1, 40);

  // the room.
  const stone = new ShaderMaterial({
    uniforms: { ...shared, uLight: { value: map }, uGrain: { value: noise }, uFlames },
    vertexShader: STONE_VERTEX,
    fragmentShader: STONE,
    side: DoubleSide,
  });
  nearestFirst(room.stonework);
  const stonework = new Mesh(room.stonework, stone);
  stonework.frustumCulled = false;
  stonework.renderOrder = -1;
  scene.add(stonework);
  const glass = new ShaderMaterial({
    vertexShader: "varying vec2 vAt; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vAt = vec2(w.x + w.z + 12.92, w.y); gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: GLASS,
  });
  const pane = (x: number, y: number, z: number, width: number, height: number, turn = 0) => {
    const mesh = new Mesh(new PlaneGeometry(width, height), glass);
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
    scene.add(mesh);
  };
  pane(0, 4.0, WALL_Z - 0.52, 3.4, 5);
  for (const side of [-1, 1]) {
    pane(side * 4.72, 3, WALL_Z - 0.46, 1.2, 2.6);
    for (const z of [3.35, -0.15, -3.65, -7.15, -10.65]) pane(side * 6.73, 2.8, z, 1, 2.4, (-side * Math.PI) / 2);
  }

  // light falling in from the window.
  for (let i = 0; i < 5; i++) {
    const x = [-1, 0, 1, 0, 0][i] ?? 0;
    const y = [2.75, 2.75, 2.75, 4.85, 4.4][i] ?? 0;
    const wide = [0.42, 0.42, 0.42, 0.8, 1.3][i] ?? 0;
    for (const lean of [-0.5, 0.5]) {
      const from = new Vector3(x, y, WALL_Z - 0.3);
      const to = new Vector3(x - 0.2 * ((y + 0.3) / 0.42), -0.3, WALL_Z - 0.3 + (y + 0.3) / 0.42);
      const shape = new BufferGeometry();
      const corner = (at: Vector3, side: number, grow: number) => [at.x + side * wide * grow, at.y + side * lean * wide * grow, at.z];
      shape.setAttribute("position", new BufferAttribute(new Float32Array([...corner(from, -1, 1), ...corner(from, 1, 1), ...corner(to, -1, 1.25), ...corner(to, 1, 1.25)]), 3));
      shape.setAttribute("uv", new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
      shape.setIndex([0, 2, 1, 1, 2, 3]);
      const shaft = new Mesh(
        shape,
        new ShaderMaterial({
          uniforms: { ...shared, uSeed: { value: i + lean } },
          vertexShader: "varying vec2 vUv; varying vec3 vAt; void main() { vUv = uv; vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
          fragmentShader: SHAFT,
          blending: AdditiveBlending,
          depthWrite: false,
          transparent: true,
          side: DoubleSide,
        }),
      );
      scene.add(shaft);
    }
  }

  // candles.
  const wax = new ShaderMaterial({ uniforms: shared, vertexShader: WAX_VERTEX, fragmentShader: WAX });
  const iron = new ShaderMaterial({ uniforms: shared, vertexShader: WAX_VERTEX, fragmentShader: BRONZE });
  const wickShape = new CylinderGeometry(0.0035, 0.0045, 0.05, 6).translate(0, 0.008, 0);
  const flames: Flame[] = [];
  const floats: { group: Group; seed: number; rest: number }[] = [];
  const flameShape = new PlaneGeometry(2, 2).translate(0, 0.3, 0);
  for (const { x, y, z, radius, height, power, floating } of CANDLES) {
    const seed = (flames.length * 0.618) % 1;
    const group = new Group();
    group.position.set(x, y + height, z);
    // the top of the wax is at zero, so it can glow from the flame down.
    group.add(new Mesh(waxShape(radius, height, seed), wax));
    const wick = new Mesh(wickShape, iron);
    group.add(wick);
    if (floating) {
      const dish = new Mesh(dishShape(radius * 2.2), iron);
      dish.position.y = -height;
      group.add(dish);
    }
    const flame = new Mesh(
      flameShape,
      new ShaderMaterial({
        uniforms: { ...shared, uSeed: { value: seed }, uSize: { value: 0.13 + radius * 1.1 } },
        vertexShader: FLAME_VERTEX,
        fragmentShader: FLAME,
        blending: AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    flame.position.y = 0.014;
    flame.frustumCulled = false;
    group.add(flame);
    scene.add(group);
    flames.push({ place: new Vector3(x, y + height + 0.075, z), power, seed });
    if (floating) floats.push({ group, seed, rest: y + height });
  }
  // the floating candles come first, and are the ones whose light moves on the blood.
  const lit = flames.slice(0, MOST_FLAMES);

  // the pool.
  const cover = new BufferGeometry();
  cover.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const flat = new PerspectiveCamera();
  const pass = (fragmentShader: string, uniforms: ShaderMaterial["uniforms"]) => {
    const material = new ShaderMaterial({ vertexShader: COVER, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    const mesh = new Mesh(cover, material);
    mesh.frustumCulled = false;
    const own = new Scene();
    own.add(mesh);
    return { uniforms, run: (target: WebGLRenderTarget | null) => { renderer.setRenderTarget(target); renderer.render(own, flat); } };
  };
  const target = (width: number, height: number, options = {}) =>
    new WebGLRenderTarget(width, height, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, ...options });
  const cells: [WebGLRenderTarget, WebGLRenderTarget] = [target(...CELLS), target(...CELLS)];
  const start = pass("void main() { gl_FragColor = vec4(0.0, 0.0, 1.0, 0.0); }", {});
  for (const side of cells) start.run(side);
  const simulate = pass(SIMULATE, { uPool: { value: null }, uDrop: { value: new Vector4(0, 0, 1, 0) }, uSeed: { value: new Vector4(0, 0, 1, 0) } });
  const mips = { generateMipmaps: true, minFilter: LinearMipmapLinearFilter };
  const mirror = target(2, 2, { ...mips, depthBuffer: true });
  const picture = target(2, 2, { depthBuffer: true, samples: 4 });
  const glow = target(2, 2, mips);
  const copy = pass(COPY, { uScene: { value: picture.texture }, uSize: { value: new Vector2() } });
  const soft = target(2, 2);
  const soften = pass(SOFTEN, { uGlow: { value: glow.texture }, uSize: { value: new Vector2() } });
  const finish = pass(FINISH, { uScene: { value: picture.texture }, uGlow: { value: glow.texture }, uSoft: { value: soft.texture }, uSize: { value: new Vector2() }, uTime: shared.uTime, uCalm: shared.uCalm });
  const blood = new ShaderMaterial({
    uniforms: {
      ...shared,
      uPool: { value: cells[0].texture },
      uMirror: { value: mirror.texture },
      uGrain: { value: noise },
      uMirrored: { value: new Matrix4() },
      uFlames,
      uLight: { value: map },
      uCorner: { value: new Vector2(room.pool[0], room.pool[1]) },
      uAcross: { value: new Vector2(room.pool[2] - room.pool[0], room.pool[3] - room.pool[1]) },
      uAway: { value: new Vector2(room.pool[4] - room.pool[0], room.pool[5] - room.pool[1]) },
      uGround: { value: new Vector2(POOL.width, POOL.depth) },
    },
    vertexShader: BLOOD_VERTEX,
    fragmentShader: BLOOD_FRAGMENT,
  });
  const pool = new Mesh(poolShape(), blood);
  pool.position.set(0, 0, (POOL.near + WALL_Z) / 2);
  pool.frustumCulled = false;
  // it costs the most to shade, so anything in front of it goes first.
  pool.renderOrder = 1;
  scene.add(pool);
  // drops on their way down, and the splashes they leave.
  // round below, drawn out to a thin tail above.
  const outline = Array.from({ length: 19 }, (_, n) => {
    const t = n / 18;
    return new Vector2(Math.sin(Math.PI * t ** 0.62) * (1 - t) ** 0.55 * 1.12, t * 3.4 - 1);
  });
  const teardrop = new LatheGeometry(outline, 14);
  const wet = new ShaderMaterial({ uniforms: { uFlames }, vertexShader: WAX_VERTEX, fragmentShader: DROP });
  const MOST_DROPS = 160;
  const falling = new InstancedMesh(teardrop, wet, MOST_DROPS);
  falling.frustumCulled = false;
  scene.add(falling);
  const drops: Falling[] = [];
  const spray: { at: Vector3; speed: Vector3; size: number }[] = [];
  const splats: Splat[] = [];
  const seeds: Splat[] = [];

  const pointer = new Vector2();
  const drift = new Vector2();
  addEventListener("pointermove", (event) => pointer.set((event.clientX / innerWidth) * 2 - 1, (event.clientY / innerHeight) * 2 - 1));
  let before = 0;
  let time = 0;
  let owed = 0;
  let struggled = 0;

  const ray = new Raycaster();
  const ground = new Plane(new Vector3(0, 1, 0), 0);
  /** Somewhere on the blood for a drop to land, away from the words if there's room. */
  const openBlood = (): Vector3 | undefined => {
    const words = clear.getBoundingClientRect();
    const spot = new Vector3();
    for (let i = 0; i < 40; i++) {
      const left = innerWidth * (0.02 + 0.96 * Math.random());
      const top = innerHeight * (0.45 + 0.53 * Math.random());
      const free = left < words.left - MARGIN || left > words.right + MARGIN || top > words.bottom + 10;
      if (!free && i < 30) continue;
      ray.setFromCamera(new Vector2((left / innerWidth) * 2 - 1, 1 - (top / innerHeight) * 2), camera);
      if (ray.ray.intersectPlane(ground, spot) && Math.abs(spot.x) < 4.3 && spot.z > -7.5) return spot;
    }
    return undefined;
  };
  const cell = (x: number, z: number) => ({ x: (x / POOL.width + 0.5) * CELLS[0], y: ((POOL.near - z) / POOL.depth) * CELLS[1] });

  const between = ([low, high]: readonly [number, number]) => low + (high - low) * Math.random();
  const leaks: Leak[] = Array.from({ length: LEAKS }, () => ({ spot: undefined, wait: between([0, DRIP[1]]), every: between(DRIP), left: 0 }));
  const drip = (seconds: number) => {
    for (const leak of leaks) {
      leak.wait -= seconds;
      if (leak.wait > 0) continue;
      if (leak.left-- <= 0) {
        leak.spot = openBlood();
        leak.every = between(DRIP);
        leak.left = DRIPS;
      }
      leak.wait = leak.every * (0.9 + 0.2 * Math.random());
      if (leak.spot) drops.push({ x: leak.spot.x, z: leak.spot.z, age: still.matches ? 9 : 0 });
    }
  };

  const land = (drop: Falling) => {
    const { x, y } = cell(drop.x, drop.z);
    for (let i = 0; i < CLOTS; i++) {
      const far = 24 * Math.sqrt(Math.random());
      const way = Math.random() * Math.PI * 2;
      seeds.push({ x: x + far * Math.cos(way), y: y + far * Math.sin(way), size: 4 + 3 * Math.random(), strength: 0.7 });
    }
    if (still.matches) return;
    splats.push({ x, y, size: 4.5 + 3 * Math.random(), strength: 0.2 + 0.1 * Math.random() });
    for (let i = 0; i < 9; i++) {
      const way = Math.random() * Math.PI * 2;
      const out = 0.25 + 0.45 * Math.random();
      spray.push({ at: new Vector3(drop.x, 0.02, drop.z), speed: new Vector3(Math.cos(way) * out, 1.1 + 1.3 * Math.random(), Math.sin(way) * out), size: 0.005 + 0.008 * Math.random() });
    }
  };

  const pose = new Object3D();
  const fall = (seconds: number) => {
    let shown = 0;
    const place = (x: number, y: number, z: number, wide: number, tall: number) => {
      if (shown === MOST_DROPS) return;
      pose.position.set(x, y, z);
      pose.scale.set(wide, tall, wide);
      pose.updateMatrix();
      falling.setMatrixAt(shown++, pose.matrix);
    };
    for (let i = drops.length - 1; i >= 0; i--) {
      const drop = drops[i];
      if (!drop) continue;
      drop.age += seconds;
      const y = FALL - 0.5 * GRAVITY * drop.age ** 2;
      if (y <= 0) {
        land(drop);
        drops.splice(i, 1);
      } else place(drop.x, y, drop.z, 0.017, 0.018 + 0.026 * drop.age);
    }
    for (let i = spray.length - 1; i >= 0; i--) {
      const bead = spray[i];
      if (!bead) continue;
      bead.speed.y -= GRAVITY * 0.7 * seconds;
      bead.at.addScaledVector(bead.speed, seconds);
      if (bead.at.y < 0) spray.splice(i, 1);
      else place(bead.at.x, bead.at.y, bead.at.z, bead.size, bead.size * 0.7);
    }
    falling.count = shown;
    falling.instanceMatrix.needsUpdate = true;
  };

  const step = () => {
    const [from, to] = cells;
    const { uniforms } = simulate;
    const drop = splats.shift();
    const seed = seeds.shift();
    if (uniforms.uPool) uniforms.uPool.value = from.texture;
    uniforms.uDrop?.value.set(drop?.x ?? 0, drop?.y ?? 0, drop?.size ?? 1, drop?.strength ?? 0);
    uniforms.uSeed?.value.set(seed?.x ?? 0, seed?.y ?? 0, seed?.size ?? 1, seed?.strength ?? 0);
    simulate.run(to);
    cells.reverse();
  };

  const upsideDown = new PerspectiveCamera();
  const look = new Vector3();
  const horizon = new Vector3();
  const shine = blood.uniforms;
  const resize = () => {
    const scale = Math.min(devicePixelRatio, 1.5, Math.sqrt(MOST_PIXELS / Math.max(innerWidth * innerHeight, 1)));
    const width = Math.max(2, Math.round(innerWidth * scale));
    const height = Math.max(2, Math.round(innerHeight * scale));
    if (picture.width === width && picture.height === height) return;
    renderer.setSize(width, height, false);
    picture.setSize(width, height);
    mirror.setSize(width >> 1, height >> 1);
    glow.setSize(width >> 1, height >> 1);
    soft.setSize(Math.max(1, width >> 2), Math.max(1, height >> 2));
    soften.uniforms.uSize?.value.set(soft.width, soft.height);
    finish.uniforms.uSize?.value.set(width, height);
    copy.uniforms.uSize?.value.set(width >> 1, height >> 1);
    camera.aspect = width / height;
    camera.fov = camera.aspect < 1 ? 58 : 44;
    camera.updateProjectionMatrix();
  };

  const draw = (now: number) => {
    // a gap can also mean the tab was hidden, so no single one is enough to stop.
    const gap = before === 0 ? 0 : now - before;
    struggled = gap > STRUGGLING ? struggled + Math.min(gap, PATIENCE / 3) : struggled / 2;
    if (struggled >= PATIENCE) {
      renderer.setAnimationLoop(null);
      return;
    }
    const seconds = Math.min((now - before) / 1000, LONGEST_FRAME);
    before = now;
    time += seconds;
    resize();
    const calm = still.matches ? 1 : 0;
    shared.uTime.value = time;
    shared.uCalm.value = calm;

    drift.lerp(pointer, 1 - Math.exp(-seconds * 1.6));
    const sway = 1 - calm;
    camera.position.set((drift.x * 0.22 + Math.sin(time * 0.17) * 0.07) * sway, EYE.y + (Math.sin(time * 0.23) * 0.025 - drift.y * 0.08) * sway, EYE.z);
    look.set(drift.x * 0.1 * sway, 1.28, -4);
    camera.lookAt(look);
    camera.updateMatrixWorld();

    lit.forEach((flame, i) => {
      const flicker = 1 + (0.1 * Math.sin(time * 8.3 + flame.seed * 40) + 0.08 * Math.sin(time * 13.7 + flame.seed * 17) + 0.06 * Math.sin(time * 3.1 + flame.seed * 9)) * sway;
      uFlames.value[i]?.set(flame.place.x, flame.place.y, flame.place.z, flame.power * flicker * 1.3);
    });
    shared.uFlicker.value = 1 + (0.05 * Math.sin(time * 7.1) + 0.05 * Math.sin(time * 11.3 + 1) + 0.04 * Math.sin(time * 2.7)) * sway;
    for (const { group, seed, rest } of floats) {
      group.position.y = rest + Math.sin(time * 1.1 + seed * 20) * 0.006 * sway;
      group.rotation.set(Math.sin(time * 0.9 + seed * 12) * 0.035 * sway, 0, Math.cos(time * 0.8 + seed * 15) * 0.035 * sway);
    }

    drip(seconds);
    fall(seconds);
    for (owed += seconds * STEPS; owed >= 1; owed--) step();
    if (shine.uPool) shine.uPool.value = cells[0].texture;

    // the same view from below the surface, looking up.
    pool.visible = false;
    upsideDown.projectionMatrix.copy(camera.projectionMatrix);
    upsideDown.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    upsideDown.position.set(camera.position.x, -camera.position.y, camera.position.z);
    upsideDown.up.set(0, -1, 0);
    upsideDown.lookAt(look.x, -look.y, look.z);
    upsideDown.updateMatrixWorld();
    shine.uMirrored?.value.multiplyMatrices(upsideDown.projectionMatrix, upsideDown.matrixWorldInverse);
    horizon.set(upsideDown.position.x, upsideDown.position.y, -1e5).project(upsideDown);
    mirror.scissorTest = true;
    mirror.scissor.set(0, 0, mirror.width, Math.ceil(mirror.height * Math.min(1, horizon.y * 0.5 + 0.5 + SPARE)));
    renderer.setRenderTarget(mirror);
    renderer.render(scene, upsideDown);
    pool.visible = true;
    renderer.setRenderTarget(picture);
    renderer.render(scene, camera);
    copy.run(glow);
    soften.run(soft);
    finish.run(null);
    canvas.hidden = false;
  };

  canvas.addEventListener("webglcontextlost", () => {
    canvas.hidden = true;
  });
  canvas.addEventListener("webglcontextrestored", () => {
    for (const side of cells) start.run(side);
  });
  renderer.setAnimationLoop(draw);
}
