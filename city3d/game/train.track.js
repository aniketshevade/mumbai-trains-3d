/* The timetable uses km on the source map. Drive in metres on the city's rails, including the grade. */
const ELEV = { M1: 13, M2A: 13, M2B: 13, M7: 13, NM1: 11 };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function segment(d, s) {
  let a = 0, b = d.length - 1;
  while (b - a > 1) { const i = (a + b) >> 1; if (d[i] <= s) a = i; else b = i; }
  return a;
}
function point(geo, sh, km) {
  const i = segment(sh.d, km), a = sh.c[i], b = sh.c[i + 1], f = clamp((km - sh.d[i]) / (sh.d[i + 1] - sh.d[i] || 1), 0, 1);
  return geo.toLocal(a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]));
}

// Use the same strips as rail.worker. Some outer timetable stops have no platform in the city.
export async function platforms(ctx, metro) {
  if (!ctx.geo.gunzip || !ctx.asset) return;
  const buf = await ctx.geo.gunzip(ctx.asset('data/3d/rail/rail.json.gz')).catch(() => null);
  if (!buf) return;
  const rail = JSON.parse(new TextDecoder().decode(buf)), byName = new Map();
  for (const p of metro ? rail.mstations : rail.platforms) {
    if (metro && !ELEV[p.id]) continue;
    if (!byName.has(p.n)) byName.set(p.n, []);
    byName.get(p.n).push(p);
  }
  return byName;
}

export function platform(ctx, list, line, p) {
  let best, near = Infinity;
  for (const pl of list || []) {
    if (pl.id && pl.id !== line) continue;
    const a = pl.c || pl.x, k = pl.c ? 2 : 3, scale = pl.c ? 10 : 100;
    for (let i = k; i < a.length; i += k) {
      const x = a[i - k] / scale, z = a[i - k + 1] / scale, dx = a[i] / scale - x, dz = a[i + 1] / scale - z;
      const L = Math.hypot(dx, dz); if (!L) continue;
      const t = clamp(((p.x - x) * dx + (p.z - z) * dz) / (L * L), .1, .9);
      const side = dx * (p.z - z) - dz * (p.x - x) < 0 ? -1 : 1;
      const off = side * (pl.c ? pl.sep / 2 + 3.1 : Math.max(0, (a[i - 1] + a[i + 2]) / 200 - 1.2));
      const X = x + dx * t - dz * off / L, Z = z + dz * t + dx * off / L, d = Math.hypot(X - p.x, Z - p.z);
      if (d >= near || d < 2.2) continue;
      const y = pl.c ? ctx.groundHeight(a[12] / 10, a[13] / 10) + pl.y + 1.05 : ctx.groundHeight(X, Z) + 1.15;
      near = d; best = { x: X, y, z: Z, head: p.head };
    }
  }
  return best;
}

// At a terminus pick a departure. On changing ends favour the service back to where we started.
export function service(ctx, data, metro, at, from, faces, trains) {
  const { geo, layers } = ctx, { net, tpls } = data;
  const lines = new Set(net.lines.filter(l => metro ? ELEV[l.id] : l.mode === 'rail').map(l => l.id));
  let station, nearest = Infinity;
  if (from) station = from.stops.at(-1).id;
  else net.stations.forEach((s, i) => {
    if (!s.lines.some(l => lines.has(l)) || (faces && !faces.has(s.name))) return;
    const [x, z] = geo.toLocal(s.lon, s.lat), d = Math.hypot(x - at.x, z - at.z);
    if (d >= nearest || (!faces && layers.buildings?.has && !layers.buildings.has(15, Math.floor(geo.mx(s.lon) * 32768), Math.floor(geo.my(s.lat) * 32768)))) return;
    nearest = d; station = i;
  });
  if (station == null) return null;
  const st = net.stations[station], busy = [];
  for (const c of trains || []) {
    if (!c.ref || !!c.y !== metro || Math.abs(c.lon - st.lon) > .005 || Math.abs(c.lat - st.lat) > .005) continue;
    const [x, z] = geo.toLocal(c.lon, c.lat);
    busy.push({ x, z, u: Math.cos(c.yaw), w: -Math.sin(c.yaw) });
  }
  let best, score = Infinity;
  for (const tp of tpls) {
    const line = net.shape_line[tp[3]], i = tp[0].indexOf(station);
    if (!lines.has(line) || i < 0 || i === tp[0].length - 1 || (from && (line !== from.line || i !== 0))) continue;
    const sh = net.shapes[tp[3]], km = tp[2][i], [x, z] = point(geo, sh, km);
    const [u, w] = point(geo, sh, km + .05), b = at.head * Math.PI / 180;
    const dot = ((u - x) * Math.sin(b) - (w - z) * Math.cos(b)) / (Math.hypot(u - x, w - z) || 1);
    if (from && dot > -.4) continue;
    let rank = Math.hypot(x - at.x, z - at.z) - (from ? (tp[0].at(-1) === from.stops[0].id ? 40 : 0) : dot * 3);
    // At big stations the nearest through track can be several tracks away from a platform.
    const half = metro ? .066 : .123, centre = clamp(km, half, sh.d.at(-1) - half);
    const [X, Z] = point(geo, sh, centre + half - .01), edge = platform(ctx, faces?.get(st.name), line, { x: X, z: Z });
    if (edge) rank += Math.max(0, Math.hypot(X - edge.x, Z - edge.z) - 4) * 5;
    if (busy.length) {
      const [a, b] = point(geo, sh, centre);
      if (busy.some(c => Math.abs((a - c.x) * c.w - (b - c.z) * c.u) < 2 && Math.hypot(a - c.x, b - c.z) < half * 1000 + 10)) rank += 1000;
    }
    if (rank < score || (rank === score && tp[0].length > best.tp[0].length)) { score = rank; best = { tp, i }; }
  }
  return best || (from && { tp: from.tp, i: 0, back: !from.back });
}

export function track(ctx, net, { tp, i, back = false }) {
  const line = net.shape_line[tp[3]], sh = net.shapes[tp[3]], lift = ELEV[line] || 0, rail = ctx.layers.rail;
  const count = lift ? 6 : 12, step = lift ? 22 : 20.5, length = count * step, top = (lift ? 80 : 100) / 3.6;
  const bogie = (lift ? 7.8 : 7.3) * (step - .6) / (lift ? 22 : 20.7);
  const km = [], x = [], y = [], z = [], d = [], ground = [], sign = back ? -1 : 1;
  let a = ctx.geo.toLocal(...sh.c[back ? sh.c.length - 1 : 0]);
  for (let j = 1; j < sh.c.length; j++) {
    const k = back ? sh.c.length - 1 - j : j, b = ctx.geo.toLocal(...sh.c[k]);
    const dx = b[0] - a[0], dz = b[1] - a[1], yaw = Math.atan2(-dz, dx), n = Math.ceil(Math.hypot(dx, dz) / 6);
    for (let h = j === 1 ? 0 : 1; h <= n; h++) {
      const f = h / n, X = a[0] + f * dx, Z = a[1] + f * dz;
      const ll = !lift && ctx.geo.toLonLat(X, Z);
      const deck = lift || (rail?.railTop ?? .35) + (rail?.deckHeight?.(...ll, yaw, 1) || 0);
      ground.push(ll && rail?.inTunnel?.(...ll, yaw, 1) ? null : ctx.groundHeight(X, Z));
      x.push(X); z.push(Z); y.push(deck);
      km.push(sign * (sh.d[k - sign] * (1 - f) + sh.d[k] * f));
    }
    a = b;
  }
  // Join gaps in the bridge lookup at approach grade. The ground beneath it is a separate surface.
  const end = x.length - 1;
  for (let j = 1; j <= end; j++) {
    d[j] = Math.hypot(x[j] - x[j - 1], z[j] - z[j - 1]);
    y[j] = Math.max(y[j], y[j - 1] - .09 * d[j]);
  }
  for (let j = end; j > 0; j--) y[j - 1] = Math.max(y[j - 1], y[j] - .09 * d[j]);
  // The ground height inside a tunnel is the hill above it. Join the two portals instead.
  for (let j = 0; j <= end; j++) {
    if (ground[j] != null) { y[j] += ground[j]; continue; }
    const a = j - 1;
    let span = 0, at = 0;
    while (j <= end && ground[j] == null) span += d[j++];
    span += d[j] || 0;
    const lo = ground[a] ?? ground[j] ?? 0, hi = ground[j] ?? lo;
    for (let k = a + 1; k < j; k++) { at += d[k] || 0; y[k] += lo + (hi - lo) * at / span; }
    j--;
  }
  d[0] = 0;
  for (let j = 1; j <= end; j++) d[j] = d[j - 1] + Math.hypot(d[j], y[j] - y[j - 1]);
  function metres(k) {
    const j = segment(km, sign * k), f = clamp((sign * k - km[j]) / (km[j + 1] - km[j] || 1), 0, 1);
    return d[j] + f * (d[j + 1] - d[j]);
  }
  const stops = tp[0].map((id, j) => {
    const k = tp[2][j], turn = Math.abs(k - sh.turn) < .00051;
    const s = turn ? metres(sh.turn) : clamp(metres(k) + length / 2, length, d[end]);
    return { id, name: net.stations[id].name, s, turn };
  });
  if (back) stops.reverse();

  // Limit lateral acceleration on bends and slow through shared junctions. Allow room to brake before both.
  const cap = new Float64Array(x.length).fill(top * top);
  for (const [lo, hi] of sh.x || []) {
    const u = metres(lo), v = metres(hi);
    for (let j = segment(d, Math.min(u, v)); j <= end && d[j] <= Math.max(u, v) + 6; j++) cap[j] = 15 * 15;
  }
  for (let j = end - 1; j > 0; j--) {
    let p = j - 1, q = j + 1;
    while (p && d[j] - d[p] < 22) p--;
    while (q < end && d[q] - d[j] < 22) q++;
    const ax = x[j] - x[p], az = z[j] - z[p], bx = x[q] - x[j], bz = z[q] - z[j];
    const angle = Math.atan2(Math.abs(ax * bz - az * bx), ax * bx + az * bz);
    cap[j] = Math.min(cap[j], Math.max(36, .4 * (d[q] - d[p]) / angle), cap[j + 1] + 1.7 * (d[j + 1] - d[j]));
  }
  function limit(s) {
    const j = segment(d, s);
    return Math.sqrt(Math.min(cap[j], cap[j + 1] + 1.7 * (d[j + 1] - s)));
  }
  function sample(s, out) {
    const j = segment(d, s), f = (s - d[j]) / (d[j + 1] - d[j]);
    out.x = x[j] + f * (x[j + 1] - x[j]); out.y = y[j] + f * (y[j + 1] - y[j]); out.z = z[j] + f * (z[j + 1] - z[j]);
  }
  const p = {}, q = {};
  function car(s, out) {
    sample(s - step / 2 + bogie, p); sample(s - step / 2 - bogie, q);
    out.x = (p.x + q.x) / 2; out.y = (p.y + q.y) / 2; out.z = (p.z + q.z) / 2;
    out.yaw = Math.atan2(q.z - p.z, p.x - q.x); out.pitch = Math.atan2(p.y - q.y, Math.hypot(p.x - q.x, p.z - q.z));
  }
  return { tp, line, back, lift, top, length, count, step, stops, start: i, car, limit, metres, d, x, z };
}

// The live list can be clipped by the map. Use the timetable simulation's rear buffers, even off screen.
// Different service shapes often share the same pair of rails.
export function clearTo(ctx, data, route, s) {
  const { net, trips, tpls, running } = data, { x, z, d, lift } = route;
  const first = segment(d, s - 12);
  let stop = Infinity;
  for (const r of running || []) {
    if (r.loc.marker) continue;
    const tr = trips[r.ti], line = tr[0];
    if (lift ? line !== route.line : ELEV[line] || line === 'M3' || line === 'MONO') continue;
    const sh = net.shapes[tpls[tr[4]][3]];
    const cars = tr[6] & 4 ? 15 : line === 'M1' ? 4 : line === 'NM1' ? 3 : line === 'VD' ? 8 : lift ? 6 : 12;
    const length = line === 'LD' ? tr[9].split(',').length * .0236 : cars * (lift ? .022 : .0205);
    const tail = r.loc.km - length, [X, Z] = point(ctx.geo, sh, tail);
    if (Math.abs(X - x[first]) > 620 || Math.abs(Z - z[first]) > 620) continue;
    const [u, w] = point(ctx.geo, sh, tail + .012);
    for (let j = first; j + 1 < d.length && d[j] < Math.min(stop + 20, s + 600); j++) {
      if (Math.abs(X - x[j]) > 8 || Math.abs(Z - z[j]) > 8) continue;
      const dx = x[j + 1] - x[j], dz = z[j + 1] - z[j], L = Math.hypot(dx, dz);
      if ((u - X) * dx + (w - Z) * dz < .93 * Math.hypot(u - X, w - Z) * L) continue;
      const t = clamp(((X - x[j]) * dx + (Z - z[j]) * dz) / (L * L), 0, 1);
      if (Math.hypot(x[j] + t * dx - X, z[j] + t * dz - Z) < 1.8) stop = Math.min(stop, d[j] + t * L - 18);
    }
  }
  return stop;
}

// A step of constant acceleration. Reserve the braking distance after this step too.
export function drive(v, f, dt, limit, left) {
  const a = f > 0 ? .6 * f / (1 + v / 20) : f < 0 ? .9 * f : -.025 - .00008 * v * v;
  const brake = .9 * dt, safe = Math.sqrt(Math.max(0, 1.8 * left - brake * v + brake * brake / 4)) - brake / 2;
  return Math.max(0, Math.min(v + a * dt, limit, safe));
}
