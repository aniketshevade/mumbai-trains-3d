/* Fixed 60 Hz steps. Keep sideways momentum when the keel turns under the boat. */
const rad = Math.PI/180, step = 1/60;
export const boats = {
  speedboat: { name:'Motorboat', size:{ L:6, W:2.15, H:1.85 }, cam:{ dist:8, height:1.35, tilt:-13 }, kmh:70, reverse:3.1, pull:4.2, turn:32, lag:.35 },
  trawler: { name:'Fishing trawler', size:{ L:14, W:4.3, H:7.8 }, cam:{ dist:17, height:2.8, tilt:-15 }, kmh:20, reverse:1.8, pull:1.05, turn:14, lag:.85 },
  ferry: { name:'Ferry', size:{ L:18, W:5.2, H:7.6 }, cam:{ dist:21, height:3.3, tilt:-15 }, kmh:28, reverse:2, pull:1.15, turn:11, lag:1.1 },
};

export function drive(G, id, spot, lane) {
  const { name, size, cam, kmh, reverse, pull, turn, lag } = boats[id], top = kmh/3.6, fast = id === 'speedboat';
  const q = { id, name, kind:'boat', size, cam, ...spot, y:0, v:0, pitch:0, roll:0, rpm:0, throttle:0, skid:0, horn:false, lights:false, steer:0 };
  const safe = { x:spot.x, z:spot.z, head:spot.head };
  let side = 0, yaw = 0, time = 0, bank = 0, trim = 0, lift = 0, left = 0, cooldown = 0, lamps = null;
  function move() {
    const head = q.head+yaw*step, s = Math.sin(head*rad), c = Math.cos(head*rad);
    let dx = (s*q.v+c*side)*step, dz = (s*side-c*q.v)*step;
    let hit = lane.contact(q.x+dx,q.z+dz,head);
    if (hit.d < 0 && yaw) {
      yaw = 0;
      hit = lane.contact(q.x+dx,q.z+dz,q.head);
    } else if (!hit.d) q.head = head;
    const { d, nx, nz } = hit;
    if (d === -Infinity) return false;             // hold at the edge of a tile still loading
    if (d < 0) {
      const speed = Math.max(0,-(dx*nx+dz*nz)/step);
      if (speed > .25 && cooldown <= 0) G.emit('bump', Math.min(1,speed/9));
      cooldown = .6;
      // Cancel the turn first. Take just the part along the wall, with a little room to turn away.
      const push = Math.min(.42,Math.max(speed*step,-d)+.003);
      dx += nx*push; dz += nz*push;
      q.v += speed*(s*nx-c*nz); side += speed*(c*nx+s*nz);
      const other = lane.contact(q.x+dx,q.z+dz,q.head);
      if (other.d < 0) {
        // A corner, or a passing launch moving against us.
        if (!Number.isFinite(other.d)) return false;
        dx += other.nx*(.002-other.d); dz += other.nz*(.002-other.d);
        if (other.d < -.45 || lane.contact(q.x+dx,q.z+dz,q.head).d < 0) {
          // Leave a way back along the keel even if both sides are touching.
          side = 0; dx = s*q.v*step; dz = -c*q.v*step;
          if (lane.contact(q.x+dx,q.z+dz,q.head).d < 0) { q.v = 0; return true; }
        }
      }
    }
    q.x += dx; q.z += dz;
    return true;
  }
  function run(input) {
    const brake = input.brake || input.up, gas = brake ? 0 : input.f || 0;
    q.throttle += (gas-q.throttle)*step/(brake ? .1 : gas*q.throttle < 0 ? .25 : lag);
    q.steer += ((input.r || 0)-q.steer)*step*2/lag;
    const speed = Math.abs(q.v), u = speed/top, f = q.throttle;
    const thrust = q.v*f < 0 ? 1.3*f : f >= 0 ? f*(1-u*u) : .55*f*(1-(speed/reverse)**2);
    const drag = (.13+speed*.16)*(1-Math.abs(f)) + (brake ? pull*1.4 : 0) + Math.abs(yaw)*u*.014;
    q.v += thrust*pull*step;
    q.v -= Math.sign(q.v)*Math.min(Math.abs(q.v),drag*step);
    const way = q.v > 0 ? Math.min(1,q.v/(top*.58)) : .35*q.v/reverse;
    yaw += (turn*q.steer*way-yaw)*step/lag;
    side -= (q.v*yaw*rad + side*(fast ? 3 : 1.35))*step;
    cooldown -= step;
    if (!move()) { side = yaw = q.v = 0; return; }
    if ((q.x-safe.x)**2+(q.z-safe.z)**2 > 400 && lane.water(q.x,q.z) < -28 && !lane.contact(q.x,q.z,q.head,lane.water,3).d) {
      safe.x = q.x; safe.z = q.z; safe.head = q.head;
    }
    const plane = fast ? Math.min(1,Math.max(0,q.v/9)) : 0;
    lift += (.17*plane-lift)*step*3;
    trim += (plane*(8-4*u) + .55*q.v/top-trim)*step*3;
    bank += ((fast ? 1.45 : -2.8)*yaw*rad*q.v-bank)*step*3;
    q.rpm += (.14+.56*Math.abs(f)+.3*Math.min(u,1)-q.rpm)*step*5;
  }
  function pose(dt) {
    if (!G.ctx.reduceMotion) time += dt;
    const t = G.ctx.U?.uTime?.value ?? time, s = Math.sin(q.head*rad), c = Math.cos(q.head*rad);
    // The sea shader changes normals only. Match its west swell and shorter cross waves.
    const a = (q.x*.96+q.z*.28)*.105-t*.75, b = (q.x*.4-q.z*.92)*.273+t*1.26;
    const k = G.ctx.reduceMotion ? 0 : fast ? 1 : .65, A = .52*Math.cos(a), B = .85*Math.cos(b);
    q.y = lift+k*(.085*Math.sin(a)+.055*Math.sin(b));
    q.pitch = trim+k*(A*(s*.96-c*.28)+B*(s*.4+c*.92));
    q.roll = bank-k*(A*(c*.96+s*.28)+B*(c*.4-s*.92));
    q.lights = lamps ?? (G.ctx.time?.dark > .3);
  }
  q.update = (dt,input) => {
    if (input.hit?.('lights')) lamps = !q.lights;
    if (input.horn && !q.horn) G.emit('horn');
    q.horn = !!input.horn;
    lane.refresh(q.x,q.z);
    left += Math.min(.1,dt);
    while (left+1e-10 >= step) { run(input); left -= step; }
    pose(dt);
  };
  function stop() {
    side = yaw = q.v = q.throttle = q.rpm = q.steer = bank = trim = lift = left = 0;
    q.horn = false;
  }
  q.idle = pose;
  q.taken = on => { if (!on) stop(); };
  q.recover = () => {
    stop(); Object.assign(q,safe); pose(0);
    G.cam.yaw = q.head; G.cam.snap = true;
  };
  q.exitSpot = () => Math.hypot(q.v,side) < 1 ? lane.exit(q) : null;
  q.canExit = () => !!q.exitSpot();
  q.whyNot = () => 'Come alongside a jetty or the shore';
  pose(0);
  return q;
}
