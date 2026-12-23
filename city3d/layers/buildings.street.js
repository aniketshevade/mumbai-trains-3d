/* The near street: the signboard atlas, lettered at run time with trade words in system fonts, and two instance pools
   (boxes and signs) refilled with the blocks the worker made within about 110 m of the camera. */
import * as G from './buildings.shaders.js';

const FONT = "'Kohinoor Devanagari', 'Devanagari Sangam MN', 'Noto Sans Devanagari', 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif";
// four boards a trade, in the shader's order: general, medical, cloth, hardware, food, service. [big, small, paper, ink, trim]
const BOARDS = [
  ['किराणा स्टोअर्स', 'GENERAL STORES', '#a8201a', '#fff4d6', '#f2b91e'], ['STATIONERY', 'स्टेशनरी', '#f1ead8', '#15479a', '#b3261e'], ['GENERAL STORES', 'किराणा · भुसार', '#f4c21b', '#8c1210', '#8c1210'], ['दूध डेअरी', 'MILK · DAIRY', '#e9eef2', '#0d5f8f', '#0d5f8f'],
  ['मेडिकल', 'MEDICAL & GENERAL', '#f4f4ee', '#0c6b39', '#0c6b39'], ['MEDICAL', 'मेडिकल स्टोअर', '#0c6b39', '#ffffff', '#d7e9dc'], ['CHEMIST', 'औषधालय', '#f4f4ee', '#b4161b', '#b4161b'], ['औषधालय', 'MEDICAL STORES', '#145a9c', '#ffffff', '#cfe2f4'],
  ['TAILOR', 'टेलर · शिलाई', '#3b1f63', '#ffe08a', '#ffe08a'], ['साडी सेंटर', 'SAREE CENTRE', '#7c123a', '#ffe9c4', '#e0a92c'], ['READYMADE', 'रेडीमेड कपडे', '#141414', '#f6c945', '#f6c945'], ['कापड दुकान', 'CLOTH STORES', '#efe3c6', '#7a1f14', '#7a1f14'],
  ['HARDWARE', 'हार्डवेअर', '#1c4f9c', '#ffffff', '#ffd23f'], ['ELECTRICALS', 'इलेक्ट्रिक', '#f2b417', '#171310', '#171310'], ['स्टील फर्निचर', 'STEEL FURNITURE', '#5a5f63', '#ffffff', '#d8d8d2'], ['PAINTS', 'रंग · हार्डवेअर', '#d8561b', '#fff8e8', '#fff8e8'],
  ['चहा · नाश्ता', 'CHAI · SNACKS', '#f0cf2e', '#8a1510', '#8a1510'], ['SWEETS', 'मिठाई · फरसाण', '#b01c20', '#ffe9a8', '#ffe9a8'], ['स्वीट्स', 'SWEETS & FARSAN', '#f7e7b0', '#9a1b14', '#2d6b2a'], ['CHAI', 'चहा · कॉफी', '#3c2415', '#f5d9a0', '#f5d9a0'],
  ['XEROX', 'झेरॉक्स · प्रिंट', '#f5f2e8', '#c01818', '#14418f'], ['MOBILE REPAIR', 'मोबाईल रिपेअर', '#12316e', '#ffffff', '#35b7e8'], ['केश कर्तनालय', 'HAIR CUTTING', '#0f6d72', '#fff5da', '#fff5da'], ['TRAVELS', 'तिकीट बुकिंग', '#e8e4d8', '#1d5c2c', '#d8561b'],
];
const SMALL = [['दूध', 0], ['STD\nPCO', 1], ['✚\nमेडिकल', 4], ['✚', 5], ['TAILOR', 8], ['साडी', 9], ['KEY\nMAKER', 12], ['पंखा\nरिपेअर', 13], ['चहा', 16], ['ज्यूस', 17], ['XEROX', 20], ['ATM', 21]];

export function atlas(T3, ctx) {
  const c = document.createElement('canvas'); c.width = c.height = 2048;
  const g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
  // letters are sized to fit, never squeezed
  const text = (s, x, y, size, max, weight = 800) => {
    g.font = `${weight} ${size}px ${FONT}`; const w = g.measureText(s).width;
    if (w > max) g.font = `${weight} ${Math.floor(size * max / w)}px ${FONT}`;
    g.fillText(s, x, y);
  };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  BOARDS.forEach(([big, small, paper, ink, trim], i) => {
    const x = (i % 2) * 1024, y = Math.floor(i / 2) * 160, style = i % 3;
    g.fillStyle = paper; g.fillRect(x, y, 1024, 160);
    if (style === 0) { const s = g.createLinearGradient(x, y, x, y + 160); s.addColorStop(0, 'rgba(255,255,255,.2)'); s.addColorStop(1, 'rgba(0,0,0,.22)'); g.fillStyle = s; g.fillRect(x, y, 1024, 160); }   // flex
    g.strokeStyle = trim; g.lineWidth = style === 1 ? 14 : 6; g.strokeRect(x + 10, y + 10, 1004, 140);
    g.fillStyle = ink;
    if (style === 2) { text(big, x + 390, y + 86, 100, 680); g.fillStyle = trim; g.fillRect(x + 765, y + 22, 236, 116); g.fillStyle = paper; text(small, x + 883, y + 82, 44, 214, 700); }
    else { text(big, x + 512, y + 68, 96, 950); text(small, x + 512, y + 130, 36, 900, 700); }
    for (let k = 0; k < 130; k++) { g.fillStyle = `rgba(70,50,30,${rnd() * .09})`; const w = 3 + rnd() * 30; g.fillRect(x + rnd() * (1024 - w), y + rnd() * 130, w, 2 + rnd() * 22); }   // dust and rain marks
  });
  SMALL.forEach(([s, like], i) => {
    const x = i * 128, y = 1920, [, , paper, ink, trim] = BOARDS[like];
    g.fillStyle = paper; g.fillRect(x, y, 128, 128); g.strokeStyle = trim; g.lineWidth = 8; g.strokeRect(x + 6, y + 6, 116, 116);
    g.fillStyle = ink; const lines = s.split('\n'); lines.forEach((l, k) => text(l, x + 64, y + 66 + (k - (lines.length - 1) / 2) * 44, l === '✚' ? 80 : 44, 100));
  });
  const t = new T3.CanvasTexture(c); t.colorSpace = T3.SRGBColorSpace; t.anisotropy = 8; t.userData.shared = true;
  return t;
}

export function streetPool(T3, ctx, make) {
  const one = { uUnit: { value: 1 }, uMargin: { value: 0 } };
  const pool = (base, n, material) => {
    const g = new T3.InstancedBufferGeometry();
    for (const k of Object.keys(base.attributes)) g.setAttribute(k, base.attributes[k]);
    g.setIndex(base.index);
    const attr = (a, size, norm) => { const b = new T3.InstancedBufferAttribute(a, size, norm); b.setUsage(T3.DynamicDrawUsage); return b; };
    g.setAttribute('iP', attr(new Float32Array(n * 4), 4)); g.setAttribute('iD', attr(new Float32Array(n * 4), 4)); g.setAttribute('iC', attr(new Uint8Array(n * 4), 4, true));
    g.instanceCount = 0;
    const m = new T3.Mesh(g, material); m.frustumCulled = false; m.receiveShadow = true; m.visible = false; m.matrixAutoUpdate = false; m.name = 'street';
    ctx.scene.add(m); return m;
  };
  const box = new T3.BoxGeometry(1, 1, 1); box.translate(0, .5, 0);
  const boxes = pool(box, 24000, make('prop', one)), faces = pool(box, 20000, make('prop', one)), signs = pool(box, 5000, make('sign', {}, {}, ''));
  const cells = new Set(); let dirty = true, lx = 1e9, lz = 1e9, ly = 1e9;

  function fill(mesh, list, ox, oz) {
    const g = mesh.geometry, P = g.attributes.iP, D = g.attributes.iD, C = g.attributes.iC, max = P.count;
    let n = 0;
    for (const [s, dx, dz] of list) {
      if (!s.n || n + s.n > max) continue;
      P.array.set(s.p, n * 4); D.array.set(s.d, n * 4); C.array.set(s.c, n * 4);
      for (let i = n; i < n + s.n; i++) { P.array[i * 4] += dx - ox; P.array[i * 4 + 2] += dz - oz; }
      n += s.n;
    }
    g.instanceCount = n; mesh.visible = n > 0;
    for (const a of [P, D, C]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    mesh.position.set(ox, 0, oz); mesh.updateMatrix(); mesh.updateMatrixWorld();
  }

  return {
    add(obj) { if (obj.userData.street) { cells.add(obj); dirty = true; } },
    remove(obj) { if (cells.delete(obj)) dirty = true; },
    update(ctx) {
      const p = ctx.camera.position;
      if (!dirty && (p.x - lx) ** 2 + (p.z - lz) ** 2 < 100 && Math.abs(p.y - ly) < 10) return;
      dirty = false; lx = p.x; lz = p.z; ly = p.y;
      const R = 115 * Math.min(1, ctx.quality.far), high = p.y - ctx.geo.groundHeight(p.x, p.z), near = [];
      if (high < 110) for (const obj of cells) {
        const { ox, oz, blocks } = obj.userData.street;
        for (const b of blocks) {
          const x = ox + b.x, z = oz + b.z, d = Math.hypot(Math.max(x - p.x, 0, p.x - x - b.size), Math.max(z - p.z, 0, p.z - z - b.size), high);
          if (d < R) near.push([d, b, ox, oz]);
        }
      }
      near.sort((a, b) => a[0] - b[0]);                          // if a pool ever fills, the far blocks go without
      const ox = Math.round(p.x / 10000) * 10000, oz = Math.round(p.z / 10000) * 10000;   // moves rarely: wear is hashed from these
      const list = [];
      for (const [d, b, x, z] of near) { list.push([b.box, x, z]); if (d < 45) list.push([b.fine, x, z]); }
      fill(boxes, list, ox, oz);
      fill(faces, near.filter((n) => n[0] < 85).map(([, b, x, z]) => [b.face, x, z]), ox, oz);
      fill(signs, near.map(([, b, x, z]) => [b.sign, x, z]), ox, oz);
    },
  };
}
