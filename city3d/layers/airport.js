/* One cell per airfield. The thresholds and taxi graph come from air.js and data/airports.json. */
import { HEAD } from '../mat.js';
import { ATMOS } from '../atmos.js';

const sites = { '11508_7306': 'BOM', '11517_7311': 'NMI' };
const worker = new URL('./airport.worker.js', import.meta.url);
const surface = {
  vertexHead: 'attribute vec4 field; varying vec4 vField;',
  vertex: 'vField = field;', depthVertex: '',
  fragmentHead: 'varying vec4 vField;',
};
const offset = (n) => ({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: n });

const PAVING = `
  int k = int(vField.x + .5);
  vec2 p = vWorld.xz, m = vField.yz;
  vec2 dx = dFdx(p), dy = dFdy(p), fw = max(fwidth(m), vec2(.0001));
  float span = max(fw.x, fw.y), closeUp = 1.0 - smoothstep(.15, .85, span);
  float patchy = vnoise(p * .042), dust = vnoise(p * .42);
  vec3 albedo;
  if (k < 2) {
    float turf = textureGrad(tGrass, p / 6., dx / 6., dy / 6.).g;
    float healthy = clamp(.68 * fbm(p * .009) + .51 * patchy + .13 * dust, 0., 1.);
    if (k == 1) healthy *= .06 + .51 * dust;
    albedo = mix(vec3(.32,.212,.112), vec3(.104,.161,.046), healthy);
    albedo *= (.74 + 1.37 * turf) * (.8 + .4 * vnoise(p * .019 + 15.));
    albedo *= 1. + .052 * sin(m.x * .84) * (1. - smoothstep(1., 6., span));
    roughnessFactor = .97;
  } else if (k == 2) {
    float textureL = textureGrad(tSlab, p / 5., dx / 5., dy / 5.).g;
    vec2 slab = m / vec2(6., 5.);
    vec2 seam = (.5 - abs(fract(slab) - .5)) * vec2(6., 5.);
    vec2 joint = clamp((.036 - seam) / fw + .5, vec2(0.), min(vec2(1.), .072 / fw));
    float fade = 1. - smoothstep(.7, 4., span);
    albedo = vec3(.417,.392,.344) * (.77 + 2.2 * textureL) * (.84 + .26 * patchy);
    albedo *= 1. + (h21(floor(slab)) - .5) * .23 * fade - .61 * max(joint.x, joint.y) * fade;
    roughnessFactor = .81;
  } else {
    vec3 tar = textureGrad(tTar, p / 3.5, dx / 3.5, dy / 3.5).rgb;
    albedo = (k == 4 ? vec3(.144,.14,.132) : k == 3 ? vec3(.205,.191,.171) : vec3(.087,.088,.089));
    albedo *= (.72 + 3.6 * tar.g) * (.88 + .22 * patchy);
    vec2 bump = textureGrad(tBump, p / 3.5, dx / 3.5, dy / 3.5).rg * 2. - 1.;
    vec3 n = vWorldN + vec3(bump.x,0.,bump.y) * .45 * closeUp;
    if (k >= 5) {
      // Cross-cut grooves and overlapping touchdown streaks in the runway frame.
      float a = min(m.x, vField.w - m.x), r = abs(m.y);
      float groove = sin(m.x * 157.08) * (1. - smoothstep(.006, .031, fw.x));
      n.x += .075 * groove;
      float path = 1. - smoothstep(3.8, 10., r);
      float wear = smoothstep(105., 360., a) * (1. - smoothstep(530., 1260., a));
      float tracks = vnoise(vec2(m.y * 2.9, m.x * .023));
      float streak = mix(.5, tracks, closeUp) + .38 * vnoise(m * vec2(.01, .85));
      float rubber = wear * path * (.2 + .78 * smoothstep(.27, 1.22, streak));
      albedo *= (1. + .085 * groove) * (1. - .7 * rubber) * (.9 + .1 * smoothstep(5., 20., r));
      roughnessFactor = .84 - .27 * rubber;
    }
    normal = normalize(mat3(viewMatrix) * n);
  }
  diffuseColor.rgb = albedo;
`;

const PAINT = `
  int k = int(vField.x + .5);
  float fw = length(fwidth(vWorld.xz));
  vec3 col = k == 7 ? vec3(.72,.707,.65) : k == 8 ? vec3(.91,.54,.026) : k == 9 ? vec3(.61,.062,.025) : vec3(.033,.03,.025);
  float grain = (vnoise(vWorld.xz * 8.) - .5) * (1. - smoothstep(.04, .24, fw));
  float wear = mix(vnoise(vWorld.xz * .51), .5, smoothstep(.4, 2., fw));
  diffuseColor.rgb = col * (.79 + .23 * wear + grain * .53);
  if (k != 7) diffuseColor.a *= 1. - smoothstep(.45, 2.7, fw);
  roughnessFactor = .67;
  emis = diffuseColor.rgb * uDark * .06;
`;

const PATCHES = `
  vec2 p = vField.yz;
  float r = dot(p,p);
  if (vField.x < .5) {
    float stain = fbm(vWorld.xz * .64);
    diffuseColor.rgb = vec3(.055,.044,.037);
    diffuseColor.a = (1. - smoothstep(.05, .93, r)) * (.09 + .55 * smoothstep(.36,.78,stain));
    roughnessFactor = .46;
  } else {
    diffuseColor.rgb = vec3(0.);
    diffuseColor.a = uDark * (1. - smoothstep(.0, 1., r)) * .6;
    emis = vec3(.36,.27,.162) * (1. - .62 * r);
  }
`;

function lamps(ctx) {
  const T = ctx.THREE;
  return new T.ShaderMaterial({
    uniforms: { ...ctx.U, pixels: { value: 900 } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: `${HEAD}
      attribute vec4 beam;
      uniform float pixels;
      varying vec3 flux, world;
      void main() {
        vec4 p = modelMatrix * vec4(position,1.);
        world = p.xyz;
        vec3 eye = cameraPosition - world;
        float dist = max(length(eye), .1);
        float along = dot(eye.xz, beam.yz);
        float kind = beam.x;
        vec3 white = vec3(1.,.91,.73), red = vec3(1.,.021,.003);
        flux = white;
        float power = 4.6, diameter = .74;
        if (kind == 1.) { flux = vec3(.035,.19,1.); power = 3.; diameter = .51; }
        if (kind == 2.) {
          float flash = 1. - smoothstep(.0, .072, abs(fract(uTime * 2. + beam.w + .5) - .5));
          power += 15. * flash; diameter += 1.35 * flash;
        }
        if (kind == 3.) flux = mix(vec3(.025,1.,.2), red, smoothstep(-.01,.01,along/dist));
        if (kind >= 4. && kind <= 7.) {
          float slope = eye.y / max(length(eye.xz), .1);
          float limit = .0524 + (kind - 5.5) * .005;
          flux = mix(red, white, smoothstep(limit-.001, limit+.001, slope));
          power = 6.5 * smoothstep(.2,.8,-along/dist); diameter = 1.65;
        }
        if (kind == 8.) { power = 5.; diameter = 3.4; }
        float reach = kind == 1. ? 1. - smoothstep(2200., 5400., dist) : 1. - smoothstep(4800., 14800., dist);
        flux *= power * reach * smoothstep(.02,.65,uDark);
        float floorPx = kind == 1. ? 3.4 : 5.3;
        gl_PointSize = clamp(diameter * pixels / dist + floorPx, 1., 68.);
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `${HEAD}
      ${ATMOS}
      varying vec3 flux, world;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        float d = dot(p,p);
        float f = exp(-25. * d) + .15 * exp(-5. * d);
        vec3 light = c3dAir(flux, world) - c3dAir(vec3(0.), world);
        gl_FragColor = vec4(light * f, 1.);
      }`,
  });
}

export default {
  id: 'airport', grid: 14, lods: [{ d: 5200 }, { d: 18000 }],
  init(ctx) {
    const tar = ctx.tex('asphalt_02');
    const uniforms = {
      tTar: { value: tar.c }, tBump: { value: tar.n },
      tSlab: { value: ctx.loadTexture('data/3d/tex/concrete_floor_worn_001_c.webp', { srgb: true }) },
      tGrass: { value: ctx.loadTexture('data/3d/tex/leafy_grass_c.webp', { srgb: true }) },
    };
    this.base = ctx.material({ ...surface, uniforms, params: offset(-4),
      fragmentHead: surface.fragmentHead + 'uniform sampler2D tTar, tBump, tSlab, tGrass;', color: PAVING });
    this.paint = ctx.material({ ...surface, params: { ...offset(-8), transparent: true, depthWrite: false }, color: PAINT });
    this.patches = ctx.material({ ...surface, params: { ...offset(-6), transparent: true, depthWrite: false }, color: PATCHES });
    this.solid = ctx.material({
      vertexHead: 'attribute vec4 tint; varying vec4 vTint;', vertex: 'vTint = tint;', depthVertex: '',
      fragmentHead: 'varying vec4 vTint;',
      color: `
        vec3 base = pow(vTint.rgb, vec3(2.2));
        int k = int(vTint.a * 255. + .5);
        diffuseColor.rgb = base;
        roughnessFactor = k == 1 ? .13 : k == 3 ? .46 : .76;
        metalnessFactor = k == 3 ? .49 : .09;
        if (k == 1) emis = uDark * vec3(.29,.205,.12) * (.3 + .7 * vnoise(vWorld.xz * .2));
        if (k == 2) emis = uDark * base * 5.;
        if (k == 0) diffuseColor.rgb *= .91 + .15 * vnoise(vWorld.xz * .45 + vWorld.y);
      `,
    });
    this.lights = lamps(ctx);
    this.groups = new Set();
  },
  has(z, x, y) { return !!sites[`${x}_${y}`]; },
  resize(ctx, w, h, ratio) { this.lights.uniforms.pixels.value = h * ratio; },
  async build(cell, lod, ctx) {
    const T = ctx.THREE, group = new T.Group(), kit = new T.Group(), { ox, oz, size } = cell;
    const grid = ctx.geo.heightGrid({ ox: ox-2*size, oz: oz-2*size, size: 5*size }, 160);
    const url = new URL(ctx.asset(`data/3d/airport/${sites[cell.key]}.bin`), location.href).href;
    const data = await ctx.pool.run(worker, 'build', [url, lod, grid], [grid.buffer]);
    for (const [name, a] of Object.entries(data)) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(a.pos, 3));
      if (a.nor) g.setAttribute('normal', new T.BufferAttribute(a.nor, 3));
      if (a.field) g.setAttribute('field', new T.BufferAttribute(a.field, 4));
      if (a.tint) g.setAttribute('tint', new T.BufferAttribute(a.tint, 4, true));
      if (a.beam) g.setAttribute('beam', new T.BufferAttribute(a.beam, 4));
      let mesh;
      if (a.instances) {
        mesh = new T.InstancedMesh(g, this.solid, a.instances.length / 16);
        mesh.instanceMatrix.array.set(a.instances);
      } else if (a.beam) mesh = new T.Points(g, this.lights);
      else mesh = new T.Mesh(g, a.tint ? this.solid : this[name]);
      mesh.castShadow = !!a.tint; mesh.receiveShadow = !a.beam;
      if (name === 'paint') mesh.renderOrder = 1;
      if (a.beam) { group.userData.lights = mesh; mesh.renderOrder = 2; }
      (a.instances || name === 'kit' ? kit : group).add(mesh);
    }
    group.add(kit); group.userData.kit = kit;
    group.addEventListener('removed', () => this.groups.delete(group));
    this.groups.add(group);
    return group;
  },
  update(ctx) {
    // The live map supplies its own turning vehicles, bridge arms and windsocks.
    const live = !!(ctx.layers.vehicles && globalThis.MTL?.v3d?.lists?.airside?.length);
    for (const group of this.groups) {
      const { kit, lights } = group.userData;
      lights.visible = ctx.time.dark > .02;
      if (kit.visible === live) { kit.visible = !live; ctx.shadowsChanged(); }
    }
  },
};
