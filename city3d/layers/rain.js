/* The south-west monsoon. Nothing in the scene until the switch is pressed. */
import { drops } from './rain.drops.js';
import { N, SIZE, surface } from './rain.surface.js';
import { cloudTops, uRain } from './rain.weather.js';

const rain = uRain.value;
let ctx, wanted = false, phase, air, hits, tops, U, street, check, seen, probe, haze, grey;
let next, count, age, strength;
const hash = (i) => { const h = Math.sin(i * 42.137) * 43758.545; return h - Math.floor(h); };

// Called by sky after setting its fair-weather colours. Update reflections in steps, never for a flash.
function light(sun, mu) {
  const a = rain[0], dark = ctx.time.dark, { uHazeCol, uHazeSun } = ctx.U;
  sun.intensity *= 1 - .88 * a;
  sun.shadow.intensity = 1 - a;
  mu.uDisc.value.multiplyScalar((1 - a) ** 3);
  mu.uGlow.value.multiplyScalar(1 - .96 * a);
  grey.setRGB(.40 - .378 * dark, .45 - .422 * dark, .49 - .445 * dark);
  uHazeCol.value.lerp(grey, a); uHazeSun.value.lerp(grey, a);
  if (!a && !wanted) layer.light = null;
  if (a === probe || (a > 0 && a < 1 && Math.abs(a - probe) < .32)) return false;
  probe = a; return true;
}

function flash(dt) {
  rain[1] = 0;
  if (ctx.reduceMotion) return;
  age += dt; next -= dt;
  if (next <= 0 && wanted && phase === 1) {
    const h = hash(++count), angle = hash(count + 51) * 2 * Math.PI;
    age = 0; next = 33 + 48 * hash(count + 107); strength = .32 + .56 * h;
    rain[2] = Math.sin(angle); rain[3] = -Math.cos(angle);
    layer.onThunder?.(14 - 9 * h, strength);
  }
  if (age < .9) rain[1] = strength * Math.sin(Math.PI * Math.sqrt(age / .9)) ** 2;
}

function make() {
  const T = ctx.THREE;
  grey = new T.Color();
  street = new T.DataTexture(new Float32Array(N * N * 4), N, N, T.RGBAFormat, T.FloatType);
  U = { ...ctx.U, uRain, tStreet: { value: street }, uOrigin: { value: new T.Vector2() },
    uPixel: { value: 0 }, uWind: { value: new T.Vector4() } };
  air = drops(T, U, false); hits = drops(T, U, true);
  tops = cloudTops(T, { ...ctx.U, uRain, uNoise: { value: ctx.layers.sky.noise } });
}

// Thick air in the street, thinner the higher the camera: from above the city must still be seen through the rain.
function air_() {
  const a = rain[0], up = Math.min(1, Math.max(0, Math.log(Math.max(1, ctx.view.alt) / 40) / Math.log(40))), k = Math.exp(Math.log(1 / 1500) + up * Math.log(1500 / 11000));
  ctx.U.uHaze.value.set(haze.x + a * (Math.max(haze.x, k) - haze.x), haze.y * (1 - .87 * a * (1 - .8 * up)));
}

function amount(v) {
  phase = v;
  const a = rain[0] = v * v * (3 - 2 * v);
  air_();
  if (!v && !wanted) {
    rain[1] = 0; age = 1;
    if (air) ctx.scene.remove(air, hits, tops);
    layer.hidden = true;
  }
}

const layer = {
  id: 'rain', hidden: true, onThunder: null,
  get on() { return wanted; },
  get amount() { return rain[0]; },
  init(context) {
    ctx = context; wanted = false; phase = count = probe = 0; next = 36; age = 1;
    rain.fill(0); air = null; this.hidden = true; this.light = null;
  },
  set(on) {
    if (wanted === on) return;
    wanted = on;
    if (this.hidden && on) {
      if (!air) make();
      ctx.scene.add(air, hits, tops); this.hidden = false; this.light = light;
      haze = ctx.U.uHaze.value.clone(); seen = -1; check = 0;
    }
    if (ctx.reduceMotion || phase === +on) amount(+on);
  },
  update(ctx, dt) {
    if (this.hidden) return;
    if (phase !== +wanted) amount(Math.abs(+wanted - phase) <= dt / 3 + 1e-9 ? +wanted : phase + (wanted ? dt : -dt) / 3);
    if (!phase) return;
    air_(); flash(dt);
    const { camera, renderer } = ctx, p = camera.position, t = ctx.U.uTime.value;
    tops.visible = p.y > 760;
    air.visible = p.y < 900; hits.visible = air.visible && ctx.view.alt < 26;
    if (!air.visible) return;
    // Integrate the same gusts that tilt the streaks. 1260 m wraps all three boxes.
    const gust = 1.65 * Math.sin(.87 * t) + .68 * Math.sin(2.23 * t);
    const drift = -1.65 / .87 * Math.cos(.87 * t) - .68 / 2.23 * Math.cos(2.23 * t);
    U.uWind.value.set((4.6 * t + drift) % 1260, (-3.4 * t - .74 * drift) % 1260, 4.6 + gust, -3.4 - .74 * gust);
    U.uPixel.value = 2 / (Math.max(1, renderer.domElement.height) * camera.projectionMatrix.elements[5]);
    const o = U.uOrigin.value, n = ctx.scene.children.length;
    if (ctx.view.alt > 140) { o.set(1e6, 1e6); return; }
    check -= dt;
    if (Math.max(Math.abs(p.x - o.x - SIZE / 2), Math.abs(p.z - o.y - SIZE / 2)) > 6 || (check <= 0 && seen !== n)) {
      const x = Math.round(p.x), z = Math.round(p.z);
      surface(ctx, street.image.data, x, z); o.set(x - SIZE / 2, z - SIZE / 2);
      street.needsUpdate = true; seen = n; check = .4;
    }
  },
};
export default layer;
