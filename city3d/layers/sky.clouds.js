/* The clouds, painted now and then into a panorama round the city (u azimuth, v square root of elevation) that the dome and
   the light probe only look up: r = how lit, g = bright edge, b = cirrus, a = cumulus cover, all but b and a times a.
   A few separate cumulus, each a heap of puffs on a flat base, standing on a ceiling 1100 m up and carried by the wind;
   far ones come out small and low by themselves. */
import * as THREE from 'three';

const N = 40, L = 26000, H = 1100;           // clouds in a square L wide that wraps, their base height
const hash = (i, s) => { let h = Math.imul(i + 1, 374761393) ^ Math.imul(s + 7, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };

const OVER = { depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
const DIR = `vec3 dirAt(vec2 uv) { float az = (uv.x - .5) * 6.2831853, el = uv.y * uv.y * 1.5707963; return vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az)); }`;

const CIRRUS = `uniform sampler2D uNoise; uniform float uT; varying vec2 vUv; ${DIR}
void main() {
  vec3 d = dirAt(vUv); vec2 q = d.xz / (d.y + .16) + vec2(uT * 1.5e-5, 0.0);
  q = mat2(.8, -.6, .6, .8) * q;
  vec2 w = texture2D(uNoise, q * .09).rg - .5;
  float streak = texture2D(uNoise, vec2(q.x * .1, q.y * .24) + w * .09).r;
  float fibre = texture2D(uNoise, vec2(q.x * .21, q.y * .9) + w * .22).g;
  float here = smoothstep(.46, .68, texture2D(uNoise, q * .045 + .31).g);     // only here and there
  float a = smoothstep(.42, .85, streak * .7 + fibre * .45 - .05) * here * smoothstep(.04, .22, d.y);
  gl_FragColor = vec4(0.0, 0.0, a * .3, 0.0);
}`;

const VERT = `attribute vec4 aAt, aBox; varying vec2 vUv; varying vec4 vAt; varying float vSeed;
void main() {
  vAt = aAt; vSeed = aBox.x;
  float az = aAt.x, el = aAt.y, tw = aAt.z;
  float wd = atan(1.5 * tw, max(cos(el) - tw * sin(el), .25));
  float e0 = max(atan(tan(max(el - .35 * tw, 0.0)) * cos(wd)), 0.0), e1 = min(el + atan(1.25 * tw), 1.5);
  vUv = vec2(az / 6.2831853 + .5 + aBox.y + position.x * wd / 6.2831853, sqrt(mix(e0, e1, position.y) / 1.5707963));
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;
const PUFFS = `uniform sampler2D uNoise; uniform vec3 uSunDir; varying vec2 vUv; varying vec4 vAt; varying float vSeed; ${DIR}
float heap(vec2 p) {
  float m = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i), a = fract(sin(vSeed * 91.3 + fi * 17.17) * 43758.55), b = fract(sin(vSeed * 47.9 + fi * 31.7) * 24634.63);
    float x = (fi / 5.0 - .5) * 1.5 + (a - .5) * .3, r = (.22 + .27 * b) * (1.0 - .45 * abs(x));
    float k = max(0.0, 1.0 - length((p - vec2(x, r * .55)) * vec2(.85, 1.1)) / r);
    m = m + k - m * k;
  }
  return m;
}
void main() {
  vec3 d = dirAt(vUv);
  float az = vAt.x, el = vAt.y;
  vec3 c = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az)), rt = vec3(-sin(az), 0.0, cos(az)), up = cross(rt, c);
  float k = dot(d, c); if (k < .3) discard;
  vec2 p = vec2(dot(d, rt), dot(d, up)) / k / vAt.z;
  vec2 q = p * .23 + vSeed * 7.31;
  vec3 n1 = texture2D(uNoise, q).rgb, n2 = texture2D(uNoise, q * 3.3 + .19).rgb;
  p += (n1.rg - .5) * .3 + (n2.rg - .5) * .09;
  float m = heap(p);
  float e = m + ((n2.b - .45) * .42 + (texture2D(uNoise, q * 9.0).g - .5) * .24) * smoothstep(.0, .2, m);   // ragged, but no crumbs
  float a = smoothstep(.04, .42, e) * smoothstep(-.015, .075, p.y + (n2.r - .5) * .05);
  if (a < .004) discard;
  vec2 s = vec2(dot(uSunDir, rt), dot(uSunDir, up)); s = normalize(s + vec2(0.0, .15));
  float behind = pow(max(dot(uSunDir, c), 0.0), 5.0);           // the sun behind it: a dark body with a burning edge
  float to = heap(p + s * .17);
  float lit = clamp(.42 + (m - to) * 1.5 + (p.y - .28) * 1.5 + (n2.b - .5) * .35, 0.0, 1.0);
  lit *= smoothstep(.0, .42, p.y) * .85 + .15;                // the flat underside stays in shade
  lit *= 1.0 - .7 * behind;
  float rim = (1.0 - smoothstep(.05, .45, e)) * behind;
  a *= vAt.w;
  gl_FragColor = vec4(lit * a, rim * a, 0.0, a);
}`;

export function makeClouds(renderer, noise) {
  const rt = new THREE.WebGLRenderTarget(3072, 512, { depthBuffer: false });
  rt.texture.wrapS = THREE.RepeatWrapping; rt.texture.generateMipmaps = false; rt.texture.minFilter = THREE.LinearFilter;
  const uniforms = { uNoise: { value: noise }, uT: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) } };
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera();
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const cirrus = new THREE.Mesh(tri, new THREE.ShaderMaterial({ uniforms, ...OVER, vertexShader: `varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0.0, 1.0); }`, fragmentShader: CIRRUS }));
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new THREE.InstancedBufferAttribute(new Float32Array(N * 8), 4), box = new THREE.InstancedBufferAttribute(new Float32Array(N * 8), 4);
  quad.setAttribute('aAt', at); quad.setAttribute('aBox', box);
  const heaps = new THREE.Mesh(quad, new THREE.ShaderMaterial({ uniforms, ...OVER, side: THREE.DoubleSide, vertexShader: VERT, fragmentShader: PUFFS }));
  cirrus.frustumCulled = heaps.frustumCulled = false; heaps.renderOrder = 1; scene.add(cirrus, heaps);
  const last = { t: -1e9, sun: new THREE.Vector3() }, was = new THREE.Color();

  // t: seconds of the day (the wind), hour: for how many there are
  return {
    texture: rt.texture,
    draw(t, hour, sun) {
      if (Math.abs(t - last.t) < .5 && last.sun.angleTo(sun) < .01) return;
      last.t = t; last.sun.copy(sun);
      // fair weather builds up through the day and dies down after dark
      const many = hour < 6 ? .5 : hour < 11 ? .65 : hour < 17 ? 1 : hour < 20 ? .8 : .55;
      const list = [];
      for (let i = 0; i < N; i++) {
        const wrap = (v) => v - Math.floor(v);
        const x = (wrap(hash(i, 1) + t * 2.4 / L) - .5) * L, z = (wrap(hash(i, 2) + t * .9 / L) - .5) * L, r = Math.hypot(x, z);
        const keep = Math.max(0, Math.min(1, (many - hash(i, 3)) * 8));
        const fade = keep * Math.max(0, Math.min(1, (r - 1600) / 900)) * Math.max(0, Math.min(1, (13000 - r) / 5000));
        if (fade <= 0) continue;
        const half = 480 + 900 * hash(i, 4) ** 1.5, base = H + 160 * (hash(i, 5) - .5);
        list.push({ r, az: Math.atan2(z, x), el: Math.atan(base / r), tw: half / Math.hypot(r, base), a: fade * (.82 + .18 * hash(i, 6)), seed: hash(i, 8) + .01 });
      }
      list.sort((a, b) => b.r - a.r);
      let n = 0;
      for (const c of list) for (const shift of [0, c.az < 0 ? 1 : -1]) {   // twice, so one across the seam is whole
        at.array.set([c.az, c.el, c.tw, c.a], n * 4); box.array.set([c.seed, shift, 0, 0], n * 4); n++;
      }
      at.needsUpdate = box.needsUpdate = true; quad.instanceCount = n;
      uniforms.uT.value = t; uniforms.uSunDir.value.copy(sun);
      renderer.getClearColor(was); const alpha = renderer.getClearAlpha();
      renderer.setClearColor(0, 0); renderer.setRenderTarget(rt); renderer.render(scene, cam);
      renderer.setRenderTarget(null); renderer.setClearColor(was, alpha);
    },
  };
}
