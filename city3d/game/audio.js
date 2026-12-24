/* What the player makes heard: engines, tyres, rotor, horn, steps, small chimes. All made in the browser, nothing recorded.
   It follows the site's own Sound button (MTL.hears), so nobody is surprised by noise. */
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/* idle and top pitch of the firing note in Hz, tone, roughness, loudness; electric ones whine instead */
const VOICE = {
  bicycle: null, cart: null,
  scooter: [38, 150, 900, .5, .5], moto: [30, 170, 1100, .7, .7], auto: [26, 105, 700, .95, .65], taxi: [27, 120, 520, .35, .5], cab: [27, 125, 480, .3, .45], hatch: [27, 130, 500, .3, .45], sedan: [26, 125, 460, .25, .42], suv: [23, 105, 420, .4, .55],
  tempo: [22, 85, 520, .7, .65], truck: [15, 60, 420, .85, .8], tanker: [15, 60, 420, .85, .8], best: [16, 62, 440, .7, .75], bestdd: [90, 420, 900, .05, .3], heli: [70, 110, 1500, .3, .4], plane: [44, 98, 900, .6, .8],
  speedboat: [28, 130, 800, .7, .7], trawler: [9, 24, 380, 1, .8], ferry: [11, 30, 400, .9, .75], local: [55, 330, 700, .1, .4], aclocal: [70, 420, 900, .05, .35], metro: [90, 560, 1100, .04, .35],
};
const HORN = { bicycle: [2100, 2640, 'sine', .22], cart: [2100, 2640, 'sine', .22], scooter: [440, 445, 'square', .2], moto: [415, 420, 'square', .22], auto: [330, 336, 'square', .22], truck: [233, 294, 'sawtooth', .3], tanker: [220, 277, 'sawtooth', .3], best: [247, 311, 'sawtooth', .3], bestdd: [247, 311, 'sawtooth', .28],
  local: [370, 466, 'sawtooth', .4], aclocal: [370, 440, 'sawtooth', .4], metro: [494, 587, 'triangle', .35], speedboat: [294, 370, 'sawtooth', .28], trawler: [147, 185, 'sawtooth', .4], ferry: [131, 165, 'sawtooth', .42] };

export async function makeAudio(G) {
  let ac = null, out, noise, voice = null, step = 0, foot = 0, horn = null, quiet = null; const undo = [];
  function setup() {
    ac = new (globalThis.AudioContext || globalThis.webkitAudioContext)(); const press = ac.createDynamicsCompressor(); out = ac.createGain(); out.gain.value = 0; out.connect(press).connect(ac.destination);
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const to = (p, v, t = .06) => p.setTargetAtTime(v, ac.currentTime, t);
  function hiss(type, f, q = .7) { const s = ac.createBufferSource(), k = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; s.loop = true; k.type = type; k.frequency.value = f; k.Q.value = q; g.gain.value = 0; s.connect(k).connect(g).connect(out); s.start(); return { f: k.frequency, g: g.gain, stop: () => s.stop() }; }
  /* a firing engine: two rough waves at the firing note, chopped at half of it, through a lowpass that opens with the gas */
  function engine(id) {
    const c = VOICE[id], all = [], v = { id, wind: hiss('lowpass', 500), tyre: hiss('bandpass', 1900, 1.2), stop() { for (const s of all) s.stop(); this.wind.stop(); this.tyre.stop(); } }; if (!c) return v;
    const [lo, , tone, rough, loud] = c, lp = ac.createBiquadFilter(), g = ac.createGain(), chop = ac.createGain(), lfo = ac.createOscillator(), depth = ac.createGain(), a = ac.createOscillator(), b = ac.createOscillator(), low = ac.createGain();
    lp.type = 'lowpass'; lp.frequency.value = tone; lp.Q.value = 1.1; g.gain.value = 0; chop.gain.value = 1 - rough * .45; depth.gain.value = rough * .45; low.gain.value = .5;
    a.type = 'sawtooth'; b.type = rough > .2 ? 'square' : 'triangle'; lfo.type = 'sine'; for (const o of [a, b, lfo]) { o.frequency.value = lo; o.start(); all.push(o); }
    a.connect(chop); b.connect(low).connect(chop); lfo.connect(depth).connect(chop.gain); chop.connect(lp).connect(g).connect(out);
    Object.assign(v, { a: a.frequency, b: b.frequency, lfo: lfo.frequency, lp: lp.frequency, g: g.gain, c, loud });
    if (id === 'heli') { const m = ac.createGain(), slap = ac.createOscillator(), k = ac.createGain(); const s = ac.createBufferSource(), f = ac.createBiquadFilter(); s.buffer = noise; s.loop = true; f.type = 'lowpass'; f.frequency.value = 260; f.Q.value = 2; m.gain.value = .5; k.gain.value = .5; slap.type = 'sawtooth'; slap.connect(k).connect(m.gain); const r = ac.createGain(); r.gain.value = 0; s.connect(f).connect(m).connect(r).connect(out); s.start(); slap.start(); all.push(s, slap); v.slap = slap.frequency; v.rotor = r.gain; }
    return v;
  }
  function blip(notes, type = 'triangle', vol = .16, gap = .09, len = .16) { if (!live()) return; notes.forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * gap; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(.0008, t + len); o.connect(g).connect(out); o.start(t); o.stop(t + len + .02); }); }
  function thud(f, len, vol) { if (!live()) return; const s = ac.createBufferSource(), k = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime; s.buffer = noise; k.type = 'lowpass'; k.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + len); s.connect(k).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + len + .02); }
  function blow(yes) {
    if (yes === !!horn) return; if (!yes) { const h = horn; horn = null; to(h.g.gain, 0, .02); for (const o of h.os) o.stop(ac.currentTime + .15); return; }
    const c = HORN[G.ride?.id] || [392, 494, 'sawtooth', .22], g = ac.createGain(), k = ac.createBiquadFilter(); k.type = 'lowpass'; k.frequency.value = 2400; g.gain.value = 0; to(g.gain, c[3], .012); k.connect(g).connect(out);
    horn = { g, os: [c[0], c[1]].map((f) => { const o = ac.createOscillator(); o.type = c[2]; o.frequency.value = f; o.connect(k); o.start(); return o; }) };
  }
  const live = () => ac && G.on && G.MTL.hears && ac.state === 'running';
  const on = (t, fn) => undo.push(G.listen(t, fn));
  on('bump', (k) => thud(260 + k * 500, .12 + k * .2, .12 + clamp(k) * .4)); on('jump', () => thud(900, .06, .06)); on('land', (v) => thud(380, .12, clamp(v / 14, .05, .3)));
  on('checkpoint', () => blip([784, 1047])); on('money', ({ n }) => { if (n > 0) blip([1319, 1760], 'sine', .12, .07, .22); }); on('mission', ({ state }) => { if (state === 'won') blip([523, 659, 784, 1047], 'triangle', .16, .11, .3); else if (state === 'late') blip([440, 349], 'triangle', .14, .16, .3); }); on('photo', () => { thud(4200, .05, .25); setTimeout(() => thud(3200, .06, .2), 90); });
  on('ride', (r) => { if (r) thud(500, .12, .2); });
  // the traffic's own horns, from where they are
  const life = G.ctx.layers.life?.game; if (life) life.onHonk = (x, y, z, type) => { const d = Math.hypot(x - G.me.x, z - G.me.z); if (d < 90) blip(type === 'truck' || type === 'best' ? [233, 233] : type === 'auto' || type === 'scooter' || type === 'moto' ? [349, 349] : [415, 415], 'square', .1 / (1 + (d / 14) ** 2) + .004, .13, .11); };

  return {
    get state() { return { ac: ac && ac.state, voice: voice && voice.id, on: !!live() }; },
    update(dt) {
      const want = G.on && !!G.MTL.hears && !document.hidden; if (want && !ac) setup(); if (!ac) return;
      if (want !== quiet) { quiet = want; to(out.gain, want ? .7 : 0, .08); if (want) ac.resume(); else { blow(false); setTimeout(() => { if (!quiet) ac.suspend(); }, 500); } } if (!want) return;
      const q = G.ride, id = q ? q.id : null; if ((voice && voice.id) !== id) { voice && (voice.g && to(voice.g, 0, .05), ((v) => setTimeout(() => v.stop(), 300))(voice)); voice = q ? engine(id) : null; }
      if (voice) {
        const v = Math.abs(q.v || 0), rpm = clamp(q.rpm ?? v / 25), gas = clamp(Math.abs(q.throttle || 0)), inside = G.cam.view === 2 && !['bike', 'scooter', 'cycle', 'push'].includes(q.seat?.pose) ? .6 : 1;
        if (voice.g) { const [lo, hi, tone] = voice.c, f = lo + (hi - lo) * rpm; to(voice.a, f); to(voice.b, f * .5); to(voice.lfo, f * .25 + 2); to(voice.lp, (tone * (.55 + rpm * 1.2 + gas * .9)) * inside); to(voice.g, voice.loud * (.1 + rpm * .13 + gas * .11) * (id === 'heli' ? clamp(rpm * 1.4) : 1)); }
        if (voice.rotor) { to(voice.slap, 2 + rpm * 15); to(voice.rotor, clamp(rpm * 1.2) * (.55 + gas * .2)); }
        to(voice.wind.f, 260 + v * 26); to(voice.wind.g, clamp(v / 45) ** 1.5 * .3 * inside); const skid = clamp(q.skid || 0); to(voice.tyre.f, 1500 + skid * 700); to(voice.tyre.g, skid > .15 ? skid * .16 : 0, .03);
      } else if (!G.me.air && G.me.v > .3) { foot += G.me.v * dt; const len = G.me.v > 3.2 ? 1.15 : .74; if (foot > len) { foot -= len; step++; thud(G.me.v > 3.2 ? 720 : 520, .07, (step % 2 ? .085 : .07) * (G.me.v > 3.2 ? 1.6 : 1)); } }
      blow(!!(q && q.horn));
    },
    dispose() { for (const fn of undo) fn(); if (life) life.onHonk = null; voice?.stop(); ac?.close(); ac = null; },
  };
}
