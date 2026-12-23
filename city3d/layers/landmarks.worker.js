/* Builds the landmarks of one cell into typed arrays. */
import { makeKit } from './landmarks.kit.js';
import * as fort from './landmarks.fort.js';
import * as more from './landmarks.more.js';

const MODELS = { ...fort, ...more };
let data = null;

export async function build(url, lod, items) {                               // items: [{id, x, y, z}] metres from the cell corner
  data ||= fetch(url).then((r) => r.json());
  const fp = await data, out = { pos: [], nor: [], col: [], h: [] };
  for (const it of items) {
    const model = MODELS[it.id]; if (!model) continue;
    const k = makeKit(lod);
    try { model(k, fp[it.id] || {}); } catch (err) { console.error(`landmark ${it.id}: ${err.stack || err}`); continue; }
    const n = k.P.length / 3, pos = new Float32Array(n * 3), h = new Float32Array(n);
    for (let i = 0; i < n; i++) { pos[i * 3] = k.P[i * 3] + it.x; pos[i * 3 + 1] = k.P[i * 3 + 1] + it.y; pos[i * 3 + 2] = k.P[i * 3 + 2] + it.z; h[i] = k.P[i * 3 + 1]; }
    out.pos.push(pos); out.h.push(h); out.nor.push(new Float32Array(k.N)); out.col.push(new Uint8Array(k.C));
  }
  const join = (list, T) => { const a = new T(list.reduce((s, x) => s + x.length, 0)); let o = 0; for (const x of list) { a.set(x, o); o += x.length; } return a; };
  const value = { pos: join(out.pos, Float32Array), nor: join(out.nor, Float32Array), col: join(out.col, Uint8Array), h: join(out.h, Float32Array) };
  return { value, transfer: Object.values(value).map((a) => a.buffer) };
}
