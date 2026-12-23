import { gunzip, gridAt, TILE } from '../geo.js';
import { makeKit } from './landmarks.kit.js';
import { bridges, equipment, mast, sock, tower, wall } from './airport.models.js';

const cache = new Map();
const solids = (k) => ({ pos: new Float32Array(k.P), nor: new Float32Array(k.N), tint: new Uint8Array(k.C) });

function paving(groups, start, runways, height) {
  const n = groups.reduce((a, g) => a + g.length / 2, 0);
  const pos = new Float32Array(n * 3), field = new Float32Array(n * 4), nor = new Float32Array(n * 3);
  let i = 0;
  for (let j = 0; j < groups.length; j++) {
    const g = groups[j], kind = j + start, [a, b, c, d] = runways[kind === 6 ? 1 : 0];
    const l = Math.hypot(c - a, d - b), u = (c - a) / l, v = (d - b) / l;
    for (let t = 0; t < g.length; t += 2, i++) {
      const x = g[t] * .01, z = g[t + 1] * .01;
      pos[3*i] = x; pos[3*i+1] = height(x, z) + (start ? .037 : .025); pos[3*i+2] = z;
      field[4*i] = kind; field[4*i+1] = (x-a)*u + (z-b)*v; field[4*i+2] = (z-b)*u - (x-a)*v; field[4*i+3] = l;
    }
  }
  for (let i = 0; i < pos.length; i += 9) {
    const x = pos[i+3]-pos[i], y = pos[i+4]-pos[i+1], z = pos[i+5]-pos[i+2];
    const a = pos[i+6]-pos[i], b = pos[i+7]-pos[i+1], c = pos[i+8]-pos[i+2];
    const nx = y*c-z*b, ny = z*a-x*c, nz = x*b-y*a, l = Math.hypot(nx,ny,nz);
    for (let j = i; j < i+9; j += 3) { nor[j] = nx/l; nor[j+1] = ny/l; nor[j+2] = nz/l; }
  }
  return { pos, nor, field };
}

// Soft apron light pools and patches of oil under the main gear.
function patches(data, height) {
  const pos = [], field = [], nor = [];
  function patch(x,z,u,v,w,l,type) {
    for (const [a,b] of [[-1,-1],[-1,1],[1,1],[-1,-1],[1,1],[1,-1]]) {
      const px = x+u*l*a-v*w*b, pz = z+v*l*a+u*w*b;
      pos.push(px,height(px,pz)+.032,pz); nor.push(0,1,0); field.push(type,a,b,x);
    }
  }
  for (const [x,z,u,v] of data.stains) patch(x,z,u,v,8,14,0);
  for (const [x,z] of data.masts) patch(x,z,1,0,58,58,1);
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), field: new Float32Array(field) };
}

function lights(data, height, k, far) {
  const pos = [], beam = [];
  const put = (x,z,h,type,u = 0,v = 0,phase = 0) => {
    pos.push(x,height(x,z)+h,z); beam.push(type,u,v,phase);
  };
  for (const [a,b,c,d,w] of data.runways) {
    const l = Math.hypot(c-a,d-b), u = (c-a)/l, v = (d-b)/l;
    for (const s of [-1,1]) {
      const x = s > 0 ? a : c, z = s > 0 ? b : d, f = s*u, g = s*v;
      const bulb = (t,r,h,type,phase) => put(x+f*t-g*r,z+g*t+f*r,h,type,f,g,phase);
      for (let t = 15; t < l/2; t += far ? 60 : 15) {
        if (!far) bulb(t,0,.085,0);
        if (far || t%60 === 15) for (const side of [-1,1]) bulb(t,side*(w/2+.8),.28,0);
      }
      for (let r = -w/2; r <= w/2; r += 3) bulb(0,r,.18,3);
      for (let t = 30; t <= 720; t += 30) {
        bulb(-t,0,.6,2,t/780);
        if (t === 300) for (const r of [-15,-10,-5,5,10,15]) bulb(-t,r,.6,0);
      }
      for (let j = 0; j < 4; j++) {
        const r = -w/2-15-j*9, px = x+330*f-r*g, pz = z+330*g+r*f;
        bulb(329.23, r, .87, 4 + j);
        if (!far) k.at(px,pz,Math.atan2(-g,f), () => {
          k.use(0,'#dfdcd4').cube(0,.46,0,1.32,.7,1.16);
          k.use(0,'#d54d35').cube(0,0,0,.64,.46,.73);
          k.use(1,'#3f3330').cube(-.68,.68,0,.08,.36,1.02);
        }, height(px,pz));
      }
    }
  }
  if (!far) {
    for (const [x,z] of data.blue) put(x,z,.32,1);
    for (const [x,z] of data.masts) put(x,z,25.7,8);
  }
  return { pos: new Float32Array(pos), beam: new Float32Array(beam) };
}

export async function build(url, lod, grid) {
  if (!cache.has(url)) cache.set(url, gunzip(url).then((b) => JSON.parse(new TextDecoder().decode(b))));
  const data = await cache.get(url), k = makeKit(lod);
  // One anchor cell covers a whole airport. The height patch includes two tiles on each side.
  const height = (x,z) => gridAt(grid,160,(x/TILE+2)/5,(z/TILE+2)/5);
  const base = lod ? data.surface.map((g,i) => i < 2 || i === 3 ? [] : g) : data.surface;
  const value = {
    base: paving(base,0,data.runways,height),
    paint: paving(lod ? [data.paint[0]] : data.paint,7,data.runways,height),
    lights: lights(data,height,k,lod),
  };
  const [x,z] = data.tower;
  k.at(x,z,0,() => tower(k,data.runways.length === 2 ? 83 : 72),height(x,z));
  if (!lod) {
    wall(k,data.wall,height);
    for (const [x,z] of data.masts) k.at(x,z,0,() => mast(k),height(x,z));
    value.patches = patches(data,height);
    const kit = makeKit();
    bridges(kit,data.bridges,height);
    for (const [x,z] of data.socks) kit.at(x,z,.32,() => sock(kit),height(x,z));
    value.kit = solids(kit);
    for (const [name, items] of Object.entries(data.parked)) {
      const instances = new Float32Array(items.length*16);
      items.forEach(([x,z,u,v], i) => instances.set([u,0,v,0, 0,1,0,0, -v,0,u,0, x,height(x,z)+.025,z,1],i*16));
      value[name] = { ...solids(equipment(name)), instances };
    }
  }
  value.fixed = solids(k);
  const transfer = Object.values(value).flatMap((g) => Object.values(g).map((a) => a.buffer));
  return { value, transfer };
}
