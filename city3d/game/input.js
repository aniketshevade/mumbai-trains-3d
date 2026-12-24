/* One set of controls for keyboard, mouse, touch and gamepad. Everything else reads `input`, never the keys.
   Held: f, r (move, -1..1), up, down, run, brake, horn. Once: input.hit('enter') and so on is true for the frame of the press. */
const HOLD = { w: 'fwd', arrowup: 'fwd', s: 'back', arrowdown: 'back', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', q: 'sideL', e: 'sideR', shift: 'run', ' ': 'up', c: 'down', h: 'horn' };
const ONCE = { f: 'enter', ' ': 'jump', v: 'view', g: 'garage', tab: 'garage', m: 'map', p: 'phone', r: 'reset', b: 'emote', l: 'lights', escape: 'escape', enter: 'ok' };

export function makeInput(pad, on) {
  const keys = new Set(), touch = new Set(), once = new Set(), stick = { x: 0, y: 0 }; let script = null, live = false, lookX = 0, lookY = 0;
  const has = (k) => keys.has(k) || touch.has(k), ax = (a, b) => (has(a) ? 1 : 0) - (has(b) ? 1 : 0), clamp = (v) => Math.max(-1, Math.min(1, v));
  const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;

  const input = {
    f: 0, r: 0, side: 0, up: false, down: false, run: false, brake: false, horn: false, lookX: 0, lookY: 0, dragging: false, at: 0,
    hit: (a) => once.has(a),
    press(a) { once.add(a); },                                     // touch buttons and menus
    hold(a, yes) { if (yes) touch.add(a); else touch.delete(a); }, // 'up', 'down', 'run', 'brake', 'horn', 'fwd', ...
    stick(x, y) { stick.x = x; stick.y = y; },                     // x right, y down, -1..1
    look(dx, dy) { lookX += dx; lookY += dy; input.at = performance.now(); },   // degrees
    script(s) { script = s; },                                     // tests: { f, r, up, down, run, brake, press: [...] } instead of the player
    read() {
      const p = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null, dz = (v) => (Math.abs(v) < .14 ? 0 : v), b = (i) => !!(p && p.buttons[i] && p.buttons[i].pressed);
      input.f = clamp(ax('fwd', 'back') - stick.y - (p ? dz(p.axes[1]) : 0) + (p ? p.buttons[7]?.value || 0 : 0) - (p ? p.buttons[6]?.value || 0 : 0));
      input.r = clamp(ax('right', 'left') + stick.x + (p ? dz(p.axes[0]) : 0)); input.side = ax('sideR', 'sideL');
      input.up = has('up') || b(0); input.down = has('down') || b(1); input.run = has('run') || b(10); input.brake = has('brake') || has('up') || b(0); input.horn = has('horn') || b(11);
      if (p) {
        const X = dz(p.axes[2] || 0), Y = dz(p.axes[3] || 0); if (X || Y) input.look(X * 2.6, Y * 1.8);
        [[3, 'enter'], [0, 'jump'], [8, 'view'], [9, 'phone'], [12, 'garage'], [13, 'emote'], [15, 'map']].forEach(([i, a]) => { if (b(i) && !input.pads?.[i]) once.add(a); }); input.pads = p.buttons.map((q) => q.pressed);
      }
      input.lookX = lookX; input.lookY = lookY; lookX = lookY = 0;
      if (script) { Object.assign(input, { f: 0, r: 0, side: 0, up: false, down: false, run: false, brake: false, horn: false, lookX: 0, lookY: 0 }, script); for (const a of script.press || []) once.add(a); script = { ...script, press: [] }; }
    },
    done() { once.clear(); },
    start() { live = true; }, stop() { live = false; keys.clear(); touch.clear(); once.clear(); stick.x = stick.y = 0; if (document.pointerLockElement === pad) document.exitPointerLock(); },
  };

  // captured before view3d's gliding keys, the map's arrows and the app's Escape
  addEventListener('keydown', (e) => {
    if (!live || e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
    const k = e.key.toLowerCase(); if (!(k in HOLD) && !(k in ONCE)) return;
    if ((k === ' ' || k === 'enter') && e.target.closest && e.target.closest('button, a, [role="button"]')) return;    // a focused button takes these itself
    if (k === 'tab' && document.querySelector('.gm-open')) return;                                                       // inside a menu Tab moves the focus
    e.preventDefault(); e.stopImmediatePropagation(); if (k in HOLD) keys.add(HOLD[k]); if (k in ONCE && !e.repeat) { once.add(ONCE[k]); on(ONCE[k]); }
  }, true);
  addEventListener('keyup', (e) => { const k = e.key.toLowerCase(); if (k in HOLD) keys.delete(HOLD[k]); }, true);
  addEventListener('blur', () => { keys.clear(); touch.clear(); });

  // look: drag with a finger or the mouse; a plain click with a mouse locks the pointer, Escape frees it
  let drag = null;
  pad.addEventListener('pointerdown', (e) => { if (!live || drag) return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0 }; input.dragging = true; pad.setPointerCapture(e.pointerId); });
  pad.addEventListener('pointermove', (e) => {
    if (!live) return;
    if (document.pointerLockElement === pad) { input.look(e.movementX * .12, e.movementY * .1); return; }
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.far += Math.abs(dx) + Math.abs(dy); input.look(dx * .25, dy * .2);
  });
  const drop = (e) => {
    if (!drag || e.pointerId !== drag.id) return; const click = drag.far < 4 && e.type === 'pointerup' && e.pointerType === 'mouse'; drag = null; input.dragging = false;
    if (click && live && pad.requestPointerLock) { const p = pad.requestPointerLock(); if (p && p.catch) p.catch(() => {}); }
  };
  pad.addEventListener('pointerup', drop); pad.addEventListener('pointercancel', drop);
  return input;
}
