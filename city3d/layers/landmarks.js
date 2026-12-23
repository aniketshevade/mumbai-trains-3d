/* Landmarks: hand-built models on their real footprints (data/3d/landmarks/, scripts/build_3d_landmarks.py), built in a
   worker, one mesh a cell. One material: colour and surface id per vertex, textures mapped in metres on the wall. */
const GRID = 15, NEAR = 2000, FAR = 15000;
let cells = null, material = null;

const FRAG = `
uniform sampler2D tAsh, tAshN, tRub, tRubN, tPla, tPlaN, tTile, tTileN, tMet, tMetN;
varying vec3 vTint; varying float vSurf, vH;
`;
// wall frame in metres: u along the wall, v up (or the ground plane for roofs)
const COLOR = `
  int s = int(vSurf + 0.5);
  vec3 gn = normalize(vWorldN) * (gl_FrontFacing ? 1.0 : -1.0);
  bool flat_ = abs(gn.y) > 0.75;
  vec3 T = flat_ ? vec3(1.0, 0.0, 0.0) : normalize(vec3(gn.z, 0.0, -gn.x));
  vec3 B = normalize(cross(gn, T));
  vec2 m = vec2(dot(vWorld, T), flat_ ? vWorld.z : dot(vWorld, B));
  vec2 dx = dFdx(m), dy = dFdy(m);
  float far_ = length(vWorld - cameraPosition), fw = max(length(dx), length(dy));
  vec3 tint = pow(vTint, vec3(2.2));
  vec3 base = tint; vec3 nm = vec3(0.5, 0.5, 0.85); float bump = 0.0, rough = 0.88, metal = 0.0;
  if (s == 0 || s == 1 || s == 2 || s == 3 || s == 4) {
    float sc = s == 0 ? 3.2 : s == 1 ? 3.0 : s == 2 ? 4.0 : s == 3 ? 2.6 : 2.4; vec2 uv = m / sc, gx = dx / sc, gy = dy / sc;
    vec3 t; float mean;
    if (s == 0) { t = textureGrad(tAsh, uv, gx, gy).rgb; nm = textureGrad(tAshN, uv, gx, gy).rgb; mean = 0.315; bump = 0.8; }
    else if (s == 1) { t = textureGrad(tRub, uv, gx, gy).rgb; nm = textureGrad(tRubN, uv, gx, gy).rgb; mean = 0.111; bump = 1.0; }
    else if (s == 2) { t = textureGrad(tPla, uv, gx, gy).rgb; nm = textureGrad(tPlaN, uv, gx, gy).rgb; mean = 0.258; bump = 0.5; }
    else if (s == 3) { t = textureGrad(tTile, uv, gx, gy).rgb; nm = textureGrad(tTileN, uv, gx, gy).rgb; mean = 0.105; bump = 1.0; }
    else { t = textureGrad(tMet, uv, gx, gy).rgb; nm = textureGrad(tMetN, uv, gx, gy).rgb; mean = 0.405; bump = 1.0; }
    float l = dot(t, vec3(0.2126, 0.7152, 0.0722)) / mean;
    base = tint * mix(1.0, clamp(l, 0.35, 1.9), s == 2 ? 0.55 : 0.75);
    rough = mix(0.75, 0.97, nm.b); if (s == 4) { rough = 0.55; metal = 0.25; }
  }
  // monsoon: dark runs below ledges, damp at the foot, patches that differ from block to block
  if (s <= 3 || s == 5 || s == 8) {
    float run = vnoise(vec2(m.x * 1.7, m.y * 0.09)) * vnoise(vec2(m.x * 0.23 + 9.0, m.y * 0.31));
    base *= (1.0 - 0.34 * smoothstep(0.22, 0.6, run) * float(!flat_)) * (0.86 + 0.28 * vnoise(m * 0.13)) * (0.8 + 0.2 * smoothstep(0.0, 4.0, vH));
  }
  if (s == 6) {                                            // window glass: mullions, sky in the panes, some lit at night
    vec2 g = abs(fract(m / vec2(0.62, 0.9)) - 0.5); float bar = (1.0 - smoothstep(0.035, 0.035 + fwidth(m.x) * 1.5, 0.5 - max(g.x, g.y * 0.8))) * clamp(1.0 - fw * 3.0, 0.0, 1.0);
    base = mix(tint * 0.55, vec3(0.32, 0.27, 0.2), bar); rough = mix(0.12, 0.7, bar); metal = 0.35 * (1.0 - bar);
    float lit = step(0.5, h21(floor(m / vec2(3.9, 4.4)) + 3.7));
    emis = uDark * lit * vec3(1.0, 0.66, 0.32) * (0.5 + 0.7 * h21(floor(m / vec2(1.3, 4.4)))) * (1.0 - bar * 0.8);
  } else if (s == 7) { base = tint; rough = 0.4; emis = uDark * tint * 1.6; }
  else if (s == 8) {                                       // a wall with windows painted on (far off, plain blocks)
    vec2 c = vec2(m.x / 3.2, vH / 3.6); vec2 g = abs(fract(c) - 0.5); vec2 w = fwidth(c);
    float pane = (1.0 - smoothstep(0.24 - w.x, 0.24 + w.x, g.x)) * (1.0 - smoothstep(0.28 - w.y, 0.28 + w.y, g.y)) * float(!flat_);
    pane = mix(pane, 0.26 * float(!flat_), clamp(max(w.x, w.y) * 2.0 - 0.5, 0.0, 1.0));
    base = mix(base, vec3(0.03, 0.045, 0.06), pane); rough = mix(0.9, 0.25, pane);
    emis = uDark * pane * step(0.6, h21(floor(c) + 11.0)) * vec3(1.0, 0.68, 0.36);
  } else if (s == 9) {                                     // curtain glass: floor lines and mullions
    vec2 c = vec2(m.x / 1.5, vH / 3.4); vec2 w = fwidth(c);
    float line = max(1.0 - smoothstep(0.04, 0.04 + w.x, abs(fract(c.x) - 0.5) * -1.0 + 0.5), 1.0 - smoothstep(0.11, 0.11 + w.y, 0.5 - abs(fract(c.y) - 0.5)));
    line = mix(line, 0.25, clamp(max(w.x, w.y) * 2.0 - 0.4, 0.0, 1.0)) * float(!flat_);
    base = mix(tint * (0.75 + 0.4 * h21(floor(c))), tint * 2.2 + 0.08, line); rough = mix(0.1, 0.6, line); metal = mix(0.65, 0.1, line);
    emis = uDark * (1.0 - line) * step(0.68, h21(floor(c * vec2(0.5, 1.0)) + 5.0)) * vec3(1.0, 0.78, 0.52) * 0.8;
  } else if (s == 10) { base = tint; rough = 0.3; metal = 0.85; }
  else if (s == 11) { base = tint * (0.6 + 0.8 * vnoise(m * 2.3)); rough = 0.95; }
  else if (s == 12) { base = tint * (0.85 + 0.15 * step(0.5, fract(vWorld.x * 0.11))) * (0.9 + 0.2 * vnoise(vWorld.xz * 0.6)); rough = 0.97; }
  else if (s == 13) {                                      // pierced stone screens
    vec2 c = m / 0.42; vec2 a = abs(fract(c) - 0.5), b = abs(fract(c + 0.5) - 0.5);
    float hole = max(step(a.x + a.y, 0.36), step(b.x + b.y, 0.22)) * clamp(1.6 - fwidth(c.x) * 3.0, 0.0, 1.0);
    base = tint * mix(1.0, 0.16, hole) * (1.0 - 0.3 * clamp(fwidth(c.x) * 3.0 - 0.6, 0.0, 1.0));
  }
  diffuseColor.rgb = base; roughnessFactor = rough; metalnessFactor = metal;
  ao = mix(0.55, 1.0, smoothstep(-0.5, 3.5, vH)); if (gn.y < -0.5) ao *= 0.55;
  // warm floodlights on the stone after dark: brightest at the foot, scalloped bay by bay
  if (uDark > 0.001 && (s <= 3 || s == 5 || s == 10 || s == 13)) {
    float up = 1.0 - max(gn.y, 0.0) * 0.85;
    float lamp = 0.14 + 0.9 * exp(-max(vH, 0.0) / 15.0) * (0.62 + 0.38 * cos(m.x * 1.05)) + 0.22 * smoothstep(18.0, 34.0, vH);
    if (s == 2 || s == 5) lamp *= 0.7 - 0.62 * smoothstep(8.0, 26.0, vH);       // painted towers: lit at the foot only
    emis += uDark * base * vec3(1.0, 0.6, 0.27) * lamp * up * (s == 3 ? 0.35 : 1.0) * 1.15;
  }

  if (bump > 0.0) {
    vec2 xy = (nm.rg * 2.0 - 1.0) * bump * clamp(1.4 - fw * 6.0, 0.0, 1.0);
    vec3 wn = normalize(gn + T * xy.x + B * xy.y);
    normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
  }
`;
export default {
  id: 'landmarks', grid: GRID, lods: [{ d: NEAR }, { d: FAR }], shadow: true,
  async init(ctx) {
    const list = await (await fetch(ctx.asset('data/3d/landmarks.json'))).json();
    this.url = new URL(ctx.asset('data/3d/landmarks/fp.json'), location.href).href;
    cells = new Map(); const n = 2 ** GRID;
    for (const p of list) {
      const [x, z] = ctx.geo.toLocal(p.lon, p.lat), key = `${Math.floor((x / ctx.geo.WORLD + ctx.geo.MX0) * n)}_${Math.floor((z / ctx.geo.WORLD + ctx.geo.MY0) * n)}`;
      (cells.get(key) || cells.set(key, []).get(key)).push({ ...p, lx: x, lz: z });
    }
    const T = ctx.THREE, uniforms = {};
    for (const [u, name] of [['Ash', 'sandstone_blocks_05'], ['Rub', 'castle_wall_slates'], ['Pla', 'plastered_wall_04'], ['Tile', 'clay_roof_tiles_02'], ['Met', 'corrugated_iron']]) {
      const t = ctx.tex(name); uniforms[`t${u}`] = { value: t.c }; uniforms[`t${u}N`] = { value: t.n };
    }
    material = ctx.material({ params: { side: T.DoubleSide, shadowSide: T.BackSide }, uniforms,
      vertexHead: 'attribute vec4 tint; attribute float above; varying vec3 vTint; varying float vSurf, vH;',
      vertex: 'vTint = tint.rgb; vSurf = tint.a * 255.0; vH = above;',
      depthVertex: '', fragmentHead: FRAG, color: COLOR });
  },
  has(z, x, y) { return cells.has(`${x}_${y}`); },
  async build(cell, lod, ctx) {
    const list = (cells.get(cell.key) || []).filter((p) => !lod || p.far);
    if (!list.length) return null;
    const items = list.map((p) => ({ id: p.id, x: p.lx - cell.ox, y: ctx.groundHeight(p.lx, p.lz), z: p.lz - cell.oz }));
    const a = await ctx.pool.run(new URL('./landmarks.worker.js', import.meta.url), 'build', [this.url, lod, items]);
    if (!a.pos.length) return null;
    const T = ctx.THREE, g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(a.pos, 3)); g.setAttribute('normal', new T.BufferAttribute(a.nor, 3));
    g.setAttribute('tint', new T.BufferAttribute(a.col, 4, true)); g.setAttribute('above', new T.BufferAttribute(a.h, 1));
    g.computeBoundingSphere();
    const mesh = new T.Mesh(g, material); mesh.castShadow = true; mesh.receiveShadow = true;
    return mesh;
  },
};
