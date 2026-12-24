/* Bow +x, starboard +z. All the timber, fittings and running lights share one batch. */
const ivory = 0xddd8c6, steel = 0x9da8a6, tyre = 0x393938, teak = 0x99603a, rope = 0xc5a074, brass = 0xc89242;
const red = 0xb83927, orange = 0xe55a22, blue = 0x195386, green = 0x128276, black = 0x343a42, sides = [-1,1];
const plank = 1, deck = 2, chrome = 3, lamp = 4, flag = 5, enamel = 6, glass = 7;
const tau = 2*Math.PI;
const unit = v => { const d = Math.hypot(...v); return v.map(x => x/d); };
const cross = ([x,y,z],[u,v,w]) => [y*w-z*v,z*u-x*w,x*v-y*u];
const sub = (a,b) => a.map((v,i) => v-b[i]);

export function shape(id, { L, W }) {
  const fast = id === 'speedboat', fish = id === 'trawler';
  const batch = () => ({ pos:[], nor:[], col:[] }), hull = batch(), panes = batch(), helm = batch();
  let part = hull;
  function tri(t,a,b,c,m) {
    const v = cross(sub(b,a),sub(c,a));
    if (Math.hypot(...v) < 1e-8) return;
    const n = unit(v), out = m === glass ? panes : part;
    for (const p of [a,b,c]) {
      out.pos.push(...p); out.nor.push(...n); out.col.push(t>>16,t>>8&255,t&255,m || 0);
    }
  }
  function quad(t,a,b,c,d,m) { tri(t,a,b,c,m); tri(t,c,d,a,m); }
  function join(t,a,b,m) {
    for (let i = 0; i < a.length; i++) { const j = (i+1)%a.length; quad(t,a[i],a[j],b[j],b[i],m); }
  }
  function box(t,x,y,z,l,h,w,m) {
    const face = a => [[a,y-h/2,z-w/2],[a,y+h/2,z-w/2],[a,y+h/2,z+w/2],[a,y-h/2,z+w/2]];
    const a = face(x-l/2), b = face(x+l/2);
    join(t,a,b,m); quad(t,...a.reverse(),m); quad(t,...b,m);
  }
  function rod(t,a,b,r,m,n=5,cap=false) {
    const v = sub(b,a), u = unit(cross(v,v[0] || v[2] ? [0,1,0] : [0,0,1])), w = unit(cross(v,u));
    const ring = p => Array.from({length:n},(_,i) => p.map((x,j) => x+r*(u[j]*Math.cos(tau*i/n)+w[j]*Math.sin(tau*i/n))));
    const A = ring(a), B = ring(b); join(t,A,B,m);
    if (cap) for (let i = 2; i < n; i++) { tri(t,A[0],A[i],A[i-1],m); tri(t,B[0],B[i-1],B[i],m); }
  }
  function line(t,pts,r,m,n) { for (let i = 1; i < pts.length; i++) rod(t,pts[i-1],pts[i],r,m,n); }
  // Rings in the xy plane, or standing across the deck for the wheel and net drum.
  function ring(t,x,y,z,R,r,across=false,n=16,m) {
    const section = a => Array.from({length:6},(_,j) => {
      const d = R+r*Math.cos(j*tau/6), k = r*Math.sin(j*tau/6), u = d*Math.cos(a);
      return [x+(across ? k : u),y+d*Math.sin(a),z+(across ? u : k)];
    });
    for (let i = 0; i < n; i++) join(t === orange && i%4 === 0 ? ivory : t,section(i*tau/n),section((i+1)*tau/n),m);
  }
  function light(x,y,z,c=0xffe6ac,r=.066) {
    rod(black,[x,y-r,z],[x,y+r,z],r*1.12,0,8,true);
    rod(c,[x,y-r*.76,z],[x,y+r*.76,z],r*1.2,lamp,8);
  }
  function bench(x,y,z,w) {
    for (const s of sides) box(blue,x,y+.22,z+s*w*.4,.32,.44,.055);
    for (let i = -1; i <= 1; i++) box(i ? teak : 0xac7042,x+i*.155,y+.45,z,.145,.065,w);
    for (const s of sides) rod(blue,[x-.17,y+.39,z+s*w*.4],[x-.28,y+.91,z+s*w*.4],.034);
    for (let j = 0; j < 2; j++) box(teak,x-.24-.03*j,y+.65+.16*j,z,.055,.14,w);
  }

  const paint = fast ? ivory : fish ? green : blue, trim = fast ? 0x145a76 : fish ? brass : red;
  const H = fast ? .71 : fish ? 1.48 : 1.59, floor = fast ? .22 : fish ? 1.08 : 1.2;
  // Frames from the transom to the stem. Narrow the waterline and rake the bow forward.
  const frames = [[-.5,fast ? .89 : .65,1.08],[-.46,fast ? .96 : .82,1.04],[-.38,.96,1.01],[-.26,1,1],[-.08,1,1],
    [.1,1,1.01],[.21,.975,1.04],[.30,.89,1.09],[.37,.74,1.15],[.43,.51,1.23],[.47,.26,1.3],[.5,.023,1.37]];
  function point([x,w,h],f,s,k=1) {
    return [L*(x-Math.max(0,x-.18)*.24*(1-f)),H*(f+Math.max(0,f)*(h-1)),s*w*W*.5*k*(.82+.18*f)];
  }
  const loop = (f,k) => [...frames.map(o=>point(o,f,1,k)),...frames.map(o=>point(o,f,-1,k)).reverse()];
  const keel = loop(-.64,.055), rim = loop(1), inside = loop(1,.89);
  const chine = loop(-.18,.8);
  join(0x773b30,keel,chine); join(0x974133,chine,loop(.1));
  for (let i = 1; i < frames.length; i++) quad(tyre,keel[i-1],keel[i],keel.at(-i-1),keel.at(-i));
  for (const [lo,hi,t] of [[.1,.17,ivory],[.17,.7,paint],[.7,.81,trim],[.81,.86,fast ? orange : ivory],[.86,.97,paint],[.97,1,teak]])
    join(t,loop(lo),loop(hi),fast ? enamel : plank);
  const inner = inside.map(([x,,z]) => [x*.97,floor,z*.93]);
  inside.forEach(p=>p[0]*=.98);
  join(fast ? ivory : teak,rim,inside); join(fast ? ivory : paint,inside,inner);
  inner.forEach((p,i)=>tri(fast ? 0xb5ae9c : 0xb38154,[0,floor,0],p,inner[(i+1)%inner.length],deck));
  for (const s of sides) {
    const rail = [];
    for (let i = 0; i < frames.length; i++) {
      const p = point(frames[i],1,s,.952), b = [p[0],p[1]+(fast ? .19 : .61),p[2]];
      if (fast && i < 6) continue;
      rail.push(b);
      if (!fast || i%2 === 0 || i === 11) rod(fast ? steel : ivory,p,b,fast ? .017 : .028,chrome);
    }
    line(fast ? steel : ivory,rail,fast ? .021 : .037,chrome);
    if (!fast) line(rope,rail.map(([x,y,z])=>[x,y-.3,z]),.018);
    line(tyre,frames.map(f=>point(f,.92,s,1.006)),fast ? .025 : .05);
    for (const i of [1,8]) {
      const [x,y,z] = point(frames[i],1,s,.94);
      box(steel,x,y+.05,z,.12,.1,.08,chrome); box(steel,x,y+.11,z,.33,.04,.065,chrome);
    }
    if (!fast) for (const i of [2,3,4,5,7]) {
      const [x,y,z] = point(frames[i],1,s), Z = z+s*.052;
      ring(tyre,x,.83,Z,.31,.104,false,12);
      for (const k of sides) line(rope,[[x+k*.18,y,z-s*.09],[x+k*.15,y,z+s*.07],[x+k*.085,1.13,Z]],.02);
    }
  }

  const base = fast ? .22 : fish ? floor : 3.48;
  const seat = { x:fast ? -.05 : fish ? 1.76 : 3.74, y:base+(fast ? .5 : .89), z:fast ? .38 : 0, pose:fast ? 'car' : 'stand', show:true };
  const X = seat.x+.42, Y = seat.y+(fast ? .25 : .2), Z = seat.z, R = fast ? .176 : .215;
  seat.grips = sides.map(s=>[X,Y,Z+s*R]);
  seat.feet = sides.map(s=>[seat.x+(fast ? .63 : .02),base,Z+s*.13]);
  part = helm;
  ring(fast ? tyre : teak,0,0,0,R,.019,true,24);
  for (let i = 0; i < (fast ? 3 : 6); i++) {
    const a = i*tau/(fast ? 3 : 6);
    rod(steel,[0,0,0],[0,R*Math.sin(a),R*Math.cos(a)],.012,chrome);
  }
  rod(brass,[-.036,0,0],[.025,0,0],.049,chrome,12,true);
  part = hull;
  rod(steel,[X,Y,Z],[X+.32,Y,Z],.032,chrome);
  box(fast ? ivory : teak,X+.38,Y-.13,Z,.29,.53,.82);
  box(black,X+.227,Y+.04,Z,.032,.18,.75);
  for (const s of [-1,0,1]) {
    const z = Z+s*.245;
    rod(steel,[X+.19,Y+.04,z],[X+.22,Y+.04,z],.068,chrome,16,true);
    rod(tyre,[X+.184,Y+.04,z],[X+.19,Y+.04,z],.055,0,16,true);
    rod(ivory,[X+.18,Y+.04,z],[X+.18,Y+.07,z+.03],.005);
  }
  rod(steel,[X+.17,Y-.07,Z+.32],[X+.02,Y+.03,Z+.32],.015,chrome);
  box(red,X+.02,Y+.03,Z+.32,.05,.055,.045);
  if (fast) {
    // Two-tone vinyl seats and a split windscreen, open down the centre.
    for (const s of sides) {
      const z = .38*s;
      rod(steel,[-.05,floor,z],[-.05,.59,z],.07,chrome,10);
      box(ivory,-.025,.575,z,.5,.12,.515); box(trim,-.025,.635,z,.45,.018,.39);
      box(ivory,-.28,.815,z,.11,.51,.53); box(trim,-.337,.84,z,.012,.33,.41);
      const lip = [[.93,1.08,.06*s],[.86,1.08,.76*s],[.48,.85,.92*s]];
      const top = [[.72,1.33,.06*s],[.65,1.33,.76*s],[.26,.98,.92*s]];
      for (let j = 1; j <= 2; j++) quad(steel,lip[j-1],top[j-1],top[j],lip[j],glass);
      line(steel,top,.019,chrome); line(steel,lip,.022,chrome);
      for (let i = 0; i < 3; i++) rod(steel,lip[i],top[i],.018,chrome);
      light(1.15,.8,.99*s,s>0 ? 0x1ed564 : 0xe82a1a);
    }
    box(ivory,.99,.65,0,.42,.86,1.69); box(ivory,1.23,.48,0,.065,.52,1.72); box(trim,.99,1.08,0,.44,.035,1.65);
    for (let i = 6; i < 11; i++) {
      const at = (j,s) => point(frames[j],1,s,.97);
      quad(ivory,at(i,-1),at(i,1),at(i+1,1),at(i+1,-1),enamel);
    }
    box(ivory,-2,.43,0,.64,.43,1.69); box(trim,-2.02,.67,0,.53,.09,1.67);
    box(ivory,-2.33,.78,0,.12,.36,1.69); box(teak,-1.12,.235,0,.95,.04,1.2,deck);
    rod(steel,[-2.65,.22,-.64],[-2.65,1.72,-.64],.021,chrome); light(-2.65,1.76,-.64);
    // Outboard cowling with a rounded crown, intake slats and steering cables.
    box(steel,-3.03,.52,0,.27,.33,.43,chrome);
    const cap = (y,l,w) => Array.from({length:16},(_,i)=>{
      const curve = a => Math.sign(a)*Math.sqrt(Math.abs(a));
      return [-3.26+l*curve(Math.sin(i*tau/16)),y,w*curve(Math.cos(i*tau/16))];
    });
    let prev = cap(-.39,.12,.08);
    for (const [y,l,w,t] of [[.52,.17,.15,black],[.64,.285,.24,tyre],[.76,.3,.26,black],[.8,.3,.26,orange],[1.15,.31,.25,black],[1.24,.24,.21,black],[1.28,0,0,black]]) {
      const next = cap(y,l,w); join(t,prev,next,enamel); prev = next;
    }
    for (let i = 0; i < 4; i++) box(tyre,-3.57,.9+i*.048,0,.018,.023,.28);
    for (const s of sides) line(tyre,[[-3.18,.81,.15*s],[-3,.89,.32*s],[-2.73,.75,.42*s],[-2.6,.42,.51*s]],.021);
  } else {
    const front = X+.56, rear = front-(fish ? 3.16 : 2.7), mid = (front+rear)/2, w = fish ? 1.36 : 1.66, roof = base+2.13;
    // Wheelhouse. Leave the middle forward light clear of mullions.
    for (const s of sides) {
      const z = s*w;
      box(ivory,mid,base+.53,z,front-rear,1.06,.092);
      box(trim,mid,base+.18,z+s*.047,front-rear,.14,.028);
      box(teak,mid,base+1.06,z,front-rear,.08,.145);
      quad(steel,[rear,base+1.06,z],[front,base+1.06,z],[front,roof,z],[rear,roof,z],glass);
      for (let i = 0; i < 4; i++) box(ivory,rear+(front-rear)*i/3,base+1.58,z,.078,1.07,.09);
      for (const x of [front,rear]) {
        box(ivory,x,base+.53,s*(w+.43)/2,.09,1.06,w-.43);
        box(teak,x,base+1.57,s*.44,.087,1.06,.075);
        quad(steel,[x,base+1.05,s*.43],[x,roof,s*.43],[x,roof,z],[x,base+1.05,z],glass);
      }
      light(mid,roof+.23,z,s>0 ? 0x15dc5e : 0xe82a1a,.11);
    }
    box(ivory,front,base+.53,0,.09,1.06,.86);
    quad(steel,[front,base+1.06,-.43],[front,base+1.06,.43],[front,roof,.43],[front,roof,-.43],glass);
    box(paint,mid,roof,0,front-rear+.48,.19,2*w+.44);
    box(ivory,mid,roof+.11,0,front-rear+.53,.06,2*w+.49);
    box(0xf5c584,mid,roof-.11,0,.53,.04,.12,lamp);
    const mast = rear+.42, high = fish ? 7.62 : 7.43;
    rod(ivory,[mast,roof,0],[mast,high,0],.058,0,8);
    rod(steel,[mast,high-1.5,-.77],[mast,high-1.5,.77],.029,chrome);
    light(mast,high,0,0xffedc8,.1); light(-L*.495,H*1.08+.07,0);
    for (let i = 0; i < (fish ? 3 : 1); i++) {
      const y = high-.17-i*.69, t = [orange,brass,red][i];
      const p = (j,b) => [mast-.32*j,y-.046*j-b*(.57-.066*j),.16*Math.sin(j*1.7+i)*j/4];
      for (let j = 0; j < 5; j++) quad(t,p(j,0),p(j+1,0),p(j+1,1),p(j,1),flag);
    }
    if (fish) {
      // A-frame, net drum, floats, fish boxes and the lines holding up the mast.
      for (const s of sides) {
        for (const x of [-5.95,-3.25]) rod(0xbd7537,[x,floor,s*1.49],[-4.68,4.74,s*1.13],.076);
        line(rope,[[-4.68,4.74,s*1.13],[mast,high-1.52,s*.68],[5.84,1.83,s*.68]],.018);
        line(steel,[[-4.68,4.74,s*1.13],[-5,3.8,s*.85],[-4.94,2.06,s*.94]],.016);
        ring(orange,.14,1.94,s*1.46,.295,.081);
        rod(blue,[-1.42,floor,s*1.18],[-1.42,2.05,s*1.18],.385,0,16,true);
        for (const y of [1.23,1.87]) rod(steel,[-1.42,y,s*1.18],[-1.42,y+.038,s*1.18],.397,chrome,16);
        box(green,-4.94,1.53,s*1.21,.65,.95,.16);
        rod(teak,[-4.94,2.01,s*.98],[-4.94,2.01,s*1.09],.72,0,16,true);
        for (let j = 0; j < 3; j++) {
          const y = floor+.16+j*.33;
          box(j%2 ? brass : orange,-2.7,y,s*.72,.81,.31,1.15);
          box(ivory,-2.7,y+.135,s*.72,.85,.04,1.19);
          box(black,-2.7,y+.055,s*1.302,.3,.06,.015);
        }
      }
      rod(0xc5843e,[-4.68,4.74,-1.63],[-4.68,4.74,1.63],.108,0,8,true);
      rod(steel,[-4.94,2.01,-1.4],[-4.94,2.01,1.4],.11,chrome,10,true);
      for (let i = 0; i < 14; i++) {
        const z = i*.14-.98;
        rod(i%3 ? 0x316859 : 0x41806e,[-4.94,2.01,z],[-4.94,2.01,z+.14],.56+.05*Math.cos(i*1.6),0,14,true);
        rod(i%2 ? brass : orange,[-5.49,2.23,z],[-5.49,2.23,z+.12],.085,0,7,true);
      }
      bench(4.05,floor,0,1.87);
      for (let i = 0; i < 5; i++) ring(rope,3.5,floor+.31,.34+i*.046,.29,.026);
    } else {
      // Open sides, two saloons, and a stairwell cut out of the aft end of the upper deck.
      box(blue,-.08,base-.11,0,12.84,.22,4.47);
      box(0xb38154,-.08,base-.012,0,12.76,.03,4.39,deck);
      for (const s of sides) {
        box(blue,-7.04,base-.11,s*1.39,1.09,.22,1.61);
        for (const x of [-5,-2,1,4]) box(0xffce8a,x,3.245,s*1.17,.5,.06,.12,lamp);
        box(ivory,-.65,base-.036,s*2.24,13.35,.078,.055);
        for (let i = 0; i < 11; i++) {
          const x = -6.76+i*1.25;
          box(ivory,x,2.33,s*2.025,.102,2.27,.102);
          for (const k of sides) rod(ivory,[x,2.93,s*2.025],[x+.39*k,3.32,s*2.025],.052);
          if (i%2) box(0xffbe79,x,3.12,s*2.09,.164,.107,.08,lamp);
        }
        for (let i = 0; i < 10; i++) bench(-5.68+i*1.13,floor,s*1.21,1.48);
        for (let i = 0; i < 7; i++) {
          const x = -6.78+1.33*i;
          bench(x,base,s*1.25,1.42);
          rod(ivory,[x,base,s*2.07],[x,5.65,s*2.07],.04);
          if (i%2) ring(orange,x,4.01,s*2.15,.285,.079);
        }
        for (const y of [3.9,4.39]) box(ivory,-2.48,y,s*2.07,9.76,.053,.06);
        line(ivory,[[-7.36,base,s*2.07],[-7.36,4.39,s*2.07],[-7.36,4.39,s*.59],[-7.36,base,s*.59]],.036);
        line(steel,[[-8.35,1.32,s*.52],[-8.35,2.28,s*.52],[-6.4,4.39,s*.52],[-6.4,base,s*.52]],.031,chrome);
        box(red,-2.64,5.63,s*2.13,9.64,.16,.08);
      }
      for (let i = 0; i < 11; i++) box(teak,-8.28+i*.17,1.36+i*.205,0,.23,.085,1.06);
      const arch = (x,i) => [x,5.67+.32*(1-(i/6)**2),i*.36];
      for (let i = -6; i < 6; i++) quad(i%3 ? 0x247298 : 0x21698e,arch(-7.46,i),arch(-7.46,i+1),arch(2.18,i+1),arch(2.18,i));
      for (let j = 0; j < 7; j++) line(ivory,Array.from({length:13},(_,i)=>arch(-6.78+j*1.33,i-6)),.028,0,4);
    }
  }
  return { hull, panes, helm, wheel:[X,Y,Z], seat };
}
