/* What both aircraft ask the world: what is under them, what is in the way, and where one can stand. */
export const RAD = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (dt, r) => 1 - Math.exp(-dt * r);
export const CLEAR = { d: 1e9, nx: 0, nz: 0 };

export function world(G) {
  const ctx = G.ctx, ground = (x, z) => ctx.groundHeight(x, z);
  const W = {
    ground,
    roof: (x, z) => (G.world.roof ? G.world.roof(x, z) : null),
    // a building wall within r that reaches above y. Without roofs from the world, walls have no tops: only heed them low down
    wall: (x, z, r, y) => (!G.world.roof && y - ground(x, z) > 60 ? CLEAR : G.world.wall(x, z, r, y)),
    // the surface under a thing at height y, roofs included
    floor(x, z, y, head = 0) { const f = G.floor(x, z, y + .5, head), r = W.roof(x, z); return r !== null && r <= y + .7 ? Math.max(f, r) : f; },
    // under a footprint of offsets [forward, right]; the sea is not somewhere to stand
    under(o, pts) {
      const s = Math.sin(o.head * RAD), c = Math.cos(o.head * RAD); let h = -1e9;
      for (const [a, b] of pts) h = Math.max(h, W.floor(o.x + s * a + c * b, o.z - c * a + s * b, o.y, o.head));
      const g = ground(o.x, o.z), wet = h < g + 1.5 && G.world.sea(o.x, o.z);
      return { h: wet ? g + 1.5 : h, wet, surface: wet ? g : h };
    },
    /* a step that never ends inside a footprint: push out along the wall, or do not go. Returns false if stopped. */
    move(o, dx, dz, r) {
      const y = o.y + .5, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .5));
      for (let i = 0; i < n; i++) {
        const d0 = W.wall(o.x, o.z, r, y).d; let x = o.x + dx / n, z = o.z + dz / n, w = W.wall(x, z, r, y);
        for (let k = 0; k < 3 && w.d < r; k++) { x += w.nx * (r - w.d); z += w.nz * (r - w.d); w = W.wall(x, z, r, y); }
        if (w.d < Math.min(r, d0) - .05 || Math.hypot(x - o.x, z - o.z) > 2) return false;
        o.x = x; o.z = z;
      }
      return true;
    },
    // ask for the map ahead before we get there
    ahead(x, z) { const p = G.world.ensure(x, z, 250); if (p !== true) p.catch(() => {}); },
    async load(x, z, r) { for (let i = 0; i < 3 && (await G.world.ensure(x, z, r)) !== true; i++); },
  };
  return W;
}

// the railway: nothing sets down on the tracks or in a yard. Segments binned in 64 m squares, read once
let tracks = null;
export function loadTracks(G) {
  return (tracks ||= fetch(G.ctx.asset('data/rails.json')).then((r) => r.json()).then((list) => {
    const grid = new Map();
    for (const [, line] of list) {
      const p = G.ctx.geo.decode(line).map(([lon, lat]) => G.ctx.geo.toLocal(lon, lat));
      for (let i = 1; i < p.length; i++) {
        const [ax, az] = p[i - 1], [bx, bz] = p[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 40));
        for (let k = 0; k < n; k++) {
          const s = [ax + (bx - ax) * k / n, az + (bz - az) * k / n, ax + (bx - ax) * (k + 1) / n, az + (bz - az) * (k + 1) / n], key = `${Math.floor(s[0] / 64)}_${Math.floor(s[1] / 64)}`;
          let cell = grid.get(key); if (!cell) grid.set(key, cell = []); cell.push(s);
        }
      }
    }
    return grid;
  }).catch((err) => { console.error('air tracks', err); tracks = null; return null; }));
}
function onTracks(grid, x, z, r) {
  if (!grid) return false;
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const [ax, az, bx, bz] of grid.get(`${Math.floor(x / 64) + i}_${Math.floor(z / 64) + j}`) || []) {
    const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) < r) return true;
  }
  return false;
}

// is there a flat open circle of r metres here: no walls, trees, cars or water, nothing raised. off: not on a road either
function open(G, x, z, r, off, rails) {
  const g = G.ctx.groundHeight(x, z), y = g + .6;
  if (G.world.wall(x, z, r, y).d < r || G.hit(x, z, r, y).d < r - .01) return false;
  if (onTracks(rails, x, z, r + 7) || G.floor(x, z, g + 40) - g > .6) return false;          // nor under a roof or a flyover
  if (off && G.world.road(x, z, 30, (h) => h.d < h.hw + 6)) return false;
  if (G.ctx.layers.life?.game?.near(x, z, g, r).length) return false;
  const water = G.ctx.layers.ground?.water?.(x, z); if (water !== null && water !== undefined && water < r) return false;
  for (let i = 0; i < 8; i++) {
    const px = x + Math.cos(i * Math.PI / 4) * r, pz = z + Math.sin(i * Math.PI / 4) * r;
    if (G.world.sea(px, pz) || Math.abs(G.ctx.groundHeight(px, pz) - g) > .9) return false;
  }
  return !G.world.sea(x, z) && G.floor(x, z, y) - g < .6;
}
// the nearest such spot: a roomy one close by first, then anything that will take the rotor
export const PASSES = [[11, 350, true], [8, 600, true], [9, 700], [7, 1500]];      // off the road first: maidans, beaches, promenades
export function findPad(G, px, pz, head, rails, passes = PASSES) {
  for (const [r, far, off] of passes) for (let d = 9; d <= far; d += 9) {
    const n = Math.ceil(d * Math.PI * 2 / 13);
    for (let i = 0; i < n; i++) {
      const a = head * RAD + (i % 2 ? 1 : -1) * Math.ceil(i / 2) / n * Math.PI * 2, x = px + Math.sin(a) * d, z = pz - Math.cos(a) * d;
      if (open(G, x, z, r, off, rails)) return { x, z, y: G.floor(x, z, G.ctx.groundHeight(x, z) + .6, head), head };
    }
  }
  return null;
}

// runway ends [lon, lat]; keep in step with ENDS in scripts/build_3d_airport.py
const RUNWAYS = [[[72.8477, 19.08841], [72.88067, 19.08888]], [[73.04792, 18.9824], [73.08275, 18.98685]]];
export function threshold(G, px, pz) {
  let best = null;
  for (const ends of RUNWAYS) {
    const [a, b] = ends.map(([lon, lat]) => G.ctx.geo.toLocal(lon, lat));
    for (const [p, q] of [[a, b], [b, a]]) {
      const d = Math.hypot(p[0] - px, p[1] - pz); if (best && d >= best.d) continue;
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]), x = p[0] + (q[0] - p[0]) / L * 70, z = p[1] + (q[1] - p[1]) / L * 70;
      best = { d, x, z, y: G.ctx.groundHeight(x, z) + .05, head: Math.atan2(q[0] - p[0], -(q[1] - p[1])) / RAD };
    }
  }
  return best;
}
