/* What happens after the scene is drawn: it goes into a multisampled HDR target, then ambient occlusion from its depth
   (half size, only near the ground), bloom from a small mip chain, and one last pass with tone map, grade and dither. */
import * as THREE from 'three';
import { screenTriangle } from './sky.shader.js';

const VERT = `varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const DEPTH = `uniform sampler2D tDepth; uniform vec2 uClip, uTan;
float viewZ(vec2 uv) { float d = texture2D(tDepth, uv).x; return uClip.x * uClip.y / (uClip.y - d * (uClip.y - uClip.x)); }
vec3 viewPos(vec2 uv) { float z = viewZ(uv); return vec3((uv * 2.0 - 1.0) * uTan * z, -z); }`;

const AO = `${DEPTH}
uniform vec2 uPx; uniform float uProj; varying vec2 vUv;
void main() {
  vec3 p = viewPos(vUv); float z = -p.z;
  float zk = log2(1.0 + z) / 17.0; vec2 pack = vec2(floor(zk * 255.0) / 255.0, fract(zk * 255.0));
  if (z > 4000.0) { gl_FragColor = vec4(1.0, pack, 1.0); return; }
  vec3 r = viewPos(vUv + vec2(uPx.x, 0.0)) - p, l = p - viewPos(vUv - vec2(uPx.x, 0.0));
  vec3 t = viewPos(vUv + vec2(0.0, uPx.y)) - p, b = p - viewPos(vUv - vec2(0.0, uPx.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
  float radius = clamp(z * .03, 1.0, 22.0), px = min(radius / z * uProj, 90.0);
  float a0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2831853, occ = 0.0;
  for (int i = 0; i < 6; i++) {
    float f = (float(i) + .5) / 6.0, a = a0 + float(i) * 2.399963;
    vec3 v = viewPos(vUv + vec2(cos(a), sin(a)) * f * px * uPx) - p; float len = length(v);
    occ += max(dot(v / max(len, 1e-4), n) - .1, 0.0) * clamp(2.0 - len / radius, 0.0, 1.0);
  }
  float ao = clamp(1.0 - occ / 6.0 * 2.4, 0.0, 1.0);
  gl_FragColor = vec4(mix(ao, 1.0, smoothstep(1500.0, 4000.0, z)), pack, 1.0);
}`;
const BLUR = `uniform sampler2D tSrc; uniform vec2 uPx; varying vec2 vUv;
float zOf(vec4 t) { return exp2((t.g + t.b / 255.0) * 17.0) - 1.0; }
void main() {
  float z = zOf(texture2D(tSrc, vUv)), s = 0.0, w = 0.0;
  for (int j = -2; j < 2; j++) for (int i = -2; i < 2; i++) {
    vec4 t = texture2D(tSrc, vUv + vec2(i, j) * uPx);
    float k = max(0.0, 1.0 - abs(zOf(t) - z) / (z * .03 + .4)) + .001;
    s += t.r * k; w += k;
  }
  gl_FragColor = vec4(s / w);
}`;
const DOWN = `uniform sampler2D tSrc; uniform vec2 uPx; uniform float uKnee; varying vec2 vUv;
vec3 take(vec2 o) { vec3 c = min(texture2D(tSrc, vUv + o * uPx).rgb, vec3(24.0));
  if (uKnee > 0.0) { float m = max(c.r, max(c.g, c.b)); c *= max(m - uKnee, 0.0) / max(m, 1e-4); c /= 1.0 + dot(c, vec3(.1)); } return c; }
void main() { gl_FragColor = vec4((take(vec2(0.0)) * 4.0 + take(vec2(-1.0, -1.0)) + take(vec2(1.0, -1.0)) + take(vec2(-1.0, 1.0)) + take(vec2(1.0, 1.0))) / 8.0, 1.0); }`;
const UP = `uniform sampler2D tSrc; uniform vec2 uPx; varying vec2 vUv;
void main() { vec3 c = vec3(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) c += texture2D(tSrc, vUv + vec2(i, j) * uPx).rgb * float((2 - abs(i)) * (2 - abs(j)));
  gl_FragColor = vec4(c / 16.0 * .7, 1.0); }`;
const FINAL = `uniform sampler2D tScene, tAO, tBloom; uniform float uAO, uBloom, uContrast, uAdapt; uniform sampler2D tEye; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  if (uAO > 0.0) c *= mix(1.0, texture2D(tAO, vUv).r, uAO);
  if (uBloom > 0.0) c += texture2D(tBloom, vUv).rgb * uBloom;
  if (uAdapt > 0.0) c *= 1.0 + (texture2D(tEye, vec2(.5)).r - 1.0) * uAdapt;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  vec3 o = clamp(gl_FragColor.rgb, 0.0, 1.0);
  o = mix(vec3(dot(o, vec3(.2126, .7152, .0722))), o, 1.07);
  o = mix(o, o * o * (3.0 - 2.0 * o), uContrast);
  vec2 v = vUv - .5; o *= 1.0 - .16 * smoothstep(.12, .5, dot(v, v));
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  gl_FragColor.rgb = o + (n - .5) / 255.0;
}`;

// how bright the city in view is (not the sky), on a tiny grid: r = log2 of luminance, g = counts
const METER = `uniform sampler2D tScene, tDepth; varying vec2 vUv;
void main() {
  float s = 0.0, w = 0.0;
  for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) {
    vec2 uv = vUv + (vec2(i, j) - 1.0) / vec2(72.0, 48.0);
    if (texture2D(tDepth, uv).x > .999999) continue;
    s += log2(clamp(dot(texture2D(tScene, uv).rgb, vec3(.2126, .7152, .0722)), .004, 4.0)); w += 1.0;
  }
  gl_FragColor = vec4(w > 0.0 ? (s / w + 8.0) / 10.0 : 0.0, w / 9.0, 0.0, 1.0);
}`;

/* The eye opens up in shade and closes in sun: at most a stop between the two, over a second or so, and it ignores
   small changes so walking does not make it pump. One pixel, r = how open it is, g = where it is going, b = 1 once it has
   seen something. It stays on the graphics chip: reading the brightness back held up the page for 20 ms and more.
   KEY is the metered brightness that is left as it is. */
const EYE = `uniform sampler2D tMeter, tWas; uniform float uDt;
const float KEY = 0.16;
void main() {
  float s = 0.0, w = 0.0;
  for (int j = 0; j < 16; j++) for (int i = 0; i < 24; i++) {          // the middle of the view counts most
    vec2 m = texelFetch(tMeter, ivec2(i, j), 0).rg;
    float k = m.g * (1.5 - abs(float(i) - 11.5) / 12.0) * (1.5 - abs(float(j) - 7.0) / 12.0);
    s += (m.r * 10.0 - 8.0) * k; w += k;
  }
  vec3 was = texelFetch(tWas, ivec2(0), 0).rgb;
  if (w <= 0.0) { gl_FragColor = vec4(1.0, 1.0, 0.0, 1.0); return; }
  float want = clamp(sqrt(KEY / exp2(s / w)), .85, 1.7), goal = was.g;
  if (was.b < .5 || abs(want / goal - 1.0) > .08) goal = want;
  gl_FragColor = vec4(was.b < .5 ? goal : mix(was.r, goal, 1.0 - exp(-uDt / 1.1)), goal, 1.0, 1.0);
}`;

export function makePost(renderer) {
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(), tri = new THREE.Mesh(screenTriangle()); tri.frustumCulled = false; scene.add(tri);
  const mat = (fragmentShader, uniforms, extra) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
  const u = (value) => ({ value });
  const clip = u(new THREE.Vector2()), tan = u(new THREE.Vector2()), depth = u(null);
  const ao = mat(AO, { tDepth: depth, uClip: clip, uTan: tan, uPx: u(new THREE.Vector2()), uProj: u(1) });
  const blur = mat(BLUR, { tSrc: u(null), uPx: u(new THREE.Vector2()) });
  const down = mat(DOWN, { tSrc: u(null), uPx: u(new THREE.Vector2()), uKnee: u(0) });
  const up = mat(UP, { tSrc: u(null), uPx: u(new THREE.Vector2()) }, { blending: THREE.AdditiveBlending, transparent: true });
  const out = mat(FINAL, { tScene: u(null), tAO: u(null), tBloom: u(null), uAO: u(0), uBloom: u(0.1), uContrast: u(0.14), uAdapt: u(0), tEye: u(null) });
  const meter = mat(METER, { tScene: u(null), tDepth: depth });
  const small = new THREE.WebGLRenderTarget(24, 16, { depthBuffer: false }), spot = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const eye = mat(EYE, { tMeter: u(small.texture), tWas: u(null), uDt: u(0) }); let now = spot(), was = spot(), frame = 0, looking = false;
  small.texture.minFilter = small.texture.magFilter = THREE.NearestFilter;
  function adapt(dt) {
    if (!looking) for (const t of [now, was]) { renderer.setRenderTarget(t); renderer.clear(); }   // a new view starts with fresh eyes
    if (!looking || frame % 12 === 0) { meter.uniforms.tScene.value = main.texture; pass(meter, small); }
    frame++; looking = true; [now, was] = [was, now]; eye.uniforms.tWas.value = was.texture; eye.uniforms.uDt.value = dt; pass(eye, now);
  }
  let main = null, aoA, aoB, mips = [], W = 0, H = 0, S = 0;
  const size = new THREE.Vector2();
  const free = () => { if (!main) return; main.depthTexture.dispose(); for (const t of [main, aoA, aoB, ...mips]) t.dispose(); main = null; W = H = S = 0; };
  function alloc(w, h, samples) {
    free(); W = w; H = h; S = samples;
    main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    const half = (d, type) => new THREE.WebGLRenderTarget(Math.max(1, w >> d), Math.max(1, h >> d), { type, depthBuffer: false });
    aoA = half(1, THREE.UnsignedByteType); aoA.texture.minFilter = aoA.texture.magFilter = THREE.NearestFilter; aoB = half(1, THREE.UnsignedByteType);
    mips = [2, 3, 4, 5, 6].map((d) => half(d, THREE.HalfFloatType));
  }
  const pass = (m, target) => { tri.material = m; renderer.setRenderTarget(target); renderer.render(scene, cam); };
  return {
    free,
    // look: { ao 0..1, bloom, knee, samples, contrast, adapt 0..1 (how far the eye adjusts), dt }
    render(world, camera, look) {
      renderer.getDrawingBufferSize(size); if (size.x !== W || size.y !== H || look.samples !== S) alloc(size.x, size.y, look.samples);
      renderer.setRenderTarget(main); renderer.render(world, camera);
      const auto = renderer.autoClear;
      depth.value = main.depthTexture; clip.value.set(camera.near, camera.far);
      const ty = Math.tan(camera.fov * Math.PI / 360); tan.value.set(ty * camera.aspect, ty);
      if (look.ao > 0.01) {
        ao.uniforms.uPx.value.set(1 / aoA.width, 1 / aoA.height); ao.uniforms.uProj.value = aoA.height / (2 * ty); pass(ao, aoA);
        blur.uniforms.tSrc.value = aoA.texture; blur.uniforms.uPx.value.copy(ao.uniforms.uPx.value); pass(blur, aoB);
      }
      const n = look.bloom > 0.008 ? mips.length : 0;                // by day nothing glows: skip the chain
      for (let i = 0; i < n; i++) {
        const src = i ? mips[i - 1] : main; down.uniforms.tSrc.value = src.texture; down.uniforms.uPx.value.set((i ? 1 : 2) / src.width, (i ? 1 : 2) / src.height);
        down.uniforms.uKnee.value = i ? 0 : look.knee; pass(down, mips[i]);
      }
      renderer.autoClear = false;
      for (let i = n - 1; i > 0; i--) { up.uniforms.tSrc.value = mips[i].texture; up.uniforms.uPx.value.set(1 / mips[i].width, 1 / mips[i].height); pass(up, mips[i - 1]); }
      renderer.autoClear = auto;
      out.uniforms.tScene.value = main.texture; out.uniforms.tAO.value = aoB.texture; out.uniforms.tBloom.value = mips[0].texture;
      out.uniforms.uAO.value = look.ao > 0.01 ? look.ao : 0; out.uniforms.uBloom.value = n ? look.bloom : 0;
      out.uniforms.uContrast.value = look.contrast;
      if (look.adapt > 0) adapt(look.dt); else looking = false;
      out.uniforms.uAdapt.value = look.adapt; out.uniforms.tEye.value = now.texture;
      pass(out, null);
    },
  };
}
