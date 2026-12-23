import { ATMOS } from '../atmos.js';
import { SIZE } from './rain.surface.js';

const HEAD = `
uniform float uTime, uDark, uPixel;
uniform vec4 uWind, uRain;
uniform vec2 uOrigin, uHaze;
uniform vec3 uSun, uHazeCol, uHazeSun;
uniform sampler2D tStreet;
attribute vec4 aSeed;
varying vec4 vInk, vDrop;
${ATMOS}
vec3 lightAt(float lamp) {
  vec3 bulb = lamp < 0. ? vec3(1., .56, .23) : vec3(.62, .78, 1.);
  vec3 night = vec3(.075, .098, .14) + 1.5 * abs(lamp) * bulb;
  return mix(vec3(.78, .87, .94), night, uDark) + uRain.y * vec3(.17, .23, .31);
}
`;

// The boxes wrap in world space. A drop fades before it crosses a seam, even when riding past it.
const AIR = `
void main() {
  float r = aSeed.w < .42 ? 9. : aSeed.w < .8 ? 30. : 105.;
  float seed = fract(aSeed.w * 71.3), fall = 6. + floor(5. * seed);
  vec3 drift = vec3(uWind.x, -mod(uTime, 1260.) * fall, uWind.y);
  vec3 rel = mod(aSeed.xyz * (2. * r) + drift - cameraPosition + r, 2. * r) - r;
  float dist = length(rel), h = cameraPosition.y + rel.y;
  float fade = (1. - smoothstep(.76 * r, r, dist)) * smoothstep(1.25, 3.6, dist);
  fade *= 1. - smoothstep(710., 900., h);
  vec2 uv = (cameraPosition.xz + rel.xz - uOrigin) / ${SIZE}.;
  float lamp = 0.;
  if (all(lessThan(abs(uv - .5), vec2(.5)))) {
    vec4 street = texture2D(tStreet, uv);
    fade *= smoothstep(.04, .34, h - street.r);
    lamp = street.a * (1. - smoothstep(8., 12., h - street.r));
  }
  vec3 p = mat3(viewMatrix) * rel;
  if (fade <= 0. || p.z >= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec3 v = mat3(viewMatrix) * vec3(uWind.z, -fall, uWind.w);
  vec2 line = v.xy * -p.z + p.xy * v.z;
  vec2 side = vec2(line.y, -line.x) / max(.0001, length(line));
  float width = max(.002, -p.z * uPixel * .94) * (1.12 - .038 * length(v));
  float shutter = .012 + .007 * aSeed.x;
  float opacity = (.19 + .28 * seed) * mix(1., .34, smoothstep(4., 32., dist));
  if (r > 50.) {                                             // loose veils in the distance
    shutter *= 3.7; width *= 2.6;
    opacity *= .44 * smoothstep(14., 32., dist) * (.65 + .35 * sin(dot(rel.xz + cameraPosition.xz - uWind.xy, vec2(.23, .32))));
  }
  vInk = vec4(c3dAir(lightAt(lamp), cameraPosition + rel), fade * opacity * uRain.x);
  vDrop = vec4(position.xy, 0., 0.);
  p += position.y * shutter * v;
  p.xy += position.x * width * side;
  gl_Position = projectionMatrix * vec4(p, 1.);
}`;

// A metre square per instance. Choose a new impact for each cycle, fixed to the ground as the patch moves.
const HIT = `
void main() {
  vec2 cell = mod(vec2(gl_InstanceID % ${SIZE}, gl_InstanceID / ${SIZE}) - uOrigin, ${SIZE}.);
  float t = uTime * (1.35 + aSeed.x * 1.3) + aSeed.y, age = fract(t);
  vec2 jitter = fract(aSeed.zw + floor(t) * vec2(.61803, .41421));
  vec2 at = cell + jitter;
  vec4 street = texture2D(tStreet, at / ${SIZE}.);
  float y = street.r + dot(street.gb, mod(at, .5) - .25) + .012;
  vec3 rel = vec3(uOrigin.x + at.x, y, uOrigin.y + at.y) - cameraPosition;
  float d = length(rel), fade = smoothstep(.35, 1., d) * (1. - smoothstep(16., 25., d));
  float crown = position.z;
  if (fade <= 0. || (crown > .5 && age > .31)) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec2 q = position.xy;
  if (crown < .5) {
    vec2 off = vec2(q.x, -q.y) * (.09 + .07 * aSeed.z);
    rel.xz += off; rel.y += dot(street.gb, off);
  } else {
    float s = age / .31;
    rel += vec3(viewMatrix[0].x, 0., viewMatrix[2].x) * q.x * (.015 + .052 * s);
    rel.y += (.027 + .039 * aSeed.w) * 4. * s * (1. - s) + q.y * .024;
  }
  vInk = vec4(lightAt(street.a), fade * uRain.x * (.38 + .38 * aSeed.z));
  vDrop = vec4(q, age, crown);
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * rel, 1.);
}`;

const FRAG = `
varying vec4 vInk, vDrop;
void main() {
  vec2 q = vDrop.xy; float a;
#ifdef IMPACT
  float t = vDrop.z;
  if (vDrop.w < .5) {
    float r = length(q), w = max(.035, fwidth(r));
    float ring = abs(r - .08 - .86 * t);
    a = (1. - smoothstep(.0, w, ring)) * min(1., .058 / w) * (1. - t) * .6;
  } else {
    vec2 drop = vec2(abs(q.x) - .64, q.y + .19);
    float r = min(length(drop * vec2(1.7, .76)), length((q - vec2(.08, .42)) * vec2(2., .98)));
    a = (1. - smoothstep(.04, .4, r)) * (1. - smoothstep(.08, .31, t));
  }
#else
  a = (1. - q.x * q.x) * (1. - q.y * q.y);
#endif
  gl_FragColor = vec4(vInk.rgb, a * vInk.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function drops(T, uniforms, hit) {
  const g = new T.InstancedBufferGeometry(), pos = [], idx = [];
  for (let j = 0; j <= +hit; j++) {
    const k = j * 4;
    pos.push(-1,-1,j, 1,-1,j, 1,1,j, -1,1,j);
    idx.push(k,k+1,k+2, k,k+2,k+3);
  }
  const n = hit ? SIZE * SIZE : 20000, seed = new Float32Array(4 * n);
  for (let i = 0, h = 73; i < seed.length; i++) {
    h ^= h << 13; h ^= h >>> 17; h ^= h << 5; seed[i] = (h >>> 0) / 4294967296;
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  g.setAttribute('aSeed', new T.InstancedBufferAttribute(seed, 4)); g.instanceCount = n;
  const m = new T.ShaderMaterial({ uniforms, defines: hit ? { IMPACT: 1 } : {}, transparent: true, depthWrite: false,
    vertexShader: HEAD + (hit ? HIT : AIR), fragmentShader: FRAG });
  const o = new T.Mesh(g, m); o.frustumCulled = false; o.renderOrder = hit ? 20 : 21; return o;
}
