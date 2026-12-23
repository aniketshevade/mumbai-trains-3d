/* The buildings of the whole region from data/city. Near: walls with parapets, sunk roofs, and tanks, shades, balconies,
   awnings and sheds as instances; further: walls and roofs only; beyond that the taller ones as boxes (skyline.bin).
   buildings.worker.js builds the buffers, buildings.shaders.js paints them. Ground floors: shops and doors are painted
   as rooms by the wall shader; signs, steps, piers and clutter are two near-camera pools (buildings.street.js). */
import { MARGIN, SUB } from './buildings.worker.js';
import * as G from './buildings.shaders.js';
import { atlas, streetPool } from './buildings.street.js';

const WORKER = new URL('./buildings.worker.js', import.meta.url);
const SURFACES = 'painted_plaster_wall plastered_wall_04 worn_plaster_wall beige_wall_001 concrete_wall_008 red_brick_03 sandstone_blocks_05 corrugated_iron corrugated_iron_02 rusty_metal_02 clay_roof_tiles_02 roof_07 concrete_floor_worn_001'.split(' ');
const GRID = 15, GROUP = 4;

let frustum, view, T3, index, clear = [], mats, sky, cover, bases, pool;
const live = new Set();                                        // cells with close-up detail

/* the surfaces as two texture arrays, so one material can use all of them */
async function surfaces(ctx) {
  const S = 512, n = SURFACES.length, c = new Uint8Array(S * S * 4 * n), nm = new Uint8Array(S * S * 4 * n), mean = [];
  const canvas = new OffscreenCanvas(S, S), g = canvas.getContext('2d', { willReadFrequently: true });
  const read = async (path, out, i) => {
    const r = await fetch(ctx.asset(path)); if (!r.ok) throw new Error(`${path}: ${r.status}`);
    const bmp = await createImageBitmap(await r.blob(), { resizeWidth: S, resizeHeight: S, resizeQuality: 'high' });
    g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, S, S).data; out.set(d, i * S * S * 4); return d;
  };
  for (let i = 0; i < n; i++) {
    const d = await read(`data/3d/tex/${SURFACES[i]}_c.webp`, c, i);
    const m = [0, 0, 0]; for (let k = 0; k < d.length; k += 64) for (let j = 0; j < 3; j++) m[j] += (d[k + j] / 255) ** 2.2;
    mean.push(new T3.Vector3(...m.map((v) => v / (d.length / 64))));
    await read(`data/3d/tex/${SURFACES[i]}_n.webp`, nm, i);
  }
  const make = (data, srgb) => {
    const t = new T3.DataArrayTexture(data, S, S, n); t.wrapS = t.wrapT = T3.RepeatWrapping; t.magFilter = T3.LinearFilter; t.minFilter = T3.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 4; if (srgb) t.colorSpace = T3.SRGBColorSpace; t.needsUpdate = true; return t;
  };
  return { uArrC: { value: make(c, true) }, uArrN: { value: make(nm, false) }, uMean: { value: mean } };
}

/* one base shape per kind of instance; the small attributes are copied into each cell's geometry so disposing is safe */
function shapes() {
  const geo = (pos, idx, extra = {}) => ({ pos: new Float32Array(pos), idx: new Uint16Array(idx), extra });
  const wall = (parts) => {                                     // position: end, height level, inset
    const P = [], F = [], I = [];
    const quad = (v, f, order) => { const o = P.length / 3; v.forEach((q) => { P.push(...q); F.push(f); }); order.forEach((k) => I.push(o + k)); };
    quad([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], 0, [1, 0, 3, 1, 3, 2]);
    if (parts > 1) quad([[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]], 1, [0, 3, 2, 0, 2, 1]);
    if (parts > 2) quad([[0, 2, 1], [1, 2, 1], [1, 1, 1], [0, 1, 1]], 2, [0, 1, 2, 0, 2, 3]);
    return geo(P, I, { face: [new Float32Array(F), 1] });
  };
  const fromThree = (g) => { const i = g.index ? g.index.array : [...Array(g.attributes.position.count).keys()]; return geo(g.attributes.position.array, i, { normal: [new Float32Array(g.attributes.normal.array), 3] }); };
  const box = new T3.BoxGeometry(1, 1, 1); box.translate(0, .5, 0);
  const cyl = new T3.CylinderGeometry(.5, .5, .88, 8, 1, true); cyl.translate(0, .44, 0);
  const lid = new T3.ConeGeometry(.5, .12, 8, 1, true); lid.translate(0, .94, 0);
  const both = (a, b) => { const A = a.toNonIndexed(), B = b.toNonIndexed(), g = new T3.BufferGeometry(); for (const k of ['position', 'normal']) g.setAttribute(k, new T3.Float32BufferAttribute([...A.attributes[k].array, ...B.attributes[k].array], 3)); return g; };
  const flat = (tris) => { const g = new T3.BufferGeometry(); g.setAttribute('position', new T3.Float32BufferAttribute(tris.flat(2), 3)); g.computeVertexNormals(); return g; };
  const a = [-.5, 0, -.5], b = [.5, 0, -.5], c = [.5, 0, .5], d = [-.5, 0, .5], e = [-.5, 1, 0], f = [.5, 1, 0];
  const gable = flat([[a, e, f], [a, f, b], [d, c, f], [d, f, e], [a, d, e], [b, f, c]]);
  const panel = flat([[[-.5, 0, -.5], [.5, 1, .5], [.5, 0, -.5]], [[-.5, 0, -.5], [-.5, 1, .5], [.5, 1, .5]]]);
  return { wall: [wall(3), wall(2), wall(1)], box: fromThree(box), cyl: fromThree(both(cyl, lid)), gable: fromThree(gable), panel: fromThree(panel) };
}

function instanced(base, n, attrs, sphere) {
  const g = new T3.InstancedBufferGeometry();
  g.setAttribute('position', new T3.BufferAttribute(base.pos.slice(), 3));
  for (const [k, [a, size]] of Object.entries(base.extra)) g.setAttribute(k, new T3.BufferAttribute(a.slice(), size));
  g.setIndex(new T3.BufferAttribute(base.idx.slice(), 1));
  for (const [k, a, size, norm] of attrs) g.setAttribute(k, new T3.InstancedBufferAttribute(a, size, norm));
  g.instanceCount = n; g.boundingSphere = sphere; return g;
}
function mesh(g, m, cast = true) {
  const o = new T3.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; if (m.depth) o.customDepthMaterial = m.depth;
  o.matrixAutoUpdate = false; return o;
}
const prop = (kind, d, sphere, cast) => mesh(instanced(bases[kind], d.n, [['iP', d.p, 4], ['iD', d.d, 4], ['iC', d.c, 4, true]], sphere), mats[kind], cast);

/* walls and roofs of one packed shell */
function shell(s, parts, M, sphere, cast) {
  const w = s.walls, r = s.roof;
  const walls = mesh(instanced(bases.wall[parts], w.n, [['iA', w.a, 4], ['iY', w.y, 4], ['iM', w.m, 4, true], ['iC', w.c, 4, true], ['iS', w.s, 4]], sphere), M.wall, cast);
  const g = new T3.BufferGeometry(), nv = r.p.length / 4;
  const ib = new T3.InterleavedBuffer(r.p, 4);
  g.setAttribute('position', new T3.InterleavedBufferAttribute(ib, 3, 0));
  g.setAttribute('normal', new T3.InterleavedBufferAttribute(ib, 1, 3, true));   // its x: the building's direction
  g.setAttribute('iC', new T3.BufferAttribute(r.c, 4, true));
  g.setIndex(new T3.BufferAttribute(nv > 65535 ? r.idx : Uint16Array.from(r.idx), 1));
  g.boundingSphere = sphere;
  return [walls, mesh(g, M.roof, cast)];
}

function materials(ctx, tex) {
  const uUnit = { value: 1 }, uMargin = { value: MARGIN }, uLit = { value: new T3.Vector3() };
  const uShut = { value: .12 }, uAtlas = { value: atlas(T3, ctx) };
  const uniforms = { ...tex, uUnit, uMargin, uLit, uShut, uAtlas };
  const make = (part, extra = {}, params = {}, defines = '') => ctx.material({
    params, uniforms: { ...uniforms, ...extra }, vertexHead: defines + G[`${part}VertexHead`], vertex: G[`${part}Vertex`],
    fragmentHead: defines + G[`${part}FragmentHead`], color: G[`${part}Color`],
  });
  const near = { wall: make('wall'), roof: make('roof'), box: make('prop'), cyl: make('prop'), gable: make('prop', {}, { side: T3.DoubleSide }), panel: make('prop', {}, { side: T3.DoubleSide }, '#define PANEL\n') };
  return { ...near, uUnit, uLit, uShut, make };
}

function clearCircles(node, out) {                             // any `clear: [[lon, lat, r], …]` in the landmarks file
  if (!node || typeof node !== 'object') return out;
  for (const [k, v] of Object.entries(node)) {
    if (k === 'clear' && Array.isArray(v)) for (const c of (typeof v[0] === 'number' ? [v] : v)) out.push(c);
    else clearCircles(v, out);
  }
  return out;
}

/* copy the wanted stretches of a kind's buffer together: near blocks whole, then the big things of the others (these
   cast shadows), then the rest of those */
function refill(mesh, blocks) {
  const g = mesh.geometry, src = mesh.userData.src, to = ['iP', 'iD', 'iC'].map((k) => g.attributes[k]), from = [src.p, src.d, src.c];
  let n = 0;
  const copy = (a, b) => { if (b > a) { for (let k = 0; k < 3; k++) to[k].array.set(from[k].subarray(a * 4, b * 4), n * 4); n += b - a; } };
  blocks.forEach((b, i) => { if (b.seen && b.lvl === 3) copy(src.ends[i][0], src.ends[i][3]); });
  blocks.forEach((b, i) => { if (b.seen && b.lvl < 3) copy(src.ends[i][0], src.ends[i][1]); });
  mesh.userData.cast = n;
  blocks.forEach((b, i) => { if (b.seen && b.lvl === 2) copy(src.ends[i][1], src.ends[i][2]); });
  g.instanceCount = n; mesh.visible = n > 0;
  for (const a of to) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
}

/* which cells the streamed levels hold, so the skyline boxes step aside */
function setCover(cell, on) {
  const i = cell.x - cover.x0, j = cell.y - cover.y0;
  if (i < 0 || j < 0 || i >= cover.w || j >= cover.h) return;
  cover.data[j * cover.w + i] = on ? 255 : 0; cover.tex.needsUpdate = true;
}

async function buildSkyline(ctx) {
  const unit = (GROUP * ctx.geo.TILE + 2 * MARGIN) / 65535;
  const groups = await ctx.pool.run(WORKER, 'skyline', [{ url: new URL(ctx.asset('data/city/skyline.bin'), location.href).href, clear, group: GROUP, unit: 1 / unit }]);
  const own = { uUnit: { value: unit }, uCover: { value: cover.tex }, uCoverOff: { value: cover.off }, uCoverCell: { value: ctx.geo.cellSize(GRID) } };
  const M = { wall: mats.make('wall', own, {}, '#define SKY\n'), roof: mats.make('roof', own, {}, '#define SKY\n') };
  const size = GROUP * ctx.geo.TILE;
  for (const s of groups) {
    const sphere = new T3.Sphere(new T3.Vector3(size / 2, 200, size / 2), size * .75);
    for (const o of shell(s, 2, M, sphere, false)) { o.position.set(s.ox, 0, s.oz); o.updateMatrix(); sky.add(o); }
  }
  ctx.wake();
}

export default {
  id: 'buildings', grid: GRID,
  lods: [{ d: 720 }, { d: 2400 }, { d: 8500 }],

  async init(ctx) {
    T3 = ctx.THREE; frustum = new T3.Frustum(); view = new T3.Matrix4();
    const json = async (p) => { try { const r = await fetch(ctx.asset(p)); return r.ok ? await r.json() : null; } catch { return null; } };
    const [idx, lm, tex] = await Promise.all([json('data/city/index.json'), json('data/3d/landmarks.json'), surfaces(ctx)]);
    index = idx.tiles;
    clear = clearCircles(lm, []).map(([lon, lat, r]) => [...ctx.geo.toLocal(lon, lat), r]);
    bases = shapes(); mats = materials(ctx, tex); pool = streetPool(T3, ctx, mats.make);
    mats.uUnit.value = (ctx.geo.cellSize(GRID) + 2 * MARGIN) / 65535;

    const keys = Object.keys(index).map((k) => k.split('_').map(Number)), xs = keys.map((k) => k[0]), ys = keys.map((k) => k[1]);
    const x0 = Math.min(...xs) * 2, y0 = Math.min(...ys) * 2, w = (Math.max(...xs) + 1) * 2 - x0, h = (Math.max(...ys) + 1) * 2 - y0;
    const data = new Uint8Array(w * h), t = new T3.DataTexture(data, w, h, T3.RedFormat); t.unpackAlignment = 1; t.needsUpdate = true;
    const [cx, cz] = ctx.geo.cellOrigin(GRID, x0, y0);
    cover = { x0, y0, w, h, data, tex: t, off: new T3.Vector2(-cx, -cz) };
    sky = new T3.Group(); sky.name = 'skyline'; ctx.scene.add(sky);
    buildSkyline(ctx).catch((e) => console.error('city3d skyline:', e));
  },

  has(z, x, y) { return !!index[`${x >> 1}_${y >> 1}`]; },

  async build(cell, level, ctx) {
    const { geo } = ctx, [px, py] = cell.pz, key = `${px}_${py}`;
    // a building may sit in this cell while its tile's neighbours hold none of it: centroids decide, one tile is enough
    const urls = [{ url: new URL(ctx.asset(`data/city/${key}.bin`), location.href).href, x: px, y: py }];
    const N = 40, step = (cell.size + 2 * MARGIN) / N, grid = new Float32Array((N + 1) ** 2);
    for (let j = 0, k = 0; j <= N; j++) for (let i = 0; i <= N; i++, k++) grid[k] = geo.groundHeight(cell.ox - MARGIN + i * step, cell.oz - MARGIN + j * step);
    const d = await ctx.pool.run(WORKER, 'build', [{ urls, rail: ['data/rails.json', 'data/platforms.json'].map((p) => new URL(ctx.asset(p), location.href).href), level, ox: cell.ox, oz: cell.oz, size: cell.size, grid, clear, unit: 1 / mats.uUnit.value }]);
    const group = new T3.Group(), top = d.shell ? d.shell.top : 0; group.name = 'buildings';
    const sphere = new T3.Sphere(new T3.Vector3(cell.size / 2, top / 2, cell.size / 2), Math.hypot(cell.size * .75 + 100, top / 2 + 30));
    const cast = level < 2;
    if (d.shell) shell(d.shell, level, mats, sphere, cast).forEach((o, i) => group.add(Object.assign(o, { name: (i ? 'roof' : 'wall') + level })));
    for (const k of ['box', 'cyl', 'gable']) if (d[k]) group.add(Object.assign(prop(k, d[k], sphere, cast), { name: k + level }));
    if (d.detail) {                                              // balconies, tanks and the like: refilled with the blocks near enough to see
      const meshes = [];
      for (const k of ['box', 'cyl', 'panel']) {
        const q = d.detail[k]; if (!q) continue;
        const o = prop(k, { n: q.n, p: q.p.slice(), d: q.d.slice(), c: q.c.slice() }, sphere, true); o.name = 'd:' + k; o.visible = false;
        o.userData.src = q;
        // thin things far off cast no shadow anyone can see
        let all; o.onBeforeShadow = () => { all = o.geometry.instanceCount; o.geometry.instanceCount = o.userData.cast; };
        o.onAfterShadow = () => { o.geometry.instanceCount = all; };
        for (const a of ['iP', 'iD', 'iC']) o.geometry.attributes[a].setUsage(T3.DynamicDrawUsage);
        group.add(o); meshes.push(o);
      }
      const size = cell.size / SUB;
      group.userData.detail = { meshes, key: '', levels: '', blocks: d.detail.blocks.map((b) => ({ x: cell.ox + b.x, z: cell.oz + b.z, sphere: new T3.Sphere(new T3.Vector3(cell.ox + b.x, b.top / 2, cell.oz + b.z), Math.hypot(size * .75 + 30, b.top / 2)), half: size / 2, top: b.top, lvl: 0 })) };
    }
    if (d.street.length) group.userData.street = { ox: cell.ox, oz: cell.oz, blocks: d.street };
    group.userData.dispose = () => {
      setCover(cell, false); live.delete(group); pool.remove(group);
      group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    };
    group.children.forEach((o) => o.updateMatrix());
    return group;
  },

  placed(cell) {
    setCover(cell, true);
    if (cell.obj.userData.detail) live.add(cell.obj);
    pool.add(cell.obj);
  },

  update(ctx) {
    // who is up: homes, offices and shops by the hour
    const h = ctx.time.sec / 3600, at = (pts) => { let a = pts[pts.length - 1]; for (const b of [...pts, [pts[0][0] + 24, pts[0][1]]]) { if (h < b[0]) { const t0 = a[0] > h ? a[0] - 24 : a[0]; return a[1] + (b[1] - a[1]) * (h - t0) / (b[0] - t0); } a = b; } return a[1]; };
    mats.uLit.value.set(
      at([[1, .16], [3, .05], [5, .07], [6.5, .24], [9, .06], [17, .1], [19.5, .4], [22, .46], [23.5, .3]]),
      at([[1, .07], [6, .08], [9, .3], [17, .6], [19.5, .48], [22, .18]]),
      at([[1, .04], [8, .1], [11, .6], [17, .85], [21.5, .85], [23, .35]]));
    // how many shutters are down
    mats.uShut.value = at([[1, .93], [6, .9], [8.5, .5], [10.5, .1], [20.5, .14], [22, .45], [23, .72]]);
    pool.update(ctx);
    // close-up things by distance, block by block: everything, then the larger ones, then the largest
    const cam = ctx.camera.position, far = ctx.quality.far; let changed = false;
    frustum.setFromProjectionMatrix(view.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse));
    for (const g of live) {
      const D = g.userData.detail; let key = '', levels = '';
      for (const b of D.blocks) {
        const d = Math.hypot(Math.max(Math.abs(b.x - cam.x) - b.half, 0), Math.max(Math.abs(b.z - cam.z) - b.half, 0), Math.max(0, cam.y - b.top * .5 - 10));
        b.lvl = d < 270 * far ? 3 : d < 450 * far ? 2 : d < 700 * far ? 1 : 0;
        b.seen = b.lvl > 0 && frustum.intersectsSphere(b.sphere);
        levels += b.lvl; key += b.seen ? b.lvl : 0;
      }
      if (levels !== D.levels) { D.levels = levels; changed = true; }
      if (key !== D.key) { D.key = key; for (const m of D.meshes) refill(m, D.blocks); }
    }
    if (changed) ctx.shadowsChanged();
  },
};
