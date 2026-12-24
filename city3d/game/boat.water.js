/* Metres east and south. Harbour angles run from east towards south, unlike game headings. */
import { sailing } from '../layers/harbour.js';

const rad = Math.PI / 180;
const sizes = { fish: [15, 4], canoe: [6, 1.54], launch: [24, 5.8], bulk: [180, 30], tanker: [180, 30], supply: [70, 17] };
const ferries = { boat_small: 11, boat_launch: 20, boat_cat: 25, boat_roro: 40, boat_taxi: 12 };
function block(x, z, a, l, w) {
  return { x, z, c: Math.cos(a), s: Math.sin(a), l: l / 2, w: w / 2, reach: Math.hypot(l, w) / 2 + 36 };
}

const charts = new WeakMap();
export function chart(ctx) {
  if (!charts.has(ctx)) charts.set(ctx, read(ctx));
  return charts.get(ctx);
}

async function read(ctx) {
  const json = async path => {
    if (ctx.asset) try { return await (await fetch(ctx.asset('data/' + path))).json(); } catch { /* layer unavailable */ }
  };
  const H = ctx.layers.harbour, fixed = [], stops = [];
  const [port, ferry, fp] = await Promise.all([H?.floating ? null : json('3d/harbour/harbour.json'), json('ferries.json'), json('3d/landmarks/fp.json')]);
  function add(k, x, z, a, w, h) {
    const size = sizes[k];
    if (size) {
      // Leave room for the swing on a mooring.
      const swing = k === 'fish' ? (h ? .016 : .13) : k === 'canoe' ? 0 : size[0] > 100 ? .012 : .047;
      fixed.push(block(x, z, a, size[0]*w, (size[1]+size[0]*swing)*w));
    } else if (['jetty', 'plain', 'rail', 'wall'].includes(k)) {
      fixed.push(block(x, z, a, w, (k === 'jetty' ? 6 : 3.5)*h));
      if (k === 'jetty') stops.push([x, z]);
    }
  }
  if (H?.floating) for (const q of [...(H.static || []), ...H.floating]) add(q.k, q.x, q.z, q.a, q.w, q.h);
  else for (const [k, rows] of Object.entries(port?.items || {})) if (k !== 'stack') for (const row of rows) add(k, ...row);
  if (ctx.geo?.toLocal) {
    stops.push(ctx.geo.toLocal(72.8353, 18.9217));
    for (const { c } of ferry?.routes || []) stops.push(ctx.geo.toLocal(...c[0]), ctx.geo.toLocal(...c.at(-1)));
    // The long Elephanta pier is drawn by landmarks, outside the harbour batches.
    const walk = fp?.elejetty?.walk || [], [ox, oz] = ctx.geo.toLocal(72.930374, 18.966714);
    for (let i = 1; i < walk.length; i++) {
      const [x, z] = walk[i-1], dx = walk[i][0]-x, dz = walk[i][1]-z;
      fixed.push(block(ox+x+dx/2, oz+z+dz/2, Math.atan2(dz, dx), Math.hypot(dx, dz)+.6, i < 36 ? 6.6 : 4.8));
    }
  }
  return { fixed, stops, routes: H?.routes || port?.routes || [] };
}

// Cull once every 20 m. Reuse the same contact through all the circles and substeps.
export function channel(G, data, { L, W }) {
  const { ctx } = G, near = [], moving = [], hit = { d: 0, nx: 0, nz: 0 };
  let lastX = Infinity, lastZ = Infinity;
  function refresh(x, z) {
    if ((x-lastX)**2 + (z-lastZ)**2 > 400) {
      lastX = x; lastZ = z; near.length = 0;
      for (const o of data.fixed) if ((x-o.x)**2+(z-o.z)**2 < o.reach**2) near.push(o);
    }
    moving.length = 0;
    const time = ctx.reduceMotion ? 0 : ctx.U?.uTime?.value || 0;
    for (const route of data.routes) {
      const [u, v, a] = sailing(route, time);
      if ((u-x)**2+(v-z)**2 < 1600) moving.push(block(u, v, a, 24, 5.8));
    }
    for (const q of G.left || []) if (q.kind === 'boat') moving.push(block(q.x, q.z, (q.head-90)*rad, q.size.L, q.size.W));
    for (const it of G.MTL?.v3d?.lists?.ferry || []) {
      const [u, v] = ctx.geo.toLocal(it.lon, it.lat), len = ferries[it.v.slice(5)] || 20;
      if ((u-x)**2+(v-z)**2 < 3600) moving.push(block(u, v, -it.yaw, len, len*.3));
    }
  }
  function test(list, x, z, r) {
    for (let j = 0; j < list.length; j++) {
      const o = list[j], dx = x-o.x, dz = z-o.z, u = dx*o.c+dz*o.s, v = dz*o.c-dx*o.s;
      const a = Math.abs(u)-o.l, b = Math.abs(v)-o.w;
      if (a > r || b > r) continue;
      const du = Math.sign(u)*Math.max(0,a), dv = Math.sign(v)*Math.max(0,b), m = Math.sqrt(du*du+dv*dv);
      const d = (m || Math.max(a,b))-r;
      if (d >= hit.d) continue;
      const nx = m ? du/m : a > b ? Math.sign(u) || 1 : 0, nz = m ? dv/m : a > b ? 0 : Math.sign(v) || 1;
      hit.d = d; hit.nx = nx*o.c-nz*o.s; hit.nz = nx*o.s+nz*o.c;
    }
  }
  const water = (x,z) => ctx.layers.ground?.water?.(x,z) ?? null;
  const radius = W/2, end = L/2-radius, n = Math.ceil(end/radius);
  function contact(x, z, head, sample = water, room = 0) {
    const s = Math.sin(head*rad), c = Math.cos(head*rad);
    hit.d = 0;
    for (let i = -n; i <= n; i++) {
      const u = x+i*end/n*s, v = z-i*end/n*c, w = sample(u,v);
      if (w === null) { hit.d = -Infinity; return hit; }
      const d = -w-radius-3;
      if (d < hit.d) {
        const a = sample(u-1,v)-sample(u+1,v), b = sample(u,v-1)-sample(u,v+1), m = Math.hypot(a,b) || 1;
        hit.d = d; hit.nx = a/m; hit.nz = b/m;
      }
      const r = radius+room+(i === -n ? .76 : .35);
      test(near, u, v, r); test(moving, u, v, r);
    }
    return hit;
  }
  function exit(q) {
    const s = Math.sin(q.head*rad), c = Math.cos(q.head*rad);
    // Sample round the capsule, including its rounded ends.
    for (let d = .5; d <= 8; d += .5) {
      const r = radius+d;
      for (let i = -n; i <= n; i++) {
        const steps = Math.abs(i) === n ? 24 : 1;
        for (let j = 0; j <= steps; j++) {
          const a = i*end/n + Math.sign(i)*r*Math.sin(Math.PI*j/steps), b = r*Math.cos(Math.PI*j/steps);
          const x = q.x+s*a+c*b, z = q.z-c*a+s*b, y = G.floor(x,z,1,q.head);
          if ((water(x,z) > 1.5 || y > .45 && y < 3) && G.hit(x,z,.4,y).d >= .4) return { x, z, y, head: q.head };
        }
      }
    }
    return null;
  }
  return { refresh, contact, exit, water };
}

// The detailed shore tiles only follow the camera. Look up distant coasts on the
// ground layer's existing overview, then check the detailed tile before travelling.
function coast(ctx, x, z) {
  const g = ctx.layers.ground, image = g?.shared?.uOverS?.value.image;
  if (!image || typeof OffscreenCanvas === 'undefined') return null;
  const { ox, oz, w } = g.over, step = w/image.width, u = (x-ox)/step, v = (z-oz)/step;
  for (let n = 48; n < 8192; n *= 3) {
    const left = Math.max(0, Math.floor(u-n)), top = Math.max(0, Math.floor(v-n));
    const width = Math.min(image.width-left, n*2), height = Math.min(image.height-top, n*2);
    if (width <= 0 || height <= 0) continue;
    const pen = new OffscreenCanvas(width,height).getContext('2d');
    pen.drawImage(image,-left,-top);
    const p = pen.getImageData(0,0,width,height).data;
    let best = n*n, point = null;
    for (let j = 0, k = 0; j < height; j++) for (let i = 0; i < width; i++, k += 4) {
      if (p[k] > 118 || p[k+2] > 16) continue;
      const a = i+left+.5, b = j+top+.5, d = (a-u)**2+(b-v)**2;
      if (d < best && ctx.groundHeight(ox+a*step,oz+b*step) < .1) { best = d; point = [ox+a*step,oz+b*step]; }
    }
    if (point) return point;
  }
  return null;
}

async function distant(ctx, x, z) {
  const { geo } = ctx, tx = Math.floor(x/geo.TILE+geo.MX0*16384), ty = Math.floor(z/geo.TILE+geo.MY0*16384);
  const [ox, oz] = geo.cellOrigin(14,tx,ty);
  try {
    const res = await fetch(ctx.asset(`data/3d/ground/s/${tx}_${ty}.webp`));
    if (!res.ok) return;
    const bmp = await createImageBitmap(await res.blob()), w = bmp.width, pen = new OffscreenCanvas(w,w).getContext('2d');
    pen.drawImage(bmp,0,0); bmp.close();
    const px = pen.getImageData(0,0,w,w).data;
    return (a,b) => {
      const i = Math.floor((a-ox)/geo.TILE*(w-2))+1, j = Math.floor((b-oz)/geo.TILE*(w-2))+1;
      if (i < 0 || j < 0 || i >= w || j >= w) return null;
      const e = (px[(i+j*w)*4]-128)/127;
      return e*Math.abs(e)*600;
    };
  } catch { /* another landing may still be loaded */ }
}

export async function launch(G, data, size) {
  const { ctx, me } = G, lane = channel(G, data, size);
  const distance = ([x,z]) => Math.hypot(x-me.x,z-me.z);
  const point = coast(ctx,me.x,me.z), stops = [...data.stops].sort((a,b) => distance(a)-distance(b));
  const here = [me.x,me.z], origins = [here];
  if (point) origins.push(point);
  // Favour a landing if it adds at most a short walk to the trip.
  if (stops.length && distance(stops[0]) < (point ? distance(point) : 0)+180) origins.unshift(stops[0]);
  if (stops.length && origins[0] !== stops[0]) origins.push(stops[0]);
  for (const origin of origins) {
    const [x,z] = origin, local = origin === here;
    const sample = lane.water(x,z) === null && !local && ctx.geo?.TILE ? await distant(ctx,x,z) : lane.water;
    if (!sample) continue;
    const limit = local ? point ? Math.min(400,distance(point)+50) : 100000 : 300;
    for (let r = 0; r <= limit; r += r < 100 ? 5 : r < 500 ? 20 : r*.08) {
      const count = Math.max(1,Math.min(192, Math.ceil(r*.8)));
      for (let j = 0; j < count; j++) {
        const a = 2*Math.PI*j/count, u = x+r*Math.cos(a), v = z+r*Math.sin(a);
        if (!(sample(u,v) <= (sample === lane.water ? -25 : -31)) || ctx.groundHeight?.(u,v) > .1) continue;
        const dx = sample(u-12,v)-sample(u+12,v), dz = sample(u,v-12)-sample(u,v+12);
        const head = Math.hypot(dx,dz) > .5 ? Math.atan2(dx,-dz)/rad : r ? a/rad+90 : me.head || 0;
        // Check the approach too. At the Gateway a heading straight out can face a row of launches.
        let best = null, room = 10;
        for (const h of [head,head+30,head-30,head+60,head-60,head+90,head-90]) {
          const s = Math.sin(h*rad), c = Math.cos(h*rad);
          lane.refresh(u,v);
          if (lane.contact(u,v,h,sample,2).d) continue;
          let d = 5;
          for (; d <= 300; d += 5) {
            const X = u+d*s, Z = v-d*c;
            lane.refresh(X,Z);
            if (lane.contact(X,Z,h,sample).d) break;
          }
          if (d > room) { best = { x:u, z:v, y:0, head:h }; room = d; }
          if (d > 300) break;
        }
        if (best) return best;
      }
    }
  }
  return null;
}
