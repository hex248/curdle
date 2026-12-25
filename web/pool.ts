/**
 * A pool of blood that fills the page and moves with the voice.
 *
 * One texture holds the whole pool, seen from above: its height and speed in red and green, and in blue and alpha the
 * two chemicals of a Gray-Scott reaction, which grow into clots while someone speaks and dissolve once they stop.
 * A second shader looks across the pool from one side. All the light it shows is a wall of gothic windows and candles
 * behind the pool, which is only ever seen reflected.
 */

/** Cells across and along the pool, and the ground it covers. */
const CELLS = [768, 512] as const;
const GROUND = { left: -4.4, near: 0.55, width: 8.8, depth: 5.867 };

/** Steps of the simulation a second. */
const STEPS = 240;
/** Seconds of catching up allowed after a slow frame. */
const LONGEST_FRAME = 0.05;
const MOST_PIXELS = 2_600_000;
/** Seconds between falling drops, however fast someone talks. */
const DROP_GAP = 0.2;
/** Clots that start growing around each drop. */
const CLOTS = 3;
/** Pixels to leave between the words and where a drop falls. */
const MARGIN = 70;

/** How far down the camera looks, in radians, how much it zooms in, and its height above the pool. */
const TILT = 0.72;
const ZOOM = 2.65;
const EYE = 2.2;

const COVER = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const SIMULATE = `#version 300 es
precision highp float;
uniform sampler2D uPool;
uniform vec4 uDrop;     // cell x and y, radius, strength
uniform vec4 uSeed;     // cell x and y, radius, strength
uniform float uSpeaking;
out vec4 next;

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
  float speed = here.g + spread.r * 0.55;
  speed += spread.g * 0.12;
  speed *= 0.995 - 0.015 * clot;
  float height = (here.r + speed) * 0.9995;
  vec2 toDrop = (gl_FragCoord.xy - uDrop.xy) / uDrop.z;
  float r2 = dot(toDrop, toDrop);
  height -= uDrop.w * (1.0 - r2) * exp(-r2);

  // the reaction only feeds itself while there's a voice.
  float feed = 0.036;
  float kill = mix(0.0830, 0.0605, uSpeaking);
  float eaten = here.b * here.a * here.a;
  float a = here.b + 0.6 * spread.b - eaten + feed * (1.0 - here.b);
  float b = here.a + 0.3 * spread.a + eaten - (kill + feed) * here.a;
  vec2 toSeed = (gl_FragCoord.xy - uSeed.xy) / uSeed.z;
  b += uSeed.w * exp(-dot(toSeed, toSeed));

  next = vec4(clamp(height, -1.0, 1.0), clamp(speed, -1.0, 1.0), clamp(a, 0.0, 1.0), clamp(b, 0.0, 1.0));
}`;

const LOOK = `#version 300 es
precision highp float;
uniform sampler2D uPool;
uniform vec2 uSize;
uniform vec4 uGround;   // left, near, width, depth
uniform float uTime;
uniform float uCalm;    // 1 stops everything that moves by itself
uniform float uLoud;
out vec4 colour;

const float TILT = ${TILT.toFixed(3)};
const float ZOOM = ${ZOOM.toFixed(3)};
const vec3 EYE = vec3(0.0, ${EYE.toFixed(3)}, 0.0);
const float WALL = 9.5;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

/** Smooth between cells in both directions, so nothing shows the grid. */
vec4 pool(vec2 uv) {
  vec2 size = vec2(textureSize(uPool, 0));
  vec2 p = uv * size - 0.5, i = floor(p), f = p - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w3 = f * f * f / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (i - 0.5 + w1 / g0) / size, b = (i + 1.5 + w3 / g1) / size;
  return g0.y * (g0.x * texture(uPool, a) + g1.x * texture(uPool, vec2(b.x, a.y)))
       + g1.y * (g0.x * texture(uPool, vec2(a.x, b.y)) + g1.x * texture(uPool, b));
}

/** Below zero inside a pointed arch standing on y = 0. */
float arch(vec2 p, float wide, float tall) {
  p.x = abs(p.x);
  float side = p.x - wide;
  float curve = length(p - vec2(-wide, tall)) - 2.0 * wide;
  return p.y < tall ? max(side, -p.y) : curve;
}

/** A window of two lights with a round one above. */
float window(vec2 p, float wide, float tall, float soft) {
  float glass = smoothstep(soft, -soft, arch(p, wide, tall));
  float half_ = wide * 0.46;
  vec2 q = vec2(abs(p.x) - wide * 0.5, p.y - 0.12);
  float lights = smoothstep(soft, -soft, arch(q, half_, tall * 0.86));
  float rose = length(p - vec2(0.0, tall + wide * 0.86)) - wide * 0.36;
  lights = max(lights, smoothstep(soft, -soft, rose));
  // lead between the panes
  vec2 pane = abs(fract(vec2(p.x + p.y * 0.6, p.x - p.y * 0.6) * 1.6) - 0.5);
  float lead = smoothstep(0.0, 0.05 + soft, 0.5 - max(pane.x, pane.y));
  return glass * lights * mix(0.35, 1.0, lead);
}

float flicker(float seed) {
  float t = uTime * (1.0 - uCalm);
  return 0.86 + 0.22 * (noise(vec2(t * 3.1, seed)) - 0.5) + 0.16 * (noise(vec2(t * 9.0, seed + 7.0)) - 0.5);
}

vec3 candle(vec2 p, float seed, float soft) {
  p.x += 0.02 * sin(uTime * 2.3 + seed) * (1.0 - uCalm) * smoothstep(0.0, 0.3, p.y);
  float body = length(vec2(p.x * (2.3 + 1.6 * smoothstep(0.0, 0.3, p.y)), p.y - 0.1)) - 0.16;
  float flame = smoothstep(0.03 + soft, -0.03, body);
  float halo = exp(-dot(p, p) * 2.2) * 0.55 + exp(-dot(p, p) * 26.0) * 2.2;
  return (vec3(1.0, 0.62, 0.3) * flame * 30.0 + vec3(1.0, 0.2, 0.09) * halo) * flicker(seed);
}

/** What someone standing at the pool would see behind it. */
vec3 room(vec3 from, vec3 way, float blur) {
  vec3 light = vec3(0.022, 0.003, 0.006) * (0.4 + way.y);
  if (way.z < 0.02) return light;
  vec2 p = (from + way * ((WALL - from.z) / way.z)).xy;
  float soft = clamp(fwidth(p.x) + fwidth(p.y), 0.012, 0.5) * 0.6 + blur;
  float glass = window(p - vec2(0.0, 2.0), 1.35, 4.6, soft)
              + 0.6 * window(p - vec2(-4.5, 2.3), 0.95, 3.4, soft)
              + 0.6 * window(p - vec2(4.5, 2.3), 0.95, 3.4, soft);
  float dusk = 0.55 + 0.9 * noise(p * 0.7 + 3.0);
  light += vec3(1.0, 0.075, 0.06) * glass * dusk * (2.3 + 3.0 * uLoud);
  vec2 c = (from + way * ((WALL - 1.6 - from.z) / way.z)).xy;
  float s = soft * 0.5;
  light += candle(c - vec2(-2.75, 1.15), 1.0, s) + candle(c - vec2(-2.3, 1.55), 2.0, s) + candle(c - vec2(-1.92, 1.0), 3.0, s);
  light += candle(c - vec2(2.75, 1.4), 4.0, s) + candle(c - vec2(2.2, 1.05), 5.0, s);
  return light;
}

float surface(vec4 p) {
  float clot = smoothstep(0.08, 0.34, p.a);
  return p.r * 0.34 + clot * 0.017;
}

void main() {
  vec2 screen = (gl_FragCoord.xy * 2.0 - uSize) / uSize.y;
  vec3 look = normalize(vec3(screen.x, screen.y * cos(TILT) - ZOOM * sin(TILT), screen.y * sin(TILT) + ZOOM * cos(TILT)));
  vec3 at = EYE + look * (EYE.y / -look.y);
  vec2 uv = (at.xz - uGround.xy) / uGround.zw;

  vec2 cell = 1.9 / vec2(textureSize(uPool, 0));
  vec4 here = pool(uv);
  float dx = surface(pool(uv + vec2(cell.x, 0))) - surface(pool(uv - vec2(cell.x, 0)));
  float dz = surface(pool(uv + vec2(0, cell.y))) - surface(pool(uv - vec2(0, cell.y)));
  vec2 slope = vec2(dx, dz) / (2.0 * cell * uGround.zw);

  // a slow swell, so the pool is never quite still.
  float t = uTime * 0.35 * (1.0 - uCalm);
  slope += 0.012 * vec2(sin(at.x * 1.7 + at.z * 0.9 + t * 2.1) + sin(at.z * 2.3 - t * 1.7), sin(at.z * 1.9 - at.x * 0.7 + t * 1.6) + sin(at.x * 2.6 + t * 2.3));

  float clot = smoothstep(0.1, 0.32, here.a);
  float skin = clot * (0.5 + 0.5 * noise(at.xz * 60.0));
  slope += clot * 0.05 * (vec2(noise(at.xz * 34.0), noise(at.xz * 34.0 + 9.0)) - 0.5);
  vec3 up = normalize(vec3(-slope.x, 1.0, -slope.y));

  float facing = clamp(dot(up, -look), 0.0, 1.0);
  float shine = 0.035 + 0.965 * pow(1.0 - facing, 5.0);
  vec3 bounce = reflect(look, up);
  bounce.y = abs(bounce.y);

  // light gets through where the blood is thin or stands up in a ridge.
  float thin = clamp(slope.y * 1.7 + 0.035, 0.0, 1.0);
  float edge = smoothstep(0.04, 0.14, here.a) * (1.0 - smoothstep(0.14, 0.3, here.a));
  vec3 blood = mix(vec3(0.017, 0.0003, 0.0012), vec3(0.46, 0.006, 0.012), thin);
  blood += vec3(0.2, 0.002, 0.005) * edge;
  blood = mix(blood, vec3(0.075, 0.0022, 0.0040) * (0.55 + 0.9 * skin), clot * 0.8);
  float glow = exp(-dot(at.xz - vec2(0.0, 3.6), at.xz - vec2(0.0, 3.6)) * 0.12);
  blood *= 0.45 + 0.9 * glow + 0.5 * uLoud * glow;

  vec3 c = blood + room(at, bounce, clot * 0.4) * shine * mix(1.55, 0.6, clot);

  vec2 v = gl_FragCoord.xy / uSize - 0.5;
  c *= 1.0 - dot(v, v) * 1.15;
  // half the curve per channel and half on the brightest, so highlights stay red.
  float most = max(max(c.r, c.g), max(c.b, 1e-4));
  c = 0.5 * (1.0 - exp(-c * 1.5)) + 0.5 * c / most * (1.0 - exp(-most * 1.5));
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  c += (hash(gl_FragCoord.xy + fract(uTime) * 61.0 * (1.0 - uCalm)) - 0.5) * 0.014;
  colour = vec4(c, 1.0);
}`;

type Program = { use(): void; at(name: string): WebGLUniformLocation | null };
type Splat = { x: number; y: number; size: number; strength: number };

function compile(gl: WebGL2RenderingContext, fragment: string): Program {
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, COVER],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) throw new Error("The graphics card went away.");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getShaderInfoLog(shader) ?? "A shader didn't compile.");
    }
  }
  gl.linkProgram(program);
  const found = new Map<string, WebGLUniformLocation | null>();
  return {
    use: () => gl.useProgram(program),
    at(name) {
      if (!found.has(name)) found.set(name, gl.getUniformLocation(program, name));
      return found.get(name) ?? null;
    },
  };
}

function build(gl: WebGL2RenderingContext) {
  const simulate = compile(gl, SIMULATE);
  const look = compile(gl, LOOK);
  gl.bindVertexArray(gl.createVertexArray());
  const sides = [0, 1].map(() => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, CELLS[0], CELLS[1]);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.clearColor(0, 0, 1, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { texture, target };
  });
  return { simulate, look, sides: sides as [(typeof sides)[0], (typeof sides)[0]] };
}

/** The cell of the pool seen at a point on the page. */
function cellAt(left: number, top: number): { x: number; y: number } {
  const x = (left * 2 - innerWidth) / innerHeight;
  const y = 1 - (top * 2) / innerHeight;
  const far = EYE / (ZOOM * Math.sin(TILT) - y * Math.cos(TILT));
  return {
    x: ((x * far - GROUND.left) / GROUND.width) * CELLS[0],
    y: (((y * Math.sin(TILT) + ZOOM * Math.cos(TILT)) * far - GROUND.near) / GROUND.depth) * CELLS[1],
  };
}

/** Somewhere to let a drop fall, away from `words` if there's room. */
function openBlood(words: DOMRect): { x: number; y: number } {
  let left = 0;
  let top = 0;
  for (let i = 0; i < 12; i++) {
    left = innerWidth * (0.03 + 0.94 * Math.random());
    top = innerHeight * (0.06 + 0.9 * Math.random());
    if (left < words.left - MARGIN || left > words.right + MARGIN || top < words.top || top > words.bottom + MARGIN) break;
  }
  return cellAt(left, top);
}

/** Fills `canvas` with blood that listens to `voice` and keeps clots away from `clear`. Returns false if this browser can't draw it. */
export function fillPool(canvas: HTMLCanvasElement, clear: Element, voice: () => AnalyserNode | undefined): boolean {
  const gl = canvas.getContext("webgl2", { antialias: false, depth: false, powerPreference: "low-power" });
  if (!gl?.getExtension("EXT_color_buffer_float")) return false;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const heard = new Float32Array(1024);
  const drops: Splat[] = [];
  const seeds: Splat[] = [];
  let parts = build(gl);
  let before = 0;
  let time = 0;
  let owed = 0;
  let loud = 0;
  let floor = 0;
  let speaking = 0;
  let lastDrop = 0;

  const listen = (seconds: number) => {
    const analyser = voice();
    let level = 0;
    if (analyser) {
      analyser.getFloatTimeDomainData(heard);
      for (const x of heard) level += x * x;
      level = Math.min(Math.sqrt(level / heard.length) * 6, 1);
    }
    loud += (level - loud) * (1 - Math.exp(-seconds * (level > loud ? 40 : 9)));
    floor += (loud - floor) * (1 - Math.exp(-seconds * 5));
    speaking += ((level > 0.04 ? 1 : 0) - speaking) * (1 - Math.exp(-seconds * (level > 0.04 ? 6 : 0.7)));
    // each syllable lets a drop fall into the pool.
    if (loud > floor * 1.04 + 0.02 && time - lastDrop > DROP_GAP) {
      lastDrop = time;
      const { x, y } = openBlood(clear.getBoundingClientRect());
      if (!still.matches) drops.push({ x, y, size: 5 + 4 * Math.random(), strength: 0.1 + 0.2 * loud });
      for (let i = 0; i < CLOTS; i++) {
        const far = 34 * Math.sqrt(Math.random());
        const way = Math.random() * Math.PI * 2;
        seeds.push({ x: x + far * Math.cos(way), y: y + far * Math.sin(way), size: 4 + 4 * Math.random(), strength: 0.7 });
      }
    }
  };

  const step = () => {
    const { simulate, sides } = parts;
    const [from, to] = sides;
    simulate.use();
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.target);
    gl.bindTexture(gl.TEXTURE_2D, from.texture);
    const splat = (name: string, s: Splat | undefined) =>
      gl.uniform4f(simulate.at(name), s?.x ?? 0, s?.y ?? 0, s?.size ?? 1, s?.strength ?? 0);
    splat("uDrop", drops.shift());
    splat("uSeed", seeds.shift());
    gl.uniform1f(simulate.at("uSpeaking"), speaking);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    sides.reverse();
  };

  const draw = (now: number) => {
    requestAnimationFrame(draw);
    if (gl.isContextLost()) return;
    const seconds = Math.min((now - before) / 1000, LONGEST_FRAME);
    before = now;
    time += seconds;
    listen(seconds);
    gl.viewport(0, 0, CELLS[0], CELLS[1]);
    for (owed += seconds * STEPS; owed >= 1; owed--) step();

    const { innerWidth: across, innerHeight: down } = window;
    const full = across * down;
    const scale = Math.min(devicePixelRatio, 1.5, Math.sqrt(MOST_PIXELS / Math.max(full, 1)));
    const width = Math.max(1, Math.round(across * scale));
    const height = Math.max(1, Math.round(down * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const { look, sides } = parts;
    look.use();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.bindTexture(gl.TEXTURE_2D, sides[0].texture);
    gl.uniform2f(look.at("uSize"), width, height);
    gl.uniform4f(look.at("uGround"), GROUND.left, GROUND.near, GROUND.width, GROUND.depth);
    gl.uniform1f(look.at("uTime"), time);
    gl.uniform1f(look.at("uCalm"), still.matches ? 1 : 0);
    gl.uniform1f(look.at("uLoud"), still.matches ? 0 : floor);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.hidden = false;
  };

  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    canvas.hidden = true;
  });
  canvas.addEventListener("webglcontextrestored", () => {
    gl.getExtension("EXT_color_buffer_float");
    parts = build(gl);
  });
  requestAnimationFrame((now) => {
    before = now;
    draw(now);
  });
  return true;
}
