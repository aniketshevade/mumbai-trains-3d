/* Names over the 3D city: stations (yellow boards, as on the platforms) and places, as real buttons that open the same
   cards as on the map. Nearest and most important first; one that would cover another stays away. */
export function names({ city, MTL, map, root }) {
  const { geo } = city.ctx, net = MTL.data().net, marks = MTL.layers.find((l) => l.id === 'landmarks'), pool = [];
  const running = new Set(net.lines.filter((l) => l.running).map((l) => l.id));
  const list = net.stations.map((s, i) => ({ t: 'st', i, name: s.name, at: geo.toLocal(s.lon, s.lat), w: Math.min(3, (s.lines || []).filter((l) => running.has(l)).length), up: 16 })).filter((s) => s.w > 0);
  let places = false;
  const addPlaces = () => { const P = marks && marks.all && marks.all(); if (places || !P || !P.length) return; places = true; P.forEach((p, i) => list.push({ t: 'pl', i, name: p.name, at: geo.toLocal(...(p.view || [p.lon, p.lat])), w: p.model ? 2.6 : 1.2, up: p.h ? p.h + 8 : 40 })); };
  root.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const q = b.q; if (q.t === 'st') MTL.selectStation(q.i, false); else marks.select({ i: q.i }); });
  let last = 0;
  function update() {
    const now = performance.now(), v = city.ctx.view; if (now - last < (v.moving ? 0 : 200)) return; last = now; addPlaces();
    const W = root.clientWidth, H = root.clientHeight, cam = city.ctx.camera.position, street = v.zoom > 21 && v.alt < 3, far = street ? 450 : Math.max(1600, Math.min(16000, v.dist * 3.2)), max = street ? 3 : W < 700 ? 9 : 22, c = [];
    for (const q of list) {
      const d = Math.hypot(q.at[0] - cam.x, q.at[1] - cam.z); if (d > far) continue;
      const y = city.ctx.groundHeight(q.at[0], q.at[1]) + q.up, p = city.project(q.at[0], y, q.at[1]); if (!p || p.x < -40 || p.x > W + 40 || p.y < 40 || p.y > H + 10) continue;
      c.push([d / (0.6 + q.w), q, p, d]);
    }
    c.sort((a, b) => a[0] - b[0]); const used = []; let n = 0;
    for (const [, q, p, d] of c) {
      if (n >= max) break;
      const w = q.name.length * 7.6 + 26, r = [p.x - w / 2, p.y - 34, p.x + w / 2, p.y + 4]; if (used.some((u) => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1])) continue; used.push(r);
      let b = pool[n]; if (!b) { b = pool[n] = document.createElement('button'); b.type = 'button'; root.append(b); }
      if (b.q !== q) { b.q = q; b.textContent = q.name; b.className = q.t; }
      b.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`; b.style.opacity = Math.max(0.35, Math.min(1, (far - d) / (far * 0.3))).toFixed(2); b.hidden = false; n++;
    }
    for (let i = n; i < pool.length; i++) pool[i].hidden = true;
  }
  return { update };
}
