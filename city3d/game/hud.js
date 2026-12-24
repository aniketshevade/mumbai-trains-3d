/* What lies over the game: the map, the ride and its speed, money, the job in hand, what F would do, the riding list, the
   people to play, the keys, and buttons for touch. Station boards: yellow plates, black indicators, amber figures. */
import { makeMap } from './map.js';

const ver = new URL(import.meta.url).search, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), RUP = new Intl.NumberFormat('en-IN');
const svg = (d) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  up: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>', close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', rides: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
  you: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>', jobs: '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/>', keys: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  hand: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>', jump: '<path d="m7 11 5-5 5 5"/><path d="M12 6v12"/>', brake: '<circle cx="12" cy="12" r="9"/><path d="M9 9h6v6H9z"/>', run: '<path d="m6 17 5-5-5-5"/><path d="m13 17 5-5-5-5"/>', horn: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  rise: '<path d="m18 15-6-6-6 6"/>', sink: '<path d="m6 9 6 6 6-6"/>', view: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
};
const GROUPS = [['road', 'On the road'], ['air', 'In the air'], ['boat', 'On the water'], ['train', 'On the rails']];
const HELP = {
  foot: [['W A S D', 'move'], ['Shift', 'run'], ['Space', 'jump'], ['F', 'get in'], ['G', 'riding list'], ['B', 'dance']],
  road: [['W S', 'gas, brake'], ['A D', 'steer'], ['Space', 'handbrake'], ['H', 'horn'], ['F', 'get out'], ['V', 'view']],
  air: [['Space', 'up'], ['C', 'down'], ['W S', 'forward, back'], ['A D', 'turn'], ['Shift', 'faster'], ['F', 'get out when landed']],
  boat: [['W S', 'ahead, astern'], ['A D', 'steer'], ['H', 'horn'], ['F', 'get off at a jetty'], ['V', 'view']],
  train: [['W', 'power'], ['S', 'brake'], ['H', 'horn'], ['F', 'get off at a platform'], ['V', 'view']],
};
const ALL = [['W A S D or arrows', 'Move, drive, fly'], ['Mouse', 'Look: drag, or click once to steer the view; Esc frees the mouse'], ['Shift', 'Run, or go faster'], ['Space', 'Jump, handbrake, helicopter up'], ['C', 'Helicopter down'], ['Q and E', 'Helicopter sideways'], ['F', 'Get in or out'],
  ['G', 'Riding list'], ['P', 'Jobs'], ['M', 'Large map: click to set a pin'], ['V', 'Change the view'], ['H', 'Horn'], ['L', 'Lights'], ['B', 'Dance'], ['R', 'Back to the nearest road'], ['Esc', 'Close, or back to the sky']];

export async function makeHud(G) {
  const { root, input } = G, doc = document, undo = [], off = (fn) => undo.push(fn), on = (t, fn) => off(G.listen(t, fn));
  if (!doc.getElementById('gm-css')) await new Promise((r) => { const l = Object.assign(doc.createElement('link'), { id: 'gm-css', rel: 'stylesheet', href: new URL(`../../game.css${ver}`, import.meta.url).href, onload: r, onerror: r }); doc.head.append(l); });
  root.innerHTML = `
    <div class="gm-top">
      <button type="button" class="gm-btn" data-do="sky">${svg(I.up)}<span>Back to the sky</span></button>
      <div class="gm-tabs">
        <button type="button" data-do="garage" aria-expanded="false">${svg(I.rides)}<span>Rides</span></button>
        <button type="button" data-do="phone" aria-expanded="false">${svg(I.jobs)}<span>Jobs</span></button>
        <button type="button" data-do="you" aria-expanded="false">${svg(I.you)}<span>You</span></button>
        <button type="button" data-do="keys" aria-expanded="false" class="gm-desk">${svg(I.keys)}<span>Keys</span></button>
      </div>
      <p class="gm-cash" aria-label="Money earned">₹<b>0</b></p>
    </div>
    <div class="gm-task" hidden><h2></h2><p></p><b class="gm-left" hidden></b></div>
    <div class="gm-toasts" role="status" aria-live="polite"></div>
    <p class="gm-help"></p>
    <button type="button" class="gm-near" data-do="enter" hidden><kbd>F</kbd><span></span></button>
    <button type="button" class="gm-map" data-do="map" aria-label="Open the large map"><canvas></canvas></button>
    <div class="gm-dial" hidden><span class="gm-name"></span><p><b>0</b> km/h</p><p class="gm-alt" hidden><b>0</b> m up</p></div>
    <div class="gm-stick" role="presentation"><i></i></div>
    <div class="gm-touch"></div>
    <section class="gm-panel" role="dialog" aria-modal="false" hidden><header><h2></h2><button type="button" class="gm-x" data-do="close" aria-label="Close">${svg(I.close)}</button></header><div class="gm-body"></div></section>
    <div class="gm-big" hidden><canvas></canvas><p>Click to set a pin. Drag to move, scroll to zoom.</p><button type="button" class="gm-x" data-do="map" aria-label="Close the map">${svg(I.close)}</button></div>
    <div class="gm-fade" aria-hidden="true"></div>`;
  const $ = (q) => root.querySelector(q), text = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  const el = { cash: $('.gm-cash b'), task: $('.gm-task'), left: $('.gm-left'), toasts: $('.gm-toasts'), help: $('.gm-help'), near: $('.gm-near'), mini: $('.gm-map canvas'), dial: $('.gm-dial'), kmh: $('.gm-dial p b'), name: $('.gm-name'), alt: $('.gm-alt'), panel: $('.gm-panel'), body: $('.gm-body'), big: $('.gm-big'), touch: $('.gm-touch'), stick: $('.gm-stick'), fade: $('.gm-fade') };
  const map = makeMap(G), g = el.mini.getContext('2d'), bg = $('.gm-big canvas').getContext('2d');
  let open = null, scale = .8, clock = 0, big = null, mode = '', helpT = 0, cash = G.save.rupees;

  /* ---------- panels ---------- */
  const marks = () => (G.goal ? [...G.marks, { x: G.goal.x, z: G.goal.z, color: '#ffd100', size: 8 }] : G.marks);
  function show(what) {
    const same = open === what; if (open) shut(); if (same || !what) return;
    open = G.menu = what; root.classList.add('gm-open'); input.stop();
    if (what === 'map') { el.big.hidden = false; big = { x: G.me.x, z: G.me.z, k: .16 }; size(); paintBig(); el.big.querySelector('.gm-x').focus({ preventScroll: true }); return; }
    el.panel.hidden = false; el.panel.dataset.kind = what; for (const b of root.querySelectorAll(`.gm-tabs [data-do="${what}"]`)) b.setAttribute('aria-expanded', 'true');
    text(el.panel.querySelector('h2'), { garage: 'Pick a ride', phone: 'Jobs', you: 'Who are you today?', keys: 'Keys', card: 'Done' }[what]);
    el.body.replaceChildren(); ({ garage, phone, you, keys }[what] || (() => {}))(); el.body.scrollTop = 0;
    (el.body.querySelector('button') || el.panel.querySelector('.gm-x')).focus({ preventScroll: true });
  }
  function shut() {
    if (!open) return; open = G.menu = null; root.classList.remove('gm-open'); el.panel.hidden = el.big.hidden = true; big = null;
    for (const b of root.querySelectorAll('[aria-expanded="true"]')) b.setAttribute('aria-expanded', 'false'); doc.activeElement?.blur(); if (G.on) input.start();
  }
  const add = (to, html) => { to.insertAdjacentHTML('beforeend', html); return to.lastElementChild; };
  function garage() {
    for (const [kind, title] of GROUPS) {
      add(el.body, `<h3>${title}</h3>`); const list = add(el.body, '<div class="gm-rides"></div>');
      for (const f of G.fleet.filter((q) => q.kind === kind)) {
        const b = add(list, `<button type="button" data-ride="${f.id}"><img alt="" width="144" height="84" loading="lazy" src="${G.ctx.asset(`assets/game/${f.id}.webp`)}${ver}"><span>${f.name}</span></button>`);
        b.querySelector('img').addEventListener('error', (e) => { e.target.style.visibility = 'hidden'; }); if (G.ride && G.ride.id === f.id) b.setAttribute('aria-current', 'true');
      }
    }
  }
  const far = (q) => { const d = Math.hypot(q.x - G.me.x, q.z - G.me.z); return d < 950 ? `${Math.round(d / 50) * 50} m away` : `${(d / 1000).toFixed(1)} km away`; };
  function phone() {
    const M = G.parts.missions; if (!M || !M.list) { add(el.body, '<p class="gm-empty">No jobs just now.</p>'); return; }
    if (M.now) add(el.body, '<button type="button" class="gm-stop" data-do="stopjob">Stop the job in hand</button>');
    const list = add(el.body, '<ul class="gm-jobs"></ul>');
    for (const q of M.list()) { const li = add(list, `<li><button type="button"><b></b><span></span><i></i></button></li>`), b = li.firstChild; b.dataset.job = q.id; b.querySelector('b').textContent = q.title; b.querySelector('span').textContent = q.text; b.querySelector('i').textContent = [q.pay ? `₹${RUP.format(q.pay)}` : '', q.x !== undefined ? far(q) : '', q.done ? 'done before' : ''].filter(Boolean).join(' · '); }
  }
  function you() {
    const P = G.parts.character; if (!P || !P.people) { add(el.body, '<p class="gm-empty">The people are still loading.</p>'); return; }
    const box = add(el.body, '<div class="gm-who"></div>');
    for (const p of P.people) {
      const look = G.save.who === p.id ? G.save.look : 0, card = add(box, `<div class="gm-person" data-who="${p.id}"><button type="button" class="gm-pic" data-pick="${p.id}"><canvas width="1" height="1"></canvas><span></span></button><div class="gm-looks" role="group"></div></div>`);
      card.querySelector('.gm-pic span').textContent = p.name; card.querySelector('.gm-looks').setAttribute('aria-label', `Clothes for ${p.name}`);
      p.looks.forEach((l, i) => { const b = add(card.querySelector('.gm-looks'), `<button type="button" data-pick="${p.id}" data-look="${i}"></button>`); b.textContent = l.name; }); picture(card, p.id, look);
    }
    add(el.body, '<button type="button" class="gm-go" data-do="close">Go out</button>'); picked();
  }
  async function picture(card, id, look) {
    const url = await G.parts.character?.portrait?.(id, look, 360, 560).catch((e) => { console.error('portrait:', e); return null; }); if (!url || !card.isConnected || card.dataset.look && card.dataset.look !== String(look)) return;
    const img = Object.assign(new Image(), { src: url, alt: '' }); await img.decode().catch(() => {}); card.querySelector('.gm-pic').firstElementChild.replaceWith(img);
  }
  function picked() { for (const b of el.body.querySelectorAll('[data-pick]')) b.setAttribute('aria-pressed', String(b.dataset.pick === G.save.who && (b.dataset.look === undefined || +b.dataset.look === G.save.look))); }
  function pick(id, look) {
    const card = el.body.querySelector(`[data-who="${id}"]`), l = look === undefined ? (G.save.who === id ? G.save.look : +(card.dataset.look || 0)) : +look;
    card.dataset.look = l; G.parts.character.set(id, l); picked(); if (look !== undefined) picture(card, id, l);
  }
  function keys() { const dl = add(el.body, '<dl class="gm-keys"></dl>'); for (const [k, v] of ALL) add(dl, `<div><dt><kbd>${k}</kbd></dt><dd>${v}</dd></div>`); }

  const act = {
    sky: () => { shut(); G.MTL.street.leave(); }, close: shut, map: () => show('map'), garage: () => show('garage'), phone: () => show('phone'), you: () => show('you'), keys: () => show('keys'),
    enter: () => input.press('enter'), stopjob: () => { G.parts.missions?.stop?.(); shut(); },
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.do && act[d.do]) act[d.do](); else if (d.ride) { shut(); G.call(d.ride); } else if (d.job) { shut(); G.parts.missions.start(d.job); } else if (d.pick) { pick(d.pick, d.look); return; }
    if (!open) b.blur();
  });
  // in a menu the keys belong to the menu: neither the game nor the map under it hears them
  const key = (e) => {
    if (!G.on || !open || e.metaKey || e.ctrlKey || e.altKey) return; const k = e.key.toLowerCase(); e.stopImmediatePropagation();
    if (k === 'escape' || k === 'g' && open === 'garage' || k === 'm' && open === 'map' || k === 'p' && open === 'phone') { e.preventDefault(); shut(); return; }
    if (k.startsWith('arrow') && open !== 'map') {
      const all = [...el.body.querySelectorAll('button')], a = doc.activeElement?.getBoundingClientRect?.(); if (!all.includes(doc.activeElement)) return; e.preventDefault();
      const dx = (k === 'arrowright') - (k === 'arrowleft'), dy = (k === 'arrowdown') - (k === 'arrowup'), cx = a.x + a.width / 2, cy = a.y + a.height / 2; let best = null, bd = 1e9;
      for (const b of all) { const r = b.getBoundingClientRect(), x = r.x + r.width / 2 - cx, y = r.y + r.height / 2 - cy, along = x * dx + y * dy, side = Math.abs(x * dy) + Math.abs(y * dx); if (along > 6 && along + side * 2 < bd) { bd = along + side * 2; best = b; } } best?.focus();
    }
  };
  addEventListener('keydown', key, true); off(() => removeEventListener('keydown', key, true));
  on('key', (a) => { if (a === 'garage' || a === 'map' || a === 'phone') setTimeout(() => show(a)); else if (a === 'escape' && !open && doc.pointerLockElement === null) act.sky(); });

  /* ---------- the large map ---------- */
  const bc = bg.canvas; let grab = null;
  function size() { const r = bc.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); bc.width = Math.round(r.width * d); bc.height = Math.round(r.height * d); big.d = d; }
  function paintBig() { if (!big) return; const whole = map.draw(bg, bc.width, bc.height, big.x, big.z, big.k * big.d, 0, { route: G.path, marks: marks(), me: G.me, dpr: big.d * 1.2 }); if (!whole) setTimeout(() => requestAnimationFrame(paintBig), 120); }
  const world = (e) => { const r = bc.getBoundingClientRect(); return [big.x + (e.clientX - r.x - r.width / 2) / big.k, big.z + (e.clientY - r.y - r.height / 2) / big.k]; };
  bc.addEventListener('pointerdown', (e) => { grab = { x: e.clientX, y: e.clientY, far: 0 }; bc.setPointerCapture(e.pointerId); });
  bc.addEventListener('pointermove', (e) => { if (!grab || !big) return; const dx = e.clientX - grab.x, dy = e.clientY - grab.y; grab.far += Math.abs(dx) + Math.abs(dy); grab.x = e.clientX; grab.y = e.clientY; big.x -= dx / big.k; big.z -= dy / big.k; paintBig(); });
  bc.addEventListener('pointerup', (e) => {
    if (!grab || !big) return; const click = grab.far < 6; grab = null; if (!click) return; const [x, z] = world(e);
    if (G.goal && G.goal.label === 'pin' && Math.hypot(G.goal.x - x, G.goal.z - z) * big.k < 16) G.guide(null); else if (!G.parts.missions?.now) G.guide(x, z, 'pin'); else G.toast('Finish the job in hand first'); paintBig(); setTimeout(paintBig, 700); setTimeout(paintBig, 2500);
  });
  bc.addEventListener('wheel', (e) => { if (!big) return; e.preventDefault(); const [x, z] = world(e), k = clamp(big.k * Math.exp(-e.deltaY * .0015), .012, 1.2); big.x = x - (x - big.x) * big.k / k; big.z = z - (z - big.z) * big.k / k; big.k = k; paintBig(); }, { passive: false });

  /* ---------- touch ---------- */
  const base = el.stick, knob = base.firstElementChild; let thumb = null;
  const push = (e) => { if (e.pointerId !== thumb) return; const r = base.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / (R * .75), y = (e.clientY - r.top - R) / (R * .75); const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } input.stick(x, y); knob.style.transform = `translate(${x * R * .55}px, ${y * R * .55}px)`; };
  const rest = (e) => { if (e.pointerId === thumb) { thumb = null; input.stick(0, 0); knob.style.transform = ''; } };
  base.addEventListener('pointerdown', (e) => { thumb = e.pointerId; base.setPointerCapture(thumb); push(e); }); base.addEventListener('pointermove', push); base.addEventListener('pointerup', rest); base.addEventListener('pointercancel', rest);
  const PADS = { foot: [['run', 'Run'], ['jump', 'Jump', 1]], road: [['horn', 'Horn'], ['brake', 'Brake']], air: [['down', 'Down', 0, 'sink'], ['up', 'Up', 0, 'rise']], boat: [['horn', 'Horn']], train: [['horn', 'Horn']] };
  function touch(kind) {
    el.touch.replaceChildren();
    for (const [a, label, once, ic] of [['view', 'View', 1], ...PADS[kind]]) {
      const b = add(el.touch, `<button type="button">${svg(I[ic || a])}<span>${label}</span></button>`); if (once) { b.addEventListener('pointerdown', () => input.press(a)); continue; }
      const up = () => { input.hold(a, false); b.classList.remove('on'); }; b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); input.hold(a, true); b.classList.add('on'); }); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    }
  }

  /* ---------- what happens ---------- */
  function change() {
    const q = G.ride, kind = q ? q.kind : 'foot'; el.dial.hidden = !q; if (q) text(el.name, q.name); if (kind === mode) return; mode = kind; touch(kind); root.dataset.mode = kind;
    el.help.innerHTML = HELP[kind].map(([k, v]) => `<span><kbd>${k}</kbd> ${v}</span>`).join(''); el.help.classList.remove('gone'); helpT = 12;
  }
  on('ride', change);
  on('toast', ({ text: t, kind = 'info' }) => { const last = el.toasts.lastElementChild; if (last && last.textContent === t) return; const n = add(el.toasts, `<p class="${kind}"></p>`); n.textContent = t; while (el.toasts.children.length > 3) el.toasts.firstChild.remove(); setTimeout(() => n.classList.add('out'), 3200); setTimeout(() => n.remove(), 3500); });
  on('fade', (yes) => el.fade.classList.toggle('on', yes));
  on('task', (t) => {
    el.task.hidden = !t; if (!t) return; text(el.task.querySelector('h2'), t.title); text(el.task.querySelector('p'), (t.of ? `${t.done || 0} of ${t.of}. ` : '') + (t.text || ''));
    el.left.hidden = t.left === null || t.left === undefined; if (!el.left.hidden) { text(el.left, `${Math.floor(t.left / 60)}:${String(Math.floor(t.left % 60)).padStart(2, '0')}`); el.left.classList.toggle('late', t.left < 10); }
  });
  on('card', (c) => {
    show('card'); text(el.panel.querySelector('h2'), c.title); if (c.text) add(el.body, '<p class="gm-say"></p>').textContent = c.text;
    const dl = add(el.body, '<dl class="gm-rows"></dl>'); for (const [k, v] of [...(c.rows || []), ...(c.pay ? [['Earned', `₹${RUP.format(c.pay)}`]] : [])]) { const r = add(dl, '<div><dt></dt><dd></dd></div>'); r.firstChild.textContent = k; r.lastChild.textContent = v; }
    if (c.again) add(el.body, '<button type="button" class="gm-stop">Play again</button>').dataset.job = c.again; add(el.body, '<button type="button" class="gm-go" data-do="close">Carry on</button>').focus({ preventScroll: true });
  });
  on('start', () => { if (!G.save.who && G.parts.character?.people) show('you'); });

  const dpr = () => Math.min(2, devicePixelRatio || 1); let W = 0, H = 0;
  const measure = () => { const r = el.mini.parentElement.getBoundingClientRect(); W = Math.round(r.width * dpr()); H = Math.round(r.height * dpr()); if (W && (el.mini.width !== W || el.mini.height !== H)) { el.mini.width = W; el.mini.height = H; } if (big) { size(); paintBig(); } lift(); };
  // the stick and the buttons sit above the time bar, however tall that is now
  function lift() { const dock = doc.querySelector('.dock'), r = dock && dock.getBoundingClientRect(), p = root.getBoundingClientRect(); root.style.setProperty('--gm-lift', `${r && r.height && r.top < p.bottom ? Math.round(p.bottom - r.top) : 0}px`); }
  const ro = new ResizeObserver(measure); ro.observe(root); off(() => ro.disconnect()); setTimeout(measure, 400); measure(); change(); text(el.cash, RUP.format(cash));

  return {
    show, shut,
    update(dt) {
      clock += dt; if (helpT > 0 && (helpT -= dt) <= 0) el.help.classList.add('gone');
      const q = G.ride, n = G.near, v = q ? Math.round(Math.abs(q.v) * 3.6) : 0;
      if (q) { text(el.kmh, String(v)); const a = q.alt; el.alt.hidden = a === undefined; if (a !== undefined) text(el.alt.firstElementChild, String(Math.max(0, Math.round(a)))); }
      const off_ = q && (q.canExit ? q.canExit() : v < 8), say = n ? `${n.ride ? 'Get in' : 'Borrow'}: ${n.name}` : off_ && v < 2 ? 'Get out' : ''; if (el.near.hidden !== !say) el.near.hidden = !say; if (say) text(el.near.lastElementChild, say);
      if (cash !== G.save.rupees) { const d = G.save.rupees - cash; cash = Math.abs(d) < 2 ? G.save.rupees : cash + Math.sign(d) * Math.max(1, Math.round(Math.abs(d) * Math.min(1, dt * 7))); text(el.cash, RUP.format(cash)); }
      if (clock > .05 && W && !big) {
        clock = 0; const want = q ? (q.kind === 'air' || q.kind === 'plane' ? clamp(26 / (30 + (q.alt || 0) * .7 + Math.abs(q.v)), .07, .6) : clamp(.75 - Math.abs(q.v) * .013, .32, .75)) : .85; scale += (want - scale) * .08;
        map.draw(g, W, H, G.me.x, G.me.z, scale * dpr(), G.cam.yaw, { route: G.path, marks: marks(), me: G.me, dpr: dpr(), cy: H * .62 });
      }
    },
    dispose() { shut(); for (const fn of undo) fn(); map.dispose(); root.replaceChildren(); root.className = 'gm'; },
  };
}
