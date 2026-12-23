/* Materials. Everything opaque in the city is ctx.material({...}): three's MeshStandardMaterial (sun, sky light, shadows,
   reflections) with places to add GLSL, the shared uniforms U and the shared air (atmos.js) already in it. */
import * as THREE from 'three';
import { ATMOS } from './atmos.js';
import { uRain, wet } from './layers/rain.weather.js';

export const U = {
  uRain,                                     // amount of monsoon rain, lightning, its direction; 0 in fair weather
  uTime: { value: 0 },                       // seconds, for waves, wind and flicker; stands still with reduced motion
  uDark: { value: 0 },                       // 0 day .. 1 night
  uWarm: { value: 0 },                       // 1 at sunrise and sunset
  uSun: { value: new THREE.Vector3(0, 1, 0) },       // towards the sun (real, may be below the horizon)
  uLight: { value: new THREE.Vector3(0, 1, 0) },     // towards the light that casts shadows (sun, or moon at night)
  uAlt: { value: 500 },                      // camera height above the ground, metres
  uSunCol: { value: new THREE.Color(1, 1, 1) }, uHazeCol: { value: new THREE.Color('#c9d3dc') }, uHazeSun: { value: new THREE.Color('#ffe2b8') },
  uHaze: { value: new THREE.Vector2(1 / 14000, 1 / 900) },   // density per metre at sea level, fall-off per metre of height
};
export const HEAD = `
uniform vec4 uRain;
uniform float uTime, uDark, uWarm, uAlt; uniform vec3 uSun, uLight, uSunCol, uHazeCol, uHazeSun; uniform vec2 uHaze;
float h11(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
`;

/* spec: {
     params            passed to MeshStandardMaterial (roughness, metalness, side, alphaTest, vertexColors, ...)
     uniforms          your own uniforms { name: { value } }
     vertexHead        GLSL before main in the vertex shader: attributes, varyings, functions
     vertex            GLSL that may change `vec3 transformed` and `vec3 objectNormal` (before the instance and model matrix)
     fragmentHead      GLSL before main in the fragment shader
     color             GLSL that sets diffuseColor (linear rgb) and may set: float roughnessFactor, float metalnessFactor,
                       vec3 emis (light given off), float ao (0..1 on sky light), and discard
     normal            GLSL that may change `vec3 normal` (view space); vWorldN is the world-space geometric normal
   }
   In fragment code vWorld (world position), vWorldN and everything in HEAD are there. Returns the material; its
   .depth is the matching shadow material (set it as mesh.customDepthMaterial when `vertex` moves things or `color` discards). */
export function material(spec) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...spec.params });
  const own = { ...U, ...spec.uniforms }, vHead = `${HEAD}\n${spec.vertexHead || ''}`;
  const begin = (s) => s.replace('#include <beginnormal_vertex>', `vec3 transformed = vec3(position);\n#include <beginnormal_vertex>\n${spec.vertex || ''}`).replace('#include <begin_vertex>', '');
  const world = `vec4 wp_ = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n wp_ = instanceMatrix * wp_;\n#endif\n vWorld = (modelMatrix * wp_).xyz;`;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, own);
    sh.vertexShader = begin(sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorld; varying vec3 vWorldN;\n${vHead}`))
      .replace('#include <project_vertex>', `${world}\nvec3 wn_ = objectNormal;\n#ifdef USE_INSTANCING\n wn_ = mat3(instanceMatrix) * wn_;\n#endif\nvWorldN = normalize(mat3(modelMatrix) * wn_);\n#include <project_vertex>`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld; varying vec3 vWorldN;\n${HEAD}\n${ATMOS}\n${spec.fragmentHead || ''}`)
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat roughnessFactor = roughness, metalnessFactor = metalness, ao = 1.0; vec3 emis = vec3(0.0);')
      .replace('#include <roughnessmap_fragment>', '').replace('#include <metalnessmap_fragment>', '')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n{ ${spec.color || ''} }\n${spec.normal ? `{ ${spec.normal} }` : ''}${wet(spec.key)}`)
      // light from the sky, half as blue: the eye allows for it, and without this every shaded street looks like slate
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\niblIrradiance = mix(vec3(dot(iblIrradiance, vec3(.21, .72, .07))), iblIrradiance, .45) * vec3(1.05, 1., .93);')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += emis;')
      .replace('#include <opaque_fragment>', 'outgoingLight = c3dAir(outgoingLight, vWorld);\n#include <opaque_fragment>')
      .replace('#include <fog_fragment>', '');
  };
  // `color` writes normal-independent values, but runs after the normal is known, so facades may use it
  m.customProgramCacheKey = () => spec.key || (spec.key = JSON.stringify([spec.vertexHead, spec.vertex, spec.fragmentHead, spec.color, spec.normal]));
  if (spec.vertex || /discard/.test(spec.color || '')) {
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: spec.params?.side ?? THREE.FrontSide });
    d.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, own);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${vHead}`)
        .replace('#include <begin_vertex>', `vec3 transformed = vec3(position); vec3 objectNormal = vec3(0.0, 1.0, 0.0);\n${(spec.depthVertex ?? spec.vertex) || ''}`);
    };
    d.customProgramCacheKey = () => `d${spec.key || m.customProgramCacheKey()}`;
    m.depth = d;
  }
  return m;
}
