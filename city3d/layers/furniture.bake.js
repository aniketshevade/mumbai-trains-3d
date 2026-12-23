// Offline only. Read the same meshes and stop lists as the running city.
import fs from 'node:fs';
import { createInterface } from 'node:readline';
import { gunzipSync, gzipSync } from 'node:zlib';
import { TILE, toLocal, decode, cellOrigin, loadHeight, groundHeight } from '../geo.js';
import { roadsOf } from './roads.data.js';
import { near } from './roads.worker.js';
import { build, MARGIN } from './buildings.worker.js';
import { tile as life } from './life.worker.js';

const root = new URL('../../', import.meta.url), out = 'data/3d/furniture';
globalThis.fetch = async (url) => {
  const b = fs.readFileSync(new URL(url, root));
  return new Response(b[0] === 31 ? gunzipSync(b) : b);
};
await loadHeight((p) => p);
const json = (p) => JSON.parse(fs.readFileSync('data/' + p + '.json'));
const city = json('city/index').tiles, trees = new Set(json('3d/trees/index').tiles);
const { stops, route_stops } = json('bus_stops'), { routes } = json('bus'), spots = json('3d/life/spots');
const lines = stops.map(() => new Set());
route_stops.forEach((ids, i) => ids.forEach((id) => lines[id].add(routes[i][1])));
const stopsXY = stops.map(([name, lon, lat], i) => [...toLocal(lon, lat), name, [...lines[i]].slice(0, 12)]);
const clear = json('3d/landmarks').flatMap((a) => a.clear.map(([lon, lat, r]) => [...toLocal(lon, lat), r + 2]));
const tracks = [...json('rails').map(([, s]) => [s, 4]), ...json('platforms').map(([s]) => [s, 5])].map(([s, r]) => {
  const p = decode(s).map((q) => toLocal(...q)), x = p.map((q) => q[0]), z = p.map((q) => q[1]);
  return { p, r, x0: Math.min(...x), x1: Math.max(...x), z0: Math.min(...z), z1: Math.max(...z) };
});
const old = [[72.833,18.935,1150],[72.831,18.922,750],[72.831,18.955,1650],[72.837,18.972,1350],
  [72.838,18.994,1250],[72.842,19.019,1600],[72.853,19.042,840],[72.829,19.055,890],
  [72.872,19.071,700],[72.971,19.19,930]].map(([lo, la, r]) => [...toLocal(lo, la), r]);
const rnd = (x, z) => { const n = Math.sin(x * 43.71 + z * 117.81) * 34578.53; return n - Math.floor(n); };
const clamp = (a, l, h) => Math.max(l, Math.min(h, a));
const round = (v) => Math.round(v * 100) / 100;

// A 16 m bin holds the things a test disc here could hit, including over the tile seams.
class Index {
  bins = new Map();
  put(x0, z0, x1, z1, v) {
    for (let i = Math.floor(x0 / 16); i <= x1 / 16; i++) for (let j = Math.floor(z0 / 16); j <= z1 / 16; j++) {
      const k = i * 65536 + j;
      if (!this.bins.has(k)) this.bins.set(k, []);
      this.bins.get(k).push(v);
    }
  }
  at(x, z) { return this.bins.get(Math.floor(x / 16) * 65536 + Math.floor(z / 16)) || []; }
  disc(x, z, r) { this.put(x - r - 2, z - r - 2, x + r + 2, z + r + 2, { x, z, r }); }
  blocked(x, z, r) { return this.at(x, z).some((a) => (x - a.x) ** 2 + (z - a.z) ** 2 < (r + a.r) ** 2); }
  poly(p, pad, kind, info) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      x0 = Math.min(x0, p[i]); z0 = Math.min(z0, p[i+1]); x1 = Math.max(x1, p[i]); z1 = Math.max(z1, p[i+1]);
    }
    this.put(x0 - pad, z0 - pad, x1 + pad, z1 + pad, { p, kind, info });
  }
}
function project(x, z, a, b, c, d) {
  const u = c - a, v = d - b;
  return clamp(((x - a) * u + (z - b) * v) / (u*u + v*v || 1), 0, 1);
}
function hit(x, z, p, r) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const a = p[j], b = p[j+1], c = p[i], d = p[i+1], t = project(x, z, a, b, c, d);
    if ((a + (c-a)*t - x) ** 2 + (b + (d-b)*t - z) ** 2 < r*r) return true;
    if ((b > z) !== (d > z) && x < a + (c-a) * (z-b) / (d-b)) inside = !inside;
  }
  return inside;
}

// The shell supplies door bays, actual shop flags and even the small houses on tile edges.
const cache = new Map(), grid = new Float32Array(1089), unit = 65535 / (TILE + 2 * MARGIN);
async function neighbours(x, y) {
  const k = x + '_' + y;
  if (cache.has(k)) return cache.get(k);
  const [ox, oz] = cellOrigin(14, x, y), url = 'data/city/' + k + '.bin';
  const shell = city[k]?.[0] ? (await build({ urls: [{ x, y, url }], ox, oz, size: TILE, grid, unit, level: 1,
    rail: ['data/rails.json', 'data/platforms.json'], clear })).value.shell : null;
  const t = trees.has(k) && gunzipSync(fs.readFileSync('data/3d/trees/' + k + '.bin'));
  const { stalls, folk } = (await life(root, x, y, grid, ox, oz, spots)).value;
  const a = { ox, oz, walls: shell?.walls, t, stalls, folk };
  cache.set(k, a); if (cache.size > 180) cache.delete(cache.keys().next().value);
  return a;
}
function buildings(w, ox, oz, within, solid, doors) {
  if (!w) return;
  let p = [], start = 0;
  for (let i = 0; i < w.a.length; i += 4) {
    const x = ox + w.a[i] / unit - MARGIN, z = oz + w.a[i+1] / unit - MARGIN;
    p.push(x, z);
    if (w.a[i+2] !== w.a[start] || w.a[i+3] !== w.a[start+1]) continue;
    const style = w.c[i+3], h = (w.y[i+2] - w.y[i+1]) / 10;
    if (within(x, z, 210)) {
      solid.poly(p, 12, 'wall', h);
      if (!(w.s[i+3] & 2) && h > 2.6 && h < 22 && ![5,6,8].includes(style)) {
        let seed = Math.imul(w.s[i] | w.s[i+1] << 8, 2654435761) + 4 * 40503;
        seed = Math.imul(seed ^ seed >>> 15, 2246822519);
        const u = ((seed ^ seed >>> 13) & 65535) / 65536;
        for (let j = 0; j < p.length; j += 2) {
          const a = p[j], b = p[j+1], dx = p[(j+2)%p.length] - a, dz = p[(j+3)%p.length] - b, l = Math.hypot(dx, dz);
          if (l < 4 || rnd(a,b) > .36) continue;
          const n = Math.max(1, Math.round((l - .7) / ([3.1,2.6,2.6,2.8,3.6][style] || 3.1)));
          const s = .35 + (Math.floor(u*n) + .5) * (l - .7) / n, t = s + (s > l/2 ? -1.14 : 1.14);
          doors.push([a + (dx*t + dz*.43)/l, b + (dz*t - dx*.43)/l, -dx/l, -dz/l]);
        }
      }
    }
    start = i + 4; p = [];
  }
}

// Keep the mask as a mask. Treat the whole 9 m stand as occupied, and single street trees individually.
function forest(t, ox, oz, within, fixed) {
  if (!t) return;
  const n = t.readUInt32LE(), o = 4 + 256*256;
  for (let i = 0; i < n; i++) {
    const x = ox + t.readUInt16LE(o + 2*i)*TILE/65536, z = oz + t.readUInt16LE(o + 2*(n+i))*TILE/65536;
    if (within(x,z,10)) fixed.disc(x,z,.82);
  }
  return (x,z,r) => {
    const u = (x-ox)*256/TILE, v = (z-oz)*256/TILE, d = (r+.8)*256/TILE;
    for (let i = Math.max(0, Math.floor(u-d)); i <= Math.min(255,u+d); i++)
      for (let j = Math.max(0, Math.floor(v-d)); j <= Math.min(255,v+d); j++) if (t[4+i+j*256]) return true;
    return false;
  };
}

const seams = new Index(), counts = {}, files = [];
async function tile(key, names, crossings, land) {
  const [tx, ty] = key.split('_').map(Number), [ox, oz] = cellOrigin(14, tx, ty);
  const within = (x,z,m=0) => x >= ox-m && z >= oz-m && x < ox+TILE+m && z < oz+TILE+m;
  const segments = [], streets = new Index(), fixed = new Index(), solid = new Index(), stands = [], doors = [];
  for (let i = tx-1; i <= tx+1; i++) for (let j = ty-1; j <= ty+1; j++) {
    const [a,b] = cellOrigin(14,i,j);
    for (const p of (await roadsOf(root,i,j)).pieces) {
      if (p.cls > 6 || p.flags & 14 || p.pave < 1.2 && p.cls > 1) continue;
      const q = p.pts, chain = []; let s = 0;
      for (let k = 2; k < q.length; k += 2) {
        const x = a+q[k-2], z = b+q[k-1], u = q[k]-q[k-2], v = q[k+1]-q[k-1], l = Math.hypot(u,v);
        if (l >= 3 && within(x,z,l+35)) chain.push({ x,z,l, ux:u/l, uz:v/l, s,p });
        s += l;
      }
      for (const g of chain) {
        g.lo = Math.max(1, p.trim[0] + (p.end[0] ? 5.5 : 1) - g.s);
        g.hi = Math.min(g.l-1, s - p.trim[1] - (p.end[1] ? 5.5 : 1) - g.s);
        if (g.hi > g.lo) segments.push(g);
      }
    }
  }
  if (!segments.length) return;
  for (let i = tx-1; i <= tx+1; i++) for (let j = ty-1; j <= ty+1; j++) {
    const a = await neighbours(i,j);
    buildings(a.walls, a.ox, a.oz, within, solid, doors);
    if (a.t) stands.push(forest(a.t, a.ox, a.oz, within, fixed));
    for (const [p,r] of [[a.stalls,1.75],[a.folk,.52]]) for (let k = 0; k < p.length; k += 6)
      if (within(p[k],p[k+2],8)) fixed.disc(p[k],p[k+2],r);
  }
  for (const [x,z,r] of clear) if (within(x,z,r+10)) fixed.disc(x,z,r);
  for (const a of tracks) if (a.x0 < ox+TILE+10 && a.x1 > ox-10 && a.z0 < oz+TILE+10 && a.z1 > oz-10)
    for (let k = 1; k < a.p.length; k++) solid.poly([...a.p[k-1], ...a.p[k]], 8, 'rail', a.r);
  for (const line of crossings) for (let k = 1; k < line.length; k++) solid.poly([...line[k-1],...line[k]], 5, 'cross', 2);
  for (const [name,extent,line] of names) {
    const p = line.map(([x,z]) => [ox+x*TILE/extent, oz+z*TILE/extent]);
    for (let i = 1; i < p.length; i++) streets.poly([...p[i-1],...p[i]], 3, 'name', name);
  }

  // A flat grid gives the same plan view without cutting the triangles at changes of slope.
  const cell = { ox:ox-32, oz:oz-32, size:TILE+64 }, road = (await near(root,cell,grid,0)).value;
  for (const [arr,n] of [[road.lamps,6],[road.signals,5]]) for (let i = 0; i < arr.length; i += n)
    fixed.disc(cell.ox + arr[i], cell.oz + arr[i+2], .48);
  for (let i = 0; i < road.pos.length; i += 9) {
    const k = road.k[i/3*4] & 15, cls = road.k[i/3*4+1];
    if (k > 4 && k !== 7) continue;
    const p = [];
    for (let j = i; j < i+9; j += 3) p.push(road.pos[j]+cell.ox, road.pos[j+2]+cell.oz);
    solid.poly(p, 4, k === 4 ? 'walk' : cls < 10 ? 'lane' : 'path', road.pos[i+1]);
  }

  const rows = [], placed = new Index();
  function free(x,z,r,type) {
    const i = 1 + Math.floor((x-ox)*512/TILE) + 514 * (1 + Math.floor((z-oz)*512/TILE));
    if (!(land[i>>3] & 128 >> (i&7)) || fixed.blocked(x,z,r) || placed.blocked(x,z,r) || seams.blocked(x,z,r) || stands.some((f) => f(x,z,r))) return false;
    const flat = type === 'cover' || type === 'patch';
    for (const a of solid.at(x,z)) {
      if (a.kind === 'walk') continue;
      const pad = a.kind === 'lane' ? flat ? .3 : 1.49 : a.kind === 'wall' ? type === 'pot' ? .04 : flat ? .5 : 1.12 : a.kind === 'path' ? .12 : a.info;
      if (hit(x,z,a.p,r+pad)) return false;
    }
    return true;
  }
  // Cover each rectangle with overlapping discs. The inner 1.2 m after the kerb stays clear.
  function place(type,x,z,dx,dz,w,d,extra=[]) {
    if (!within(x,z)) return false;
    const n = Math.ceil(w / .44), r = .5*Math.hypot(w/n,d) + .03, h = groundHeight(x,z);
    const flat = type === 'cover' || type === 'patch', samples = [];
    let y = 0;
    for (let j = 0; j < n; j++) {
      const s = w*((j+.5)/n-.5), a = x+dx*s, b = z+dz*s;
      if (!free(a,b,r,type)) return false;
      const walk = solid.at(a,b).find((q) => q.kind === 'walk' && hit(a,b,q.p,0));
      if (flat && (!walk || Math.abs(h-groundHeight(a,b)) > .004)) return false;
      if (walk) y = walk.info;
      samples.push([a,b]);
    }
    if (Math.abs(h-groundHeight(x+dx*w/2,z+dz*w/2)) > .09 || Math.abs(h-groundHeight(x-dx*w/2,z-dz*w/2)) > .09) return false;
    for (const [a,b] of samples) (within(a,b,-10) ? placed : seams).disc(a,b,r+.35);
    rows.push([type,round(x-ox),round(z-oz),Math.round(Math.atan2(dz,dx)*1e4),Math.round(y*1000),...extra]);
    return true;
  }
  function edge(g,t,side,o) {
    const dx = -side*g.ux, dz = -side*g.uz;
    return [g.x+g.ux*t+dz*o,g.z+g.uz*t-dx*o,dx,dz];
  }
  function sides(p) { return p.flags & 32 ? [p.flags & 64 ? -1 : 1] : [-1,1]; }
  // Search both kerbs, nearest first. Keep the actual stop and route spellings.
  for (const [x,z,name,list] of stopsXY) {
    if (!within(x,z) || !list.length) continue;
    const options = [];
    for (const g of segments) {
      const p = g.p;
      if (p.cls === 0 || p.pave < 1.4 || g.hi-g.lo < 4.6 || !within(g.x,g.z,450)) continue;
      const t = (x-g.x)*g.ux + (z-g.z)*g.uz;
      if (t < -18 || t > g.l+18) continue;
      for (const side of sides(p)) for (const shift of [0,3,-3,6,-6,9,-9]) {
        const at = clamp(t+shift,g.lo+2.3,g.hi-2.3);
        const a = edge(g,at,side,p.hw + Math.max(2.3,p.pave-.3)), dist = Math.hypot(x-a[0],z-a[1]);
        if (dist < 18) options.push([dist + Math.max(0,p.cls-3)*2,a]);
      }
    }
    for (const [,a] of options.sort((a,b) => a[0]-b[0])) if (place('stop',...a,4.5,1.42,[name,list])) break;
  }
  for (const g of segments) {
    const { x,z,ux,uz,p,lo,hi } = g, l = hi-lo, busy = p.cls <= 3;
    if (p.cls <= 1 && l > 16 && rnd(x,z) < .23) {
      const side = sides(p)[0], a = edge(g,(lo+hi)/2,side,p.hw+6.6), turn = .72*side;
      place('ad',a[0],a[1],a[2]*Math.cos(turn)-a[3]*Math.sin(turn),a[3]*Math.cos(turn)+a[2]*Math.sin(turn),10.6,2.3);
    }
    if (p.pave < 1.2 || l < 2) continue;
    const vintage = p.cls >= 2 && old.some(([a,b,r]) => (x-a)**2+(z-b)**2 < r*r && (x+ux*hi-a)**2+(z+uz*hi-b)**2 < r*r);
    const mx = x+ux*(lo+hi)/2, mz = z+uz*(lo+hi)/2;
    const name = streets.at(mx,mz).find(({p:q}) => {
      const a = q[2]-q[0], b = q[3]-q[1];
      return hit(mx,mz,q,1.65) && Math.abs(a*ux+b*uz) > .99*Math.hypot(a,b);
    })?.info;
    if (name && l > 7 && rnd(x+22,z) < .36 && (p.end[0] || p.end[1])) {
      const t = p.end[0] ? lo+2 : hi-2;
      for (const s of sides(p)) if (place('sign',...edge(g,t,s,p.hw+Math.max(1.84,p.pave-.17)),2.45,.16,[name])) break;
    }
    for (const s of sides(p)) {
      const at = (t,d) => edge(g,t,s,p.hw + Math.max(1.75,1.6+d/2,p.pave-d/2));
      if (vintage && l > 14 && rnd(x+s,z) < .64) {
        let prev;
        for (let t = lo+2; t < hi-1; t += 22) {
          const a = at(t,.52);
          if (!place('pole',...a,.85,.52)) continue;
          const wire = (x1,z1,h) => rows.push(['wire',round(a[0]-ox),round(a[1]-oz),0,0,round(x1-a[0]),round(z1-a[1]),round(h)]);
          if (prev && t-prev[4] < 31) wire(prev[0],prev[1],6.45);
          prev = [...a,t];
          let best = 12, end;
          for (const {p:q,kind,info} of solid.at(a[0],a[1])) if (kind === 'wall' && info > 5.6)
            for (let j = 0, k = q.length-2; j < q.length; k=j,j+=2) {
              const u = project(a[0],a[1],q[k],q[k+1],q[j],q[j+1]);
              const ax = q[k]+(q[j]-q[k])*u, az = q[k+1]+(q[j+1]-q[k+1])*u, d = Math.hypot(ax-a[0],az-a[1]);
              if (d < best && (ax-a[0])*a[3]-(az-a[1])*a[2] > d*.35) { best = d; end = [ax,az,Math.min(info-.55,6.1)]; }
            }
          if (end) wire(...end);
        }
      }
      for (let t = lo+1+rnd(x+s,z)*5; t < hi-1; t += 10+rnd(z,t)*9) {
        const r = rnd(x+t,z+s);
        if (r < .24 && busy && t > lo+3 && t < hi-3) place('rail',...at(t,.16),5.8,.16);
        else if (r < .36 && busy && t > lo+1.5 && t < hi-1.5) place('posts',...at(t,.23),2.9,.23);
        else if (r < .54) { if (rnd(t,z) < .55) place('bin',...at(t,.56),.66,.56); }
        else if (r < .62) { if (rnd(t,z) < .14) place('letter',...at(t,.48),.5,.48); }
        else if (r < .77 && vintage) place('feeder',...at(t,.53),1.12,.53);
        else if (r < .83 && vintage && t > lo+1.5 && t < hi-1.5) place('cage',...at(t,1.8),2.8,1.8);
        else if (r > .91 && p.pave >= 1.7 && t > lo+1.3 && t < hi-1.3) place(r > .955 ? 'milk' : 'paper',...at(t,1.6),2.5,1.6);
      }
      for (let t = lo+1+rnd(z+s,x)*12; t < hi-1; t += 29) {
        const a = edge(g,t,s,p.hw+.19+p.pave*.5);
        place(rnd(t,s+x) < .6 ? 'cover' : 'patch',...a,1.03,.79);
      }
    }
  }
  for (const a of doors) if (solid.at(...a).some(({kind,p}) => kind === 'lane' && hit(a[0],a[1],p,5))) place('pot',...a,.46,.46);
  if (!rows.length) return;
  for (const [k] of rows) counts[k] = (counts[k] || 0)+1;
  fs.writeFileSync(out+'/'+key+'.bin',gzipSync(JSON.stringify(rows))); files.push(key);
}

fs.mkdirSync(out,{recursive:true});
for await (const input of createInterface({ input: process.stdin })) {
  if (input === 'done') {
    fs.writeFileSync(out+'/index.json',JSON.stringify({ tiles: files }));
    console.log(files.length,counts);
    break;
  }
  const [key,names,crossings,mask] = JSON.parse(input);
  await tile(key,names,crossings,Buffer.from(mask,'base64'));
  if (files.length && files.length % 200 === 0) console.log(key,files.length);
}
