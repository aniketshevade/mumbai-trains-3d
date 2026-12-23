/* The sky itself: one fragment shader, drawn as a screen triangle at infinity and, smaller, into the light probe. */
import * as THREE from 'three';
import { U, HEAD } from '../mat.js';
import { ATMOS } from '../atmos.js';
import { overcast } from './rain.weather.js';

// tileable noise for clouds, made here so there is nothing to download: r, g = value fbm, b = puffy (inverted cell) noise
export function noiseTexture(N = 256) {
  const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147001325); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
  const sm = (t) => t * t * (3 - 2 * t);
  const value = (u, v, p, s) => {
    const x = u * p, y = v * p, i = x | 0, j = y | 0, f = sm(x - i), g = sm(y - j), i1 = (i + 1) % p, j1 = (j + 1) % p;
    const a = hash(i, j, s), b = hash(i1, j, s), c = hash(i, j1, s), d = hash(i1, j1, s);
    return a + (b - a) * f + (c - a) * g + (a - b - c + d) * f * g;
  };
  const cells = (u, v, p, s) => {
    const x = u * p, y = v * p, i = x | 0, j = y | 0; let m = 2;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const cx = (i + a + p) % p, cy = (j + b + p) % p;
      m = Math.min(m, Math.hypot(i + a + hash(cx, cy, s) - x, j + b + hash(cx, cy, s + 1) - y));
    }
    return Math.max(0, 1 - m);
  };
  const data = new Uint8Array(N * N * 4);
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k += 4) {
    const u = i / N, v = j / N; let r = 0, g = 0, a = 0.5;
    for (let o = 0; o < 5; o++, a *= 0.55) { r += a * value(u, v, 8 << o, o); g += a * value(u, v, 8 << o, o + 11); }
    data[k] = Math.min(255, r / 1.02 * 255); data[k + 1] = Math.min(255, g / 1.02 * 255);
    data[k + 2] = (cells(u, v, 10, 31) * 0.62 + cells(u, v, 23, 47) * 0.38) * 255; data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true; return t;
}

const FRAG = `
${HEAD}
${ATMOS}
uniform sampler2D uNoise, uClouds; uniform vec3 uZen, uSky, uGlow, uDisc, uCloudLit, uCloudShade, uGround, uMoon;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir); float y = max(d.y, 0.0);
  vec3 sun = normalize(uSun), hz = c3dHaze(d);
  float mu = max(dot(d, sun), 0.0), up = smoothstep(-.06, .03, sun.y);
#ifdef ENV
  vec3 col = mix(hz, uZen, 1.0 - exp(-y * y / .022 - y / .3));    // the light keeps the deeper blue
  col = mix(col, uZen * .72, smoothstep(.22, .9, y));
#else
  vec3 col = mix(hz, uSky, 1.0 - exp(-y * y / .11 - y / .5));     // sea air: pale a long way up
  col = mix(col, uSky * vec3(.72, .82, .94), smoothstep(.3, .95, y));
#endif
  vec3 glow = uGlow * (pow(mu, 12.0) * .10 + pow(mu, 90.0) * .28 + pow(mu, 900.0) * .9) * up;
  col += glow;

  // the clouds, painted by sky.clouds.js
  vec4 cl = texture2D(uClouds, vec2(atan(d.z, d.x) / 6.2831853 + .5, sqrt(max(asin(min(d.y, 1.0)), 0.0) / 1.5707963)));
  float near = exp(-y / .09);
  float ci = cl.b * (1.0 - near);
  col = mix(col, mix(uCloudLit * .8, col, .3) + uGlow * pow(mu, 6.0) * .15 * up, ci);
  float c = cl.a * smoothstep(.008, .05, d.y);
  if (c > .002) {
    float lit = cl.r / cl.a, rim = cl.g / cl.a;
    vec3 cc = mix(mix(uCloudShade * .9, col, .1), uCloudLit * .92, lit);
    cc += (uGlow * 1.6 + uCloudLit * .35) * rim * up;             // silver lining
    cc = mix(cc, hz, near * .85);                                  // far ones sink into the haze
    col = mix(col, cc, c * .94);
  }
  float clear = (1.0 - c) * (1.0 - ci);
#ifndef ENV
  col += uDisc * smoothstep(.999975, .999985, dot(d, sun)) * clear * smoothstep(-.004, .004, d.y);
  if (uDark > .01) {
    vec3 s = d * 260.0, cell = floor(s);
    float h = h21(cell.xy + cell.z * 17.31);
    float star = step(.985, h) * smoothstep(.32, .06, length(fract(s) - .5)) * (.25 + 3.0 * fract(h * 91.7)) * (.8 + .2 * sin(uTime * 2.0 + h * 90.0));
    col += vec3(.55, .65, .9) * star * .6 * uDark * uDark * clear * smoothstep(.02, .16, y);
    float m = dot(d, uMoon);
    if (m > .9995) {
      vec3 r = (d - uMoon * m) * 90.0; float edge = smoothstep(.999955, .999968, m);
      col = mix(col, vec3(1.35, 1.38, 1.45) * (.72 + .5 * texture2D(uNoise, r.xy * .23 + .2).r - .12), edge * uDark * clear);
    }
    col += vec3(.10, .12, .18) * pow(max(m, 0.0), 700.0) * uDark;
  }
  if (d.y < 0.0) col = hz + glow * exp(d.y * 30.0);                 // nothing built there yet: just air
#else
  col = mix(vec3(dot(col, vec3(.21, .72, .07))), col, .62) * (1.55 + uDark * 1.6);   // bounce light: less blue and stronger than the sky looks
  col = mix(col, uGround, smoothstep(.0, -.12, d.y));              // the probe sees the lit city below
#endif
  ${overcast}
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (h21(gl_FragCoord.xy) - .5) / 255.0;
}`;

export function skyMaterials() {
  const uniforms = {
    ...U, uNoise: { value: noiseTexture() }, uMoon: { value: new THREE.Vector3(0, 1, 0) },
    uZen: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uClouds: { value: null }, uGlow: { value: new THREE.Color() }, uDisc: { value: new THREE.Color() },
    uCloudLit: { value: new THREE.Color() }, uCloudShade: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
  };
  const dome = new THREE.ShaderMaterial({
    uniforms, depthWrite: false,
    vertexShader: `varying vec3 vDir; void main() { vec4 v = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
      vDir = transpose(mat3(viewMatrix)) * (v.xyz / v.w); gl_Position = vec4(position.xy, 1.0, 1.0); }`,
    fragmentShader: FRAG,
  });
  const probe = new THREE.ShaderMaterial({
    uniforms, depthWrite: false, depthTest: false, defines: { ENV: 1 },
    vertexShader: `varying vec3 vDir; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); vDir = vec3(position.xy, 0.0); }`,
    fragmentShader: FRAG.replace('vec3 d = normalize(vDir);', 'float ph_ = vDir.x * 3.14159265, th_ = vDir.y * 1.57079633; vec3 d = vec3(cos(th_) * cos(ph_), sin(th_), cos(th_) * sin(ph_));'),
  });
  return { uniforms, dome, probe };
}
export function screenTriangle() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return g;
}
