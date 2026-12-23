// One set of instances across the harbour. A launch can cross a tile edge without changing batches.
const worker = new URL('./harbour.worker.js', import.meta.url);
const boats = [0x1983b4, 0xdf6c27, 0x2f977d, 0xe2ad28, 0x315999, 0xc44736, 0x109fa9];
const fishing = [0x166998, 0x258db1, 0x258875, 0x174c85, 0x368553, 0x0b8391, 0x346ba5, 0x13685c,
  0x477e94, 0x179983, 0x245182, 0x398050, 0x327caa, 0xb74631, 0xd7a032, 0xb76233];
const ships = [0x41484c, 0x29444f, 0x643632, 0x33574f];
const stacks = [0x994635, 0x8e3928, 0x497277, 0x43618a, 0xb18458, 0xb1afa3, 0x795047, 0x395875, 0x8c5146];
const cranes = [0xae4330, 0x39788a, 0x327099, 0xb35b39];
const VARY = 'varying vec4 vHull; varying vec3 vMetres;';
const COLOR = `
  int s = int(vHull.a + .5);
  vec3 c = vHull.rgb;
  float d = distance(cameraPosition, vWorld), fw = length(fwidth(vMetres));
  if (s == 2) {
    c = vec3(.028,.063,.085); roughnessFactor = .18; metalnessFactor = .32;
    emis = uDark * vec3(.44,.26,.095);
  } else if (s >= 3 && s <= 6) {
    c = s == 3 ? vec3(1.,.65,.27) : s == 4 ? vec3(1.,.018,.005) : s == 5 ? vec3(.01,1.,.17) : vec3(1.,.94,.8);
    emis = c * (uDark * 5.);
  } else if (s == 7) {
    // Each stack shares four walls. Vary the paint by tier, keep the corrugations in metres.
    float layer = floor(max(0.,vMetres.y-.01) / 2.6);
    float h = h21(vec2(layer, vHull.r * 592. + vHull.b * 53.));
    c = mix(c, h < .55 ? vec3(.28,.059,.034) : vec3(.047,.14,.21), .63 * step(.32,h));
    float edge = abs(fract(vMetres.y / 2.6 + .5)-.5)*2.6;
    float wall = 1. - abs(vWorldN.y);
    float u = abs(vMetres.z) > 1.215 ? vMetres.x : vMetres.z;
    float rib = smoothstep(.05,.53,cos(u*23.)) * (1. - smoothstep(.04,.24,fw));
    float seam = (1. - smoothstep(.03,.06+fw,edge)) * (1. - smoothstep(.1,.7,fw));
    c *= 1. - wall*(.24*rib + .49*seam);
    c *= .86 + .14*smoothstep(0.,5.,vMetres.y);
    if (d < 650.) {
      float runs = vnoise(vec2(u*4.,vMetres.y*.45));
      c = mix(c, vec3(.18,.056,.023), .52*smoothstep(.62,.95,runs)*(1.-smoothstep(290.,650.,d)));
    }
  } else if (s == 8) {
    vec2 net = abs(fract(vec2(vMetres.x+vMetres.y,vMetres.x-vMetres.y)*7.)-.5);
    if (fw < .055 && max(net.x,net.y) < .37) discard;
    c = vec3(.047,.17,.128) * (.68+.55*vnoise(vMetres.xy*3.));
  } else if (s == 9) {
    float foam = vnoise(vWorld.xz*.87) + .32*vnoise(vWorld.xz*3.);
    if (foam < .35 + abs(vMetres.x)*.012) discard;
    c = vec3(.52,.66,.63) * foam;
  } else if (s == 10) {
    float plank = smoothstep(.35,.48,abs(fract(vMetres.y*6.)-.5));
    float worn = vnoise(vec2(vMetres.x*.94 + c.b*43., vMetres.y*5.));
    c = mix(c, vec3(.62,.56,.43), .26*smoothstep(.56,.94,worn)*(1.-smoothstep(.09,.4,fw)));
    c *= 1. - .33*plank*(1.-smoothstep(.02,.13,fw));
  }
  diffuseColor.rgb = c;
`;

// Constant speed round the two straight legs and their semicircular ends. Same corridor as the bake.
export function sailing([x, z, angle, length, r, speed, phase], time) {
  const half = length + Math.PI*r, d = (speed*time + phase*half*2) % (half*2);
  const back = d >= half, along = back ? d-half : d, turn = Math.max(0, along-length)/r;
  let u = Math.min(length, along) + r*Math.sin(turn), v = -r*Math.cos(turn);
  if (back) { u = length-u; v = -v; }
  const c = Math.cos(angle), s = Math.sin(angle);
  return [x+c*u-s*v, z+s*u+c*v, angle + turn + (back ? Math.PI : 0)];
}

function batch(ctx, mat, name, { pos, nor, col }, count) {
  const T = ctx.THREE, g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.BufferAttribute(nor, 3));
  g.setAttribute('hull', new T.BufferAttribute(col, 4, true));
  g.setAttribute('paint', new T.InstancedBufferAttribute(new Uint8Array(count*3), 3, true));
  const m = new T.InstancedMesh(g, mat, count);
  m.name = name; m.visible = false; m.frustumCulled = false;
  m.receiveShadow = true;
  ctx.scene.add(m);
  return m;
}

const radius = { crane: 110, bulk: 120, tanker: 120, supply: 53, launch: 21, fish: 12, canoe: 5, net: 4, wake: 55, stack: 65 };
const range = { fish: 6000, launch: 6000, supply: 6000, canoe: 1100, net: 500, wall: 2000, rail: 2000, jetty: 3800, plain: 4000, wake: 3000 };
const afloat = ['fish', 'launch', 'tanker', 'bulk', 'supply'];
function put(m, x, y, z, a, w, h, depth, color, roll = 0) {
  const c = Math.cos(a), s = Math.sin(a), i = m.count++, M = m.instanceMatrix.array, P = m.geometry.attributes.paint.array;
  const r = Math.sin(roll), b = Math.cos(roll);
  M.set([w*c, 0, w*s, 0, -h*s*r, h*b, h*c*r, 0, -depth*s*b, -depth*r, depth*c*b, 0, x, y, z, 1], i*16);
  P[i*3] = color >> 16; P[i*3+1] = color >> 8; P[i*3+2] = color;
}

export default {
  id: 'harbour',
  async init(ctx) {
    const url = new URL(ctx.asset('data/3d/harbour/harbour.json'), location.href).href;
    const { items, routes, models } = await ctx.pool.run(worker, 'build', [url]);
    const T = ctx.THREE, mat = ctx.material({
      params: { side: T.DoubleSide, roughness: .73 },
      vertexHead: VARY + 'attribute vec4 hull; attribute vec3 paint;',
      vertex: `
        float s = hull.a * 255.;
        vec3 rgb = abs(s-1.) < .5 || abs(s-7.) < .5 || abs(s-10.) < .5 ? paint : hull.rgb;
        vHull = vec4(pow(rgb,vec3(2.2)),s);
        vMetres = position;
        if (abs(s-7.) < .5) vMetres.y *= instanceMatrix[1].y;`,
      depthVertex: '', fragmentHead: VARY, color: COLOR,
    });
    this.routes = routes; this.mesh = {}; this.static = []; this.floating = []; this.rows = [];
    this.frustum = new T.Frustum(); this.pm = new T.Matrix4(); this.sphere = new T.Sphere();
    for (const [k, list] of Object.entries(models)) {
      const n = k === 'bulk' ? items.bulk.length + items.tanker.length : (items[k]?.length || 0) + routes.length;
      this.mesh[k] = list.map((g, lod) => batch(ctx, mat, k+lod, g, n));
    }
    for (const [k, list] of Object.entries(items)) {
      const pal = k === 'stack' ? stacks : k === 'crane' ? cranes : ['bulk','tanker','supply'].includes(k) ? ships : boats;
      const wet = afloat.includes(k);
      for (const [x, z, a, w, h] of list) {
        const seed = Math.abs(Math.sin(x*31 + z*17)*7841);
        const y = wet || k === 'canoe' ? 0 : ctx.groundHeight(x, z);
        const q = { k, x, y, z, a, w, h, seed, color: pal[Math.floor(seed) % pal.length] };
        if (k === 'fish' || k === 'canoe') {
          const paint = fishing[Math.floor(seed) % fishing.length], fade = .04 + .34*(seed % 1)**2;
          const wash = shift => Math.round(((paint >> shift) & 255)*(1-fade) + 212*fade);
          q.color = wash(16) << 16 | wash(8) << 8 | wash(0);
        }
        if (k === 'stack') {
          // Stacks arrive in row order. Never join across a truck aisle or an empty slot.
          const row = this.rows.at(-1), last = row?.at(-1);
          if (last && Math.abs(Math.hypot(x-last.x, z-last.z)-12.7) < .03 && a === last.a) row.push(q);
          else this.rows.push([q]);
        } else (wet ? this.floating : this.static).push(q);
      }
    }
    this.all = Object.values(this.mesh).flat();
    this.moving = [...afloat, 'wake'].flatMap(k => this.mesh[k]);
    this.casters = ['crane', 'stack', 'fish', 'launch', 'bulk', 'tanker', 'supply', 'jetty', 'canoe'].map(k => this.mesh[k][0]);
  },

  update(ctx) {
    const cam = ctx.camera, p = cam.position, far = Math.min(1, ctx.quality.far), t = ctx.reduceMotion ? 0 : ctx.U.uTime.value;
    const pm = this.pm, sphere = this.sphere, f = this.frustum;
    pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const refresh = !this.last?.equals(pm) || far !== this.far;
    if (refresh) {
      f.setFromProjectionMatrix(pm); this.last = pm.clone(); this.far = far;
    }
    const active = refresh ? this.all : this.moving;
    for (const m of active) m.count = 0;
    const level = (k, x, z) => {
      const r = radius[k] || 44, d = ((p.x-x)**2 + (p.z-z)**2 + p.y*p.y)/(far*far);
      if (d > (range[k] || 17000)**2) return -1;
      sphere.center.set(x, 0, z); sphere.radius = r;
      if (!f.intersectsSphere(sphere)) return -1;
      return d < 4e6 ? 0 : d < 36e6 ? 1 : 2;
    };
    if (refresh) for (const q of this.static) {
      const { k, x, y, z, a, w, h, color } = q, l = level(k, x, z);
      if (l < 0) continue;
      const m = this.mesh[k][k === 'crane' ? l : 0];
      if (k === 'canoe') put(m, x, h ? .1 : 0, z, a, w, w, w, color, h);
      else if (k === 'crane') put(m, x, y, z, a, w, w, w, color);
      else put(m, x, y, z, a, w, 1, h, color);
    }
    if (refresh) for (const row of this.rows) {
      const center = row[row.length >> 1], l = level('stack', center.x, center.z);
      if (l < 0) continue;
      const step = l === 0 ? 1 : l === 1 ? 3 : row.length;
      for (let i = 0; i < row.length; i += step) {
        const n = Math.min(step, row.length-i), a = row[i], b = row[i+n-1];
        put(this.mesh.stack[0], (a.x+b.x)/2, a.y+.07, (a.z+b.z)/2, a.a, 1+(n-1)*12.7/12.18, (a.h+b.h)/2, 1, a.color);
      }
    }
    for (const { k, x, z, a, w, h, seed, color } of this.floating) {
      const l = level(k, x, z); if (l < 0) continue;
      const large = k === 'bulk' || k === 'tanker', m = this.mesh[k === 'tanker' && l ? 'bulk' : k][l];
      const arc = k === 'fish' ? (h ? .016 : .13) : large ? .012 : .047;
      const y = .086*Math.sin(t*1.26+seed), swing = (.81*Math.sin(t*.21 + x*.008) + .19*Math.sin(t*.44+seed))*arc;
      put(m, x, y, z, a+swing, w, w, w, color);
    }
    for (const route of this.routes) {
      const [x, z, a] = sailing(route, t), l = level('launch', x, z);
      if (l >= 0) put(this.mesh.launch[l], x, .05*Math.sin(t*1.6), z, a, 1, 1, 1, boats[1]);
      if (level('wake', x, z) >= 0) put(this.mesh.wake[0], x, 0, z, a, 1, 1, 1, 0);
    }
    for (const m of active) {
      m.visible = !!m.count;
      if (m.visible) { m.instanceMatrix.needsUpdate = true; m.geometry.attributes.paint.needsUpdate = true; }
    }
    // Leave room for the shadow pass even when both ports are in view.
    let calls = 20, tris = 400000;
    for (const m of this.all) if (m.visible) {
      calls--; tris -= m.count * m.geometry.attributes.position.count / 3;
    }
    for (const m of this.casters) {
      const n = m.count * m.geometry.attributes.position.count / 3;
      m.castShadow = m.visible && calls > 0 && tris >= n;
      if (m.castShadow) { calls--; tris -= n; }
    }
  },
};
