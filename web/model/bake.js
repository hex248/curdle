// lights the crypt and bakes it flat. run in baku from the folder crypt.js wrote to:
//   ba script bake.js --root <folder> --params '{"size":4096,"samples":512}'
// red is light from the windows, green is light from the candles, and blue is blood: half for red cloth, more for wet.
const { size = 1024, samples = 64, look = null } = params;
await ba.session.reset({ width: 1440, height: 900, fps: 24 });
const index = JSON.parse(fs.read("index.json"));
const view = (T, p) => { const b = fs.read_bytes(p); return new T(b.buffer, b.byteOffset, b.byteLength / 4); };
const S = C.scene;
S.render.engine = "CYCLES";
S.cycles.device = "GPU";
S.cycles.samples = samples;
S.cycles.max_bounces = 6;
S.cycles.sample_clamp_indirect = 4;
S.view_settings.view_transform = "Standard";

// a few words for wiring up shader nodes.
const material = (name, build) => {
  const m = D.materials.new(name);
  m.use_nodes = true;
  const t = m.node_tree;
  t.nodes.clear();
  const set = (socket, v) => { if (v && v.node_out) t.links.new(v.node_out, socket); else if (v !== undefined) socket.default_value = v; };
  const wrap = (o) => ({ node_out: o });
  const math = (operation, a, b, c) => { const n = t.nodes.new("ShaderNodeMath"); n.operation = operation; [a, b, c].forEach((v, i) => set(n.inputs[i], v)); return wrap(n.outputs[0]); };
  const g = {
    t, set, wrap,
    add: (a, b) => math("ADD", a, b), sub: (a, b) => math("SUBTRACT", a, b), mul: (a, b) => math("MULTIPLY", a, b),
    max: (a, b) => math("MAXIMUM", a, b), min: (a, b) => math("MINIMUM", a, b), abs: (a) => math("ABSOLUTE", a), fract: (a) => math("FRACT", a),
    smooth: (lo, hi, v) => { const n = t.nodes.new("ShaderNodeMapRange"); n.interpolation_type = "SMOOTHSTEP"; set(n.inputs.get("Value"), v); n.inputs.get("From Min").default_value = lo; n.inputs.get("From Max").default_value = hi; return wrap(n.outputs.get("Result")); },
    mix: (a, b, f) => g.add(g.mul(a, g.sub(1, f)), g.mul(b, f)),
    vector: (x, y, z) => { const n = t.nodes.new("ShaderNodeCombineXYZ"); [x, y, z].forEach((v, i) => set(n.inputs[i], v)); return wrap(n.outputs[0]); },
    noise: (at, scale, detail = 5, rough = 0.55) => { const n = t.nodes.new("ShaderNodeTexNoise"); set(n.inputs.get("Vector"), at); n.inputs.get("Scale").default_value = scale; n.inputs.get("Detail").default_value = detail; n.inputs.get("Roughness").default_value = rough; return wrap(n.outputs[0]); },
    cells: (at, scale) => { const n = t.nodes.new("ShaderNodeTexVoronoi"); n.feature = "DISTANCE_TO_EDGE"; set(n.inputs.get("Vector"), at); n.inputs.get("Scale").default_value = scale; return wrap(n.outputs.get("Distance")); },
  };
  const geo = t.nodes.new("ShaderNodeNewGeometry"), split = t.nodes.new("ShaderNodeSeparateXYZ");
  t.links.new(geo.outputs.get("Position"), split.inputs[0]);
  g.at = wrap(geo.outputs.get("Position"));
  [g.x, g.y, g.z] = [0, 1, 2].map((i) => wrap(split.outputs[i]));
  const { shade, height = 0, blood } = build(g);
  const lit = t.nodes.new("ShaderNodeBsdfDiffuse"), out = t.nodes.new("ShaderNodeOutputMaterial"), mask = t.nodes.new("ShaderNodeEmission"), bump = t.nodes.new("ShaderNodeBump");
  bump.inputs.get("Distance").default_value = 1;
  bump.inputs.get("Strength").default_value = 1;
  set(bump.inputs.get("Height"), height);
  t.links.new(bump.outputs[0], lit.inputs.get("Normal"));
  set(lit.inputs.get("Color"), g.vector(shade, shade, shade));
  set(mask.inputs.get("Color"), g.vector(blood, blood, blood));
  t.links.new(lit.outputs[0], out.inputs.get("Surface"));
  const image = t.nodes.new("ShaderNodeTexImage");
  t.nodes.active = image;
  return { m, image, use: (which) => { for (const l of Array.from(out.inputs.get("Surface").links)) t.links.remove(l); t.links.new((which === "mask" ? mask : lit).outputs[0], out.inputs.get("Surface")); } };
};

/** old limestone. `joints` is 1 in the middle of a stone and 0 in the mortar, and `tone` differs from stone to stone. */
const stone = (g, joints, tone) => {
  const broad = g.noise(g.at, 0.9, 6), fine = g.noise(g.at, 9, 8, 0.65), pits = g.smooth(0.62, 0.74, g.noise(g.at, 38, 3));
  const cracks = g.smooth(0.0, 0.01, g.add(g.cells(g.vector(g.add(g.x, g.mul(0.5, fine)), g.add(g.y, g.mul(0.5, broad)), g.add(g.z, g.mul(0.4, fine))), 0.9), g.smooth(0.4, 0.5, broad)));
  const along = g.add(g.x, g.mul(g.y, 1.0));
  // blood creeps up from the pool, and has run down in thin streaks.
  const streak = g.noise(g.vector(g.mul(along, 9), g.mul(g.z, 0.32), 0), 1, 3);
  const patch = g.noise(g.at, 0.55, 2);
  const runs = g.mul(g.smooth(0.6, 0.655, streak), g.smooth(0.5, 0.62, patch));
  const tide = g.smooth(0.05, -0.05, g.sub(g.z, g.add(0.1, g.mul(0.34, g.mul(g.noise(g.vector(g.mul(along, 3), 0, 0), 1, 4), g.noise(g.at, 6, 4))))));
  const damp = g.smooth(1.7, 0.1, g.add(g.z, g.mul(1.2, broad)));
  const blood = g.max(runs, tide);
  let shade = g.mul(0.62, g.mul(g.add(0.45, g.mul(1.0, broad)), g.add(0.5, fine)));
  shade = g.mul(g.mul(shade, tone), g.mul(g.mix(0.3, 1, joints), g.mix(0.45, 1, cracks)));
  shade = g.mul(shade, g.mul(g.sub(1, g.mul(0.35, pits)), g.sub(1, g.mul(0.5, damp))));
  const height = g.add(g.mul(0.012, joints), g.add(g.add(g.mul(0.03, broad), g.mul(0.014, fine)), g.add(g.mul(-0.003, pits), g.mul(0.006, cracks))));
  return { shade: g.mix(shade, 0.2, g.mul(blood, 0.9)), height, blood: g.mul(blood, g.mix(0.6, 1, fine)) };
};
const brick = (g, at, w, h) => {
  const n = g.t.nodes.new("ShaderNodeTexBrick");
  g.set(n.inputs.get("Vector"), at);
  n.inputs.get("Scale").default_value = 1;
  n.inputs.get("Brick Width").default_value = w;
  n.inputs.get("Row Height").default_value = h;
  n.inputs.get("Mortar Size").default_value = 0.009;
  n.inputs.get("Mortar Smooth").default_value = 0.6;
  n.inputs.get("Color1").default_value = [0.72, 0.72, 0.72, 1];
  n.inputs.get("Color2").default_value = [1.2, 1.2, 1.2, 1];
  n.inputs.get("Mortar").default_value = [0.9, 0.9, 0.9, 1];
  const grey = g.t.nodes.new("ShaderNodeRGBToBW");
  g.t.links.new(n.outputs.get("Color"), grey.inputs[0]);
  return [g.sub(1, g.wrap(n.outputs.get("Fac"))), g.wrap(grey.outputs[0])];
};
const wobble = (g) => g.mul(0.03, g.noise(g.at, 3, 3));
const drum = (g, tall) => g.smooth(0, 0.014, g.sub(g.mul(g.abs(g.sub(g.fract(g.mul(g.add(g.z, 0.13), 1 / tall)), 0.5)), tall), 0));
const materials = {
  stone: material("stone", (g) => stone(g, drum(g, 0.505), g.add(0.75, g.mul(0.5, g.noise(g.vector(g.mul(g.x, 0.3), g.mul(g.y, 0.3), g.z), 1.7, 0))))),
  wall: material("wall", (g) => stone(g, ...brick(g, g.vector(g.add(g.add(g.x, g.y), wobble(g)), g.add(g.z, wobble(g)), 0), 0.82, 0.37))),
  vault: material("vault", (g) => stone(g, ...brick(g, g.vector(g.add(g.sub(g.x, g.y), wobble(g)), g.add(g.mul(g.z, 1.3), wobble(g)), 0), 0.46, 0.17))),
  iron: material("iron", () => ({ shade: 0.045, blood: 0 })),
  cloth: material("cloth", (g) => ({ shade: g.mul(0.34, g.add(0.7, g.mul(0.5, g.noise(g.at, 60, 2)))), blood: 0.4 })),
  pool: material("pool", () => ({ shade: 0.14, blood: 1 })),
};

const upload = async (name, slot) => {
  const s = view(Float32Array, name + ".pos"), at = new Float32Array(s.length);
  for (let i = 0; i < s.length; i += 3) { at[i] = s[i]; at[i + 1] = -s[i + 2]; at[i + 2] = s[i + 1]; }
  const ob = D.objects.new(name, D.meshes.new(name));
  S.collection.objects.link(ob);
  await bulk.mesh_upload({ object: ob.name, positions: at, face_vertices: view(Int32Array, name + ".idx"), face_sizes: view(Int32Array, name + ".len"), uvs: fs.exists(name + ".uv") ? view(Float32Array, name + ".uv") : undefined });
  ob.data.materials.append(slot);
  ob.data.shade_smooth();
  return ob;
};
const seen = [];
for (const name of Object.keys(materials)) seen.push(await upload(name, materials[name].m));
await upload("all", materials.iron.m);

// everything outside is dark. light comes from the glass, the moon through it, and the candles.
S.world = D.worlds.new("night");
S.world.use_nodes = true;
for (const n of Array.from(S.world.node_tree.nodes)) if (n.type === "BACKGROUND") n.inputs.get("Strength").default_value = 0;
const windows = [], candles = [];
const lamp = (list, name, type, at, energy, more) => { const l = D.lights.new(name, type); l.energy = energy; const ob = D.objects.new(name, l); ob.location = at; S.collection.objects.link(ob); more?.(l, ob); list.push(ob); };
const pane = (x, y, z, w, h, turn, energy) => lamp(windows, "pane", "AREA", [x, -z, y], energy, (l, ob) => { l.shape = "RECTANGLE"; l.size = w; l.size_y = h; ob.rotation_euler = turn; });
pane(0, 3.9, -13.15, 3.0, 4.2, [-Math.PI / 2, 0, 0], 900);
for (const x of [-4.72, 4.72]) pane(x, 2.9, -13.0, 0.9, 2.0, [-Math.PI / 2, 0, 0], 60);
for (const z of [3.35, -0.15, -3.65, -7.15, -10.65]) for (const s of [-1, 1]) pane(s * 6.95, 2.7, z, 0.72, 1.6, [Math.PI / 2, 0, s * Math.PI / 2], 38);
lamp(windows, "moon", "SUN", [0, 0, 0], 16, (l, ob) => { l.angle = 0.02; const d = Vector([-0.2, -1, -0.42]); ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler(); });
for (const c of index.candles) lamp(candles, "flame", "POINT", [c.x, -c.z, c.y + c.height + 0.075], 15 * c.power, (l) => { l.shadow_soft_size = 0.03; });
const show = (list, on) => { for (const ob of list) ob.hide_render = !on; };

if (look) {
  const v = (label, loc, to, lens) => ({ label, location: [loc[0], -loc[2], loc[1]], target: [to[0], -to[2], to[1]], lens });
  return await ba.render.contact_sheet({ path: look, tile_width: 960, tile_height: 600, device: "GPU", views: [v("page", [0, 1.62, 5.3], [0, 1.28, -4], 31), v("pier", [-1.2, 1.9, 4.4], [-3.15, 1.6, 1.6], 32), v("east", [0, 2.2, -4], [0, 2.8, -12.4], 35), v("aisle", [1.5, 1.8, 1], [-6.3, 2.2, -3], 24)] });
}

S.render.bake.margin = Math.max(2, Math.round(size / 1400));
S.render.bake.use_clear = false;
S.render.bake.use_pass_direct = true;
S.render.bake.use_pass_indirect = true;
S.render.bake.use_pass_color = true;
const bake = (name, type, which, count) => {
  const im = D.images.new({ name, width: size, height: size, alpha: false, float_buffer: true });
  im.colorspace_settings.name = "Non-Color";
  for (const { image, use } of Object.values(materials)) { image.image = im; use(which); }
  S.cycles.samples = count;
  for (const ob of seen) {
    bpy.ops.object.select_all({ action: "DESELECT" });
    ob.select_set(true);
    C.view_layer.objects.active = ob;
    bpy.ops.object.bake({ type });
  }
  const px = new Float32Array(size * size * 4), out = new Float32Array(size * size);
  im.pixels.foreach_get(px);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4];
  D.images.remove(im);
  fs.write_bytes(name + ".f32", out);
  let top = 0, sum = 0;
  for (const x of out) { top = Math.max(top, x); sum += x; }
  return [name, top, sum / out.length];
};
show(candles, false);
const a = bake("window", "DIFFUSE", "lit", samples);
show(windows, false); show(candles, true);
const b = bake("candle", "DIFFUSE", "lit", samples);
return [a, b, bake("blood", "EMIT", "mask", 8)];
