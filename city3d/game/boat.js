import { chart, channel, launch } from './boat.water.js';
import { boats, drive } from './boat.drive.js';
import { shape } from './boat.model.js';
import { wake } from './boat.wake.js';

const rad = Math.PI/180;
export async function place(G,id) {
  return launch(G,await chart(G.ctx),boats[id].size);
}

function paint(ctx,lights) {
  return ctx.material({
    key:'game-boat', params:{ side:ctx.THREE.DoubleSide, roughness:.73 },
    uniforms:{ uLamps:lights },
    vertexHead:'attribute vec4 finish; varying vec4 vFinish; varying vec3 vLocal;',
    vertex:`
      vFinish = vec4(pow(finish.rgb,vec3(2.2)),finish.a*255.);
      vLocal = position;
      if (abs(vFinish.a-5.) < .5) transformed.z += .069*sin(position.x*6.+uTime*4.)*sin(position.y*5.+uTime*3.);
    `,
    fragmentHead:'uniform float uLamps; varying vec4 vFinish; varying vec3 vLocal;',
    color:`
      int kind = int(vFinish.a+.5);
      vec3 col = vFinish.rgb;
      if (kind == 1 || kind == 2) {
        vec2 p = kind == 1 ? vec2(vLocal.x+.3*vLocal.z,vLocal.y) : vLocal.xz;
        float fw = length(fwidth(p));
        float plank = abs(fract(p.y*6.)-.5);
        float grain = vnoise(p*vec2(1.4,41.));
        float fade = 1.-smoothstep(.018,.14,fw);
        col *= 1. + fade*(.19*(grain-.5) - .46*smoothstep(.42,.5,plank));
        float wear = vnoise(p*vec2(1.8,7.))*.67+grain*.33;
        col = mix(col,vec3(.49,.34,.19),fade*.53*smoothstep(.69,.88,wear));
        col *= .67 + .33*smoothstep(.05,.53,vLocal.y);
      } else if (kind == 3) { metalnessFactor = .53; roughnessFactor = .29; }
      else if (kind == 4) emis = col * (5.4*uLamps);
      else if (kind == 6) roughnessFactor = .32;
      diffuseColor.rgb = col;
    `
  });
}

export async function make(G,id,spot) {
  const { ctx, THREE:T } = G, lane = channel(G,await chart(ctx),boats[id].size);
  const q = drive(G,id,spot,lane), { hull, panes, helm, wheel, seat } = shape(id,q.size);
  const root = q.root = new T.Group(), lights = { value:0 }, solid = paint(ctx,lights);
  const glass = ctx.material({ key:'game-boat-glass', params:{ color:0x67939b, roughness:.13, transparent:true, opacity:.23, side:T.DoubleSide, depthWrite:false, forceSinglePass:true } });
  function add({pos,nor,col},mat) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position',new T.BufferAttribute(new Float32Array(pos),3));
    geo.setAttribute('normal',new T.BufferAttribute(new Float32Array(nor),3));
    geo.setAttribute('finish',new T.BufferAttribute(new Uint8Array(col),4,true));
    const m = new T.Mesh(geo,mat);
    m.receiveShadow = true;
    root.add(m);
    return m;
  }
  const body = add(hull,solid), steering = add(helm,solid), windows = add(panes,glass), trail = wake(ctx,q);
  body.castShadow = true; body.customDepthMaterial = solid.depth;
  steering.position.set(...wheel);
  ctx.scene.add(root,trail.mesh);
  const eye = new T.Vector3(), radius = seat.grips[1][2]-seat.z;
  q.seat = seat;
  q.eyeAt = () => root.localToWorld(eye.set(seat.x+.085,seat.y+.675,seat.z)).toArray();
  let lastX = Infinity, lastZ = Infinity, lastHead = Infinity;
  function show() {
    root.position.set(q.x,q.y,q.z);
    root.rotation.set(q.roll*rad,(90-q.head)*rad,q.pitch*rad,'YZX');
    const angle = steering.rotation.x = q.steer*.48;
    for (let i = 0; i < 2; i++) {
      const z = (i ? 1 : -1)*radius;
      seat.grips[i][1] = wheel[1]-z*Math.sin(angle); seat.grips[i][2] = wheel[2]+z*Math.cos(angle);
    }
    lights.value = q.lights ? 1 : 0;
    if ((q.x-lastX)**2+(q.z-lastZ)**2 > .09 || Math.abs(lastHead-q.head) > 2) {
      ctx.shadowsChanged?.(); lastX = q.x; lastZ = q.z; lastHead = q.head;
    }
  }
  const { update, idle, recover, taken } = q;
  q.update = (dt,input) => { update(dt,input); show(); trail.update(dt); };
  q.idle = dt => { idle(dt); show(); };
  q.recover = () => { recover(); show(); trail.mesh.visible = false; };
  q.taken = on => { taken(on); trail.mesh.visible = false; };
  q.dispose = () => {
    ctx.scene.remove(root,trail.mesh);
    for (const m of [body,steering,windows,trail.mesh]) m.geometry.dispose();
    for (const m of [solid,glass,trail.mesh.material]) { m.depth?.dispose(); m.dispose(); }
    ctx.shadowsChanged?.();
  };
  show();
  return q;
}
