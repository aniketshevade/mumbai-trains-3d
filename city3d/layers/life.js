// Life on the ground and on the water: traffic keeping left on the baked roads, parked vehicles, people, stalls, boats,
// cranes. A vehicle's place is a pure function of the clock (U.uTime), worked out each frame for the lanes in view (except
// round the player of the street game, where it can be held back: life.game.js);
// after dark the far ones are points of white (coming) and red (going). U.uTime stands still with reduced motion.
import * as THREE from 'three';
import { People } from './life.people.js';
import { Stalls } from './life.stalls.js';
import { TYPES, LEVELS, boatGeo, craneGeo } from './life.models.js';
import { makeTraffic } from './life.game.js';

const workerURL = new URL('./life.worker.js', import.meta.url), ROUND = 45, BLOCK = 4, CELL = 1.5;   // ROUND: metres within which walkers step round things; CELL as in the worker
const NEAR = 420, MID = 2200, LIGHTS = 6000, PEOPLE = 300, TILES = 2600, NEAR_CAP = 260, BOX_CAP = 6000, LIGHT_CAP = 9000, B = 250;
const HOURS = [[0, .2], [3, .08], [5, .16], [7, .6], [9, 1], [11, .85], [14, .72], [17, .9], [19, 1], [21, .75], [23, .38], [24, .2]];
const lin = (hex) => new THREE.Color(hex).toArray();
const hash = (a, b) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return (h ^ h >>> 16) >>> 0; };

// what is on the road: a share of each type in the island city and north of it (no autos in the island city)
const MIX = {
  //       taxi cab hat sed suv auto moto scoot tempo truck tanker best best2 cart
  island: [15, 11, 18, 14, 14, 0, 13, 8, 2.5, 2, .5, 1.6, .5, .4],
  suburb: [1.5, 9, 17, 11, 12, 19, 15, 8, 3.5, 3, 1, 1.4, .1, .2],
  highway: [2, 12, 17, 13, 16, 8, 12, 4, 4, 9, 2.5, 1.2, 0, 0],
};
const table = (w) => { const sum = w.reduce((a, b) => a + b, 0), t = new Uint8Array(512); let k = 0, acc = w[0]; for (let i = 0; i < 512; i++) { while ((i + .5) / 512 * sum > acc) acc += w[++k]; t[i] = k; } return t; };
const PAINT = {
  white: ['#e6e4dc', '#d9d8d2', '#c9cbcc'],
  car: ['#e6e4dc', '#e9e8e3', '#d9d8d2', '#e6e4dc', '#b9bcbf', '#aeb2b6', '#b9bcbf', '#8d9094', '#6d7075', '#4c4f55', '#26282c', '#7e1f1c', '#9c2a22', '#1f3f6e', '#c9c3b4', '#6b4a36'],
  cab: ['#e6e4dc', '#e9e8e3', '#e6e4dc', '#d9d8d2', '#b9bcbf'],
  goods: ['#e6e4dc', '#c2561f', '#2a5d9c', '#d5a414', '#3f7a4a'],
  two: ['#17181a', '#26282c', '#7e1f1c', '#1f3f6e', '#8d9094', '#e6e4dc'],
};
const PAINTS = [PAINT.white, PAINT.cab, PAINT.car, PAINT.car, PAINT.car, PAINT.white, PAINT.two, PAINT.two, PAINT.goods, PAINT.goods, PAINT.goods, PAINT.white, PAINT.white, PAINT.white].map((p) => p.map(lin));
// the far box of each type: length, width, height, body colour, upper colour (null: the paint / dark glass)
const BOX = [[3.7, 1.62, 1.5, '#17181a', '#e8b400'], [4.15, 1.72, 1.48], [3.7, 1.62, 1.5], [4.4, 1.74, 1.45], [4.35, 1.82, 1.8], [2.6, 1.32, 1.75, '#17181a', '#e8b400'], [1.9, .6, 1.4, null, '#4a4a50'], [1.8, .6, 1.4, null, '#4a4a50'],
  [3.9, 1.6, 1.8, null, '#1d5fb4'], [7.5, 2.4, 2.8, null, '#8a7a60'], [7.5, 2.3, 2.9, null, '#b9bcc0'], [10.4, 2.55, 2.9, '#b21f1b', '#b21f1b'], [10.4, 2.55, 4.4, '#b21f1b', '#b21f1b'], [3, 1.3, 1.3, '#7a5a3a', '#b49a66']];
const SHIRT = ['#e6e3da', '#9db7d6', '#2f4a73', '#7c2f2c', '#d9a23a', '#3d6b52', '#b9b3a6', '#31343a', '#c96f8a', '#eae7df', '#5d86b0'].map(lin);

// number plates: a 5x7 letter table (0-9, then A-Z without I and O), one int for rows 0-3 and one for rows 4-6
const GLYPHS = ('0:ehjlphe 1:4c4444e 2:eh1248v 3:v2421he 4:26aiv22 5:vgu11he 6:68guhhe 7:v124888 8:ehhehhe 9:ehhf12c A:ehhvhhh B:uhhuhhu C:ehggghe D:sihhhis E:vgguggv F:vgguggg G:ehgnhhf '
  + 'H:hhhvhhh J:72222ic K:hikokih L:ggggggv M:hrllhhh N:hhpljhh P:uhhuggg Q:ehhhlid R:uhhukih S:fgge11u T:v444444 U:hhhhhhe V:hhhhha4 W:hhhllla X:hha4ahh Y:hhha444 Z:v1248gv').split(' ').map((g) => { const r = [...g.slice(2)].map((c) => parseInt(c, 32)); return `ivec2(${r[0] | r[1] << 5 | r[2] << 10 | r[3] << 15}, ${r[4] | r[5] << 5 | r[6] << 10})`; });
const PLATE_GLSL = `const ivec2 GL[${GLYPHS.length}] = ivec2[${GLYPHS.length}](${GLYPHS.join(', ')});
const int PX[10] = int[10](0, 6, 15, 21, 30, 36, 45, 51, 57, 63), DIST[8] = int[8](1, 2, 3, 4, 43, 46, 47, 48);
float plateInk(vec2 g, float seed) {                          // g in letter cells: 68 across, 7 down
  if (g.x < 0.0 || g.x >= 68.0 || g.y < 0.0 || g.y >= 7.0) return 0.0;
  int x = int(g.x), y = int(g.y), i = 0;
  for (int k = 1; k < 10; k++) if (x >= PX[k]) i = k;
  int cx = x - PX[i]; if (cx > 4) return 0.0;
  int d = DIST[int(h21(vec2(seed, 3.7)) * 7.99)], c;
  if (i == 0) c = 21; else if (i == 1) c = 17;                // M H
  else if (i == 2) c = d / 10; else if (i == 3) c = d % 10;
  else if (i < 6) c = 10 + int(h21(vec2(seed, float(i) * 7.3)) * 23.99);
  else c = int(h21(vec2(seed + 11.0, float(i) * 5.1)) * 9.99);
  int row = y < 4 ? (GL[c].x >> (y * 5)) : (GL[c].y >> ((y - 4) * 5));
  return float((row >> (4 - cx)) & 1);
}
float seam(float d) { float w = max(fwidth(d), 1e-5); return (1.0 - smoothstep(.004, .004 + w, abs(d))) * min(1.0, .014 / w); }`;

// road vehicles have their own material. aAnim = (metres driven, hash + .25 braking or .5 parked, 0); see life.models.js for aLamp
const VEHICLE = {
  // 'transparent' only so the contact shade can be soft: it puts vehicles after the road (renderOrder 10). Depth is still
  // written and everything else has alpha 1; forceSinglePass keeps it one draw a mesh
  key: 'life-vehicle-3', params: { roughness: .55, side: THREE.DoubleSide, transparent: true, forceSinglePass: true },
  vertexHead: `attribute vec3 aCol, aTint, aTint2, aAnim; attribute float aPaint, aLamp; attribute vec4 aW;
varying vec3 vCol, vInfo, vObj, vEye, vON; varying float vLamp, vSeed, vBrake, vParked, vDist; varying vec2 vBand, vCar;`,
  vertex: `
vCol = aPaint > 1.5 ? aTint2 : aPaint > .5 ? aTint : aCol; vInfo = aCol; vLamp = aLamp; vBand = aW.zw; vCar = aW.xy;
float fl = fract(aAnim.y); vSeed = floor(aAnim.y); vBrake = step(.2, fl) * step(fl, .3); vParked = step(.4, fl);
if (aW.x > 0.0) {                                           // the wheels turn with the road
  float a = aAnim.x / aW.x, c = cos(a), s = sin(a); vec2 q = vec2(transformed.x - aW.y, transformed.y - aW.x);
  transformed.xy = vec2(aW.y + q.x * c + q.y * s, aW.x - q.x * s + q.y * c);
  objectNormal.xy = vec2(objectNormal.x * c + objectNormal.y * s, objectNormal.y * c - objectNormal.x * s);
}
vObj = transformed; vON = objectNormal;
mat3 cIm = mat3(instanceMatrix); vec3 toCam = cameraPosition - (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
vDist = length(toCam); vEye = vec3(dot(toCam, cIm[0]) / dot(cIm[0], cIm[0]), dot(toCam, cIm[1]) / dot(cIm[1], cIm[1]), dot(toCam, cIm[2]) / dot(cIm[2], cIm[2]));
// riders are not on parked ones, and only some carry a second person or a load
if (aLamp > 19.5 && aLamp < 25.0 && (vParked > .5 || (aLamp > 21.5 && h11(vSeed * .731) > .34))) transformed = vec3(0.0);
if (aLamp > 12.5 && aLamp < 13.5 && h11(vSeed * .531 + 2.0) > .55) transformed = vec3(0.0);   // a roof carrier on a share of taxis
// contact shade: the flat fan life adds under each model (made a little wider here), and the discs under the tyres
if (aLamp < .5 && position.y < .025 && aCol.b > .0135 && abs(aCol.r - .012) < .001) { vLamp = 30.0; vInfo = vec3(step(.001, abs(position.x) + abs(position.z)), 0.0, 0.0); transformed.xz *= vec2(1.12, 1.24); }
vObj = transformed;`,
  fragmentHead: `varying vec3 vCol, vInfo, vObj, vEye, vON; varying float vLamp, vSeed, vBrake, vParked, vDist; varying vec2 vBand, vCar;
${PLATE_GLSL}
float boxIn(vec2 p, vec2 c, vec2 r) { vec2 d = abs(p - c) - r; return 1.0 - step(0.0, max(d.x, d.y)); }
float headIn(vec2 p, vec2 c, float r) { return 1.0 - step(r, length((p - c) * vec2(1.15, .95))); }`,
  color: `
if (vBand.x + vBand.y > 0.0) {                               // cross-fade between levels by screen door
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  float lo = vBand.x > 0.0 ? smoothstep(vBand.x * .93, vBand.x * 1.07, vDist) : 1.0, hi = vBand.y > 0.0 ? smoothstep(vBand.y * .93, vBand.y * 1.07, vDist) : 0.0;
  if (n >= lo || n < hi) discard;
}
int k = int(vLamp + .5); float hs = h11(vSeed * .37 + 1.0);
diffuseColor.rgb = vCol; roughnessFactor = .6; metalnessFactor = .02;
float dust = smoothstep(.9, .2, vObj.y + .14 * vnoise(vObj.xz * 4.0 + vSeed)) * (.35 + .65 * vnoise(vObj.xz * 6.0 + vObj.y * 4.0 + vSeed));
dust *= .85 + .3 * step(.62, vnoise(vObj.xy * 55.0 + vObj.z * 31.0)) * step(vDist, 18.0);   // splashed grit
if (k == 30) {                                                // shade on the road: no light of its own, only how much it hides
  diffuseColor = vec4(0.0, 0.0, 0.0, .9 * (1.0 - smoothstep(.55, 1.02, vInfo.x))); metalnessFactor = 1.0; roughnessFactor = 1.0; ao = 0.0;
}
else if (k == 12) {                                           // the number plate
  float w = vInfo.y; vec2 uv = vec2(-vObj.z * sign(vON.x) / w + .5, (vObj.y - vInfo.x) / .12 + .5);
  vec2 g = vec2((uv.x - .05) / .9 * 68.0, (.83 - uv.y) / .66 * 7.0), px = vec2(dFdx(g.x), dFdx(g.y)) * .25, py = vec2(dFdy(g.x), dFdy(g.y)) * .25;
  float wide = max(length(vec2(px.x, py.x)), length(vec2(px.y, py.y))) * 4.0, sd = floor(vSeed + .5);
  float ink = .25 * (plateInk(g + px + py, sd) + plateInk(g + px - py, sd) + plateInk(g - px + py, sd) + plateInk(g - px - py, sd));
  ink = mix(.3 * boxIn(uv, vec2(.5), vec2(.45, .31)), ink, 1.0 - smoothstep(1.2, 2.3, wide));
  float frame = (1.0 - boxIn(uv, vec2(.5), vec2(.475, .42))) * (1.0 - smoothstep(.05, .14, fwidth(uv.y)));
  vec3 base = vInfo.z > .5 ? vec3(.82, .48, .004) : vec3(.66, .66, .63);
  diffuseColor.rgb = mix(mix(base, vec3(.012), ink), vec3(.035), frame) * (1.0 - .25 * dust); roughnessFactor = .5;
}
else if (k == 6) {                                                // paint under a clear coat: some faded, all dusty below
  roughnessFactor = .24; metalnessFactor = .18;
  if (hs < .16) { diffuseColor.rgb = mix(vCol, vec3(dot(vCol, vec3(.33))) * 1.1 + .035, .34); roughnessFactor = .55; metalnessFactor = .04; diffuseColor.rgb *= .9 + .2 * vnoise(vObj.xz * 3.0 + vSeed); }
  float m = dust * (.3 + .6 * h11(vSeed + 9.0)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .15, .1), m); roughnessFactor = mix(roughnessFactor, .85, m);
  if (vDist < 16.0 && vObj.y < 1.1) {                         // a few long thin scratches, low on the body
    float t = (vObj.y - vObj.x * .09 - vObj.z * .05) * 38.0, row = floor(t), f = fwidth(t);
    float sc = (1.0 - smoothstep(.04, .04 + f, abs(fract(t) - .5))) * step(.8, vnoise(vec2(vObj.x * 3.5 + vObj.z * 3.5, row * 7.7 + vSeed))) * step(h21(vec2(row, vSeed)), .14) * (1.0 - smoothstep(.2, .7, f));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.34, .33, .31), sc * .35); roughnessFactor = mix(roughnessFactor, .7, sc);
  }
  if (vCar.x < -.5 && vDist < 32.0) {                         // shut lines: doors, sill, bonnet and boot
    float high = step(20.0, -vCar.x - 8.0), cowl = -vCar.x - 8.0 - high * 20.0, mid = (floor(vCar.y) - 500.0) / 100.0, rear = fract(vCar.y) * 16.0 - 8.0;
    float x = vObj.x, y = vObj.y, z = vObj.z, line = 0.0, y0 = high > .5 ? .82 : .31, y1 = high > .5 ? 1.93 : 1.1;
    if (abs(vON.z) > .55) {
      float third = mid - .92 > rear + .3 ? mid - .92 : -99.0;
      float doors = max(seam(x - cowl + .12), max(seam(x - mid - .04), seam(x - third)));
      line = max(doors * step(y0, y) * step(y, y1), seam(y - y0) * step(max(rear + .35, mid - .92), x) * step(x, cowl - .12));
    }
    if (vON.y > .6 && high < .5 && y < 1.15) {                // on the flat of the bonnet and boot lid
      float az = abs(z) - .57;
      line = max(line, max(seam(az) * step(cowl + .04, x), seam(x - cowl - .04) * step(az, 0.0)));
      line = max(line, max(seam(az) * step(x, rear - .03), seam(x - rear + .03) * step(az, 0.0)));
    }
    if (vON.x < -.7 && high < .5) line = max(line, max(seam(abs(z) - .57) * step(.56, y) * step(y, 1.0), seam(y - .56) * step(abs(z), .57)));
    diffuseColor.rgb *= 1.0 - .88 * line; roughnessFactor = mix(roughnessFactor, .8, line); metalnessFactor *= 1.0 - line;
  }
} else if (k == 7) { roughnessFactor = .28; metalnessFactor = .75; }
else if (k == 8) {                                            // rubber and black plastic; tyre walls have raised rings
  roughnessFactor = .85; diffuseColor.rgb = mix(vCol, vec3(.16, .125, .09), dust * .5);
  if (vCar.x > 0.0 && abs(vON.z) > .25 && vDist < 25.0) { float d = length(vObj.xy - vec2(vCar.y, vCar.x)) / vCar.x; diffuseColor.rgb *= 1.0 + 1.5 * max(seam((d - .77) * vCar.x), seam((d - .9) * vCar.x)); }
}
else if (k == 13) { roughnessFactor = .4; metalnessFactor = .6; }
else if (k == 9) {                                            // canvas: sagging folds, seams stitched along the edges
  float fold = sin(vObj.x * 9.0 + 4.0 * vnoise(vObj.xz * 2.5 + vSeed) + vObj.y * 5.0);
  roughnessFactor = .92; diffuseColor.rgb = vCol * (.84 + .2 * vnoise(vObj.xz * 9.0 + vObj.y * 7.0) + .1 * fold * fold * fold);
  if (vDist < 20.0) {
    float along = abs(vON.z) > .7 ? vObj.x : vObj.x + vObj.z, dash = step(fract(along * 28.0), .62);
    float st = max(seam(abs(vObj.z) - .5) * step(.5, vON.y), max(seam(vObj.y - 1.68), seam(vObj.y - .92)) * step(vON.y, .5));
    diffuseColor.rgb *= 1.0 - .55 * st * dash; diffuseColor.rgb *= 1.0 - .2 * dust;
  }
}
else if (k == 1 || k == 2) {                                  // lamps: a pattern set a little behind the lens
  vec3 p = vObj + normalize(vObj - vEye) * .035; float soft = 1.0 - smoothstep(.006, .02, fwidth(p.y) + fwidth(p.z));
  if (k == 1) {
    float flute = mix(.5, smoothstep(-.6, .6, sin(p.z * 210.0)), soft), bowl = vnoise(p.zy * 26.0 + 3.0);
    diffuseColor.rgb = vCol * (.35 + .5 * flute + .45 * bowl); roughnessFactor = .07; metalnessFactor = .7;
    emis = vec3(1.0, .92, .75) * uDark * 5.0 * (1.0 - vParked) * (.75 + .5 * flute);
  } else {
    float band = mix(.6, step(.3, fract(p.y * 24.0)), soft), prism = mix(.5, step(.5, fract((p.y + p.z) * 60.0)), soft);
    diffuseColor.rgb = vCol * (.45 + .6 * band + .35 * prism * band); roughnessFactor = .08; metalnessFactor = .25;
    emis = vec3(1.0, .035, .008) * ((1.0 - vParked) * uDark * 2.0 + vBrake * (1.4 + uDark * 3.0)) * (.25 + .75 * band);
  }
}
else if (k == 3 || k == 4) {                                  // glass: the seats and people behind it, the sky on it
  vec3 rd = vObj - vEye; float sill = vInfo.y; vec3 inner = vec3(.012, .014, .017);
  float lit = k == 4 ? 1.0 : 0.0, body = 0.0, skin = 0.0, open = 0.0;
  if (abs(vON.x) > abs(vON.z)) {                              // through the screen
    vec3 q = vObj + rd * clamp((vInfo.x - vObj.x) / rd.x, 0.0, 3.0); vec2 p = vec2(q.z, q.y - sill);
    if (k == 3) {
      float on = 1.0 - vParked;
      skin = headIn(p, vec2(.34, .34), .11) * on; body = max(boxIn(p, vec2(.34, .08), vec2(.2, .15)) * on, max(boxIn(p, vec2(-.34, .07), vec2(.16, .19)), boxIn(p, vec2(.34, .07), vec2(.13, .17))));
    } else { float z = mod(p.x, .5) - .25; skin = headIn(vec2(z, p.y), vec2(0.0, .46), .12); body = boxIn(vec2(z, p.y), vec2(0.0, .18), vec2(.17, .2)); }
    open = step(.2, p.y);
  } else {                                                    // through the side windows
    vec3 q = vObj + rd * clamp(-vObj.z / rd.z, 0.0, 3.0); vec2 p = vec2(q.x - vInfo.x, q.y - sill);
    if (k == 3) {
      skin = headIn(p, vec2(.02, .34), .11) * (1.0 - vParked);
      body = max(boxIn(p, vec2(.0, .08), vec2(.15, .15)) * (1.0 - vParked), max(boxIn(p, vec2(-.23, .08), vec2(.07, .22)), boxIn(p, vec2(-.98, .08), vec2(.14, .2))));
    } else {
      float u = mod(q.x, .76) - .38, seat = floor(q.x / .76), here = step(h21(vec2(seat, vSeed)), .7);
      skin = headIn(vec2(u, p.y), vec2(.02, .48), .12) * here; body = max(boxIn(vec2(u, p.y), vec2(-.16, .16), vec2(.07, .22)), boxIn(vec2(u, p.y), vec2(.04, .2), vec2(.16, .18)) * here);
    }
    open = step(.14, p.y);
  }
  vec3 see = vec3(.075, .095, .115) * (1.0 - uDark);             // out through the far side
  vec3 col = mix(inner, see, open);
  if (lit > .5) col = mix(vec3(.02, .022, .025), vec3(.09, .085, .07), open);
  col = mix(col, vec3(.022, .022, .027), body * .85); col = mix(col, vec3(.06, .036, .026), skin * .85);
  diffuseColor.rgb = col; roughnessFactor = .06; metalnessFactor = 0.0;
  vec3 V = normalize(cameraPosition - vWorld), Nw = normalize(vWorldN); if (dot(Nw, V) < 0.0) Nw = -Nw;
  vec3 R = reflect(-V, Nw); float fr = .07 + .93 * pow(1.0 - clamp(dot(Nw, V), 0.0, 1.0), 4.0);
  vec3 sky = R.y > 0.0 ? mix(uHazeCol, vec3(.2, .38, .68), smoothstep(.0, .6, R.y)) : mix(uHazeCol * .45, vec3(.04, .038, .035), smoothstep(0.0, .2, -R.y));
  sky *= .85 + .3 * vnoise(vec2(atan(R.z, R.x) * 9.0, R.y * 5.0));
  emis = sky * fr * .75 * (1.0 - uDark * .92);
  if (lit > .5) emis += vec3(1.0, .82, .52) * uDark * (body + skin > .5 ? .18 : mix(.45, 1.15, open));
}
else if (k == 5) { roughnessFactor = .3; emis = vCol * uDark * 1.8 * (1.0 - vParked * .8); }
else if (k == 21 || k == 23) { float c = h11(vSeed + float(k)); diffuseColor.rgb = c < .45 ? vec3(.012) : c < .62 ? vec3(.62, .61, .58) : c < .76 ? vec3(.35, .015, .01) : c < .88 ? vec3(.02, .06, .2) : vec3(.12, .125, .13); roughnessFactor = .22; metalnessFactor = .1; }
else if (vCol.r + vCol.g + vCol.b > .05) diffuseColor.rgb = mix(vCol, vec3(.2, .15, .1), dust * .25);`,
  normal: `
if (int(vLamp + .5) == 6 && h11(vSeed + 3.0) < .28 && vDist < 45.0) {          // a dent in some
  vec3 c = vec3((h11(vSeed + 4.0) - .5) * 3.2, .5 + .2 * h11(vSeed + 5.0), (h11(vSeed + 6.0) < .5 ? -.8 : .8));
  vec3 d = (vObj - c) * vec3(1.0, 1.7, 1.0); float h = -.035 * exp(-dot(d, d) / .035);
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1);
  normal = normalize(abs(det) * normal - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2));
}`,
};

const MAT_HEAD = `attribute vec3 aCol, aTint, aTint2, aAnim; attribute float aPaint, aLamp, aLimb, aPivot; varying vec3 vCol; varying float vLamp;`;
const MOVE = `
if (aLimb > .5) {                                           // the walk: legs swing from the hip, arms against them
  float side = mod(aLimb, 2.0) > .5 ? 1.0 : -1.0, arm = aLimb > 2.5 ? -.8 : 1.0;
  float a = sin(uTime * aAnim.y + aAnim.x) * .55 * side * arm * aAnim.z, c = cos(a), s = sin(a), y = transformed.y - aPivot;
  transformed = vec3(transformed.x * c - y * s, aPivot + transformed.x * s + y * c, transformed.z);
}
if (aAnim.z < -.5) transformed.y += sin(uTime * .9 + aAnim.x + transformed.x * .03) * .09;   // boats ride the swell
else if (aAnim.z > .5) transformed.y += abs(sin(uTime * aAnim.y + aAnim.x)) * .035;`;

export default {
  id: 'life',
  async init(ctx) {
    this.ctx = ctx; this.tiles = new Map(); this.loading = 0; this.frame = 0;
    ctx.pending++;
    const get = (p) => fetch(ctx.asset(p)).then((r) => (r.ok ? r.json() : null));
    const [spots, roads] = await Promise.all([get('data/3d/life/spots.json'), get('data/3d/roads/index.json')]); ctx.pending--;
    this.spots = spots; this.have = new Set(roads ? roads.tiles : []);
    this.noAuto = ctx.geo.toLocal(72.86, 19.047)[1];
    this.tables = Object.fromEntries(Object.entries(MIX).map(([k, v]) => [k, table(v)]));
    this.group = new THREE.Group(); this.group.name = 'life'; ctx.scene.add(this.group);
    const mat = ctx.material({
      key: 'life-solid', params: { roughness: .55, side: THREE.DoubleSide },
      vertexHead: MAT_HEAD, vertex: `vCol = aPaint > 1.5 ? aTint2 : aPaint > .5 ? aTint : aCol; vLamp = aLamp;\n${MOVE}`,
      fragmentHead: 'varying vec3 vCol; varying float vLamp;',
      color: `
diffuseColor.rgb = vCol; roughnessFactor = .5; metalnessFactor = .05;
if (vLamp > .5) {
  if (vLamp < 1.5) emis = vec3(1.0, .92, .75) * uDark * 5.0;
  else if (vLamp < 2.5) emis = vec3(1.0, .04, .01) * uDark * 3.5;
  else if (vLamp < 3.5) { roughnessFactor = .08; metalnessFactor = .35; emis = vec3(.9, .7, .45) * uDark * .06; }
  else if (vLamp < 4.5) { roughnessFactor = .2; emis = vec3(1.0, .83, .55) * uDark * .9; }
  else emis = vec3(1.0, .86, .6) * uDark * 4.0;
}`,
    });
    const vmat = ctx.material(VEHICLE);
    const inst = (geo, cap, { shadow = false, anim = true, tints = true, use = mat } = {}) => {
      const g = geo.clone(); g.userData = { shared: true };
      const m = new THREE.InstancedMesh(g, use, cap), add = (name) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); };
      add('aTint'); add('aTint2'); add('aAnim'); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0; m.visible = false; m.frustumCulled = false; m.receiveShadow = true; m.castShadow = shadow; m.customDepthMaterial = use.depth; m.userData.cap = cap; this.group.add(m); return m;
    };
    // vehicles: three levels each (some share their far one), each with a dark patch under it (moving things do not redraw the shadow map)
    const car = (i, lv) => {
      const b = TYPES[i].make(lv), [L, W] = BOX[TYPES[i].far === i || lv < 2 ? i : TYPES[i].far], n = lv < 2 ? 10 : 6;
      for (let k = 0; k < n; k++) {
        const at = (j) => { const a = j / n * 6.2832, c = Math.cos(a), q = Math.sin(a); return [Math.sign(c) * Math.abs(c) ** .5 * L * .46, .02, Math.sign(q) * Math.abs(q) ** .5 * W * .47]; };
        b.tri([0, .02, 0], at(k + 1), at(k), [.012, .012, .014]);
      }
      return inst(b.geometry(THREE), [60, 200, 260][lv], { use: vmat });
    };
    this.veh = TYPES.map((t, i) => [car(i, 0), car(i, 1)]);
    this.veh.forEach((v, i) => { const f = TYPES[i].far; v[2] = f === i ? car(i, 2) : this.veh[f][2]; });
    this.cars = [...new Set(this.veh.flat())];
    for (const i of [0, 4, 5, 6, 8]) { const m = this.veh[i][2]; m.userData.cap = 260; }
    { // the far box: body and top, the two tints
      const g = new THREE.BufferGeometry(), P = [], N = [], paint = [];
      const box = (x0, x1, y0, y1, w, p) => { const q = new THREE.BoxGeometry(x1 - x0, y1 - y0, w).translate((x0 + x1) / 2, (y0 + y1) / 2, 0).toNonIndexed(); P.push(...q.attributes.position.array); N.push(...q.attributes.normal.array); for (let i = 0; i < q.attributes.position.count; i++) paint.push(p); };
      box(-.5, .5, .08, .6, 1, 1); box(-.34, .2, .6, 1, .9, 2);
      const n = paint.length, f = (a, k) => new THREE.Float32BufferAttribute(a, k);
      g.setAttribute('position', f(P, 3)); g.setAttribute('normal', f(N, 3)); g.setAttribute('aPaint', f(paint, 1));
      for (const [k, s] of [['aCol', 3], ['aLamp', 1], ['aW', 4]]) g.setAttribute(k, f(new Float32Array(n * s), s));
      this.boxes = inst(g, BOX_CAP, { use: vmat });
    }
    this.folk = new People(ctx, this.group);
    this.stalls = new Stalls(ctx, this.group);
    this.lights = this.lightMesh(ctx); this.group.add(this.lights);
    if (spots && !ctx.asked?.includes('harbour')) this.moored(inst, spots);   // the harbour layer has better boats and cranes
    this.crowd = new Map();
    for (const c of spots ? spots.crowds : []) { const k = `${Math.floor(c[0] / B)}_${Math.floor(c[1] / B)}`; if (!this.crowd.has(k)) this.crowd.set(k, []); this.crowd.get(k).push(c); }
    this.frustum = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.wide = new THREE.Matrix4(); this.sph = new THREE.Sphere();
    this.game = this.traffic(ctx);
  },

  // the street game's side: traffic that stops for the player, people who step aside, what can be bumped into (life.game.js)
  traffic(ctx) {
    const kinds = TYPES.map((t, i) => ({ name: t.name, L: BOX[i][0], W: BOX[i][1], H: BOX[i][2] }));
    return makeTraffic({
      tiles: this.tiles, kinds, stall: lin('#7a6a52'), arrived: () => this.arrived | 0, changed: () => { this.arrived = (this.arrived || 0) + 1; },
      onRoad: (x, z) => this.onRoad(x, z), seen: (x, y, z) => { this.sph.center.set(x, y + 1.5, z); this.sph.radius = 7; return this.frustum.intersectsSphere(this.sph); },
      // the same type and paint vehicle() writes
      look(k, seed, o) {
        if (ctx.vehiclesLive && (k === 11 || k === 12)) k = 2 + seed % 3;
        const blue = k === 1 && (seed >>> 5) % 5 < 2, paint = blue ? SILVER : PAINTS[k][(seed >>> 8) % PAINTS[k].length];
        o.k = k; o.type = kinds[k].name; o.size = kinds[k]; o.tint = paint; o.tint2 = k === 1 ? (blue ? BLUE : paint) : SHIRT[seed % SHIRT.length];
      },
    });
  },

  // boats and cranes never leave their places: filled once
  moored(inst, spots) {
    const g = this.ctx.groundHeight, HULL = ['#1d6f8f', '#2a5d9c', '#b0392c', '#2b7a4a', '#d5a414', '#e6e4dc'].map(lin), SHIP = ['#20354a', '#3a2c2a', '#1f4a3c', '#4a4d52'].map(lin);
    const fill = (mesh, list, place) => {
      const M = mesh.instanceMatrix.array, a = mesh.geometry.attributes;
      list.forEach((q, k) => { const [x, z, yaw, col, bob] = place(q, k), th = (90 - yaw) * Math.PI / 180, c = Math.cos(th), s = Math.sin(th); M.set([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, q.y ?? 0, z, 1], k * 16); a.aTint.array.set(col, k * 3); a.aAnim.array.set([k * 2.3, 1, bob], k * 3); });
      mesh.count = list.length; mesh.visible = list.length > 0;
    };
    [0, 1, 2].forEach((kind) => {
      const list = spots.boats.filter((b) => b[3] === kind); if (!list.length) return;
      const pal = kind === 2 ? SHIP : HULL;
      fill(inst(boatGeo(THREE, kind), list.length, { shadow: kind === 0 }), list, (b, k) => [b[0], b[1], b[2], pal[hash(k, kind) % pal.length], kind === 2 ? 0 : -1]);
    });
    const cr = spots.cranes.map((c) => Object.assign([...c], { y: g(c[0], c[1]) }));
    if (cr.length) fill(inst(craneGeo(THREE), cr.length, { shadow: true }), cr, (c) => [c[0], c[1], c[2], HULL[0], 0]);
  },

  lightMesh(ctx) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const at = new THREE.InstancedBufferAttribute(new Float32Array(LIGHT_CAP * 3), 3), dir = new THREE.InstancedBufferAttribute(new Float32Array(LIGHT_CAP * 2), 2);
    at.setUsage(THREE.DynamicDrawUsage); dir.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aAt', at); g.setAttribute('aDir', dir); g.instanceCount = 0;
    const res = { value: new THREE.Vector2(1440, 900) };
    this.res = res;
    const m = new THREE.ShaderMaterial({
      uniforms: { uDark: ctx.U.uDark, uRes: res }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 aAt; attribute vec2 aDir; uniform vec2 uRes; varying vec2 vQ; varying vec3 vC;
void main() {
  vec3 to = cameraPosition - aAt; float d = length(to);
  float facing = dot(aDir, normalize(to.xz + 1e-4));
  vC = mix(vec3(1.0, .045, .012) * 5.5, vec3(1.0, .82, .55) * 1.7, smoothstep(-.35, .35, facing)) * (.45 + .55 * abs(facing));   // red reads as well as white
  vC *= smoothstep(120.0, 420.0, d) * exp(-d / 9000.0) * (1.0 - smoothstep(4500.0, 6000.0, d));
  // a streak along the road, never thinner than a pixel and a half
  vec4 a = projectionMatrix * viewMatrix * vec4(aAt - vec3(aDir.x, 0.0, aDir.y) * 2.6, 1.0), b = projectionMatrix * viewMatrix * vec4(aAt + vec3(aDir.x, 0.0, aDir.y) * 2.6, 1.0);
  vec2 sa = a.xy / a.w * uRes * .5, sb = b.xy / b.w * uRes * .5, t = sb - sa; float l = length(t); t = l > .01 ? t / l : vec2(1.0, 0.0);
  float w = max(1.4, .55 * projectionMatrix[1][1] * uRes.y * .5 / max(d, 1.0));
  vec4 p = position.x < 0.0 ? a : b; p.xy += (t * position.x * w + vec2(-t.y, t.x) * position.y * w) / (uRes * .5) * p.w;
  gl_Position = p; vQ = position.xy;
}`,
      fragmentShader: `uniform float uDark; varying vec2 vQ; varying vec3 vC;
void main() { float a = max(0.0, 1.0 - abs(vQ.y)) * (1.0 - .3 * abs(vQ.x)); gl_FragColor = vec4(vC * a * smoothstep(.15, .7, uDark), 1.0); }`,
    });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; return mesh;
  },
  resize(ctx, w, h, r) { if (this.res) this.res.value.set(w * r, h * r); },

  stream(ctx) {
    const cam = ctx.camera.position, geo = ctx.geo, size = geo.TILE, R = (ctx.time.dark > .3 ? 4200 : TILES) * ctx.quality.far, n = 2 ** 14, up = Math.max(0, ctx.view.alt - 60);
    const cx = Math.floor((cam.x / geo.WORLD + geo.MX0) * n), cy = Math.floor((cam.z / geo.WORLD + geo.MY0) * n), r = Math.ceil(R / size) + 1, want = [];
    const dist = (ox, oz) => Math.hypot(Math.max(ox - cam.x, 0, cam.x - ox - size), Math.max(oz - cam.z, 0, cam.z - oz - size), up);
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      const key = `${x}_${y}`; if (!this.have.has(key) || this.tiles.has(key)) continue;
      const [ox, oz] = geo.cellOrigin(14, x, y), d = dist(ox, oz); if (d < R) want.push([d, key, x, y, ox, oz]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, key, x, y, ox, oz] of want) {
      if (this.loading >= 3) break;
      const T = { key, ox, oz, size, data: null }; this.tiles.set(key, T); this.loading++;
      const grid = geo.heightGrid({ ox, oz, size }, 32), root = new URL(ctx.asset(''), location.href).href;
      const near = { stands: this.spots?.stands || [], markets: this.spots?.markets || [], noAuto: this.noAuto };
      ctx.pool.run(workerURL, 'tile', [root, x, y, grid, ox, oz, near], [grid.buffer]).then((d) => {
        this.loading--; if (this.tiles.get(key) === T) { T.data = d; this.index(T); this.game.tileIn(T); this.arrived = (this.arrived || 0) + 1; }
      }, (e) => { this.loading--; console.error('life tile', key, e); });
    }
    for (const [key, T] of this.tiles) if (T.data && dist(T.ox, T.oz) > R * 1.3) this.tiles.delete(key);
  },
  linesNear(S, cam, r) {
    const out = []; for (let j = 0; j * 4 < S.length; j++) if (Math.hypot(S[j * 4] - cam.x, S[j * 4 + 1] - cam.y, S[j * 4 + 2] - cam.z) - S[j * 4 + 3] < r) out.push(j); return out;
  },
  // is this point on a carriageway?
  onRoad(x, z) {
    for (const T of this.tiles.values()) if (T.data && x >= T.ox && z >= T.oz && x < T.ox + T.size && z < T.oz + T.size) {
      const N = Math.ceil(T.size / CELL), i = Math.floor((z - T.oz) / CELL) * N + Math.floor((x - T.ox) / CELL); return T.data.road[i >> 3] >> (i & 7) & 1;
    }
    return 0;
  },
  // what a walker near the viewer has to go round, as circles, by block of BLOCK metres
  gather(ctx, cam) {
    const G = this.things = new Map(); if (ctx.view.alt > 120) return;
    const put = (x, z, r) => {
      if (Math.hypot(x - cam.x, z - cam.z) > ROUND + 14) return; const c = [x, z, r], R = r + 2;
      for (let b = Math.floor((z - R) / BLOCK); b <= Math.floor((z + R) / BLOCK); b++) for (let a = Math.floor((x - R) / BLOCK); a <= Math.floor((x + R) / BLOCK); a++) { const k = a * 65536 + b; (G.get(k) || G.set(k, []).get(k)).push(c); }
    };
    const trees = ctx.layers.trees, inside = (T, m) => cam.x > T.ox - m && cam.z > T.oz - m && cam.x < T.ox + T.size + m && cam.z < T.oz + T.size + m;
    for (const T of trees && trees.tiles ? trees.tiles.values() : []) if (T.data && inside(T, 90)) for (let i = 0, p = T.data.p; i < p.length; i += 4) put(T.ox + p[i], T.oz + p[i + 2], .3);
    for (const T of this.tiles.values()) if (T.data && inside(T, 90)) {
      const P = T.data.parked, S = T.data.stalls;
      for (let i = 0; i < P.length; i += 7) { if (T.gone?.has(i)) continue; const [L, W] = BOX[P[i + 5]]; for (const s of L > 2.4 ? [-.33, 0, .33] : [0]) put(P[i] + P[i + 3] * L * s, P[i + 2] + P[i + 4] * L * s, W / 2 + .1); }
      for (let i = 0; i < S.length; i += 6) put(S[i], S[i + 2], .75);
    }
  },
  // a sphere round every lane and walk, so whole ones can be skipped
  index(T) {
    const P = T.data.pts, ball = (L, stride) => {
      const out = new Float32Array(L.length / stride * 4);
      for (let i = 0; i * stride < L.length; i++) {
        const a = L[i * stride], n = L[i * stride + 1]; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9;
        for (let k = a; k < a + n; k++) { x0 = Math.min(x0, P[k * 3]); x1 = Math.max(x1, P[k * 3]); y0 = Math.min(y0, P[k * 3 + 1]); y1 = Math.max(y1, P[k * 3 + 1]); z0 = Math.min(z0, P[k * 3 + 2]); z1 = Math.max(z1, P[k * 3 + 2]); }
        out.set([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 6], i * 4);
      }
      return out;
    };
    T.lanes = ball(T.data.lanes, 8); T.walks = ball(T.data.walks, 5);
    const C = new Float32Array((T.data.lanes.length + T.data.walks.length) ? P.length / 3 : 0);   // metres along each line, at every point
    for (const [L, stride] of [[T.data.lanes, 8], [T.data.walks, 5]]) for (let i = 0; i < L.length; i += stride) for (let k = L[i] + 1; k < L[i] + L[i + 1]; k++) C[k] = C[k - 1] + Math.hypot(P[k * 3] - P[k * 3 - 3], P[k * 3 + 2] - P[k * 3 - 1]);
    T.cum = C;
  },

  update(ctx) {
    if (!this.spots) return;
    if (this.frame % 12 === 0) this.stream(ctx);
    this.frame++;
    const cam = ctx.camera.position, far = ctx.quality.far, t = ctx.U.uTime.value, dark = ctx.time.dark, h = ctx.time.sec / 3600;
    let k = 0; while (k < HOURS.length - 2 && h > HOURS[k + 1][0]) k++;
    const busy = HOURS[k][1] + (HOURS[k + 1][1] - HOURS[k][1]) * (h - HOURS[k][0]) / (HOURS[k + 1][0] - HOURS[k][0]);
    this.wide.copy(ctx.camera.projectionMatrix); this.wide.elements[0] *= .86; this.wide.elements[5] *= .86;   // a little more than the view, as far things are placed every third frame
    this.frustum.setFromProjectionMatrix(this.pm.multiplyMatrices(this.wide, ctx.camera.matrixWorldInverse));
    const near = NEAR * far, mid = MID * far, lit = dark > .15, reach = lit ? LIGHTS * far : mid, up = ctx.view.alt;
    for (const m of this.cars) m.userData.n = 0;
    const game = this.game, pl = ctx.player;
    if (pl) game.step(ctx, t, busy, this.tables, this.noAuto); else if (game.live) game.rest();
    let nb = 0, nl = 0;
    const LA = this.lights.geometry.attributes.aAt.array, LD = this.lights.geometry.attributes.aDir.array, noBus = ctx.vehiclesLive;
    const write = (mesh, i, x, y, z, fx, fy, fz, sx, sy, sz) => {
      const m = mesh.instanceMatrix.array, o = i * 16, fl = Math.hypot(fx, fz) || 1, ux = -fz / fl, uz = fx / fl;
      m[o] = fx * sx; m[o + 1] = fy * sx; m[o + 2] = fz * sx; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
      m[o + 8] = ux * sz; m[o + 9] = 0; m[o + 10] = uz * sz; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    };
    const inside = (type, x, y, z, fx, fz) => { const [L, W, H] = BOX[type], l = Math.hypot(fx, fz) || 1, dx = cam.x - x, dz = cam.z - z; return Math.abs(dx * fx + dz * fz) / l < L / 2 + .25 && Math.abs(dz * fx - dx * fz) / l < W / 2 + .25 && cam.y < y + H + .25; };
    // roll is metres driven (it turns the wheels); brake lights the tail lamps
    const vehicle = (type, seed, x, y, z, fx, fy, fz, d, moving, roll = 0, brake = false) => {
      if (noBus && (type === 11 || type === 12)) type = 2 + seed % 3;
      if (!whole && d >= near) return;
      if (whole && lit && moving && nl < LIGHT_CAP) { LA[nl * 3] = x; LA[nl * 3 + 1] = y + .8; LA[nl * 3 + 2] = z; const fl = Math.hypot(fx, fz) || 1; LD[nl * 2] = fx / fl; LD[nl * 2 + 1] = fz / fl; nl++; }
      // never through the head of somebody standing in the lane. In the game it stops for the player and nothing vanishes in view:
      // only one the camera is actually inside is left out
      if (d > mid || (moving && ctx.view.alt < 5 && (pl ? d < 8 && inside(type, x, y, z, fx, fz) : d < 3.2))) return;
      let paint = PAINTS[type][(seed >>> 8) % PAINTS[type].length];
      if (d < near) {
        this.sph.center.set(x, y + 1.5, z); this.sph.radius = 7; if (!this.frustum.intersectsSphere(this.sph)) return;
        const t = TYPES[type], blue = type === 1 && (seed >>> 5) % 5 < 2; if (blue) paint = SILVER;
        const flag = !moving ? .5 : brake ? .25 : 0;
        for (let lv = 0; lv < 3; lv++) {                          // in the change-over band it is in both, dithered
          const [lo, hi] = LEVELS[lv]; if (d < lo * .93 || (hi && d > hi * 1.07)) continue;
          const mesh = this.veh[type][lv]; if (mesh.userData.n >= mesh.userData.cap) continue;
          const i = mesh.userData.n++, a = mesh.geometry.attributes, shared = lv === 2 && t.far !== type, small = lv === 2 && t.far === 0;
          write(mesh, i, x, y, z, fx, fy, fz, shared || small ? BOX[type].L / (small ? 3.8 : BOX[t.far].L) : 1, 1, 1);
          a.aTint.array.set(small && type === 0 ? TAXI_BODY : paint, i * 3);
          a.aTint2.array.set(type === 1 ? (blue ? BLUE : paint) : small ? (type === 0 ? TAXI_TOP : paint) : SHIRT[seed % SHIRT.length], i * 3);
          a.aAnim.array[i * 3] = roll; a.aAnim.array[i * 3 + 1] = seed % 997 + flag; a.aAnim.array[i * 3 + 2] = 0;
        }
      } else if (nb < BOX_CAP) {
        const mesh = this.boxes, i = nb++, a = mesh.geometry.attributes, b = this.box[type];
        write(mesh, i, x, y, z, fx, fy, fz, b.L, b.H, b.W);
        a.aTint.array.set(b.body || paint, i * 3); a.aTint2.array.set(b.top || (type < 5 ? GLASS : paint), i * 3);
      }
    };
    this.box ||= BOX.map(([L, W, H, body, top]) => ({ L, W, H, body: body && lin(body), top: top && lin(top) }));
    const folk = this.folk, person = (seed, x, y, z, fx, fz, mode, walked, as) => {
      const near = as === undefined && Math.hypot(x - cam.x, z - cam.z) < ROUND && this.things.get(Math.floor(x / BLOCK) * 65536 + Math.floor(z / BLOCK));
      if (near) for (const [ax, az, r] of near) {                 // trunks, parked vehicles, stalls: walk round them, never stand in them
        const dx = x - ax, dz = z - az, l = Math.hypot(fx, fz) || 1, along = (dx * fx + dz * fz) / l, lat = (dz * fx - dx * fz) / l;
        if (mode !== 1) { if (Math.hypot(dx, dz) < r) return; continue; }
        const room = (r + .25) * Math.min(1, (r + 2 - Math.abs(along)) / 1.6), way = lat < 0 ? -1 : 1;
        if (room > 0 && Math.abs(lat) < room) { x += -fz / l * way * (room - Math.abs(lat)); z += fx / l * way * (room - Math.abs(lat)); }
      }
      if (pl) { const w = game.person(seed, x, y, z, fx, fz, mode, walked, as !== undefined, pl); x = w.x; z = w.z; fx = w.fx; fz = w.fz; mode = w.mode; walked = w.walked; }
      this.sph.center.set(x, y + 1, z); this.sph.radius = 2.5; if (this.frustum.intersectsSphere(this.sph)) folk.add(seed, x, y, z, fx, fz, mode, walked, as);
    }, inView = { add: (seed, x, y, z, fx, fz, mode, walked = 0, as = -1) => person(seed, x, y, z, fx, fz, mode, walked, as) };              // sellers and buyers stand where their stall puts them
    // what stands still is looked through only when the viewer has moved a little; SLACK is what may come into reach before that
    const old = this.stillAt, SLACK = 12;
    const fresh = !old || old.tiles !== this.arrived || old.reach !== mid || Math.hypot(old.x - cam.x, old.y - cam.y, old.z - cam.z) > SLACK;
    const turned = Math.abs(ctx.view.bearing - this.bearing) > 4, whole = fresh || turned || this.frame % (up < 30 ? 6 : 3) === 0;   // whole: far traffic and lamps too
    if (whole) this.bearing = ctx.view.bearing;
    if (fresh) this.gather(ctx, cam);
    if (fresh) this.stillAt = { x: cam.x, y: cam.y, z: cam.z, tiles: this.arrived, reach: mid };
    const close = (A, stride, r) => {
      const out = [], rr = (r + SLACK) ** 2;
      for (let i = 0; i < A.length; i += stride) if ((A[i] - cam.x) ** 2 + (A[i + 1] - cam.y) ** 2 + (A[i + 2] - cam.z) ** 2 < rr) out.push(i);
      return out;
    };
    const stock = fresh || this.frame % 8 === 0;                  // stalls stand still: sorted into near and far now and then
    folk.begin(); if (stock) this.stalls.begin();
    const out = this.out ||= [0, 0, 0, 0, 0, 0];
    // the slope under a vehicle is taken over its length, never from two points close together, and no road is steeper than 12 %
    const height = (P, C, a, n, s) => { let lo = a, hi = a + n - 1; while (hi - lo > 1) { const m = lo + hi >> 1; if (C[m] > s) hi = m; else lo = m; } return P[lo * 3 + 1] + (P[hi * 3 + 1] - P[lo * 3 + 1]) * Math.max(0, Math.min(1, (s - C[lo]) / (C[hi] - C[lo] || 1))); };
    const pitch = (P, C, a, n, s) => { const s0 = Math.max(C[a], s - 3), s1 = Math.min(C[a + n - 1], s + 3); return Math.max(-.12, Math.min(.12, (height(P, C, a, n, s1) - height(P, C, a, n, s0)) / (s1 - s0 || 1))); };
    const sample = (P, C, a, n, s) => {                          // the point and heading at s metres along a line
      let lo = a, hi = a + n - 1; while (hi - lo > 1) { const m = lo + hi >> 1; if (C[m] > s) hi = m; else lo = m; }
      const l = C[hi] - C[lo] || 1, f = (s - C[lo]) / l, dx = (P[hi * 3] - P[lo * 3]) / l, dy = (P[hi * 3 + 1] - P[lo * 3 + 1]) / l, dz = (P[hi * 3 + 2] - P[lo * 3 + 2]) / l;
      out[0] = P[lo * 3] + dx * l * f; out[1] = P[lo * 3 + 1] + dy * l * f; out[2] = P[lo * 3 + 2] + dz * l * f; out[3] = dx; out[5] = dz;
    };
    const seen = (S, i, limit) => {
      const x = S[i * 4], y = S[i * 4 + 1], z = S[i * 4 + 2], r = S[i * 4 + 3];
      if (Math.hypot(x - cam.x, y - cam.y, z - cam.z) - r > limit) return false;
      this.sph.center.set(x, y, z); this.sph.radius = r; return this.frustum.intersectsSphere(this.sph);
    };
    for (const T of this.tiles.values()) {
      if (!T.data) continue;
      const d0 = Math.hypot(Math.max(T.ox - cam.x, 0, cam.x - T.ox - T.size), Math.max(T.oz - cam.z, 0, cam.z - T.oz - T.size), up);
      if (d0 > reach) continue;
      const { pts: P, lanes: L, walks: W, parked, stalls, folk: F } = T.data, C = T.cum;
      if (fresh || !T.still) { const all = close(parked, 7, mid * .5), rr = (near + SLACK) ** 2; T.still = { lanes: this.linesNear(T.lanes, cam, near + SLACK), walks: this.linesNear(T.walks, cam, PEOPLE + SLACK), folk: close(F, 6, PEOPLE + 40), parked: all, parkedNear: all.filter((i) => (parked[i] - cam.x) ** 2 + (parked[i + 2] - cam.z) ** 2 < rr), stalls: close(stalls, 6, 600) }; }
      const nl8 = whole ? L.length / 8 : T.still.lanes.length;
      for (let w = 0; w < nl8; w++) {
        const j = whole ? w : T.still.lanes[w], i = j * 8, cls = L[i + 5]; if (!seen(T.lanes, j, !whole ? near : cls < 5 ? reach : mid)) continue;
        const a = L[i], n = L[i + 1], len = L[i + 2], v = L[i + 3], count = Math.floor(len / L[i + 4] + (L[i + 7] % 100) / 100); if (!count) continue;
        const junction = L[i + 6], seed = L[i + 7], gap = len / count;
        const share = busy * (cls < 3 ? 1 : .9), speed = v * (1.5 - .6 * busy);
        const sim = T.sim && T.sim[j], zone = cls < 2 ? this.tables.highway : P[a * 3 + 2] > this.noAuto ? this.tables.island : this.tables.suburb;
        for (let q = 0; q < count; q++) {
          const r = hash(seed, q); if ((r & 1023) / 1024 >= share) continue;
          let s = (q * gap + (r >>> 10 & 255) / 255 * gap * .35 + speed * t) % len;
          if (cls > 0) s -= .8 * 41 * Math.sin((s - junction) / 41);       // slow and bunched at every 260 m, quick between
          s = s < 0 ? s + len : s >= len ? s - len : s;
          const held = sim && sim.st.get(q);                    // near the player: where it really is, not where the clock has it
          if (held) s = held.p;
          const fade = Math.min(1, s / 6, (len - s) / 6); if (fade < .15) continue;
          let x, y, z, fx, fz;
          if (held) { ({ x, y, z, fx, fz } = held); } else { sample(P, C, a, n, s); x = out[0]; y = out[1]; z = out[2]; fx = out[3]; fz = out[5]; }
          const d = Math.hypot(x - cam.x, y - cam.y, z - cam.z); if (d > reach) continue;
          vehicle(zone[r >>> 20 & 511], r, x, y, z, fx, d < near ? pitch(P, C, a, n, s) : 0, fz, d, true, s, held ? held.brake : cls > 0 && Math.sin((s - junction) / 41) < -.3);
        }
      }
      if (d0 < PEOPLE * 1.2) for (const j of T.still.walks) {
        const i = j * 5; if (!seen(T.walks, j, PEOPLE) && !(pl && Math.hypot(T.walks[j * 4] - pl.x, T.walks[j * 4 + 2] - pl.z) - T.walks[j * 4 + 3] < 30)) continue;   // behind the player too, for people()
        const a = W[i], n = W[i + 1], len = W[i + 2], seed = W[i + 3], cls = W[i + 4], count = Math.floor(len / (cls <= 4 ? 9 : 17));
        const pace = .85 + (seed % 40) / 100;                    // one pace for a whole line, so nobody walks through anybody
        for (let q = 0; q < count; q++) {
          const r = hash(seed, q + 7000); if ((r & 1023) / 1024 >= busy) continue;
          const walked = q * len / count + (r >>> 10 & 255) / 40 + pace * t; sample(P, C, a, n, walked % len);
          if (Math.hypot(out[0] - cam.x, out[1] - cam.y, out[2] - cam.z) > PEOPLE) continue;
          const side = ((r >>> 23 & 15) - 7.5) / 60;
          person(r, out[0] - out[5] * side, out[1], out[2] + out[3] * side, out[3], out[5], 1, walked);
          if ((r >>> 4 & 7) === 3 && cls <= 5) person(hash(r, 9), out[0] + out[5] * .36, out[1], out[2] - out[3] * .36, out[3], out[5], 1, walked + .3);   // two together
        }
      }
      // twos and threes talking at the back of a wide footpath
      if (d0 < PEOPLE) for (const i of T.still.folk) if (Math.hypot(F[i] - cam.x, F[i + 2] - cam.z) < PEOPLE && (F[i + 5] & 255) / 255 < busy + .1) person(F[i + 5], F[i], F[i + 1], F[i + 2], F[i + 3], F[i + 4], 3);
      if (d0 < mid * .6) for (const i of whole ? T.still.parked : T.still.parkedNear) {
        if (T.gone?.has(i)) continue;                            // borrowed
        const x = parked[i], y = parked[i + 1], z = parked[i + 2], d = Math.hypot(x - cam.x, y - cam.y, z - cam.z); if (d > mid * .5) continue;
        this.sph.center.set(x, y, z); this.sph.radius = 4; if (!this.frustum.intersectsSphere(this.sph)) continue;
        vehicle(parked[i + 5], hash(parked[i + 6], 3), x, y, z, parked[i + 3], 0, parked[i + 4], d, false);
      }
      if (d0 < 700) for (const i of T.still.stalls) {      // each with its seller and buyers (life.stalls.js)
        const x = stalls[i], y = stalls[i + 1], z = stalls[i + 2], d = Math.hypot(x - cam.x, y - cam.y, z - cam.z); if (d > 600) continue;
        let folk = d < PEOPLE; if (folk) { this.sph.center.set(x, y + 1, z); this.sph.radius = 5; folk = this.frustum.intersectsSphere(this.sph); }
        if (stock || folk) this.stalls.add(x, y, z, stalls[i + 3], stalls[i + 4], stalls[i + 5], d, folk ? inView : null, stock);
      }
    }
    // people who have somewhere to be still: beaches, maidans, station fronts
    const cx = Math.floor(cam.x / B), cz = Math.floor(cam.z / B), hourly = dark > .7 ? .35 : 1;
    if (up < PEOPLE) for (let y = cz - 2; y <= cz + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) {
      for (const [px, pz, kind] of this.crowd.get(`${x}_${y}`) || []) {
        if (kind === 2 && this.onRoad(px, pz)) continue;             // station fronts: not on the road
        const py = ctx.groundHeight(px, pz) + .08; if (Math.hypot(px - cam.x, py - cam.y, pz - cam.z) > PEOPLE) continue;
        const r = hash(px * 10, pz * 10); if ((r & 255) / 255 > hourly) continue;
        const th = (r >>> 8 & 1023) / 163, moving = kind === 1 ? r % 3 === 0 : r % 5 === 0;
        if (moving) {                                              // round a small circle: fielding, strolling
          const R = kind === 1 ? 3 : 1.8, w = (kind === 1 ? 2.2 : 1.1) / R, a = th + t * w;
          person(r, px + Math.cos(a) * R, py, pz + Math.sin(a) * R, -Math.sin(a), Math.cos(a), 1, a * R);
        } else person(r, px, py, pz, Math.cos(th), Math.sin(th), kind === 0 && r % 2 ? 5 : r % 3 ? 3 : 0);   // on the sand many sit
      }
    }
    const send = (mesh, n, anim) => {
      mesh.count = n; mesh.visible = n > 0; if (!n) return;
      const a = mesh.geometry.attributes;
      for (const [attr, size] of [[mesh.instanceMatrix, 16], [a.aTint, 3], [a.aTint2, 3], ...(anim ? [[a.aAnim, 3]] : [])]) { attr.clearUpdateRanges(); attr.addUpdateRange(0, n * size); attr.needsUpdate = true; }
    };
    this.cars.forEach((m) => send(m, m.userData.n, true)); if (whole) send(this.boxes, nb); folk.end(); if (stock) this.stalls.end();
    if (!whole) return;
    const g = this.lights.geometry; g.instanceCount = nl; this.lights.visible = nl > 0;
    for (const [a, size] of [[g.attributes.aAt, 3], [g.attributes.aDir, 2]]) if (nl) { a.clearUpdateRanges(); a.addUpdateRange(0, nl * size); a.needsUpdate = true; }
  },
};
const GLASS = lin('#22303b'), SILVER = lin('#b9bcbf'), BLUE = lin('#1e55a8'), TAXI_BODY = lin('#17181a'), TAXI_TOP = lin('#eeb300');
