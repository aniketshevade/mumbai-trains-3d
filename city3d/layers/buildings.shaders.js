/* GLSL of the buildings layer. Every fine pattern is box-filtered over the pixel (pul) or faded to its mean by fwidth,
   so the far city is the average of the near one and nothing shimmers. */
const COMMON = `
uniform highp sampler2DArray uArrC, uArrN; uniform vec3 uMean[13]; uniform vec3 uLit; uniform float uShut; uniform sampler2D uAtlas;
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 tex(float l, vec2 uv) { return texture(uArrC, vec3(uv, l)).rgb; }
vec3 det(float l, vec2 uv, float k) { return mix(vec3(1.), tex(l, uv) / uMean[int(l + .5)], k); }   // surface grain around 1
vec4 nrm(float l, vec2 uv) { return texture(uArrN, vec3(uv, l)); }
// share of the pixel [x - w/2, x + w/2] covered by a strip [a, b] repeating every 1
float pul(float x, float a, float b, float w) {
  w = max(w, 1e-4); float x0 = x - .5 * w, x1 = x + .5 * w, L = b - a;
  return clamp((floor(x1) * L + clamp(fract(x1) - a, 0., L) - floor(x0) * L - clamp(fract(x0) - a, 0., L)) / w, 0., 1.);
}
float band(float x, float a, float b, float w) { w = max(w, 1e-4); return clamp((min(x + .5 * w, b) - max(x - .5 * w, a)) / w, 0., 1.); }
float nz(vec2 p, float fw) { return mix(vnoise(p), .5, smoothstep(.3, 1.2, fw)); }   // noise that fades to its mean
float hu(uint s, uint k) { uint h = s * 2654435761u + k * 40503u; h ^= h >> 15; h *= 2246822519u; h ^= h >> 13; return float(h & 65535u) / 65535.; }
`;


/* ---------- ground floors: shops as shallow rooms seen through the wall, found per pixel ----------
   x, y: metres on the front plane; par: how x, y move for each metre seen inwards */
const SHOP = `
vec3 sGlow;                                                               // what the shop gives off, set by shop()
vec3 tin2(float q) { return q < .2 ? vec3(.3, .05, .03) : q < .4 ? vec3(.05, .14, .3) : q < .6 ? vec3(.05, .2, .1) : q < .8 ? vec3(.4, .3, .1) : vec3(.35, .34, .3); }
float line(float x, float p, float t, float w) { return pul(x / p, 0., t / p, w / p); }
vec3 goods(float cat, vec2 s, float seed, float w, float fade) {          // the stock on a wall of the room: s along and up
  float row = floor(s.y / .44), iw = cat == 1. ? .13 : cat == 2. ? .46 : cat == 4. ? .34 : .21;
  float c = floor(s.x / iw + h11(row + seed * 9.) * 3.);
  float a = h21(vec2(c, row + seed * 31.)), b = h21(vec2(row - 7., c + seed * 17.));
  float fy = fract(s.y / .44), has = step(.1, fy) * step(fy, .3 + .62 * b) * step(.07, fract(s.x / iw + h11(row + seed * 9.) * 3.)) * step(.1, a);
  vec3 paint = seed < .25 ? vec3(.2, .42, .5) : seed < .5 ? vec3(.62, .55, .36) : seed < .75 ? vec3(.3, .5, .34) : vec3(.66, .64, .6);
  vec3 it = a < .3 ? vec3(.5, .08, .05) : a < .45 ? vec3(.75, .5, .05) : a < .6 ? vec3(.05, .18, .45) : a < .72 ? vec3(.06, .3, .12) : a < .86 ? vec3(.7, .68, .6) : vec3(.3, .16, .07);
  vec3 back = paint * .35, board = vec3(.3, .2, .11);
  if (cat == 1.) { back = vec3(.62, .66, .66); it = mix(vec3(.75), it, step(.55, b) * .8); board = vec3(.45, .5, .52); }
  else if (cat == 2.) { it = mix(it, vec3(a, b, fract(a * 7.)) * .6, .5); it *= .75 + .25 * step(.5, fract(fy * 7.)); board = vec3(.18, .1, .06); }
  else if (cat == 3.) { back = vec3(.07, .065, .06); it = a < .55 ? vec3(.18, .19, .2) * (.5 + b) : a < .7 ? vec3(.5, .22, .03) : a < .8 ? vec3(.04, .12, .35) : vec3(.3, .16, .08); board = vec3(.1); }
  else if (cat == 4.) { back = vec3(.6, .58, .52) * (1. - .25 * max(line(s.x, .15, .012, w), line(s.y, .15, .012, w))); it = a < .5 ? vec3(.75, .36, .02) : a < .7 ? vec3(.7, .58, .2) : a < .85 ? vec3(.3, .1, .03) : vec3(.4, .42, .43); board = vec3(.45, .46, .47); }
  else if (cat == 5.) {                                                    // plain painted walls with posters and a clock
    vec2 g = floor(s / vec2(.62, .58)), f = fract(s / vec2(.62, .58));
    float post = step(h21(g + seed * 41.), .45) * step(.14, f.x) * step(f.x, .86) * step(.12, f.y) * step(f.y, .88) * step(1.2, s.y);
    return mix(paint * .8, mix(vec3(.7, .68, .62), it, step(.5, f.y)), post * (1. - fade)) + 0.; }
  vec3 col = mix(back, it, has * step(s.y, 2.5));
  col = mix(col, board, pul(s.y / .44, 0., .09, w / .44));
  col *= 1. - .35 * pul(s.y / .44, .86, 1., w / .44);                      // shade under each shelf
  return mix(col, mix(back, it, .4) * .9 + .03, fade);
}
// the shop behind one front: opening 0..W wide, floor at .32, head at 2.6
vec3 shop(float x, float y, float W, vec2 par, float cat, float q, float q2, float seed, float lit, float fw, float fade) {
  sGlow = vec3(0.);
  float shutShare = uShut, closed = step(q, shutShare), down = closed > .5 ? .32 : q < shutShare + .16 ? 1.25 + .6 * h11(q * 91.) : 2.6;
  vec3 tin = q2 < .22 ? vec3(.1, .2, .3) : q2 < .48 ? vec3(.27, .28, .28) : q2 < .66 ? vec3(.07, .2, .13) : q2 < .8 ? vec3(.3, .09, .05) : q2 < .9 ? vec3(.36, .28, .13) : vec3(.45, .45, .43);
  if (y > down) {                                                          // rolling shutter
    float rib = mix(.8 + .45 * line(y, .1, .055, fw) - .35 * line(y + .03, .1, .022, fw), 1., fade);
    vec3 s = tin * rib * (.75 + .45 * nz(vec2(x * 1.7 + seed * 9., y * .9), fw * 1.7));
    s = mix(s, vec3(.11, .085, .06), smoothstep(.95, .35, y) * .6 * nz(vec2(x * 3., y * 2.), fw * 3.));
    s *= 1. - .45 * band(y, down, down + .08, fw) * (1. - closed);
    s = mix(s, vec3(.04), band(x, W * .5 - .12, W * .5 + .12, fw) * band(y, down + .12, down + .19, fw));
    s *= 1. - .25 * line(x + .02, max(W * .5, .9), .025, fw);
    return s;
  }
  float D = 1.5 + 1.8 * h11(seed * 7. + 1.);
  float tx = abs(par.x) < 1e-3 ? 99. : ((par.x > 0. ? W + .12 : -.12) - x) / par.x;
  float ty = abs(par.y) < 1e-3 ? 99. : ((par.y > 0. ? 2.95 : .32) - y) / par.y;
  float t = max(0., min(D, min(tx, ty)));
  vec3 p = vec3(x + par.x * t, y + par.y * t, t), c;
  float w = fw * (1. + .3 * t), tube = 0.;
  if (ty <= min(tx, D)) {
    if (par.y < 0.) c = vec3(.2, .18, .15) * (1. - .3 * max(line(p.x, .4, .02, w), line(p.z, .4, .02, w)));
    else { c = vec3(.42, .4, .36); tube = band(p.z, D * .45, D * .45 + .1, w) * band(p.x, W * .18, W * .82, w); }
  } else if (tx <= D) c = goods(cat, vec2(p.z + 3., p.y), fract(seed + .37), w, fade) * .75;
  else {
    c = goods(cat, p.xy, seed, w, fade);
    tube = band(p.y, 2.52, 2.6, w) * band(p.x, W * .2, W * .8, w);
    if (h11(seed * 13.) < .3 && cat != 4.) { float d = band(p.x, W * .62, W * .62 + .7, w) * band(p.y, 0., 2.15, w); c = mix(c, vec3(.03, .025, .02), d); }   // a way through to the store
  }
  c *= 1. - .4 * clamp(p.z / D, 0., 1.);
  // what stands in front: a counter (a glass case for food and medicine), with things on it
  float zc = .3 + .3 * h11(seed * 3.), c0 = h11(seed * 5.) < .5 ? -.1 : W * .3, c1 = c0 < 0. ? W * (.55 + .5 * h11(seed * 11.)) : W + .1;
  if (cat != 2. || h11(seed * 19.) < .4) {
    float hc = 1.12, cx = x + par.x * zc, cy = y + par.y * zc;
    if (zc < t && cy < hc && cx > c0 && cx < c1) {
      vec3 face = cat == 4. || cat == 1. ? mix(goods(cat, vec2(cx, cy + .1), fract(seed + .7), fw, fade) * .8, vec3(.5, .56, .58), .25) : q2 < .5 ? vec3(.22, .12, .06) : tin * .9 + .03;
      float fr = max(1. - band(cy, .42, hc - .07, fw), line(cx - c0, .62, .04, fw));
      c = mix(face, cat == 4. || cat == 1. ? vec3(.45, .46, .47) : vec3(.36, .26, .16), fr * .9); tube = 0.;
    } else if (par.y < -1e-3) {
      float th = (hc - y) / par.y, hx = x + par.x * th;
      if (th > zc && th < min(zc + .45, t) && hx > c0 && hx < c1) { c = vec3(.45, .42, .36); tube = 0.; }
      else {
        float zs = zc + .2, sx = x + par.x * zs, sy = y + par.y * zs;
        float jar = step(.45, h21(vec2(floor(sx / .24), seed * 50.))) * band(fract(sx / .24), .15, .8, fw / .24) * band(sy, hc, hc + .14 + .2 * h21(vec2(floor(sx / .24), 3.)), fw) * step(c0, sx) * step(sx, c1);
        if (zs < t && (cat == 4. || cat == 0.)) c = mix(c, cat == 4. ? vec3(.5, .52, .54) : vec3(.55, .2, .06), jar * (1. - fade));
      }
    }
  }
  // goods and cloth hung across the top of the front
  if ((cat == 0. || cat == 2. || cat == 3.) && h11(seed * 23.) < .65) {
    float i = floor(x / .2), len2 = .25 + .5 * h21(vec2(i, seed * 9.)), on = step(2.55 - len2, y) * band(fract(x / .2), .14, .86, fw / .2) * step(.35, h21(vec2(seed, i)));
    vec3 hc2 = .08 + .5 * vec3(h21(vec2(i, 1.)), h21(vec2(i, 2.)), h21(vec2(i, 3.)));
    c = mix(c, hc2 * (.7 + .5 * step(.5, fract(y * 9.))), on * (1. - fade));
  }
  // light: the tube at night (some warm bulbs), and a little of it by day so the depth reads in shade
  vec3 lamp = h11(seed * 29.) < .68 ? vec3(.82, .9, 1.) : vec3(1., .72, .4);
  sGlow = c * lamp * (lit * (.55 + .8 * h11(seed * 31.)) * (1. - .65 * smoothstep(.08, .5, dot(c, vec3(.33)))) * (1. - .25 * clamp(p.z / D, 0., 1.)) * uDark + .12) + lamp * tube * (1.4 + 2.4 * lit * uDark);
  float gl = dot(sGlow, vec3(.33)), cap = mix(9., .34, uDark); sGlow *= min(1., (cap + max(0., gl - cap) * .15) / max(gl, 1e-3));
  c *= 1. - uDark * mix(.75, .45, lit);
  // grille or glass at the front
  float g = h11(seed * 37.);
  if (g < .13) { float l = max(line(x + y, .17, .018, fw * 1.4), line(x - y + 9., .17, .018, fw * 1.4)); c = mix(c, vec3(.05, .05, .045), l); sGlow *= 1. - l; }
  else if ((cat == 1. || cat == 5.) && g < .65) {
    float fr = max(max(line(x, W / 3., .06, fw), band(y, 2.06, 2.12, fw)), max(band(y, .32, .42, fw), 1. - band(x, .06, W - .06, fw)));
    c = mix(c * .85 + vec3(.012, .022, .03), vec3(.42, .44, .45), fr); sGlow *= 1. - .85 * fr;
  }
  float jamb = 1. - band(x, .05, W - .05, fw);
  c = mix(c, vec3(.07, .065, .06), jamb); sGlow *= 1. - jamb;
  c *= 1. - .4 * band(y, down - .14, down, fw) * step(down, 2.55);
  return c;
}
// the painted board over a shop, from the atlas: 4.4 m at most, 6.4 times as wide as high
vec4 boardAt(float x, float y, float sw, float y0, float idx, float fx, float fy) {
  float w = min(sw - .12, 4.4), h = w / 6.4;
  vec2 b = vec2((x - (sw - w) * .5) / w, (y - y0) / h);
  float m = band(x, (sw - w) * .5, (sw + w) * .5, fx) * band(y, y0, y0 + h, fy);
  vec2 cell = vec2(mod(idx, 2.), floor(idx * .5)) * vec2(1024., 160.), size = vec2(1024., 160.);
  vec2 at = cell + vec2(1. - clamp(b.x, .004, .996), 1. - clamp(b.y, .02, .98)) * size;      // the wall's u runs to the viewer's left
  return vec4(textureGrad(uAtlas, vec2(at.x / 2048., 1. - at.y / 2048.), vec2(fx / w * .5, 0.), vec2(0., fy / h * .078)).rgb, m);
}
`;

/* ---------- walls ---------- */
export const wallVertexHead = `
attribute float face; attribute vec4 iA, iY, iM, iC, iS;
uniform float uUnit, uMargin;
varying vec2 vF; flat varying vec4 vW; flat varying vec3 vCol; flat varying vec2 vDir; flat varying uvec2 vSeed; flat varying float vFace, vFlags;
#ifdef SKY
uniform highp sampler2D uCover; uniform vec2 uCoverOff; uniform float uCoverCell;
#endif
`;
export const wallVertex = `
vec2 p0 = iA.xy * uUnit - uMargin, p1 = iA.zw * uUnit - uMargin;
float t = position.x, base = iY.x * .1, gnd = iY.y * .1, roof = iY.z * .1, top = iY.w * .1;
float y = position.y < .5 ? base : position.y < 1.5 ? top : roof;
vec2 xz = mix(p0, p1, t); if (position.z > .5) xz += mix(iM.xy, iM.zw, t) * .6;
float len = max(length(p1 - p0), .05); vec2 dir = (p1 - p0) / len;
transformed = vec3(xz.x, y, xz.y);
objectNormal = face < .5 ? vec3(dir.y, 0., -dir.x) : face < 1.5 ? vec3(0., 1., 0.) : vec3(-dir.y, 0., dir.x);
vF = vec2(t * len, y - gnd); vW = vec4(len, roof - gnd, floor(iC.a * 255. + .5), top - gnd);
vCol = pow(iC.rgb, vec3(2.2)); vDir = dir; vFace = face; vFlags = iS.w;
uint s0 = uint(iS.x), s1 = uint(iS.y), s2 = uint(iS.z);
vSeed = uvec2(s0 | s1 << 8u, s0 | s1 << 8u | s2 << 16u);
#ifdef SKY
vec2 mid = (p0 + p1) * .5 + modelMatrix[3].xz;
ivec2 cc = ivec2(floor((mid + uCoverOff) / uCoverCell));
if (all(greaterThanEqual(cc, ivec2(0))) && all(lessThan(cc, textureSize(uCover, 0))) && texelFetch(uCover, cc, 0).r > .5) transformed = vec3(0.);
#endif
`;
export const wallFragmentHead = `${COMMON}
${SHOP}
varying vec2 vF; flat varying vec4 vW; flat varying vec3 vCol; flat varying vec2 vDir; flat varying uvec2 vSeed; flat varying float vFace, vFlags;
`;
export const wallColor = `
float len = vW.x, H = vW.y, style = vW.z, u = vF.x, v = vF.y;
float fu = fwidth(u) + 1e-4, fv = fwidth(v) + 1e-4, fw = max(fu, fv);
uint bs = vSeed.x, ws = vSeed.y; float s1 = hu(bs, 1u), s2 = hu(bs, 2u), s3 = hu(bs, 3u), s4 = hu(bs, 4u);
vec3 N = normalize(vec3(vDir.y, 0., -vDir.x)), T = vec3(vDir.x, 0., vDir.y);
vec3 V = cameraPosition - vWorld; float dist = length(V);
float Vn = max(dot(V, N), dist * .3), Vt = dot(V, T);
vec2 par = -vec2(Vt, V.y) / Vn;                                        // metres of shift for each metre seen into the wall
bool shops = mod(floor(vFlags / 2.), 2.) > .5;

/* surface of the plain wall */
float layer = 0., grain = .8, tm = 3.;
if (style == 1.) { if (s1 < .55) { layer = 6.; grain = .75; tm = 3.2; } else layer = 1.; }
else if (style == 2.) { layer = s1 < .35 ? 2. : 0.; grain = s1 < .35 ? .35 : .9; }
else if (style == 3.) { layer = 4.; grain = .45; }
else if (style == 4. || style == 8.) { layer = 1.; grain = .5; }
else if (style == 6.) { layer = s1 < .5 ? 7. : s1 < .72 ? 9. : s1 < .86 ? 8. : 4.; grain = .7; tm = layer > 6.5 ? 2.4 : 4.; }
else if (style == 7.) { if (s1 < .16) { layer = 5.; grain = 1.; tm = 1.8; } else if (s1 < .34) { layer = 7.; grain = .9; tm = 2.; } else { layer = 2.; grain = .4; } }
else if (style == 10.) { layer = 1.; grain = .3; }
else if (style == 9.) { layer = s1 < .3 ? 2. : s1 < .36 ? 5. : 0.; grain = layer == 2. ? .35 : .85; tm = layer == 5. ? 1.8 : 3.; }
else { layer = s1 < .12 ? 2. : s1 < .55 ? 0. : 1.; grain = layer == 2. ? .25 : .8; }
vec2 tuv = vec2(u + s2 * 7., v) / tm;
vec3 wall = vCol * det(layer, tuv, grain);
if (layer == 5. && style == 7.) wall = tex(5., tuv) * (.7 + s3 * .9);
// sun-bleach, repainted patches, monsoon stains
wall *= .9 + .2 * nz(vec2(u, v) * .23 + s3 * 31., fw * .23);
float fl = floor(v / 2.6);
if (style == 7. && vFace < .5 && v < H) {                                 // a storey at a time: paint, brick, tin sheet
  float a = hu(ws, uint(max(fl, 0.)) * 13u + 5u), b = hu(ws, uint(max(fl, 0.)) * 7u + 9u);
  if ((fl > .5 || b < .5) && hu(ws, uint(max(fl, 0.)) * 3u + 21u) < .68) {
    if (a < .16) { layer = 5.; tm = 1.8; wall = tex(5., tuv = vec2(u + s2 * 7., v) / 1.8) * (.8 + .5 * b); }
    else if (a < .34) { layer = 7.; tm = 2.; tuv = vec2(u, v) / 2.; wall = lin(b < .2 ? vec3(.37, .51, .64) : b < .35 ? vec3(.43, .57, .51) : b < .75 ? vec3(.63, .63, .6) : vec3(.55, .41, .33)) * det(7., tuv, .8) * (.78 + .44 * pul(u / .22, 0., .5, fu / .22)); }
    else if (a < .72) { layer = 2.; tm = 3.; vec3 pt = b < .14 ? vec3(.24, .52, .73) : b < .28 ? vec3(.3, .63, .56) : b < .42 ? vec3(.82, .5, .55) : b < .56 ? vec3(.85, .68, .3) : b < .68 ? vec3(.5, .67, .4) : b < .8 ? vec3(.83, .8, .72) : b < .9 ? vec3(.55, .45, .72) : vec3(.78, .42, .28); wall = lin(mix(pt, vec3(dot(pt, vec3(.33))) * vec3(1.04, 1., .93), .3)) * det(2., tuv, .55); }
  }
}
float streak = nz(vec2(u * 2.6 + s4 * 17., v * .22), fu * 2.6);
float old = style == 4. || style == 5. || style == 8. ? .35 : style == 10. ? .12 + .3 * s2 : style == 7. ? .35 + s2 * .4 : .5 + s2 * .8;
float damp = smoothstep(.35, .8, nz(vec2(u, v) * .7 + s2 * 9., fw * .7));
float topz = smoothstep(2.6, .0, H - v);
wall *= 1. - old * (.36 * topz * smoothstep(.35, .8, streak) * (.4 + damp) + .11 * smoothstep(.55, .85, streak) + .1 * damp);
wall = mix(wall, wall * vec3(.62, .64, .6), old * topz * damp * .7);

vec3 col = wall; float rough = .92, metal = 0.; vec3 light = vec3(0.);
float cov = 0.;                                                          // share of the pixel that is glass or opening
float night = uDark, awake = clamp(uLit.x * 1.7, .22, 1.);
vec3 warm = vec3(1., .68, .36), cool = vec3(.78, .88, 1.);

if (vFace > .5) {                                                        // coping and the inside of the parapet
  col = wall * (vFace < 1.5 ? vec3(.92) : vec3(.72));
  col *= 1. - .35 * smoothstep(.45, .75, nz(vec2(vWorld.x + vWorld.z, v) * 1.3, fw * 1.3));
} else if (style == 5.) {                                                // glass curtain wall
  float s5 = hu(bs, 5u), s6 = hu(bs, 6u);
  float fh = 3.4 + .7 * s6, pw = s5 < .25 ? 1.15 : s5 < .75 ? 1.5 + s2 * .6 : 2.6 + s2;
  float xc = u / pw, yc = v / fh;
  float mull = 1. - pul(xc, .035, .965, fu / pw) * pul(yc, .02, .98, fv / fh);
  float ribbon = step(s3, .28);
  float spand = pul(yc, 0., mix(.12 + .22 * s6, .46, ribbon), fv / fh);
  vec2 id = floor(vec2(xc, yc));
  float var = mix(h21(id + float(bs & 255u)), .5, smoothstep(.4, 1., fw / pw));
  vec3 tint = mix(vec3(dot(vCol, vec3(.33))), vCol, .8) * (1.15 + .5 * var) + vec3(.05, .07, .09);
  vec3 frame = s3 < .4 ? vec3(.42, .44, .46) : s3 < .7 ? vec3(.07, .08, .09) : s3 < .85 ? vec3(.62, .61, .57) : vec3(.19, .12, .07);
  tint *= s5 > .8 ? vec3(1.18, .98, .74) : s5 < .12 ? vec3(.82, .84, .88) : vec3(1.);       // bronze and grey glass among the blue and green
  col = mix(tint, mix(vCol * .9 + .02, vec3(.52, .5, .45), ribbon), spand * mix(.6, 1., ribbon));  // what it mirrors: bright sky high up, the darker city low down, soft cloud shapes between
  col *= .68 + .5 * smoothstep(0., max(H, 24.), v) + .4 * (nz(vec2(u * .045 + s1 * 9., v * .03), fw * .04) - .5) - .16 * step(v, 14.) * nz(vec2(u * .12, v * .2), fw * .2);
  col = mix(col, frame, mull);
  float fin = pul(u / (pw * 6.), 0., .045, fu / (pw * 6.)) * step(.5, s4);
  col = mix(col, vec3(.55, .56, .55), fin); mull = max(mull, fin);
  if (s6 > .68) { float sun = pul(yc, .9, 1.04, fv / fh); col = mix(col, vec3(.6, .61, .6), sun); col *= 1. - .3 * pul(yc, .8, .9, fv / fh); mull = max(mull, sun); }   // sunshade ledges
  float every = 9. + floor(s4 * 6.), svc = step(every - 1.5, mod(floor(yc), every)) * step(30., H) * step(v, H - 2.);       // service floors behind louvres
  if (svc > 0.) { col = mix(col, vec3(.3, .31, .32) * (.7 + .5 * pul(v / .3, 0., .55, fv / .3)), .92); mull = 1.; }
  if (v < 4.5) { float bay = pul(u / 4.2, .07, .93, fu / 4.2) * band(v, 0., 3.8, fv); col = mix(vec3(.4, .38, .34), vec3(.03, .045, .06), bay); mull = 1. - bay; }
  metal = mix(.82 * (1. - ribbon * spand), .2, mull); rough = mix(.07 + .1 * spand + .6 * ribbon * spand, .4, mull);
  if (v > H) { col = mix(frame, vec3(.3, .31, .32), .5); metal = .3; rough = .4; }
  // panes are never quite flat: the sky breaks up across them
  vec2 wob = (h22(id + 7.3) - .5) * .05 * (1. - smoothstep(.3, .9, fw / pw));
  normal = normalize(mat3(viewMatrix) * normalize(N + T * wob.x + vec3(0., wob.y, 0.)));
  float fl = floor(yc), lit = step(hu(bs, uint(fl) + 11u), uLit.y * .8);
  float pane = mix(step(h21(floor(vec2(xc / 3., yc)) * 1.7 + 3.), .7), .7, smoothstep(.4, 1., fw / pw));
  lit = mix(lit * pane, uLit.y * .56, smoothstep(.35, .9, fv / fh));
  float bright = mix(.35 + .9 * h21(id * 3.1 + 9.), .8, smoothstep(.4, 1., fw / pw));
  light = mix(cool, warm, s4 * .7) * lit * bright * (1. - mull) * (1. - spand) * (1. - .45 * smoothstep(.5, 1., fract(yc))) * .2 * (1. + 2. * smoothstep(.4, 1., fw / pw)) * night * step(v, H);
} else {
  /* the grid of floors and bays */
  float gf = shops ? 3.5 : 0.;
  float fh = style == 1. ? 3.9 : style == 4. ? 3.15 : style == 6. ? 4.5 : style == 7. ? 2.6 : 3.;
  float nf = max(1., floor((H - gf) / fh + .5)), fhh = max((H - gf) / nf, 2.4);
  float bayW = style == 4. ? 3.6 : style == 1. ? 2.6 : style == 3. ? 2.8 : style == 2. ? 2.6 : style == 6. ? 5. : 3.1;
  float nb = max(1., floor((len - .7) / bayW + .5)), bw = max((len - .7) / nb, .5);
  float xc = (u - .35) / bw, yc = (v - gf) / fhh, fx = fu / bw, fy = fv / fhh;
  float kx = clamp(floor(xc), 0., nb - 1.), ky = max(floor(yc), 0.);
  float t = hu(ws, uint(kx)), rnd = hu(ws, uint(kx * 31. + ky) + 101u);
  float inX = len > 2.2 ? clamp(.5 + min(xc, nb - xc) / fx, 0., 1.) : 0.;
  float inY = clamp(.5 + min(yc, nf - yc) / fy, 0., 1.) * step(1.8, H - gf);
  float far = smoothstep(.09, .28, max(fx, fy));                          // from here on a window is its average

  float ax = .2, bx = .8, ay = .34, by = .8, depth = .16;
  float kind = 0.;                                                         // 0 window, 1 balcony door, 2 small, 3 gallery
  float arch = 0.;
  if (style == 10.) { ax = len < 3.4 ? -.02 : .08; bx = len < 3.4 ? 1.02 : .92; ay = .36; by = .78; depth = .24; if (len < 3.4) inX = step(.9, len); }   // ribbon windows, round the corners too
  else if (style == 0. || style == 9.) {
    if (t < .28) { ax = .08; bx = .92; ay = .03; by = .82; kind = 1.; depth = .7; }
    else if (t >= .9) { ax = .36; bx = .64; ay = .5; by = .78; kind = 2.; }
    else if (s2 < .3) { ax = .1; bx = .9; }
  } else if (style == 1.) { ax = .27; bx = .73; ay = .2; by = .82; depth = .28; arch = s3 < .6 || ky < .5 ? 1. : 0.; }
  else if (style == 2.) { ax = .035; bx = .965; ay = .03; by = .9; depth = 1.15; kind = 3.; }
  else if (style == 3.) { ax = .18; bx = .82; ay = .34; by = .76; }
  else if (style == 4.) {
    if (t < .6) { ax = .04; bx = .96; ay = .03; by = .86; kind = 1.; depth = 1.; }
    else if (t >= .9) { ax = .38; bx = .62; ay = .42; by = .82; kind = 2.; }
    else { ax = .09; bx = .91; ay = .2; by = .86; }
    if (s4 < .28) { ax = -.01; bx = 1.01; ay = .3; by = .84; kind = 0.; depth = .5; }                  // ribbon windows between slab edges
    else if (s4 < .5 && mod(kx, 3.) < .5) { ax = .02; bx = .98; ay = -.01; by = 1.01; kind = 0.; depth = .2; }   // a glazed bay, floor to floor
  } else if (style == 6.) { ax = .2; bx = .8; ay = .62; by = .84; depth = .1; }
  else if (style == 7.) { float q = hu(ws, uint(ky) * 7u + 3u); ax = .12 + .3 * q; bx = ax + .3 + .2 * s3; ay = .3 + .12 * s4; by = .72; depth = .1; if (hu(ws, uint(kx + 17. * ky)) < .38) bx = ax; }
  else if (style == 8.) { ax = .28; bx = .72; ay = .14; by = .86; arch = 1.; depth = .35; }
  if (style == 6. && rnd < .4) bx = ax;

  float covX = pul(xc, ax, bx, fx), covY = pul(yc, ay, by, fy);
  cov = covX * covY * inX * inY;

  /* sill streaks and drips under the windows */
  float under = covX * pul(yc, ay - .34, ay, fy) * inX * inY * step(bx - ax, .9);
  wall *= 1. - old * .35 * under * smoothstep(.3, .8, nz(vec2(u * 9., v * .7), fu * 9.));
  col = wall;

  /* floor slab lines, pilasters, bands */
  float slab = pul(yc, -.045, .045, fy) * inY;
  if (style == 4. && s4 < .28) { float edge = pul(yc, -.1, .17, fy) * inY; col = mix(col, vec3(.64, .63, .59) * (.75 + .4 * s2), edge); col *= 1. - .35 * pul(yc, .17, .24, fy) * inY * 0.; col *= 1. - .3 * pul(yc, .86, .9, fy) * inY; }
  else if (style == 4.) { float vert = pul(xc, -.07, .07, fx) * inX; col = mix(col, vec3(.6, .59, .55) * (.6 + .6 * s2), vert * .8); col = mix(col, col * 1.35, slab * .7); if (s3 < .35) col = mix(col, col * vec3(.45, .42, .4), step(mod(kx + float(bs & 3u), 4.), .5) * inX); }
  else if (style == 3.) { vec3 acc = s2 < .34 ? vec3(.5, .15, .08) : s2 < .67 ? vec3(.16, .27, .38) : vec3(.55, .34, .06); col = mix(col, acc, pul(xc * .5, 0., .13, fx * .5) * inX); col *= 1. - .25 * slab; }
  else if (style == 1.) { float joint = max(pul(v / .44, 0., .08, fv / .44), pul(u / .9 + floor(v / .44) * .5, 0., .04, fu / .9) * .7);
    float rust = 1. - smoothstep(fh * 1.9, fh * 2.1, v - gf);
    col *= 1. - joint * (.12 + .26 * rust);                                // dressed stone, rusticated on the lower floors
    col *= .9 + .2 * mix(h21(vec2(floor(u / .9 + floor(v / .44) * .5), floor(v / .44)) + s2 * 9.), .5, smoothstep(.15, .5, fw));
    col = mix(col, col * 1.45, pul(yc, .9, 1., fy) * inY); col *= 1. - .35 * pul(yc, .855, .9, fy) * inY; col = mix(col, col * 1.3, pul(xc, -.09, .09, fx) * inX * step(.4, s4)); }
  else if (style == 10.) {                                              // speed bands, the eyebrow and its shadow
    vec3 acc = s3 < .3 ? vec3(.27, .5, .42) : s3 < .55 ? vec3(.55, .24, .18) : s3 < .8 ? vec3(.2, .34, .5) : vec3(.7, .66, .55);
    col = mix(col, acc, pul(yc, .06, .2, fy) * inY * step(.35, s4) * .85);
    col = mix(col, vec3(.72, .69, .61), pul(yc, .78, .84, fy) * inY);
    col *= 1. - .42 * pul(yc, .68, .78, fy) * inY * step(.6, len);
    col *= 1. - .22 * pul(v / .24, 0., .3, fv / .24) * band(v, H - 1.0, H - .2, fv);
  }
  else if (style != 6. && style != 7.) { col = mix(col, col * 1.18, slab); col *= 1. - .2 * pul(yc, -.09, -.045, fy) * inY; }
  if (style == 0. || style == 3. || style == 9.) col *= 1. - .42 * covX * pul(yc, by + .02, by + .13, fy) * inX * inY * step(kind, .5);   // shadow of the chajja
  float pipe = step(.82, t) * pul(xc, .9, .935, fx) * inX * step(style, 3.5) * step(.5, abs(style - 1.)) * step(v, H);
  col = mix(col, vec3(.05, .05, .045), pipe * .7);
  float ac = step(rnd, .14) * step(kind, .5) * pul(xc, .56, .82, fx) * pul(yc, ay - .2, ay - .03, fy) * inX * inY * step(style, 4.5) * step(1.5, style == 2. ? 0. : 2.);
  col = mix(col, vec3(.55, .56, .54), ac);

  /* what is in the opening */
  float winter = hu(ws, uint(kx + 53. * ky) + 7u);
  vec3 wood = style == 1. ? (s2 < .4 ? vec3(.035, .11, .07) : s2 < .6 ? vec3(.05, .12, .2) : vec3(.1, .05, .025))
    : style == 9. || style == 2. ? (s2 < .3 ? vec3(.04, .16, .24) : s2 < .55 ? vec3(.05, .2, .13) : s2 < .75 ? vec3(.3, .08, .05) : vec3(.14, .08, .04))
    : style == 10. ? (s2 < .5 ? vec3(.045, .13, .1) : vec3(.5, .5, .46))
    : s3 < .4 ? vec3(.55, .55, .53) : s3 < .72 ? vec3(.13, .08, .05) : vec3(.04, .045, .05);
  vec3 glass = vec3(.028, .038, .05);
  vec3 avg = mix(glass + .035, wood, .28);
  if (style == 4.) avg = s4 < .5 ? vec3(.055, .085, .115) : vec3(.075, .095, .11);
  if (style == 2.) avg = mix(wall * .16, wood, .18);
  if (style == 6.) avg = vec3(.05, .06, .065);
  float aRough = style == 2. ? .9 : style == 4. ? .12 : .3;

  vec3 inside = avg; float iRough = aRough; vec3 reveal = vec3(0.); float isReveal = 0.;
  if (far < 1. && bx > ax) {
    float wx = fract(xc), wy = fract(yc);
    // the same point seen at the back of the recess
    float bxp = wx + par.x * depth / bw, byp = wy + par.y * depth / fhh;
    float mid = .5 * (ax + bx), hw = .5 * (bx - ax);
    float topAt = by - arch * (hw * bw / fhh) * (1. - sqrt(max(0., 1. - pow((bxp - mid) / hw, 2.))));
    float topF = by - arch * (hw * bw / fhh) * (1. - sqrt(max(0., 1. - pow((wx - mid) / hw, 2.))));
    if (arch > 0.) cov *= 1. - smoothstep(-fy, fy, wy - topF) * (1. - far);
    float ex = fx, ey = fy;
    float outside = 1. - smoothstep(-ex, ex, min(bxp - ax, bx - bxp)) * smoothstep(-ey, ey, min(byp - ay, topAt - byp));
    isReveal = outside;
    reveal = byp > topAt ? wall * .34 : byp < ay ? wall * 1.05 : wall * .62;
    float lx = clamp((bxp - ax) / (bx - ax), 0., 1.), ly = clamp((byp - ay) / (by - ay), 0., 1.);
    float wm = (bx - ax) * bw, hm = (by - ay) * fhh;
    if (kind == 3.) {                                                     // the back wall of a chawl gallery: doors, windows, washing
      float dx = fract(bxp * 1.0);
      vec3 back = wall * .55;
      float door = step(.12, dx) * step(dx, .42) * step(byp, .74);
      float win = step(.55, dx) * step(dx, .86) * step(.36, byp) * step(byp, .7);
      back = mix(back, wood * .9, door); back = mix(back, glass, win);
      float bars = pul(dx * 9., 0., .2, fx * 9.); back = mix(back, wood, win * bars);
      back *= .45 + .55 * smoothstep(1.02, .55, byp);                     // shade under the floor above
      vec3 cloth = h21(vec2(floor(wx * 7.), kx + ky * 13.)) < .5 ? lin(vec3(.75, .25, .3)) : h21(vec2(floor(wx * 7.), ky)) < .5 ? lin(vec3(.2, .4, .65)) : lin(vec3(.85, .82, .7));
      float hang = step(winter, .45) * step(.42, wy) * step(wy, .66 + .08 * h21(vec2(floor(wx * 7.), kx))) * step(.3, fract(wx * 7.)) * step(.25, wx) * step(wx, .75);
      float rail = max(pul(wx * bw / .16, 0., .22, fu / .16) * step(wy, .34), band(wy, .32, .365, fy));
      inside = mix(back, cloth * .8, hang); inside = mix(inside, wood * .7 + .02, rail);
      inside = mix(inside, wall * .8, 1. - pul(xc, .03, .97, fx));
      iRough = .9; isReveal = outside;
    } else {
      vec3 g = glass + .015 * ly;
      // curtains, shutters and the dim room behind
      if (winter < .42) { float side = winter < .21 ? step(lx, .3 + winter * 2.) : step(1. - (winter - .1) * 1.6, lx);
        vec3 cur = fract(winter * 37.) < .25 ? vec3(.32, .08, .09) : fract(winter * 37.) < .5 ? vec3(.07, .17, .3) : fract(winter * 37.) < .75 ? vec3(.45, .38, .24) : vec3(.55, .55, .5);
        g = mix(g, cur * (.55 + .25 * sin(lx * wm * 22.) * (1. - smoothstep(.02, .06, fu))), side); }
      else if (winter > .85) g = vec3(.008);
      if ((style == 1. || style == 9.) && winter > .5 && winter < .82) {   // louvred shutters, part open
        float shut = winter < .66 ? 1. : step(.5, abs(lx - .5) * 2.);
        g = mix(g, wood * (.75 + .5 * pul(byp * fhh / .11, 0., .5, fv / .11)), shut);
      }
      iRough = winter < .42 ? .55 : .08;
      float fr = max(1. - band(lx * wm, .065, wm - .065, fu), 1. - band(ly * hm, .065, hm - .065, fv));
      float mul = pul(lx * floor(wm / .65 + 1.), -.035, .035, fu / wm * floor(wm / .65 + 1.));
      float frames = max(fr, max(mul * .9, band(ly, .7, .735, fy)));
      g = mix(g, wood, frames * (style == 6. ? .4 : 1.)); iRough = mix(iRough, .7, frames);
      if (kind == 1.) {
        if (style == 4.) { float rail = step(ly, .34); g = mix(g, vec3(.16, .24, .26), rail * .65); g = mix(g, vec3(.5), band(ly, .33, .36, fy)); }
        else { g = mix(g, wall * .5, step(.62, lx) * .9); float rail = max(pul(wx * bw / .13, 0., .2, fu / .13) * step(ly, .4), band(ly, .39, .43, fy)); g = mix(g, vec3(.035), rail); }
      } else if ((style == 0. || style == 7. || style == 3.) && hu(bs, uint(kx + 3. * ky) + 29u) < .65) {   // window grille, flat on the wall
        float gx = (wx - ax) * bw, gy = (wy - ay) * fhh;
        float bars = max(pul(gx / .13, 0., .12, fu / .13), pul(gy / .32, 0., .07, fv / .32));
        g = mix(g, vec3(.035, .033, .03), bars * .85);
      }
      if (byp > topAt - .12) g *= .5;                                     // lintel shadow on the glass
      inside = g;
      isReveal = outside;
    }
  }
  vec3 open = mix(mix(inside, reveal, isReveal), avg, far);
  if (style == 6.) open = mix(open, vec3(.09, .11, .12), .5);
  col = mix(col, open, cov);
  if (kind == 1. && style != 4.) col = mix(col, wall * .75, pul(yc, .03, .36, fy) * covX * inX * inY * far * .45);
  rough = mix(rough, mix(mix(iRough, .9, isReveal), aRough, far), cov);
  if (style == 4.) metal = .35 * cov * (1. - isReveal * (1. - far));

  /* lit windows */
  float rate = uLit.x * (style == 6. ? .25 : 1.);
  float on = step(hu(ws, uint(kx * 13. + ky * 7.) + 61u), rate);
  float each = smoothstep(.45, 1.1, max(fx, fy));
  float kc = hu(ws, uint(kx + ky * 41.) + 83u);
  vec3 lc = mix(kc < .72 ? warm : cool, mix(cool, warm, .45 + .5 * s3), each);     // far off, a building is warm or white
  float shape = mix(1. - .7 * isReveal * (1. - far), 1., each);
  light += lc * mix(on * (.15 + .85 * kc * kc), rate * (.5 + 1.6 * s4), each) * cov * shape * night * (kind == 3. ? .18 : mix(.3, .46, each)) * (1. + .8 * each) * (.6 + dot(inside, vec3(3.)) * (1. - far) + .2 * far);
  if (style == 2. && far < 1.) light += warm * night * .3 * step(hu(ws, uint(ky) + 5u), .7) * pul(xc * .5, .2, .25, fx * .5) * pul(yc, .76, .84, fy) * inY;

  if ((style == 4. || style == 3.) && H > 40.) {
    float decks = floor(1. + s2 * 3.999), pTop = gf + decks * fhh;          // open parking decks behind slats
    if (decks > 1. && s3 > .25 && v > max(gf, fhh) && v < pTop && len > 4.) {
      float slot = pul(yc, .3, .72, fy), fins = s4 < .5 ? pul(u / .5, 0., .45, fu / .5) : pul(v / .34, 0., .5, fv / .34);
      vec3 deck = mix(vec3(.55, .53, .48), wall, .5) * (.85 + .25 * nz(vec2(u * .4, v), fw));
      col = mix(deck, mix(vec3(.018), deck * .7, fins * .8), slot);
      cov = slot; rough = .9; metal = 0.; light = warm * slot * (1. - fins * .8) * night * .1;
    }
    float every = 11. + floor(s4 * 4.), rf = step(every - 1.5, mod(ky, every)) * inY * step(60., H);
    if (rf > 0.) { float post = pul(xc, -.08, .08, fx); col = mix(vec3(.035, .035, .033), wall * .9, max(post, pul(yc, -.02, .34, fy))); light = vec3(0.); cov = 0.; rough = .9; }
  }

  /* shops along the ground floor */
  if (shops && v < gf + .2 && len > 2.5) {
    float n = max(1., floor(len / 3.6 + .5)), sw = len / n, sx = u / sw, k = clamp(floor(sx), 0., n - 1.);
    float q = hu(ws, uint(k) + 200u), q2 = hu(ws, uint(k) + 300u), q3 = hu(ws, uint(k) + 500u);
    float cat = style == 7. ? (q3 < .6 ? 3. : 2.) : floor(q3 * 5.999);
    float x = u - k * sw, seed = hu(ws, uint(k) + 800u);
    float fade = smoothstep(.035, .16, fw), farS = smoothstep(.14, .5, fw);
    float lit = step(hu(ws, uint(k) + 400u), uLit.z) * step(uShut, q);
    float sidx = cat * 4. + floor(hu(ws, uint(k) + 900u) * 3.999), kindS = hu(ws, uint(k) + 600u);
    vec2 ray = -vec2(Vt, V.y) / max(dot(V, N), dist * .16);
    vec3 sc, glow = vec3(0.); float open2 = 0.;
    float stain = nz(vec2(u * 2.3, v * 4.), fw * 4.);
    if (style == 1.) {                                                    // a stone arcade, the shops set back inside it
      float hw = sw * .5 - .3, ry = min(hw, 1.05), dx = x - sw * .5;
      float e = length(vec2(dx / hw, max(v - 2.15, 0.) / ry));
      float fe = fw / min(hw, ry);
      float inA = (1. - smoothstep(1. - fe, 1. + fe, e));
      vec3 stone = wall * (1. - .18 * line(v, .42, .02, fv) - .12 * line(u + floor(v / .42) * .4, .85, .02, fu));
      float ring = band(e, 1., 1.2, fe) * step(2.15, v);
      stone = mix(stone, stone * 1.35 * (1. - .4 * line(atan(v - 2.15, dx), .26, .03, fw)), ring);
      stone = mix(stone, wall * 1.3, band(v, 2.08, 2.22, fv) * (1. - band(x, .36, sw - .36, fu)));   // capitals
      stone = mix(stone, wall * .62 * (.8 + .4 * stain), band(v, -1., .55, fv));
      vec3 ins = stone; float isShop = 0.;
      if (inA > 0.) {
        vec2 p = vec2(x, v) + ray * .28; float e1 = length(vec2((p.x - sw * .5) / hw, max(p.y - 2.15, 0.) / ry));
        vec2 p1 = vec2(x, v) + ray * .7;
        if (e1 > 1.) ins = wall * (p.y > 2.15 ? .5 : .75);
        else if (p1.y < .32) ins = vec3(.16, .15, .13) * (.8 + .4 * stain);
        else if (p1.y > 3.25) ins = wall * .25;
        else {
          float X = p1.x - .22, W = sw - .44;   // the front, set back
          if (X > 0. && X < W && p1.y < 2.6) { ins = shop(X, p1.y, W, ray, cat, q, q2, seed, lit, fw, fade); glow = sGlow; isShop = 1.; }
          else ins = wall * .42;
          float bw2 = min(hw * 1.7, 2.6); vec2 pb = vec2(x, v) + ray * .1; vec4 bd = boardAt(pb.x - (sw - bw2) * .5, pb.y, bw2, 2.3, sidx, fu, fv);   // narrow enough to show in the arch
          ins = mix(ins, bd.rgb * .85, bd.a); glow = mix(glow, bd.rgb * lit * .9, bd.a);
        }
        if (e1 > 1.) glow = vec3(0.); else if (isShop < .5 && lit > .5) glow += ins * .35;
      }
      sc = mix(stone, ins, inA); glow *= inA * night + inA * (1. - night) * .5; open2 = inA;
    } else {
      float X = x - .17, W = sw - .34;
      float op = band(x, .17, sw - .17, fu) * band(v, .32, 2.6, fv);
      vec3 pier = mix(wall * (.55 + .5 * h11(seed * 41.)), tin2(q2), .25) * (.85 + .3 * stain);
      sc = pier;
      if (op > 0.) { vec3 ins = shop(clamp(X, 0., W), clamp(v, .321, 2.599), W, ray, cat, q, q2, seed, lit, fw, fade); sc = mix(pier, ins, op); glow = sGlow * op; open2 = op; }
      sc = mix(sc, vec3(.09, .085, .08) * (.8 + .4 * stain), band(v, 2.6, 2.74, fv) * band(x, .1, sw - .1, fu));     // the shutter's box
      vec4 bd = boardAt(x, v, sw, 2.76, sidx, fu, fv);
      sc = mix(sc, bd.rgb, bd.a);
      float on = bd.a * step(hu(ws, uint(k) + 400u), uLit.z);
      glow = mix(glow, bd.rgb * on * night * (kindS < .45 ? 1.15 : kindS < .75 ? .25 + 1.1 * smoothstep(2.8, 3.3, v) : .06), bd.a);
      float plinth = band(v, -2., .32, fv);                               // stained stone step
      sc = mix(sc, vec3(.2, .18, .15) * (.55 + .9 * stain) * (1. - .5 * band(v, -1., .1, fv)), plinth); glow *= 1. - plinth;
      glow += sc * vec3(1., .8, .55) * night * lit * .14 * (1. - op) * smoothstep(3.4, 2.2, v);   // spill on the piers
    }
    // far off a shopfront is its average
    sc = mix(sc, mix(wall * .35, vec3(.09, .075, .065), .5), farS * open2);
    glow = mix(glow, vec3(1., .84, .62) * .95 * uLit.z * (1. - uShut) * night * open2, farS);
    float m = band(v, -2., gf, fv);
    col = mix(col, sc, m); rough = mix(rough, .75, m); cov = mix(cov, open2, m); metal *= 1. - m;
    light = mix(light, glow, m);
  }
  /* houses: the ground floor has a door, a plinth, bars; taller towers stand on stilts over parked cars */
  if (!shops && style != 6. && style != 8. && v < fhh && len > 2.2 && H > 2.) {
    float m = band(v, -2., fhh - .06, fv), stain = nz(vec2(u * 2.3, v * 4.), fw * 4.);
    bool stilt = H > 17. && (style == 4. || ((style == 3. || style == 0.) && s2 < .45)) && len > 6.;
    if (stilt) {
      float n = max(1., floor(len / 3.8 + .5)), sw = len / n, k = clamp(floor(u / sw), 0., n - 1.), x = u - k * sw, top = fhh - .35;
      float op = band(x, .2, sw - .2, fu) * band(v, -2., top, fv);
      vec3 beam = wall * (.85 + .2 * stain);
      beam = mix(beam, vec3(.55, .4, .05), band(x, -1., .2, fu) * band(v, 0., .9, fv) * step(.5, fract(v / .2)));
      vec2 ray = -vec2(Vt, V.y) / max(dot(V, N), dist * .16);
      float seed = hu(ws, uint(k) + 910u);
      float D = 4.5, ty = ray.y < -1e-3 ? (.12 - v) / ray.y : ray.y > 1e-3 ? (top - v) / ray.y : 99.;
      float t = min(D, ty);
      float bu = u + ray.x * t, bz = t;
      vec3 ins = ty < D ? (ray.y < 0. ? vec3(.12, .11, .1) * (.7 + .6 * nz(vec2(bu, bz) * 1.4, fw * 2.)) : vec3(.3, .29, .26) * (1. - .35 * line(bz, 1.5, .18, fw * 2.)))
        : wall * .5 * (.7 + .5 * nz(vec2(bu * .8, v * 1.5), fw * 2.)) * (1. - .4 * band(v, -1., .6, fv));
      float flat_ = step(D, ty), dk = floor(bu / 5.5), dxw = bu - dk * 5.5;
      ins = mix(ins, vec3(.05, .09, .12), flat_ * step(h11(dk + seed), .5) * band(dxw, 1., 2., fu) * band(v, .1, 2.1, fv));
      ins = mix(ins, vec3(.04), flat_ * step(.5, h11(dk + 7.)) * band(dxw, 2.6, 4.4, fu) * band(v, 1.3, 1.9, fv) * (1. - .7 * line(dxw, .22, .04, fu)));
      ins *= 1. - .45 * t / D;
      vec2 p = vec2(x, v) + ray * 2.2;                                    // a parked car, two metres in
      vec3 paint = seed < .2 ? vec3(.6, .6, .58) : seed < .35 ? vec3(.3, .02, .02) : seed < .5 ? vec3(.04, .08, .2) : seed < .65 ? vec3(.25, .26, .28) : vec3(.04);
      float cx = abs(p.x - sw * .5);
      float body = step(cx, min(sw * .5 - .3, 1.35)) * step(.35, p.y) * step(p.y, .95);
      float cab = step(cx, .85 - max(0., p.y - .95) * .55) * step(.95, p.y) * step(p.y, 1.45);
      float wheel = 1. - smoothstep(.27, .31, length(vec2(cx - .85, p.y - .38)));
      if (seed < .8 && 2.2 < t) {
        ins = mix(ins, paint * (.6 + .5 * smoothstep(.35, 1., p.y)), body);
        ins = mix(ins, vec3(.02, .03, .045), cab); ins = mix(ins, paint, cab * step(1.36, p.y));
        ins = mix(ins, vec3(.012), wheel);
        ins = mix(ins, vec3(.3, .03, .02), body * step(.68, p.y) * step(p.y, .8) * step(.95, cx));
      }
      if (seed >= .8 && 1.6 < ty) {                                      // two-wheelers instead
        vec2 r2 = vec2(x, v) + ray * 1.6; float bx2 = mod(r2.x - .25, .95);
        float ws2 = min(length(vec2(bx2 - .18, r2.y - .34)), length(vec2(bx2 - .72, r2.y - .34)));
        float in2 = step(.3, r2.x) * step(r2.x, sw - .3);
        ins = mix(ins, vec3(.015), (1. - smoothstep(.2, .23, ws2)) * in2);
        ins = mix(ins, h11(floor((r2.x - .25) / .95) + seed * 9.) < .5 ? vec3(.04) : vec3(.3, .03, .02), band(bx2, .16, .74, fu) * band(r2.y, .42, .8, fv) * in2);
      }
      vec2 r3 = vec2(u, v) + ray * 2.9;                                  // the inner row of columns
      float col2 = band(mod(r3.x + 1.4, 3.8), 0., .42, fu) * step(2.9, ty);
      ins = mix(ins, wall * .55 * (1. - .4 * band(r3.y, -1., .7, fv)), col2);
      vec3 sc = mix(beam, ins, op);
      col = mix(col, sc, m); rough = mix(rough, .85, m); metal *= 1. - m; cov = mix(cov, op, m);
      light = mix(light, (ins * (.22 + .5 * smoothstep(0., top, v) * step(.4, seed)) + vec3(.8, .9, 1.) * band(v, top - .1, top - .05, fv) * band(x, sw * .4, sw * .6, fu) * 1.8 * step(.4, seed)) * op * night, m);
    } else {
      // one door a wall, more on a long one; the other windows get bars
      float dk = floor(s4 * nb);
      bool door = kx == dk || (nb > 3. && hu(ws, uint(kx) + 920u) < .2);
      float cx = (xc - kx - .5) * bw, hw = min(.72, bw * .4), seed = hu(ws, uint(kx) + 930u);
      float inB = step(0., xc) * step(xc, nb);
      vec3 paint = seed < .25 ? vec3(.05, .14, .22) : seed < .45 ? vec3(.05, .2, .12) : seed < .65 ? vec3(.22, .09, .04) : seed < .8 ? vec3(.28, .05, .04) : vec3(.16, .17, .18);
      if (door) {
        float frame = band(cx, -hw - .1, hw + .1, fu) * band(v, -1., 2.5, fv) * inB;
        float leaf = band(cx, -hw, hw, fu) * band(v, .3, 2.15, fv) * inB;
        float fan = band(cx, -hw, hw, fu) * band(v, 2.22, 2.42, fv) * inB;
        vec3 d = paint * (1. - .45 * max(line(cx + hw + .02, hw * .5, .03, fu), line(v, .6, .03, fv)) * (1. - smoothstep(.02, .06, fw)));
        d *= .8 + .4 * stain;
        d = mix(d, vec3(.02), band(cx, -.015, .015, fu));
        col = mix(col, wall * 1.2, frame); col = mix(col, d, leaf);
        col = mix(col, mix(vec3(.02), paint, line(cx, .12, .03, fu)), fan);
        cov = mix(cov, 1., frame);
        light = mix(light, vec3(0.), frame);
        light += (vec3(1., .72, .4) * fan * .7 + vec3(1., .75, .45) * (1. - smoothstep(.06, .1, length(vec2(cx, v - 2.62)))) * 3. * step(.55, seed)) * night * inB;
      } else if (style != 1. && kind != 1. && inB > 0.) {
        float win = band(cx, -hw - .05, hw + .05, fu) * band(v, .95, 2.25, fv);
        float bars = max(line(cx + hw, .13, .022, fu), line(v, .34, .025, fv));
        col = mix(col, paint * .5 + .02, win * bars * .9 * (1. - smoothstep(.03, .09, fw)));
      }
      float plinth = band(v, -2., .42, fv);
      col = mix(col, vec3(.2, .18, .15) * (.55 + .9 * stain), plinth); light *= 1. - plinth; cov *= 1. - plinth;
      col = mix(col, col * vec3(.7, .68, .62), smoothstep(1.3, .4, v) * nz(vec2(u * 1.3, v), fw * 1.3));   // splashed by the rain
    }
  }
  /* parapet */
  if (v > H) { col = wall; col = mix(col, col * 1.3, band(v, H + .02, H + .14, fv)); col = mix(col, col * 1.25, band(v, vW.w - .12, vW.w + .2, fv));
    col *= 1. - .3 * smoothstep(.4, .75, streak) * old; rough = .93; metal = 0.; light = vec3(0.); cov = 0.; }

  /* evening: lamps and shops light the lower floors, stairwells stay on, some towers carry a lit band (no names) */
  if (night > 0. && vFace < .5) {
    vec3 lamps = mix(vec3(1., .6, .28), vec3(.82, .9, 1.), step(.7, hu(bs, 31u)));
    light += wall * lamps * night * (1. - cov) * (.07 + (shops ? .55 : .25) * exp(-max(v, 0.) / 8.)) * (.6 + .8 * s4) * mix(.5, .85, smoothstep(.05, .4, fw)) * awake * awake;
    if (len > 6. && len < 45. && H > 6. && style != 5. && style != 6. && hu(ws, 41u) < .3) {
      float at = len * (.15 + .7 * hu(ws, 42u));
      light += vec3(.75, .9, 1.) * band(u, at - .3, at + .3, fu) * pul(v / 3., .4, .75, fv / 3.) * step(v, H) * night * 1.1 * awake;
    }
    float q = hu(bs, 51u);
    if (H > 48. && q < .34) light += (q < .1 ? vec3(1., .12, .08) : q < .18 ? vec3(.2, .45, 1.) : q < .28 ? vec3(.9, .95, 1.) : vec3(1., .65, .2)) * band(v, H - 3., H - 1.4, fv) * night * 1.7 * mix(.5, 1., awake);
  }

  /* grain of the surface, close up */
  float nk = (1. - smoothstep(.015, .05, fw)) * (1. - cov);
  if (nk > 0.) {
    vec3 nm = nrm(layer, tuv).xyz; vec2 d = (nm.xy * 2. - 1.) * nk * 1.2;
    normal = normalize(mat3(viewMatrix) * normalize(N + T * d.x + vec3(0., d.y, 0.)));
  }
}
/* the dark at the foot of a wall, where the street hides the sky */
float foot = smoothstep(-.3, 3.5, v);
col *= .66 + .34 * foot;
ao = .55 + .45 * smoothstep(0., 9., v);
diffuseColor.rgb = col; roughnessFactor = rough; metalnessFactor = metal; emis = light;
`;

/* ---------- roofs ---------- */
export const roofVertexHead = `
attribute vec4 iC;
uniform float uUnit, uMargin;
flat varying vec4 vRC; flat varying float vDirA;
#ifdef SKY
uniform highp sampler2D uCover; uniform vec2 uCoverOff; uniform float uCoverCell;
#endif
`;
export const roofVertex = `
transformed = vec3(position.x * uUnit - uMargin, position.y * .1, position.z * uUnit - uMargin);
objectNormal = vec3(0., 1., 0.);
vRC = vec4(iC.rgb, floor(iC.a * 255. + .5)); vDirA = normal.x;
#ifdef SKY
ivec2 cc = ivec2(floor((transformed.xz + modelMatrix[3].xz + uCoverOff) / uCoverCell));
if (all(greaterThanEqual(cc, ivec2(0))) && all(lessThan(cc, textureSize(uCover, 0))) && texelFetch(uCover, cc, 0).r > .5) transformed = vec3(0.);
#endif
`;
export const roofFragmentHead = `${COMMON}
flat varying vec4 vRC; flat varying float vDirA;
`;
export const roofColor = `
float a = vDirA * 6.2831853, ca = cos(a), sa = sin(a);
vec2 w = vWorld.xz, p = vec2(ca * w.x + sa * w.y, -sa * w.x + ca * w.y);
float fw = length(fwidth(p)) * .7 + 1e-4;
float type = vRC.a, id = floor(vRC.r * 255.) + floor(vRC.g * 255.) * 7. + floor(vDirA * 4096.);
float h1 = h11(id * .013 + 1.), h2 = h11(id * .029 + 2.), h3 = h11(id * .047 + 3.);
// the satellite's roof colour as a tint, never a purple or a loud blue
vec3 s = vRC.rgb; float l = dot(s, vec3(.3, .55, .15));
float chroma = s.b > s.r - .02 ? .15 : .6;
s = clamp(vec3(l) + (s - l) * chroma, .2, .8) * vec3(1.03, 1., .94);
vec3 col; float rough = .95, metal = 0.;
if (type > 1.5 && type < 2.5) {                                           // tin and asbestos sheet
  vec2 uv = p / 2.2;
  col = lin(mix(s, vec3(l), .2)) * det(7., uv, 1.);
  float rust = smoothstep(.55, .9, nz(p * .45 + h1 * 13., fw * .45));
  col = mix(col, tex(9., p / 3.), rust * (h2 < .6 ? .75 : .2));
  col *= 1. - .22 * pul(p.x / 1.1, 0., .05, fw / 1.1);                    // sheet laps
  col *= .82 + .36 * h21(floor(p / vec2(1.1, 2.4)) + h3 * 9.) * (1. - smoothstep(.4, 1.2, fw)) + .18 * smoothstep(.4, 1.2, fw);
  rough = .62; metal = .25;
} else {
  vec3 base = mix(vec3(.56, .53, .465), s, type > .5 ? .2 : .42);
  base = mix(base, vec3(.66, .65, .62), type > .5 ? .35 * h2 : 0.);
  col = lin(base) * det(12., p / 4., .9) * det(4., p / 6.3, .35);
  // waterproofing patches: white, terracotta, blue, black
  if (h1 < .62 && type < .5) {
    vec2 g = vec2(3.6 + h2 * 2.5, 2.8 + h3 * 2.), c = p / g, ic = floor(c);
    float q = h21(ic + h2 * 37.);
    if (q < .12) {
      vec2 lo = h22(ic + 4.) * .3, hi = 1. - h22(ic + 9.) * .3;
      float m = band(fract(c.x), lo.x, hi.x, fw / g.x) * band(fract(c.y), lo.y, hi.y, fw / g.y);
      vec3 pc = h3 < .42 ? vec3(.5, .49, .45) : h3 < .66 ? vec3(.36, .15, .09) : h3 < .78 ? vec3(.12, .24, .36) : vec3(.07, .07, .07);
      col = mix(col, pc * (.8 + .4 * nz(p * 1.7, fw * 1.7)), m * .85);
    }
  } else if (h1 > .86 && type < .5) col = mix(col, (h3 < .7 ? vec3(.62, .6, .55) : vec3(.34, .15, .09)) * det(12., p / 3., .6), .72);   // whole roof coated
  float blot = nz(p * .28 + h3 * 7., fw * .28), fine = nz(p * 1.4 + 3., fw * 1.4);
  col *= 1. - (type > .5 ? .1 : .24) * smoothstep(.45, .85, blot) * (.5 + fine) - .08 * smoothstep(.55, .8, fine);
  col *= 1. + .1 * smoothstep(.55, .2, blot);
  float joint = 1. - pul(p.x / 3.4, .006, .994, fw / 3.4) * pul(p.y / 3.4, .006, .994, fw / 3.4);
  col *= 1. - .18 * joint;
  float nk = 1. - smoothstep(.02, .07, fw);
  if (nk > 0.) { vec2 d = (nrm(12., p / 4.).xy * 2. - 1.) * nk * .8; vec3 wn = normalize(vec3(ca * d.x - sa * d.y, 1., sa * d.x + ca * d.y)); normal = normalize(mat3(viewMatrix) * wn); }
}
vec3 up = vec3(0.);
if (uDark > 0.) {                                                          // the glow that rises off the streets, and lamps left on the terrace
  vec2 c = p / 8., ic = floor(c);
  float on = step(h21(ic + h3 * 23.), .06), pool = max(0., 1. - length(fract(c) - .5) * 2.2), far = smoothstep(.8, 3., fw);
  up = (col * vec3(1., .68, .4) * .16 + mix(vec3(1., .7, .38), vec3(.85, .93, 1.), step(.6, h1)) * mix(on * pool * pool, .004, far) * .3) * uDark * clamp(uLit.x * 1.7, .22, 1.);
}
diffuseColor.rgb = col; roughnessFactor = rough; metalnessFactor = metal; emis = up; ao = .92;
`;

/* ---------- things: instanced box, cylinder, gable and panel ---------- */
export const propVertexHead = `
attribute vec4 iP, iD, iC;
uniform float uUnit, uMargin;
varying vec3 vL; flat varying vec3 vD, vPC, vLN; flat varying float vM, vRnd; varying vec3 vPN;
`;
export const propVertex = `
vec3 dim = iD.xyz * .05;
float yaw = iP.w / 65535. * 6.2831853, c = cos(yaw), s = sin(yaw);
vec3 q = position * dim, n = normalize(normal / max(dim, vec3(.02)));
vL = q; vD = dim; vLN = n;
transformed = vec3(c * q.x - s * q.z, q.y, s * q.x + c * q.z) + vec3(iP.x * uUnit - uMargin, iP.y * .1, iP.z * uUnit - uMargin);
objectNormal = vec3(c * n.x - s * n.z, n.y, s * n.x + c * n.z);
vPN = objectNormal;
vPC = pow(iC.rgb, vec3(2.2)); vM = floor(iC.a * 255. + .5); vRnd = fract(iP.x * .1371 + iP.z * .0917 + iP.y * .0533);
`;
export const propFragmentHead = `${COMMON}
varying vec3 vL; flat varying vec3 vD, vPC, vLN; flat varying float vM, vRnd; varying vec3 vPN;
`;
export const propColor = `
vec3 n = abs(vLN);
vec2 q = n.y > .7 ? vL.xz : n.x > n.z ? vec2(vL.z, vL.y) : vec2(vL.x, vL.y);
vec2 fq = fwidth(q) + 1e-4; float fw = max(fq.x, fq.y);
vec3 col = vPC; float rough = .9, metal = 0.; vec3 light = vec3(0.); float shadeF = 1.;
if (vM == 0.) { col *= det(0., q / 3. + vRnd, .8); col *= 1. - .3 * smoothstep(.45, .8, nz(vec2(q.x * 3. + vRnd * 9., q.y * .4), fq.x * 3.)) * step(n.y, .7);
  if (n.y < .5 && vD.y > 2.2 && vD.x > 1.5) { float door = band(vL.x, -.45, .45, fq.x) * band(vL.y, 0., 2., fq.y) * step(vLN.z, -.5); col = mix(col, vec3(.05, .09, .08), door); } }
else if (vM == 1.) {                                                       // water tanks: ribbed black, white or blue plastic
  float rib = pul(vL.y / .28, 0., .22, fwidth(vL.y) / .28) * step(n.y, .7);
  col *= 1. + .5 * rib; col *= .85 + .3 * nz(vec2(atan(vL.z, vL.x) * 3., vL.y * 2.), fw * 3.); rough = .42;
  if (n.y > .7) col *= 1.15; }
else if (vM == 2.) { col *= det(4., q / 3. + vRnd, .8); col *= 1. - .35 * smoothstep(.4, .8, nz(vec2(q.x * 2.2 + vRnd * 7., q.y * .35), fq.x * 2.2)); }
else if (vM == 3.) { vec2 uv = vec2(vL.x, n.y > .2 ? vL.z : vL.y);
  col *= det(7., uv / 2.2, 1.); float rust = smoothstep(.42, .78, nz(uv * .55 + vRnd * 19., length(fwidth(uv)) * .55));
  col = mix(col, tex(9., uv / 3.) * .9, rust * step(.35, vRnd) * .8); col *= 1. - .25 * pul(uv.x / 1.1, 0., .05, fwidth(uv.x) / 1.1); rough = .6; metal = .25; }
else if (vM == 4.) { vec2 uv = vec2(vL.x, n.y > .2 ? vL.z / max(n.y, .3) : vL.y);
  col = tex(10., uv / 2.) * (vPC / vec3(.39, .09, .036)) ;
  col = mix(col, uMean[10] * .55, smoothstep(.5, .8, nz(uv * .4 + vRnd * 11., length(fwidth(uv)) * .4)) * .6);
  if (n.y < .2) col = vPC * .7; col *= 1. + .5 * band(abs(vL.z), 0., .16, fwidth(vL.z)) * step(.2, n.y); rough = .85; }
else if (vM == 5.) { float wr = nz(vL.xz * 2.3 + vRnd * 5., fw * 2.3); col *= .72 + .5 * wr; rough = .55;
  col *= 1. - .25 * pul(vL.x / 1.6, 0., .04, fwidth(vL.x) / 1.6); }
else if (vM == 6.) { float grid = 1. - pul(vL.x / .19, .04, .96, fwidth(vL.x) / .19) * pul(vL.z / .42, .02, .98, fwidth(vL.z) / .42);
  col = mix(col, vec3(.4, .42, .45), grid); rough = .14; metal = .5; }
else if (vM == 7.) {                                                        // railings: bars close up, a tinted screen far off
  float bars = max(pul(vL.x / .14, 0., .26, fwidth(vL.x) / .14), max(band(vL.y, vD.y - .08, vD.y, fwidth(vL.y)), band(vL.y, 0., .07, fwidth(vL.y))));
  if (bars < .5 && fwidth(vL.x) < .045) discard;
  col = vPC * mix(.7, 1., bars); rough = .55; metal = .3; }
else if (vM == 8.) { col = vPC * .22; rough = .06; metal = .7; col = mix(col, vec3(.5), band(vL.y, vD.y - .07, vD.y, fwidth(vL.y))); }
else if (vM == 9.) { col = vec3(.25, .01, .005); light = vec3(3., .12, .06) * uDark * (.45 + .55 * step(.5, fract(uTime * .6 + vRnd))); }
else if (vM == 10.) { float st = pul(vL.x / .5, 0., .5, fwidth(vL.x) / .5); col = mix(col, vec3(.55, .53, .46), st * step(.5, vRnd)); col *= .85 + .3 * nz(vL.xz * 2., fw * 2.); rough = .8; }
else if (vM == 13.) { col *= .75 + .5 * nz(q * 3. + vRnd * 9., fw * 3.); col = mix(col, col * vec3(.55, .5, .42), smoothstep(.35, 0., vL.y) * .7); rough = .85; }
else if (vM == 15.) {                                                        // ship rails: two tubes on thin posts
  float tube = max(band(vL.y, vD.y - .08, vD.y, fwidth(vL.y)), band(vL.y, vD.y * .48, vD.y * .48 + .06, fwidth(vL.y)));
  float post = pul(vL.x / 1.1, 0., .06, fwidth(vL.x) / 1.1);
  if (max(tube, post) < .5 && fwidth(vL.y) < .06) discard;
  col = vPC; rough = .45; metal = .35; }
else if (vM == 16.) {                                                        // a steel ladder: two strings and treads
  float tread = pul(vL.y / .27, 0., .34, fwidth(vL.y) / .27), side = step(vD.x * .4, abs(vL.x));
  if (max(tread, side) < .5 && fwidth(vL.y) < .07) discard;
  col = vPC * (side > .5 ? .75 : 1.1); rough = .55; metal = .35; }
else if (vM == 17.) { float d = length(vec2(vL.x / max(vD.x, .1), vL.z / max(vD.z, .1))) * 2.; col = vPC * mix(.55, 1., smoothstep(.25, .9, d)); rough = .5; metal = .2; }
else if (vM == 14.) { col = vec3(.6); light = vec3(1.9, 2.2, 2.5) * uDark * step(vRnd, uLit.z * 1.2); }
else if (vM == 11.) { if (n.y < .5) { float fan = 1. - smoothstep(.17, .2, length(q - vec2(.08, vD.y * .5))); col = mix(col, vec3(.08), fan * (1. - smoothstep(.03, .1, fw))); }
  col *= 1. - .2 * nz(q * 5., fw * 5.); rough = .55; }
else { col *= det(5., q / 1.5, .8); }
#ifdef PANEL
if ((vM == 11. || vM == 17.) && length(vL.xz / max(vD.xz, vec2(.1))) > .5) discard;
#endif
if (n.y < .7 && vM != 9.) shadeF = .7 + .3 * smoothstep(0., .9, vL.y);
diffuseColor.rgb = col * shadeF; roughnessFactor = rough; metalnessFactor = metal; emis = light; ao = .9;
`;

/* ---------- boards and hanging signs: a box, lettered on its two broad faces ---------- */
export const signVertexHead = `
attribute vec4 iP, iD, iC;
varying vec2 vUv2; flat varying vec4 vI; flat varying float vFront;
`;
export const signVertex = `
vec3 q = position * iD.xyz * .05;
float yaw = iP.w / 65535. * 6.2831853, c = cos(yaw), s = sin(yaw);
transformed = vec3(c * q.x - s * q.z, q.y, s * q.x + c * q.z) + vec3(iP.x, iP.y * .1, iP.z);
objectNormal = vec3(c * normal.x - s * normal.z, normal.y, s * normal.x + c * normal.z);
vUv2 = uv; vI = floor(iC * 255. + .5); vFront = step(.5, abs(normal.z));
`;
export const signFragmentHead = `
uniform sampler2D uAtlas; uniform vec3 uLit;
varying vec2 vUv2; flat varying vec4 vI; flat varying float vFront;
`;
export const signColor = `
float idx = vI.x;
vec4 cell = idx < 63.5 ? vec4(mod(idx, 2.) * 1024., floor(idx * .5) * 160., 1024., 160.) : vec4((idx - 64.) * 128., 1920., 128., 128.);
vec2 at = cell.xy + vec2(clamp(vUv2.x, .004, .996), 1. - clamp(vUv2.y, .01, .99)) * cell.zw;
vec3 t = textureGrad(uAtlas, vec2(at.x / 2048., 1. - at.y / 2048.), dFdx(vUv2) * cell.zw / 2048., dFdy(vUv2) * cell.zw / 2048.).rgb;
vec3 col = mix(vec3(.05, .048, .045), t, vFront);
float on = step(vI.y / 255., uLit.z) * vFront, kind = vI.z / 255.;
diffuseColor.rgb = col; roughnessFactor = .55; metalnessFactor = 0.; ao = .95;
emis = t * on * uDark * (kind < .45 ? 1.15 : kind < .75 ? .25 + 1.1 * smoothstep(.2, 1., vUv2.y) : .06);
`;
