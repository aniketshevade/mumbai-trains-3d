/* Sky and light: the dome, the sun (or moon) with its shadow box, sky light and reflections from a probe of that same
   sky, the colours of the air, exposure, and the post passes. */
import * as THREE from 'three';
import { skyMaterials, screenTriangle } from './sky.shader.js';
import { makePost } from './sky.post.js';
import { makeClouds } from './sky.clouds.js';

const RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const col = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);

/* The day by sun elevation (degrees), colours as linear light.
   sky: the blue overhead as seen; zen: the deeper blue the light is taken from; hor: the haze away from the sun; glow: the haze towards it; sun: direct light colour;
   lit, shade: cloud; gnd: light thrown up by the city (for the probe); exp: exposure */
const KEYS = [
  { el: -18, sky: col('#0a1430', .8), zen: col('#0a1430', .8), hor: col('#1d2540'), glow: col('#1d2540'), sun: col('#ff5a20'), lit: col('#262b42'), shade: col('#171c30'), gnd: col('#6c5a50', .8), exp: 1.7 },
  { el: -8, sky: col('#152452'), zen: col('#11204a'), hor: col('#283052'), glow: col('#4a3450'), sun: col('#ff5a20'), lit: col('#46405e'), shade: col('#1d223c'), gnd: col('#6c5648', .9), exp: 1.65 },
  { el: -3.5, sky: col('#3a5284'), zen: col('#26427a'), hor: col('#6c607e'), glow: col('#e0704a'), sun: col('#ff5a20'), lit: col('#d07a70'), shade: col('#3c3a5c'), gnd: col('#6a5348'), exp: 1.5 },
  { el: 0, sky: col('#56709e'), zen: col('#375c9c'), hor: col('#aa8e96'), glow: col('#ff8a3c', 1.15), sun: col('#ff6a24'), lit: col('#ffa070', 1.1), shade: col('#66587a'), gnd: col('#6a5248'), exp: 1.34 },
  { el: 4, sky: col('#6486b4'), zen: col('#426cae'), hor: col('#c3ab9e'), glow: col('#ffac5c', 1.25), sun: col('#ff9140'), lit: col('#ffc690', 1.2), shade: col('#7b7590'), gnd: col('#806a54'), exp: 1.3 },
  { el: 10, sky: col('#628cbe'), zen: col('#3f72bb'), hor: col('#c4bdb4'), glow: col('#ffd094', 1.2), sun: col('#ffbd78'), lit: col('#ffe4c0', 1.3), shade: col('#8a93ac'), gnd: col('#8e7a62'), exp: 1.12 },
  { el: 20, sky: col('#6092c6'), zen: col('#3974c2'), hor: col('#b9c5d0'), glow: col('#f8dfba', 1.15), sun: col('#ffdcae'), lit: col('#fff3e0', 1.4), shade: col('#93a3bc'), gnd: col('#a8947c'), exp: 1.04 },
  { el: 40, sky: col('#588dc6'), zen: col('#2f6cc0'), hor: col('#b4c8da'), glow: col('#e8e6de', 1.1), sun: col('#fff0dc'), lit: col('#ffffff', 1.35), shade: col('#98abc6'), gnd: col('#a89884'), exp: 1.0 },
  { el: 90, sky: col('#5287c2'), zen: col('#2a66bc'), hor: col('#b0c6dc'), glow: col('#e4eaee', 1.1), sun: col('#fff6ea'), lit: col('#ffffff', 1.35), shade: col('#9cb0cc'), gnd: col('#96887a'), exp: 1.0 },
];
const NOW = Object.fromEntries(Object.entries(KEYS[0]).map(([k, v]) => [k, v.isColor ? new THREE.Color() : 0]));
function palette(el) {
  let i = 0; while (i < KEYS.length - 2 && el > KEYS[i + 1].el) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = clamp((el - a.el) / (b.el - a.el), 0, 1);
  for (const k in NOW) { if (k === 'el') continue; if (NOW[k].isColor) NOW[k].copy(a[k]).lerp(b[k], t); else NOW[k] = a[k] + (b[k] - a[k]) * t; }
  return NOW;
}
const MOON = col('#9db2e6');
// light thrown about between walls and road, and at night by lamps and shops: [from above, from below]
const FILL = { day: [col('#e2e2e4'), col('#cca884')], night: [col('#8a7a78'), col('#8a6444')] };

// shadows fade out towards the border of their map instead of ending in a straight line
function fadeShadowEdge() {
  const c = THREE.ShaderChunk.shadowmap_pars_fragment, was = 'return mix( 1.0, shadow, shadowIntensity );';
  if (!c.includes(was)) return;
  const i = c.indexOf(was);                  // the first is getShadow (flat maps); point lights keep theirs
  THREE.ShaderChunk.shadowmap_pars_fragment = `${c.slice(0, i)}return mix( 1.0, shadow, shadowIntensity * ( 1.0 - smoothstep( 0.42, 0.5, max( abs( shadowCoord.x - 0.5 ), abs( shadowCoord.y - 0.5 ) ) ) ) );${c.slice(i + was.length)}`;
}

let sun, hemi, clouds, mats, pmrem, probe, probeRT, envRT, probeScene, flat, post;
const probedSun = new THREE.Vector3(), fitted = { x: NaN, z: 0, half: 0, map: 0, dir: new THREE.Vector3() };
const look = { ao: 0, bloom: 0, knee: 1.5, samples: 4, contrast: 0.14, meter: false };
const right = new THREE.Vector3(), upv = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), c = new THREE.Vector3();

function light(ctx) {
  const { U, time } = ctx, el = time.el, p = palette(el), mu = mats.uniforms;
  U.uHazeCol.value.copy(p.hor); U.uHazeSun.value.copy(p.glow);
  mu.uZen.value.copy(p.zen); mu.uSky.value.copy(p.sky); mu.uCloudLit.value.copy(p.lit); mu.uCloudShade.value.copy(p.shade); mu.uGround.value.copy(p.gnd);
  mu.uGlow.value.copy(p.sun).multiplyScalar(0.9);
  mu.uDisc.value.copy(p.sun).multiplyScalar(30 * smooth(-1, 1, el));
  // the engine lights from the sun above 1.5 degrees and from the moon below, so both fade to nothing at the change
  if (el > 1.5) { sun.color.copy(p.sun); sun.intensity = 4.6 * smooth(1.5, 5.5, el); }
  else { sun.color.copy(MOON); sun.intensity = 0.45 * smooth(1.5, -6, el); }
  if (ctx.layers.rain?.light?.(sun, mu)) probedSun.negate();         // rain greys the light; true: redraw the probe
  U.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity / 4.4);
  ctx.renderer.toneMappingExposure = p.exp;
  mu.uMoon.value.set(U.uLight.value.x, 0, U.uLight.value.z).normalize().multiplyScalar(Math.cos(9 * RAD)).setY(Math.sin(9 * RAD));
}

// sky light and reflections: redraw the probe only when the sun has visibly moved
function refreshProbe(ctx) {
  const s = ctx.U.uSun.value;
  if (envRT && probedSun.angleTo(s) < 1.2 * RAD) return;
  probedSun.copy(s);
  const r = ctx.renderer;
  r.setRenderTarget(probeRT); r.render(probeScene, flat); r.setRenderTarget(null);
  envRT = pmrem.fromEquirectangular(probeRT.texture, envRT);
  ctx.scene.environment = envRT.texture;
}

/* The shadow box follows the ground in view: small and sharp close up, wide from high up. It moves in whole texels and
   only when the view has left the middle of it, so shadows neither swim nor get redrawn every frame. */
function fit(ctx) {
  const { view, camera, U, quality } = ctx;
  // standing in the street a small box gives 5 cm texels round the viewer
  const eye = view.alt < 30;
  const half = eye ? 96 : 150 * 1.18 ** Math.ceil(Math.log(clamp(view.dist * 0.9, 150, 3500) / 150) / Math.log(1.18));
  const p = view.pitch * RAD, b = view.bearing * RAD, fx = Math.sin(b), fz = -Math.cos(b);
  const near = view.alt * Math.tan(clamp(view.pitch - 18.4, 0, 70) * RAD);
  const ahead = eye ? 40 : Math.min(near + half * 0.75 * Math.sin(p), view.dist * Math.sin(p) + half * 0.45);
  const x = camera.position.x + fx * ahead, z = camera.position.z + fz * ahead;
  dir.copy(U.uLight.value); if (dir.y < 0.1) { dir.y = 0.1; dir.normalize(); }
  const map = quality.shadow;
  if (half === fitted.half && map === fitted.map && fitted.dir.angleTo(dir) < 0.25 * RAD && Math.hypot(x - fitted.x, z - fitted.z) < half * 0.12) return;
  Object.assign(fitted, { x, z, half, map }); fitted.dir.copy(dir);
  const sh = sun.shadow, cam = sh.camera, texel = 2 * half / map;
  if (sh.mapSize.x !== map) { sh.mapSize.set(map, map); if (sh.map) { sh.map.dispose(); sh.map = null; } }
  // snap the centre to the light's own texel grid
  right.crossVectors(UP, dir).normalize(); upv.crossVectors(dir, right);
  c.set(x, view.target.y, z);
  const a = c.dot(right), q = c.dot(upv);
  c.addScaledVector(right, Math.round(a / texel) * texel - a).addScaledVector(upv, Math.round(q / texel) * texel - q);
  const back = half * 6 + 1500;
  sun.position.copy(c).addScaledVector(dir, back); sun.target.position.copy(c); sun.target.updateMatrixWorld();
  cam.left = cam.bottom = -half; cam.right = cam.top = half; cam.near = 1; cam.far = back * 2; cam.updateProjectionMatrix();
  sh.bias = -texel * 0.6 / (back * 2); sh.normalBias = texel * 1.6; sh.radius = 1;
  ctx.shadowsChanged();
}

/* The eye opens up in shade and closes in sun: at most a stop between the two, over a second or so, and it ignores
   small changes so walking does not make it pump. KEY is the metered brightness that is left as it is. */
const KEY = 0.16;
let eyeNow = 1, eyeGoal = 1, seen = false;
function adapt(amount, dt) {
  const L = post.level;
  if (amount <= 0 || !L) { seen = false; eyeNow = eyeGoal = 1; return 1; }
  const want = clamp((KEY / L) ** 0.5, 0.85, 1.7);
  if (Math.abs(want / eyeGoal - 1) > 0.08 || !seen) eyeGoal = want;
  eyeNow = seen ? eyeNow + (eyeGoal - eyeNow) * (1 - Math.exp(-dt / 1.1)) : eyeGoal; seen = true;
  return 1 + (eyeNow - 1) * amount;
}

export default {
  id: 'sky',
  shadowBox: fitted,                          // { x, z, half } metres: where shadows are drawn now
  get noise() { return mats.uniforms.uNoise.value; },
  get eye() { return { level: post.level, exposure: eyeNow }; },
  async init(ctx) {
    const { renderer, scene, camera } = ctx;
    fadeShadowEdge();
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    mats = skyMaterials();
    clouds = makeClouds(renderer, mats.uniforms.uNoise.value); mats.uniforms.uClouds.value = clouds.texture;
    hemi = new THREE.HemisphereLight('#fff', '#fff', 0); scene.add(hemi);
    const dome = new THREE.Mesh(screenTriangle(), mats.dome); dome.frustumCulled = false; dome.renderOrder = 1000; scene.add(dome);
    sun = new THREE.DirectionalLight('#fff', 4); sun.castShadow = true; scene.add(sun, sun.target);
    flat = new THREE.OrthographicCamera(); probeScene = new THREE.Scene();
    probe = new THREE.Mesh(screenTriangle(), mats.probe); probe.frustumCulled = false; probeScene.add(probe);
    probeRT = new THREE.WebGLRenderTarget(256, 128, { type: THREE.HalfFloatType, depthBuffer: false });
    probeRT.texture.mapping = THREE.EquirectangularReflectionMapping;
    pmrem = new THREE.PMREMGenerator(renderer); envRT = null; fitted.x = NaN;
    post = makePost(renderer);
    ctx.render = () => {
      if (!ctx.quality.post) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
      post.render(scene, camera, look);
    };
  },
  update(ctx, dt) {
    const { view, time, scene, renderer } = ctx;
    // still air under reduced motion: the sky then only changes by the hour
    const sec = ctx.reduceMotion ? Math.floor(time.sec / 3600) * 3600 : time.sec;
    clouds.draw(sec, time.sec / 3600, ctx.U.uSun.value);
    light(ctx); refreshProbe(ctx); fit(ctx);
    // down in the street: more fill in the shade, softer occlusion and contrast, and the eye adapting
    const street = smooth(90, 8, view.alt), night = time.dark;
    scene.environmentIntensity = 1 + street * (0.55 + 0.65 * night);
    hemi.color.copy(FILL.day[0]).lerp(FILL.night[0], night); hemi.groundColor.copy(FILL.day[1]).lerp(FILL.night[1], night);
    hemi.intensity = street * (0.55 + 0.05 * night);
    renderer.toneMappingExposure *= adapt(ctx.quality.post ? street * (1 - night) : 0, dt);
    look.ao = 0.85 * smooth(1500, 500, view.alt) * (1 - 0.4 * time.dark) * (1 - 0.4 * street);
    look.contrast = 0.14 - 0.1 * street;
    look.meter = street > 0 && night < 1;
    look.bloom = 0.15 * time.dark + 0.05 * time.warm;
    look.samples = ctx.quality.level > 2 ? 4 : 2;
    look.knee = 2.4 - 1.65 * time.dark;
  },
  quality(ctx) { if (!ctx.quality.post) post.free(); },
};
