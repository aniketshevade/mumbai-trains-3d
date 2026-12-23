/* Street furniture. The worker gives each piece three ranges of instances. Gather the visible cells
   into two pools so tile corners and the change of level cost no extra draws. */
const WORKER = new URL('./furniture.worker.js', import.meta.url);

// One canvas, 64 boards. Keep the lettering in place as long as the board is in view.
function atlas(T) {
  const c = document.createElement('canvas'); c.width = c.height = 2048;
  const g = c.getContext('2d'), texture = new T.CanvasTexture(c);
  texture.colorSpace = T.SRGBColorSpace; texture.anisotropy = 8;
  g.textBaseline = 'middle'; g.textAlign = 'center';
  const slots = new Map();
  let tick = 0;
  function paint(i, [kind, name]) {
    const x = i%4*512+256, y = Math.floor(i/4)*128+64;
    const words = (s, u, v, h, w) => {
      const font = (size) => `bold ${size}px system-ui, 'Noto Sans Devanagari', sans-serif`;
      g.font = font(h);
      const len = g.measureText(s).width;
      if (len > w) g.font = font(Math.floor(h*w/len));
      g.fillText(s,x+u,y+v);
    };
    const route = kind === 'route', stop = kind === 'stop';
    g.fillStyle = route ? '#e0dccd' : stop ? '#b3231e' : kind === 'blue' ? '#184575' : '#0b5e48';
    g.fillRect(x-256,y-64,512,128);
    if (route) {
      g.fillStyle = '#aa2820'; g.fillRect(x-116,y-51,232,6);
      const n = Math.min(4,Math.ceil(Math.sqrt(name.length))), m = Math.ceil(name.length/n);
      name.forEach((s,j) => {
        g.fillStyle = j%2 ? '#943529' : '#242e34';
        words(s, ((j%n+.5)/n-.5)*228, ((Math.floor(j/n)+.5)/m-.5)*90+4, 21, 214/n);
      });
    } else {
      const h = stop ? 54 : 96;
      g.strokeStyle = g.fillStyle = '#f1efde'; g.lineWidth = 2.5;
      if (!stop) g.strokeRect(x-235,y-40,470,80);
      const wordsOf = name.split(/\s+/);
      if (name.length > (stop ? 31 : 23) && wordsOf.length > 1) {
        let k = 1;
        while (k < wordsOf.length-1 && wordsOf.slice(0,k).join(' ').length < name.length/2-2) k++;
        words(wordsOf.slice(0,k).join(' '),0,-h*.2,h*.37,447);
        words(wordsOf.slice(k).join(' '),0,h*.22,h*.37,447);
      } else words(name,0,1,h*.65,446);
    }
    texture.needsUpdate = true;
  }
  return {
    texture, begin() { tick++; },
    get(label) {
      const key = JSON.stringify(label);
      let slot = slots.get(key);
      if (!slot) {
        let i = slots.size;
        if (i === 64) {
          const spare = [...slots].find(([,s]) => s.tick !== tick);
          if (!spare) return 0;
          i = spare[1].i; slots.delete(spare[0]);
        }
        slots.set(key,slot = { i }); paint(i,label);
      }
      slot.tick = tick;
      return 16+slot.i+(label[0] === 'route' ? 128 : label[0] === 'stop' ? 64 : 0);
    },
  };
}

function finish(ctx, atlas) {
  return ctx.material({
    key: 'street-furniture', params: { roughness:.7, metalness:.12 },
    uniforms: { tBoards:{ value:atlas.texture } },
    vertexHead: 'attribute vec4 aPaint; varying vec4 vPaint; varying vec2 vPanel; varying vec3 vSide;',
    vertex: 'vPaint = aPaint; vPanel = uv; vSide = normal;',
    fragmentHead: 'uniform sampler2D tBoards; varying vec4 vPaint; varying vec2 vPanel; varying vec3 vSide;',
    color: `
      int k = int(vPaint.a + .5);
      vec2 p = vPanel, q = p-.5, fw = max(fwidth(p),vec2(.00001));
      vec3 col = pow(vPaint.rgb,vec3(2.2));
      bool face = abs(vSide.z) > .99;
      float dist = length(cameraPosition-vWorld);
      float grit = (1.-smoothstep(15.,65.,dist)) * (vnoise(vWorld.xz*15. + vWorld.y*21.)-.5);
      if (k >= 16 && face) {
        // Box UVs run left to right as seen from each side, including the back of a name plate.
        float i = mod(float(k-16),64.);
        vec2 size = k >= 144 ? vec2(240.,108.) : k >= 80 ? vec2(496.,50.) : vec2(488.,96.);
        vec2 centre = vec2(mod(i,4.)+.5, 15.5-floor(i/4.))*vec2(512.,128.);
        vec3 ink = texture2D(tBoards,(centre+q*size)/2048.).rgb;
        col = mix(ink,col,smoothstep(.05,.22,max(fw.x,fw.y)));
        emis = col*uDark*(k >= 80 ? 1.3 : .22);
        roughnessFactor = .44;
      } else if (k == 1) {
        roughnessFactor = .32; emis = col*uDark*.66;
      } else if (k == 2) {
        emis = vec3(3.8,4.,3.55)*uDark;
      } else if (k == 3 && face) {
        float slat = smoothstep(.12,.2,fract(p.y*26.))*(1.-smoothstep(.006,.04,fw.y));
        if (abs(q.y) > .23 && abs(q.y) < .42 && abs(q.x) < .44) col *= .55+.45*slat;
      } else if (k == 4 && face) {
        float a = max(-q.y-.32,abs(q.x)+q.y*.57-.2);
        if (a < .03 && a > -.035 || abs(q.x+.22*q.y-.056*sign(q.y)) < .05 && abs(q.y)<.2) col *= .09;
      } else if (k == 5 && abs(vSide.y) < .5) {
        float stripe = smoothstep(.48,.52,fract(p.y*4.));
        col = mix(col,vec3(.75,.43,.025),stripe);
      } else if (k == 6 && face) {
        col *= .55+.45*step(.25,fract(p.y*5.));
      } else if (k == 7 && face) {
        col *= 1.-.48*(1.-smoothstep(.15,.45,fract(p.y*19.)))*(1.-smoothstep(.006,.045,fw.y));
      } else if (k == 8 && vSide.y > .9) {
        vec2 d = q*vec2(.99,.77); float r = length(d);
        if (r < .341) {
          vec2 f = abs(fract(vec2(d.x+d.y,d.x-d.y)*19.)-.5);
          float rib = smoothstep(.34,.47,max(f.x,f.y))*(1.-smoothstep(.009,.04,fw.x));
          col = vec3(.057,.052,.044) + .069*rib;
          if (r > .312 || abs(r-.268) < .008) col = vec3(.17,.156,.132);
          if (abs(r-.302)<.01 || length(vec2(abs(d.x)-.204,d.y))<.022) col *= .26;
        }
      } else if (k == 9) {
        col *= .68+.52*vnoise(vWorld.xz*6.);
      } else if (k >= 10 && k <= 12 && vSide.z > .9) {
        vec3 a = k == 10 ? vec3(.027,.17,.22) : k == 11 ? vec3(.48,.09,.045) : vec3(.12,.074,.19);
        vec3 b = k == 10 ? vec3(.77,.4,.074) : k == 11 ? vec3(.71,.41,.18) : vec3(.05,.38,.37);
        col = mix(a,b,smoothstep(.55,.56,p.x+.33*p.y));
        if (length((p-vec2(.65,.56))*vec2(2.1,1.)) < .33) col = vec3(.72,.6,.39);
        float light = abs(fract(p.x*3.)-.5);
        emis = col*uDark*(.28+1.85*exp(-light*light*12.-p.y*1.3));
      }
      diffuseColor.rgb = col*(1.+.19*grit);
    `,
  });
}

function pool(ctx, geometry, material, max) {
  const T = ctx.THREE, mesh = new T.InstancedMesh(geometry,material,max);
  const paint = new T.InstancedBufferAttribute(new Float32Array(max*4),4);
  geometry.setAttribute('aPaint',paint);
  for (const b of [mesh.instanceMatrix,paint]) b.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled = false; mesh.receiveShadow = mesh.castShadow = true; mesh.visible = false;
  mesh.name = 'furniture'; ctx.scene.add(mesh);
  return mesh;
}

export default {
  id: 'furniture', grid: 16, lods: [{ d:600 }],
  async init(ctx) {
    const T = ctx.THREE;
    this.tiles = new Set((await (await fetch(ctx.asset('data/3d/furniture/index.json'))).json()).tiles);
    this.atlas = atlas(T); this.cells = new Set();
    const m = finish(ctx,this.atlas);
    this.meshes = [pool(ctx,new T.BoxGeometry(),m,7500), pool(ctx,new T.CylinderGeometry(.5,.5,1,10),m,850)];
    this.dirty = true;
  },
  has(z,x,y) { return this.tiles.has((x>>2)+'_'+(y>>2)); },
  async build(c,lod,ctx) {
    const url = new URL(ctx.asset('data/3d/furniture/'+c.pz.join('_')+'.bin'),location.href).href;
    const d = c.size/8, grid = ctx.geo.heightGrid({ ox:c.ox-d, oz:c.oz-d, size:d*10 },10);
    const data = await ctx.pool.run(WORKER,'cell',[url,c.x&3,c.y&3,grid]);
    const obj = new ctx.THREE.Group();
    obj.userData.batch = data;
    obj.userData.dispose = () => { this.cells.delete(c); this.dirty = true; };
    return obj;
  },
  placed(c) { if (c.obj.userData.batch) this.cells.add(c); this.dirty = true; },
  quality() { this.dirty = true; },
  update(ctx) {
    const p = ctx.camera.position;
    if (!this.cells.size && !this.dirty) return;
    if (!this.dirty && Math.hypot(p.x-this.x,p.y-this.y,p.z-this.z) < 8) return;
    this.dirty = false; this.x = p.x; this.y = p.y; this.z = p.z;
    const list = [], q = Math.min(1,ctx.quality.far);
    for (const c of this.cells) {
      const data = c.obj.userData.batch, a = data.items;
      for (let j = 0; j < a.length; j += 11) {
        const d = Math.hypot(a[j]+c.ox-p.x,a[j+1]-p.y,a[j+2]+c.oz-p.z)/q;
        if (d < 600) list.push({ d,c,data,j });
      }
    }
    list.sort((a,b) => a.d-b.d);
    this.atlas.begin();
    const count = [0,0];
    for (const { d,c,data,j } of list) {
      const a = data.items, k = d < 80 ? 9 : d < 250 ? 7 : 5;
      if (this.meshes.some((m,i) => count[i]+(a[j+k+i]-a[j+3+i])/20 > m.instanceMatrix.count)) continue;
      for (let i = 0; i < 2; i++) {
        const m = this.meshes[i], src = i ? data.drums : data.boxes, mat = m.instanceMatrix.array, paint = m.geometry.attributes.aPaint.array;
        for (let t = a[j+3+i]; t < a[j+k+i]; t += 20) {
          const n = count[i]++, tag = src[t+19];
          mat.set(src.subarray(t,t+16),n*16); mat[n*16+12] += c.ox; mat[n*16+14] += c.oz;
          for (let b = 0; b < 3; b++) paint[n*4+b] = src[t+16+b]/255;
          paint[n*4+3] = tag >= 0 ? tag : d < 250 ? this.atlas.get(data.labels[-tag-1]) : 0;
        }
      }
    }
    const changed = this.meshes.some((m,i) => m.visible || count[i]);
    this.meshes.forEach((m,i) => {
      m.visible = count[i] > 0; m.count = count[i];
      if (!m.visible) return;
      for (const a of [m.instanceMatrix,m.geometry.attributes.aPaint]) {
        a.clearUpdateRanges(); a.addUpdateRange(0,m.count*a.itemSize); a.needsUpdate = true;
      }
    });
    if (changed) ctx.shadowsChanged();
  },
};
