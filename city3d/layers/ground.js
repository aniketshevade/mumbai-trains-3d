/* The ground: land, coast and water of the whole region.
   Near the camera a mesh per zoom 14 tile on the height lattice, textured from data/3d/ground (scripts/build_3d_ground.py);
   beyond, one light mesh of the region under an overview picture, carried on as far as the eye reaches. The overview is
   always there, and a mask cuts it out where a detailed tile stands. Shader: ground.glsl.js. */
const V = new URL(import.meta.url).search;
const { HEAD, COLOR, NORMAL } = await import(`./ground.glsl.js${V}`);

const BASE = 'data/3d/ground', Z = 14, FAR = 150000;
// per class (the bake's order): colour up close (sRGB), how far it replaces the satellite's; material layer, its metres, pattern, relief
const CLASSES = [
  [[128, 114, 78], .35, 1, 14, .75, .7],   // 0 natural: dry grass, earth, stones
  [[146, 132, 100], .55, 2, 3.4, .6, .8],  // 1 city (patched in the shader)
  [[92, 112, 50], .6, 0, 3.2, .8, .8],     // 2 park
  [[76, 84, 46], .4, 3, 6, .85, 1],        // 3 forest floor
  [[150, 122, 82], .55, 2, 4.5, .7, .9],   // 4 bare soil
  [[198, 170, 126], .85, 4, 4, .7, .8],    // 5 sand
  [[104, 88, 66], .65, 3, 5, .6, .5],      // 6 mud
  [[138, 122, 104], .5, 5, 16, .9, 1.3],   // 7 rock, quarry
  [[114, 112, 96], .8, 7, 2.4, .7, .7],    // 8 paved
  [[92, 122, 50], .9, 0, 2.2, .55, .5],    // 9 green pitch
  [[162, 130, 86], .9, 2, 3, .45, .5],     // 10 red earth maidan
  [[184, 176, 158], .7, 4, 6, .4, .3],     // 11 salt pan
  [[118, 100, 84], .7, 9, 3, .9, 1.2],     // 12 railway land
  [[92, 90, 88], .85, 8, 7, .7, .5],       // 13 asphalt
  [[140, 118, 80], .35, 3, 7, .6, .7],     // 14 farmland
  [[50, 68, 40], .55, 3, 5, .5, .6],       // 15 mangrove
];
const LAYERS = ['leafy_grass', 'aerial_grass_rock', 'red_laterite_soil_stones', 'brown_mud_leaves_01', 'coast_sand_01', 'aerial_rocks_02',
  'concrete_pavement', 'pavement_02', 'aerial_asphalt_01', 'gravel_floor', 'concrete_floor_worn_001'];
const srgb = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };

export default {
  id: 'ground', grid: Z, lods: [{ d: 7500 }], shadow: false, priority: -600,

  async init(ctx) {
    const { THREE, geo } = ctx;
    ctx.pending++;
    try {
      const index = await (await fetch(ctx.asset(`${BASE}/index.json`))).json();
      this.index = index; this.tiles = new Set(index.tiles); this.cpu = new Map();
      this.ctx = ctx;
      const [ox, oz] = geo.cellOrigin(Z, index.x0, index.y0), w = index.nx * geo.TILE, d = index.ny * geo.TILE;
      const [overC, overS, arrays] = await Promise.all([
        this.picture(ctx, `${BASE}/over_c.webp`, true), this.picture(ctx, `${BASE}/over_s.webp`, false), this.materials(ctx),
      ]);
      this.over = { ox, oz, w, d, data: new Uint8Array(index.nx * index.ny) };
      const mask = new THREE.DataTexture(this.over.data, index.nx, index.ny, THREE.RedFormat); mask.unpackAlignment = 1; mask.needsUpdate = true;
      this.mask = mask;
      this.shared = {
        uOverC: { value: overC.tex }, uOverS: { value: overS.tex }, uMask: { value: mask }, uMatC: { value: arrays.c }, uMatN: { value: arrays.n },
        uOverRect: { value: new THREE.Vector4(ox, oz, w, d) }, uHasEnv: { value: 0 },
        uTint: { value: CLASSES.map(([c, a]) => new THREE.Vector4(srgb(c[0]), srgb(c[1]), srgb(c[2]), a)) },
        uKindOf: { value: CLASSES.map((c) => new THREE.Vector4(c[2], c[3], c[4], c[5])) },
        uMean: { value: arrays.mean },
      };
      this.spec = { key: 'city3d-ground', params: { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }, fragmentHead: HEAD, color: COLOR, normal: NORMAL };
      this.region(ctx, overC.tex, overS.tex);
    } finally { ctx.pending--; }
  },

  material(ctx, col, surf, rect, region, size) {
    const { THREE } = ctx;
    // a tile's picture has a pixel of its neighbours round it, so filtering meets across the seam
    const uv = region ? new THREE.Vector4(1, 0, 0, 0) : new THREE.Vector4(size / (size + 2), 1 / (size + 2), 0, 0);
    const m = ctx.material({ ...this.spec, uniforms: { ...this.shared, uCol: { value: col }, uSurf: { value: surf }, uRect: { value: rect }, uUv: { value: uv }, uRegion: { value: region ? 1 : 0 } } });
    m.envMapIntensity = 1;
    // from very high up the ground reaches the camera's far plane: let it end in the sky's own horizon haze, not on a line
    const compile = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      compile.call(m, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, c3dHaze(normalize(vWorld - cameraPosition)),
        smoothstep(62000.0, 88000.0, -(viewMatrix * vec4(vWorld, 1.0)).z));\n#include <opaque_fragment>`);
    };
    return m;
  },

  async picture(ctx, path, colour) {
    const { THREE } = ctx, r = await fetch(ctx.asset(path)); if (!r.ok) throw new Error(`${path}: ${r.status}`);
    const bmp = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const tex = new THREE.Texture(bmp); tex.flipY = false; tex.premultiplyAlpha = false;
    if (colour) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = colour ? 8 : 2; tex.needsUpdate = true;
    return { tex, bmp };
  },

  // the tiling surfaces as two texture arrays (two samplers instead of twenty-two), and each one's mean colour
  async materials(ctx) {
    const { THREE } = ctx, S = 512, n = LAYERS.length, c = new Uint8Array(S * S * 4 * n), nr = new Uint8Array(S * S * 4 * n), mean = [];
    const cv = new OffscreenCanvas(S, S), g = cv.getContext('2d', { willReadFrequently: true });
    await Promise.all(LAYERS.map(async (name, i) => {
      const imgs = await Promise.all(['c', 'n'].map(async (k) => createImageBitmap(await (await fetch(ctx.asset(`data/3d/tex/${name}_${k}.webp`))).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })));
      [c, nr].forEach((out, k) => { g.drawImage(imgs[k], 0, 0, S, S); out.set(g.getImageData(0, 0, S, S).data, S * S * 4 * i); imgs[k].close(); });
      const sum = [0, 0, 0]; let count = 0;
      for (let p = S * S * 4 * i; p < S * S * 4 * (i + 1); p += 4 * 97) { for (let k = 0; k < 3; k++) sum[k] += srgb(c[p + k]); count++; }
      mean[i] = new THREE.Vector3(...sum.map((s) => Math.max(0.01, s / count)));
    }));
    const make = (data, colour) => {
      const t = new THREE.DataArrayTexture(data, S, S, n);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
      t.anisotropy = 8; if (colour) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
    };
    return { c: make(c, true), n: make(nr, false), mean };
  },

  // the whole region in a few meshes, and on to the horizon
  region(ctx, col, surf) {
    const { THREE, geo } = ctx, { ox, oz, w, d } = this.over, { nx, ny } = this.index, S = 8, step = geo.TILE / S;
    const heightAt = (i, j) => {
      const x = ox + i * step, z = oz + j * step;
      if (i % S && j % S) return ctx.groundHeight(x, z);
      let low = 1e9;                         // on a tile's edge: never above the detailed ground that may stand beside it
      for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) low = Math.min(low, ctx.groundHeight(x + a * step / 4, z + b * step / 4));
      return low;
    };
    const H = new Float32Array((nx * S + 1) * (ny * S + 1));
    for (let j = 0, k = 0; j <= ny * S; j++) for (let i = 0; i <= nx * S; i++, k++) H[k] = heightAt(i, j);
    const h = (i, j) => H[Math.max(0, Math.min(ny * S, j)) * (nx * S + 1) + Math.max(0, Math.min(nx * S, i))];
    const mat = this.material(ctx, col, surf, new THREE.Vector4(ox, oz, w, d), true, 0);
    const CX = 5, CY = 6, group = new THREE.Group();
    for (let cj = 0; cj < CY; cj++) for (let ci = 0; ci < CX; ci++) {
      const i0 = Math.round(ci * nx * S / CX), i1 = Math.round((ci + 1) * nx * S / CX), j0 = Math.round(cj * ny * S / CY), j1 = Math.round((cj + 1) * ny * S / CY);
      const I = [], J = [];
      for (let i = i0; i <= i1; i++) I.push(i); for (let j = j0; j <= j1; j++) J.push(j);
      if (ci === 0) I.unshift(-1); if (ci === CX - 1) I.push(Infinity); if (cj === 0) J.unshift(-1); if (cj === CY - 1) J.push(Infinity);
      const px = (i) => (i === -1 ? -FAR : i === Infinity ? w + FAR : i * step), pz = (j) => (j === -1 ? -FAR : j === Infinity ? d + FAR : j * step);
      const pos = new Float32Array(I.length * J.length * 3), nor = new Float32Array(pos.length), index = [];
      let k = 0;
      for (const j of J) for (const i of I) {
        const out = i === -1 || i === Infinity || j === -1 || j === Infinity;
        pos[k] = px(i); pos[k + 1] = out ? 0 : h(i, j); pos[k + 2] = pz(j);
        const gx = out ? 0 : (h(i + 1, j) - h(i - 1, j)) / (2 * step), gz = out ? 0 : (h(i, j + 1) - h(i, j - 1)) / (2 * step), len = Math.hypot(gx, 1, gz);
        nor[k] = -gx / len; nor[k + 1] = 1 / len; nor[k + 2] = -gz / len; k += 3;
      }
      for (let j = 0; j < J.length - 1; j++) for (let i = 0; i < I.length - 1; i++) {
        const a = j * I.length + i, b = a + 1, c = a + I.length, e = c + 1;
        index.push(a, e, b, a, c, e);
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geom.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geom.setIndex(index); geom.computeBoundingSphere();
      const mesh = new THREE.Mesh(geom, mat); mesh.position.set(ox, 0, oz); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      mesh.renderOrder = 12;                 // behind the detail, so most of its pixels are never shaded
      group.add(mesh);
    }
    ctx.scene.add(group); this.group = group;
  },

  has(z, x, y) { return this.tiles.has(`${x}_${y}`); },

  async build(cell, lod, ctx) {
    const { THREE } = ctx, key = `${cell.x}_${cell.y}`;
    const [col, surf] = await Promise.all([this.picture(ctx, `${BASE}/c/${key}.webp`, true), this.picture(ctx, `${BASE}/s/${key}.webp`, false)]);
    const geom = this.tileGeometry(ctx, cell);
    const mat = this.material(ctx, col.tex, surf.tex, new THREE.Vector4(cell.ox, cell.oz, cell.size, cell.size), false, surf.bmp.width - 2);
    const mesh = new THREE.Mesh(geom, mat); mesh.receiveShadow = true; mesh.renderOrder = 11;   // after the buildings: what they hide is not shaded
    const o = new THREE.Group(); o.add(mesh);
    const info = { bmp: surf.bmp, data: null, on: false }, slot = (cell.y - this.index.y0) * this.index.nx + cell.x - this.index.x0;
    o.userData.info = info;
    o.userData.dispose = () => {
      geom.dispose(); mat.dispose(); col.tex.dispose(); surf.tex.dispose(); col.bmp.close(); surf.bmp.close();
      if (this.cpu.get(key) === info) { this.cpu.delete(key); this.over.data[slot] = 0; this.mask.needsUpdate = true; }
    };
    return o;
  },

  placed(cell) {
    const key = `${cell.x}_${cell.y}`, info = cell.obj.userData.info; if (!info) return;
    this.cpu.set(key, info);
    this.over.data[(cell.y - this.index.y0) * this.index.nx + cell.x - this.index.x0] = 255; this.mask.needsUpdate = true;
  },

  // 32 steps a side on the height lattice (flat tiles: one), with a skirt so no crack shows against the coarse mesh
  tileGeometry(ctx, cell) {
    const { THREE } = ctx, s = cell.size, h = (i, j, n) => ctx.groundHeight(cell.ox + s * i / n, cell.oz + s * j / n);
    let n = 32, flat = true;
    for (let j = 0; j <= n && flat; j++) for (let i = 0; i <= n; i++) if (h(i, j, n) > 0.01) { flat = false; break; }
    if (flat) n = 1;
    const edge = [];
    for (let i = 0; i < n; i++) edge.push([i, 0]); for (let j = 0; j < n; j++) edge.push([n, j]);
    for (let i = n; i > 0; i--) edge.push([i, n]); for (let j = n; j > 0; j--) edge.push([0, j]);
    const count = (n + 1) ** 2 + edge.length, pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), index = [];
    const put = (k, i, j, drop) => {
      const step = s / n, x = i * step, z = j * step;
      const gx = flat ? 0 : (h(i + 1, j, n) - h(i - 1, j, n)) / (2 * step), gz = flat ? 0 : (h(i, j + 1, n) - h(i, j - 1, n)) / (2 * step), len = Math.hypot(gx, 1, gz);
      pos.set([x, h(i, j, n) - drop, z], k * 3); nor.set([-gx / len, 1 / len, -gz / len], k * 3);
    };
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) put(j * (n + 1) + i, i, j, 0);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      index.push(a, d, b, a, c, d);          // the diagonal groundHeight uses
    }
    const first = (n + 1) ** 2;
    edge.forEach(([i, j], k) => put(first + k, i, j, 60));
    edge.forEach(([i, j], k) => {
      const m = (k + 1) % edge.length, a = j * (n + 1) + i, b = edge[m][1] * (n + 1) + edge[m][0];
      index.push(a, b, first + m, a, first + m, first + k);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(index); g.computeBoundingSphere();
    return g;
  },

  update(ctx) { this.shared.uHasEnv.value = ctx.scene.environment ? 1 : 0; },

  /* signed metres to water at a local point (negative: in water), from the loaded tiles; null if that tile is not loaded */
  water(x, z) {
    const { geo } = this.ctx, fx = (x / geo.WORLD + geo.MX0) * 2 ** Z, fy = (z / geo.WORLD + geo.MY0) * 2 ** Z, tx = Math.floor(fx), ty = Math.floor(fy);
    const key = `${tx}_${ty}`, info = this.cpu.get(key);
    if (!info) {                             // a tile with no file, inside the region, is open sea
      const i = tx - this.index.x0, j = ty - this.index.y0;
      return i >= 0 && j >= 0 && i < this.index.nx && j < this.index.ny && !this.tiles.has(key) ? -600 : null;
    }
    const w = info.bmp.width, n = w - 2;
    if (!info.data) {
      const g = new OffscreenCanvas(w, w).getContext('2d', { willReadFrequently: true }); g.drawImage(info.bmp, 0, 0);
      const px = g.getImageData(0, 0, w, w).data; info.data = new Uint8Array(w * w); for (let i = 0; i < w * w; i++) info.data[i] = px[i * 4];
    }
    const u = Math.max(0, Math.min(w - 1.001, (fx - tx) * n + 0.5)), v = Math.max(0, Math.min(w - 1.001, (fy - ty) * n + 0.5)), i = u | 0, j = v | 0, a = u - i, b = v - j;
    const m = (p, q) => { const e = (info.data[q * w + p] - 128) / 127; return e * Math.abs(e) * 600; };
    return (m(i, j) * (1 - a) + m(i + 1, j) * a) * (1 - b) + (m(i, j + 1) * (1 - a) + m(i + 1, j + 1) * a) * b;
  },
};
