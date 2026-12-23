/* The ground's shader: land and water in one surface, told apart by a signed distance to the shore, so there is no water
   plane to fight with and the shore stays sharp at any zoom. Read by ground.js. Class and water kind numbers are those of
   scripts/build_3d_ground.py. */
export const HEAD = `
precision highp sampler2DArray;
uniform sampler2D uCol, uSurf, uOverC, uOverS, uMask;
uniform sampler2DArray uMatC, uMatN;
uniform vec4 uRect, uOverRect, uUv;          // world x, z, width, depth; uUv: scale, offset, texture size
uniform float uRegion, uHasEnv;
uniform vec4 uTint[16];                      // class colour (linear), a: how far it replaces the satellite's up close
uniform vec4 uKindOf[16];                    // x: material layer, y: its size in metres, z: strength of its pattern, w: relief
uniform vec3 uMean[11];
vec3 gN; float gWet;

// value noise with its slope: x value, yz d/dp
vec3 dnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f), du = 6. * f * (1. - f);
  float a = h21(i), b = h21(i + vec2(1, 0)), c = h21(i + vec2(0, 1)), d = h21(i + vec2(1, 1));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y, du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
}
const mat2 R1 = mat2(.80, .60, -.60, .80), R2 = mat2(.28, .96, -.96, .28), R3 = mat2(-.66, .75, -.75, -.66);
// one octave of waves L metres long going with 'v': adds its slope, or, too small to see, adds to the roughness
void wave(vec2 p, mat2 R, float L, vec2 v, float amp, float fp, inout vec2 slope, inout float lost) {
  float seen = clamp(L / fp * .4 - .7, 0., 1.);
  if (seen > 0.) { vec3 n = dnoise((R * p) / L + v * uTime / L); slope += (n.yz * R) * amp * seen; }
  lost += amp * amp * (1. - seen);
}
// how open a coast is to the Arabian Sea: the peninsula's west side and everything north of Mahim, not the harbour or creeks
float westOf(vec2 p) { return max(1. - smoothstep(-5200., -3900., p.x), (1. - smoothstep(-3000., -1500., p.x)) * (1. - smoothstep(0., 3000., p.y))); }
float sdfOf(float byte, float range) { float e = (byte * 255. - 128.) / 127.; return e * abs(e) * range; }

// a surface from the arrays: two sizes and turns, swapped by noise, so no tile shows
void surface(float layer, float size, vec2 p, out vec3 c, out vec3 n) {
  int L = int(layer + .5);
  vec2 ua = p / size, ub = (R2 * p) / (size * 1.61) + 7.3;
  float k = smoothstep(.32, .68, vnoise(p / (size * 1.3) + 3.7));
  vec4 na = texture(uMatN, vec3(ua, layer)), nb = texture(uMatN, vec3(ub, layer));
  // the pattern's light and shade, hardly its colour: dividing channel by channel turned leaves into purple and green specks
  vec3 t = mix(texture(uMatC, vec3(ua, layer)).rgb, texture(uMatC, vec3(ub, layer)).rgb, k);
  c = vec3(dot(t, vec3(.3, .59, .11)) / dot(uMean[L], vec3(.3, .59, .11)));
  c = clamp(mix(c, t / uMean[L], .08), .4, 1.8);
  vec2 a = (na.xy * 2. - 1.), b = (nb.xy * 2. - 1.);
  a.y = -a.y; b.y = -b.y; b = b * R2;
  n = vec3(mix(a, b, k), mix(na.z, nb.z, k));
}
`;

export const COLOR = `
vec2 wp = vWorld.xz;
vec2 dx_ = dFdx(wp), dy_ = dFdy(wp);
float fp = max(.02, sqrt(length(dx_) * length(dy_)));      // metres a pixel covers
vec2 ouv = (wp - uOverRect.xy) / uOverRect.zw;
vec2 off = max(max(-ouv, ouv - 1.), 0.);
float outside = step(1e-6, off.x + off.y);
if (uRegion > .5 && outside < .5 && texture2D(uMask, ouv).r > .5) discard;       // a detailed tile is in place here
// past the data: carry the edge on, ragged, so no streaks and no edge of the world
vec2 cuv = clamp(ouv + outside * (vec2(fbm(wp / 2300.), fbm(wp / 2300. + 9.)) - .47) * .09, .002, .998);
vec4 ovs = texture2D(uOverS, cuv); vec3 ovc = texture2D(uOverC, cuv).rgb;
float ovd = sdfOf(ovs.r, 6000.);

vec2 uv = (wp - uRect.xy) / uRect.zw;
vec2 tuv = uRegion > .5 ? cuv : uv * uUv.x + uUv.y;
vec4 sm = uRegion > .5 ? ovs : texture2D(uSurf, tuv);
vec2 cs = vec2(textureSize(uCol, 0));
vec3 sat = uRegion > .5 ? ovc : texture2D(uCol, uv * (cs - 2.) / cs + 1. / cs).rgb;
float d = uRegion > .5 ? ovd : sdfOf(sm.r, 600.);
float near = 1. - smoothstep(.7, 5., fp);
float grain = vnoise(wp / 3.1) - .5;
d += grain * 1.6 * near + (vnoise(wp / 11.) - .5) * 2.4;
float aa = max(fp * .7, .2);
float wet = 1. - smoothstep(-aa, aa, d);

// ---------- what the ground here is made of: the four texels round the point ----------
ivec2 size_ = textureSize(uSurf, 0);
vec2 st = tuv * vec2(size_) - .5 + (vec2(vnoise(wp / 5.3), vnoise(wp / 5.3 + 31.)) - .5) * 1.3 * near;
ivec2 i0 = ivec2(floor(st)); vec2 f = fract(st);
int cls[4]; float w[4];
float kindB = 0.;
for (int k = 0; k < 4; k++) {
  ivec2 o = ivec2(k & 1, k >> 1);
  ivec2 at = clamp(i0 + o, ivec2(0), size_ - 1);
  vec4 t = texelFetch(uSurf, at, 0);
  cls[k] = uRegion > .5 ? (t.g > .45 ? 1 : -1) : int(t.g * 255. / 8. + .5);
  w[k] = (o.x == 1 ? f.x : 1. - f.x) * (o.y == 1 ? f.y : 1. - f.y);
}
float kind = floor(texelFetch(uSurf, clamp(ivec2(tuv * vec2(size_)), ivec2(0), size_ - 1), 0).b * 255. / 8. + .5);
float city = 0., sand = 0., soft = 0., wild = 0., pitch = 0., salt = 0., farm = 0., mang = 0., built = 0.;
vec4 tint = vec4(0.); float tw = 0.;
int top = -1; float topW = 0.; int second = -1; float secondW = 0.;
for (int k = 0; k < 4; k++) {
  int c = cls[k]; if (c < 0) continue;
  float s = 0.; for (int j = 0; j < 4; j++) if (cls[j] == c) s += w[j];
  if (c == 1) city += w[k]; if (c == 5) sand += w[k]; if (c == 6 || c == 15) soft += w[k]; if (c == 0 || c == 3) wild += w[k];
  if (c == 9) pitch += w[k]; if (c == 11) salt += w[k]; if (c == 14) farm += w[k]; if (c == 15) mang += w[k];
  if (c == 1 || c == 8 || c == 12 || c == 13) built += w[k];
  tint += uTint[c] * w[k]; tw += w[k];
  if (c != top && s > topW) { second = top; secondW = topW; top = c; topW = s; }
  else if (c != top && c != second && s > secondW) { second = c; secondW = s; }
}
if (uRegion > .5) city = ovs.g;
if (tw > 0.) tint /= tw;

vec3 alb = sat; vec3 wN = vWorldN; float rough = .95;
// broad unevenness, seen from high up
float big = fbm(wp / 340.), mid = vnoise(wp / 41.);
alb *= .86 + .28 * big + (mid - .5) * .16 * (1. - smoothstep(8., 25., fp));

if (wet < .999) {
  float lum = dot(sat, vec3(.3, .59, .11));
  if (uRegion < .5) {
    float detail = 1. - smoothstep(.35, 2.4, fp);
    float close = 1. - smoothstep(1.5, 9., fp);
    vec3 ground = mix(sat, tint.rgb * clamp(.55 + lum * 2.6, .7, 1.35), tint.a * close);
    float layer = -1., lsize = 4., lstr = 0., relief = 0.;
    if (top >= 0) { vec4 m = uKindOf[top]; layer = m.x; lsize = m.y; lstr = m.z; relief = m.w; }
    // ---------- city ground: compacted dust, patched concrete, a little old tar and paving, stained; no edges to read as giant slabs ----------
    if (city > .01) {
      vec2 q = wp + (vec2(vnoise(wp / 5.), vnoise(wp / 5. + 5.)) - .5) * 4.;
      float cem = smoothstep(.4, .66, fbm(q / 21.)), brick = smoothstep(.55, .7, fbm(R1 * q / 15. + 31.)), tar = smoothstep(.6, .75, fbm(R2 * q / 13. + 13.));
      vec3 pc = mix(vec3(.228, .188, .118), vec3(.226, .208, .158), cem);
      pc = mix(pc, vec3(.208, .163, .108), brick); pc = mix(pc, vec3(.158, .146, .116), tar);
      pc *= .95 + .1 * vnoise(q / 2.3);
      float patches = 1. - smoothstep(1.5, 6., fp);
      ground = mix(ground, mix(vec3(.22, .19, .128), pc, patches) * clamp(.6 + lum * 2.2, .72, 1.3), city * close * .85);
      if (top == 1) {
        bool paved = brick > .5 && tar < .5;
        layer = paved ? 7. : cem > .5 ? 10. : 3.; lsize = paved ? 2.1 : cem > .5 ? 3.2 : 2.6; lstr = paved ? .55 : cem > .5 ? .6 : .4; relief = .6;
      }
      float stain = smoothstep(.52, .78, fbm(wp / 4.2 + 2.));
      ground *= 1. - stain * .22 * city * detail;
      // stood on, it is darker and made of something: worn slabs in some places, cast concrete with joints and cracks in others
      float foot = city * (1. - smoothstep(25., 110., uAlt)) * (1. - smoothstep(.02, .16, fp));
      if (foot > .01) {
        vec2 g = R1 * wp; float slab = smoothstep(.42, .5, vnoise(wp / 19. + 3.)), size = mix(2.4, .6, step(.5, slab));
        g /= size; g.x += .5 * mod(floor(g.y), 2.);
        vec2 e = min(fract(g), 1. - fract(g)) * size; float one = h21(floor(g) + 7.);
        float joint = 1. - smoothstep(.006, .012 + fp * 1.2, min(e.x, e.y));
        vec2 kink = wp + .35 * vec2(vnoise(wp * 3.1), vnoise(wp * 3.1 + 9.));       // hairlines that jerk about, only here and there
        float crack = (1. - smoothstep(.002, .006 + fp * .5, abs(vnoise(kink * 1.3 + 4.) - .5) * .6)) * smoothstep(.55, .7, vnoise(wp / 5.)) * (1. - smoothstep(.004, .03, fp));
        float dirt = smoothstep(.35, .75, fbm(wp / 1.7 + 9.));
        ground *= mix(1., (.60 + .2 * one) * (1. - .45 * joint) * (1. - .3 * crack) * (1. - .22 * dirt), foot);
      }
    }
    // ---------- steep ground: laterite and black rock through dry scrub ----------
    float slope = 1. - vWorldN.y;
    float rocky = smoothstep(.09, .27, slope + (vnoise(wp / 37.) - .5) * .14) * (wild + city * .3);
    if (rocky > .01) {
      vec3 stone = mix(vec3(.2, .115, .062), vec3(.12, .105, .085), smoothstep(.4, .62, vnoise(wp / 63. + 8.)));
      ground = mix(ground, stone * clamp(.55 + lum * 2.5, .7, 1.4), rocky * .8);
      if (rocky > .5) { layer = 5.; lsize = 17.; lstr = .9; relief = 1.4; }
    }
    if (layer >= 0.) {
      vec3 c, n; surface(layer, lsize, wp, c, n);
      // a second material where two meet, broken up by the grain of the first
      if (second >= 0 && secondW > .08) {
        vec4 m = uKindOf[second]; vec3 c2, n2; surface(m.x, m.y, wp, c2, n2);
        float k = smoothstep(-.12, .12, secondW - topW + (dot(c2, vec3(.33)) - dot(c, vec3(.33))) * .35);
        c = mix(c, c2, k); n = mix(n, n2, k); lstr = mix(lstr, m.z, k);
      }
      ground *= mix(vec3(1.), clamp(c, .25, 2.2), lstr * detail);
      wN = normalize(wN + vec3(n.x, 0., n.y) * relief * detail);
      rough = mix(.95, clamp(n.z, .8, 1.), detail);
    }
    if (pitch > .01) ground *= 1. + pitch * close * .09 * sign(sin(dot(wp, vec2(.91, .42)) * .62)) * (1. - smoothstep(1., 3., fp));
    if (farm > .01) {                        // small dry fields between bunds
      vec2 q = R1 * wp / vec2(34., 52.) + vnoise(wp / 80.) * .8; float h = h21(floor(q));
      vec2 e = fract(q); e = min(e, 1. - e) * vec2(34., 52.);
      vec3 fc = h < .4 ? vec3(.23, .16, .075) : h < .7 ? vec3(.17, .1, .055) : vec3(.085, .12, .038);
      ground = mix(ground, mix(ground, fc, .35) * (1. - .16 * (1. - smoothstep(.6, .6 + fp, min(e.x, e.y)))), farm * (1. - smoothstep(2., 8., fp)));
    }
    if (mang > .01) ground *= 1. + mang * (dnoise(wp / 4.3).x * .9 + vnoise(wp / 13.) * .5 - .72) * (1. - smoothstep(1.5, 6., fp));
    if (soft > .01) {                        // tidal mud shines where it is still wet
      float pool = smoothstep(.56, .68, fbm(wp / 19.)) * (soft - mang);
      ground = mix(ground, vec3(.07, .062, .045), pool * .8); rough = mix(rough, .18, pool);
    }
    alb = ground * (.9 + .2 * big + (mid - .5) * .1 * (1. - smoothstep(8., 25., fp)));
    if (salt > .01) {                        // salt pans: pale crust and brine between low earth bunds
      vec2 q = R2 * wp / vec2(46., 71.); float h = h21(floor(q));
      vec2 e = fract(q); e = min(e, 1. - e) * vec2(46., 71.);
      vec3 pan = h < .45 ? vec3(.46, .43, .36) : h < .75 ? vec3(.22, .18, .13) : vec3(.11, .12, .09);
      pan *= .85 + .3 * vnoise(wp / 7.);
      float bund = 1. - smoothstep(1., 1. + fp, min(e.x, e.y));
      pan = mix(pan, vec3(.16, .11, .065), bund);
      float k = salt * (1. - smoothstep(9., 30., fp));
      alb = mix(alb, pan, k); rough = mix(rough, h < .45 ? .8 : .12, k * (1. - bund));
    }
  }
  if (sand > .02) alb = mix(alb, vec3(.38, .295, .18) * (.9 + .2 * vnoise(wp / 1.7)), smoothstep(.2, 1., sand) * .8 * (1. - smoothstep(1.5, 8., fp)));
  // ---------- the edge of the water ----------
  float shoreNear = 1. - smoothstep(6., 22., fp);
  if (d < 26. && shoreNear > 0.) {
    float soft_ = max(sand, soft);
    float damp = (1. - smoothstep(-2., 24., d + (vnoise(wp / 13.) - .5) * 9.)) * sand;
    if (sand > .5) alb *= 1. + (fbm(wp / 5.5) - .5) * .45 * (1. - smoothstep(1., 4., fp)) + (vnoise(wp / .45) - .5) * .25 * (1. - smoothstep(.08, .3, fp));
    alb *= 1. - damp * .45 * shoreNear; rough = mix(rough, .25, damp * shoreNear);
    float seaKind = step(.5, kind) * step(kind, 1.5);
    float wall = clamp((built + city + ovs.g) * 2., 0., 1.) * (1. - soft_) * (1. - smoothstep(2.6, 3.6, d + grain * 1.5)) * shoreNear * step(.5, kind) * step(kind, 2.5);
    if (wall > .01) {                        // dressed stone along built shores; dumped blocks only where the open sea hits
      float rough_ = seaKind * westOf(wp);
      vec3 n = dnoise(wp / 1.5);
      float lumps = (1. - smoothstep(.3, 1.2, fp)) * (.25 + .75 * rough_);
      vec3 rock = vec3(.19, .176, .152) * (1. + (n.x - .5) * .7 * lumps) * (.9 + .2 * vnoise(wp / 6.)) * mix(.6, 1., smoothstep(0., 1.4, d));
      alb = mix(alb, rock, wall); wN = normalize(wN + vec3(-n.y, 0., -n.z) * .28 * lumps * wall); rough = mix(rough, .85, wall);
    }
    if (built + city > .4 && sand < .1 && seaKind > .5) {    // the parapet just behind
      float line = (1. - smoothstep(.45, .45 + fp, abs(d - 3.6))) * (1. - smoothstep(1., 3., fp));
      alb = mix(alb, vec3(.33, .31, .27), line * .8 * (1. - soft_));
    }
  }
}

// ---------- water ----------
gWet = wet;
if (wet > .001) {
  float open_ = smoothstep(120., 2200., -ovd) * step(kind, 2.5);
  float west = westOf(wp);
  float swell = open_ * (.25 + .75 * west);
  float deep = smoothstep(4., 420., -d);
  // a creek is the sea's own water near a shore: a colour of its own showed as a stepped edge at every river mouth
  vec3 wc = kind < 2.5 ? mix(vec3(.115, .12, .072), mix(vec3(.04, .085, .072), vec3(.017, .055, .068), swell), deep)
          : kind < 3.5 ? vec3(.012, .035, .028) : kind < 4.5 ? vec3(.04, .31, .38) : vec3(.19, .17, .12);
  if (kind < 2.5) wc = mix(wc, ovc * .75, .4);
  // waves
  float amp = kind > 2.5 ? (kind > 3.5 && kind < 4.5 ? .12 : .09) : .11 + .17 * swell;
  vec2 slope = vec2(0.); float lost = 0.;
  float slick = fbm(wp / 760. + vec2(uTime * .004, 0.));      // wind patches, seen from high up
  float ruffle = .65 + .8 * slick;
  if (kind < 3.5 || kind > 4.5) {
    wave(wp, R1, 71., vec2(1.6, .4), amp * .5 * swell, fp, slope, lost);
    wave(wp, mat2(1.), 23., vec2(2.6, -1.1), amp * .55 * ruffle, fp, slope, lost);
    wave(wp, R2, 8.7, vec2(1.2, 1.7), amp * .6 * ruffle, fp, slope, lost);
  }
  wave(wp, R3, 3.1, vec2(1.1, .3), amp * .55 * ruffle, fp, slope, lost);
  wave(wp, R1, 1.15, vec2(-.5, .7), amp * .4, fp, slope, lost);
  if (swell > .05) {                         // long lines of swell rolling in from the west
    float ph = (wp.x * .96 + wp.y * .28) * .105 - uTime * .75 + vnoise(wp / 95.) * 7.;
    slope += vec2(.96, .28) * cos(ph) * .045 * swell * clamp(60. / fp * .4 - .7, 0., 1.) * smoothstep(.25, .6, vnoise(wp / 140.));
  }
  slope *= 1. + (1. - open_) * -.3;
  float wr = clamp(.07 + sqrt(lost) * .7 + (slick - .5) * .16 + smoothstep(2., 30., fp) * .1, .05, .42);
  if (kind > 3.5 && kind < 4.5) wr = .08;
  wc *= .9 + .2 * slick;
  // surf and foam at the shore
  float foam = 0.;
  if (d > -16. && kind < 1.5 && fp < 5.) {
    float n = vnoise(wp / 2.3 + uTime * .35) * .65 + vnoise(wp / .8 - uTime * .5) * .35;
    float run = fract(d / 9. + uTime * .11 + vnoise(wp / 40.) * 2.);
    foam = smoothstep(.45, .8, n) * ((1. - smoothstep(.5, 3.5, -d)) + smoothstep(.82, 1., run) * (1. - smoothstep(4., 16., -d)) * west * .8) * (1. - smoothstep(1.5, 5., fp));
    foam = clamp(foam * mix(.12 + .5 * west, 1., clamp(sand * 2., 0., 1.)), 0., 1.);
  }
  wc = mix(wc, vec3(.14, .12, .075), (1. - smoothstep(0., 12., -d)) * .55 * step(kind, 2.5));
  wc = mix(wc, vec3(.6, .6, .56), foam);
  vec3 wn = normalize(vec3(-slope.x, 1., -slope.y));
  alb = mix(alb, wc, wet); wN = normalize(mix(wN, wn, wet)); rough = mix(rough, mix(wr, .7, foam), wet);
}
diffuseColor.rgb = alb; roughnessFactor = rough; gN = wN;

// ---------- without a sky to reflect (a bare test), a plain one ----------
if (uHasEnv < .5 && wet > .001) {
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = .02 + .98 * pow(1. - clamp(dot(V, wN), 0., 1.), 5.);
  emis += mix(uHazeCol, vec3(.22, .36, .58), clamp(reflect(-V, wN).y * 2., 0., 1.)) * fres * wet * (1. - uDark * .97) * .8;
}
// ---------- night: lamps over the built ground, their smear on the water near it ----------
if (uDark > .01) {
  float glow = clamp(ovs.g * 1.25, 0., 1.);
  vec2 q = wp / 27.; vec2 c = floor(q), j = h22(c);
  float lit = step(.55, h21(c + 71.)), r = length(fract(q) - .2 - .6 * j) * 27.;
  float lamp = lit * exp(-r * r / 9.);        // small enough to die out before its square ends
  float dots = mix(lamp * 1., .016, smoothstep(1.2, 6., fp));
  vec3 warm = mix(vec3(1., .5, .16), vec3(1., .78, .5), h21(c + 5.));
  float blot = smoothstep(.3, .75, fbm(wp / 190.));
  emis += warm * uDark * (1. - wet) * glow * (dots + .012) * (.35 + 1.3 * blot) * .55;
  if (wet > .01) {
    float shore = (1. - smoothstep(10., 260., -d)) * clamp(ovs.g * 2.5, 0., 1.);
    vec2 rel = vWorld.xz - cameraPosition.xz; float a = atan(rel.x, rel.y);          // lamps on the far bank smear towards the viewer
    float streak = smoothstep(.55, .9, vnoise(vec2(a * 150., length(rel) / 90.))) * (.55 + .45 * vnoise(wp / 1.6 + uTime * .5));
    emis += mix(vec3(1., .55, .2), vec3(1., .82, .6), vnoise(vec2(a * 60., 3.))) * uDark * wet * shore * shore * streak * .06;
  }
}
`;

export const NORMAL = `normal = normalize(mat3(viewMatrix) * gN);`;
