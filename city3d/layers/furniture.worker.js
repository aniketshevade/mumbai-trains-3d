// A cell's instances in three passes: silhouettes, street detail and small fittings.
// Local +z faces the road. Each part is a unit box or drum, matrix then sRGB and finish.
import { TILE, gridAt, gunzip } from '../geo.js';

const tiles = new Map();
export async function cell(url, ix, iz, grid) {
  if (!tiles.has(url)) {
    tiles.set(url, gunzip(url).then((b) => JSON.parse(new TextDecoder().decode(b))));
    if (tiles.size > 8) tiles.delete(tiles.keys().next().value);
  }
  const size = TILE / 4, boxes = [], drums = [], items = [], labels = [];
  const ground = (x,z) => gridAt(grid, 10, (x/size*8+1)/10, (z/size*8+1)/10);
  for (const row of await tiles.get(url)) {
    const [kind, px, pz, a, lift, text, routes, end] = row, x = px-ix*size, z = pz-iz*size;
    if (x < 0 || z < 0 || x >= size || z >= size) continue;
    const hash = Math.sin(px*9.1+pz*41.72)*43758.54, r = hash-Math.floor(hash);
    const c = Math.cos(a/1e4), s = Math.sin(a/1e4), y = ground(x,z), base = lift/1000;
    const mark = () => [boxes.length, drums.length], start = mark();
    let far, near;
    function part(list,u,h,v,w,b,d,col,tag=0) {
      list.push(c*w,0,s*w,0, 0,b,0,0, -s*d,0,c*d,0, x+c*u-s*v,y+h,z+s*u+c*v,1,
        col>>16,(col>>8)&255,col&255,tag);
    }
    const box = (...args) => part(boxes,...args), drum = (...args) => part(drums,...args);
    // The long axis is local Y. Use a right-handed frame, including on a descending wire.
    function beam(u,h,v,U,H,V,w,col) {
      const dx = U-u, dy = H-h, dz = V-v, l = Math.hypot(dx,dz), L = Math.hypot(l,dy);
      const a = c*dx-s*dz, b = s*dx+c*dz;
      boxes.push(-b*w/l,0,a*w/l,0, a,dy,b,0, -a*dy*w/l/L,l*w/L,-b*dy*w/l/L,0,
        x+c*u-s*v+a/2,y+h+dy/2,z+s*u+c*v+b/2,1, col>>16,(col>>8)&255,col&255,0);
    }
    const steel = 0x778181, iron = 0x424746, black = 0x302e2b, cream = 0xdad6c7, red = 0xb72721, yellow = 0xe5ab20;
    const label = (what) => -labels.push(what);
    const pad = (w,d,h=.32) => box(0,h/2-.06,0,w,h+.12,d,0x918b7c);
    const both = [-1,1];
    if (kind === 'stop') {
      const pillar = 0x879598;
      pad(4.44,1.4);
      for (const u of both) box(u*1.94,1.47,-.52,.105,2.95,.12,pillar);
      box(0,2.96,-.055,4.5,.14,1.31,red);
      box(0,2.8,.65,4.45,.42,.115,red, label(['stop',text]));
      far = mark();
      box(0,1.56,-.565,3.8,1.47,.055,0x6c8589,1);
      box(0,2.84,.07,3.35,.055,.09,cream,2);
      box(1.08,1.71,-.499,1.39,.63,.062,cream,label(['route',routes]));
      for (const u of [-1.46,.27]) box(u,.52,-.19,.075,.53,.4,iron);
      for (let j = 0; j < 4; j++) box(-.58,.794,-.357+j*.111,2.36,.056,.099,0xafb4af,1);
      box(-.58,1.13,-.41,2.37,.21,.057,pillar,1);
      for (const u of [-1.94,0,1.94]) {
        box(u,2.8,0,.075,.12,1.24,pillar);
        beam(u,2.13,-.52,u,2.79,.38,.057,steel);
      }
      near = mark();
      for (const u of [-1.94,0,1.94]) box(u,1.55,-.48,.048,2.45,.055,steel);
      for (const h of [.81,2.31]) box(0,h,-.55,3.88,.059,.11,pillar);
      for (const u of [-1.63,-.57,.47]) {
        box(u,.94,-.405,.045,.55,.055,iron);
        box(u,.98,-.19,.052,.045,.46,iron);
        box(u,.88,.02,.046,.19,.05,iron);
      }
      for (let i = -7; i <= 7; i++) box(i*.29,3.041,-.055,.025,.025,1.31,0x96291f);
    } else if (kind === 'sign') {
      for (const u of both) box(.99*u,1.32,0,.064,2.84,.068,steel);
      const blue = r < .44;
      box(0,2.76,0,2.43,.48,.094,blue ? 0x194a84 : 0x126451,label([blue ? 'blue' : 'green',text]));
      far = mark();
      for (const u of both) box(.99*u,.39,0,.13,.7,.13,iron);
    } else if (kind === 'ad') {
      for (const u of both) box(3.55*u,5,-.52,.32,10.3,.32,iron);
      box(0,8.25,0,10.4,4.94,.18,steel,10+Math.floor(r*3));
      far = mark();
      for (const h of [5.81,8.25,10.69]) box(0,h,-.22,10.55,.15,.29,iron);
      for (let j = 0; j < 6; j++) {
        const u = (j-3)*1.7;
        box(u,8.25,-.37,.09,4.9,.12,steel);
        beam(u,5.81,-.4,u+1.7,10.68,-.4,.098,iron);
        if (j%2 === 0) {
          box(u+1.7,5.65,.46,.078,.09,1.25,iron);
          box(u+1.7,5.77,.98,.52,.23,.23,iron);
          box(u+1.7,5.895,.98,.45,.025,.19,cream,2);
        }
      }
    } else if (kind === 'wire') {
      const dy = ground(x+text,z+routes)+end-y-6.45, length = Math.hypot(text,routes);
      const strand = (n,k) => {
        const sag = Math.min(1.27,length*(.033+.009*r+.006*k));
        const at = (t) => [text*t,6.45 + t*dy - 4*t*(1-t)*sag - k*.16,routes*t];
        for (let j = 0; j < n; j++) beam(...at(j/n),...at((j+1)/n),k ? .024 : .047,black);
      };
      strand(5,0); far = mark(); strand(7,1); near = mark(); strand(9,2);
    } else if (kind === 'pole') {
      box(0,3.26,0,.18,6.78,.18,0x928979);
      far = mark();
      for (const h of [6.1,6.4]) box(0,h,0,.77,.06,.07,iron);
      box(0,.57,0,.23,1.32,.23,0x686457);
      near = mark();
      for (const u of both) drum(.3*u,6.48,0,.09,.16,.09,0x603e31);
      box(.09,4.71,.086,.28,.44,.22,iron);
    } else if (kind === 'cage') {
      pad(2.8,1.79,.45);
      box(0,1.08,0,1.52,1.42,.94,0x525e54,3);
      box(0,1.83,0,1.68,.09,1.04,steel);
      for (const u of both) for (const v of both) box(1.32*u,1.39,.82*v,.08,2.26,.08,iron);
      far = mark();
      for (const h of [.56,2.42]) for (const k of both) {
        box(0,h,.82*k,2.66,.057,.05,iron); box(1.32*k,h,0,.055,.057,1.66,iron);
      }
      for (const u of [-.46,0,.46]) drum(u,2.09,0,.105,.48,.105,0x75432a);
      near = mark();
      for (const k of both) {
        for (let i = -7; i <= 7; i++) box(.17*i,1.47,.82*k,.022,1.95,.022,steel);
        for (let i = -4; i <= 4; i++) box(1.32*k,1.47,.17*i,.022,1.95,.022,steel);
      }
      box(-.56,1.55,.845,.42,.35,.027,yellow,4);
    } else if (kind === 'feeder') {
      pad(1.09,.52,.47);
      const paint = r < .4 ? 0x77887d : 0x8e9390;
      box(0,1.06,0,1,1.24,.45,paint,3);
      far = mark();
      box(0,1.7,0,1.11,.08,.52,iron);
      box(0,1.05,.228,.017,1.2,.01,iron);
      box(.24,1.24,.232,.244,.2,.014,yellow,4);
      near = mark();
      for (const u of both) box(u*.06,1.07,.244,.032,.17,.032,black);
    } else if (kind === 'rail') {
      const paint = r < .5 ? 0x336a66 : iron;
      for (const u of [-2.8,0,2.8]) box(u,.64,0,.077,1.43,.077,paint);
      box(0,1.34,0,5.77,.086,.078,steel);
      far = mark();
      for (const h of [.51,1.16]) box(0,h,0,5.65,.051,.055,paint);
      for (let i = -3; i <= 3; i++) if (i) box(i*.7,.843,0,.044,.65,.044,paint);
      near = mark();
      for (let i = -4; i < 4; i++) for (const k of both) {
        beam(i*.7,.835,0,i*.7+.35,.835+k*.31,0,.028,paint);
        beam(i*.7+.35,.835+k*.31,0,i*.7+.7,.835,0,.028,paint);
      }
    } else if (kind === 'posts') {
      for (const u of [-1.3,0,1.3]) box(u,.53,0,.158,1.21,.158,black,5);
      far = mark();
      for (const u of [-1.3,0,1.3]) box(u,1.15,0,.17,.06,.17,yellow);
    } else if (kind === 'letter') {
      drum(0,.8,0,.422,1.74,.422,red);
      far = mark();
      drum(0,1.67,0,.49,.104,.49,0x9e1916);
      drum(0,1.744,0,.37,.07,.37,red);
      drum(0,.265,0,.47,.53,.47,black);
      box(0,1.423,.19,.26,.071,.054,black);
      box(0,1.497,.173,.31,.055,.12,red);
      box(0,1.18,.206,.18,.17,.025,cream,6);
    } else if (kind === 'bin') {
      const paint = r < .29 ? 0x1b775a : 0x216491;
      pad(.51,.49);
      drum(0,.72,0,.49,.83,.49,paint);
      far = mark();
      drum(0,1.15,0,.54,.091,.54,iron);
      drum(0,1.209,0,.39,.041,.39,black);
      near = mark();
      for (const k of both) box(.295*k,.63,0,.046,1.08,.06,steel);
    } else if (kind === 'milk' || kind === 'paper') {
      const milk = kind === 'milk', paint = milk ? 0x2779a1 : r < .5 ? 0x7b583e : 0x4a6d66;
      pad(2.33,1.45);
      box(0,1.32,-.14,2.18,2.06,1.19,paint);
      box(0,2.39,0,2.48,.18,1.6,milk ? cream : paint);
      far = mark();
      box(0,1.58,.47,1.93,1.32,.052,milk ? 0x34474b : 0x89867d,milk ? 1 : 7);
      box(0,1.02,.59,2.09,.091,.41,milk ? cream : iron);
      box(0,2.24,.66,2.37,.195,.155,paint);
      near = mark();
      if (milk) {
        for (const u of [-.91,0,.91]) box(u,1.64,.521,.05,1.12,.055,cream);
        for (const u of [-.65,-.35]) {
          drum(u,1.26,.636,.21,.4,.21,0xb9bcb6);
          drum(u,1.49,.636,.15,.08,.15,steel);
        }
      } else {
        for (const u of both) box(.85*u,1.65,.516,.046,1.15,.047,iron);
        box(0,1.23,.53,.13,.16,.05,black);
        for (const u of [-.55,.47]) {
          const h = u < 0 ? .19 : .12;
          box(u,1.065+h/2,.652,.42,h,.273,cream,6);
          box(u,1.065+h/2,.652,.016,h+.01,.28,0x836443);
        }
      }
    } else if (kind === 'pot') {
      far = mark();
      if (r < .4) {
        pad(.45,.45,.41); box(0,.55,0,.281,.36,.281,0xab4728);
        box(0,.74,0,.44,.17,.44,cream); box(0,.92,0,.029,.3,.029,iron);
      } else {
        drum(0,.26,0,.356,.65,.356,0xaf5536); drum(0,.58,0,.421,.095,.421,0xc16b46);
      }
      const h = r < .4 ? .98 : .63;
      box(0,h+.159,0,.019,.34,.019,0x574931);
      for (const i of [0,3,6,9,1,2,4,5,7,8]) {
        if (i === 1) near = mark();
        const a = i*2.4+r*6, t = h+i*.031, w = .13-.005*i;
        beam(0,t,0,w*Math.cos(a),t+.06,w*Math.sin(a),.037,0x527532);
        drum(w*Math.cos(a),t+.067,w*Math.sin(a),.098,.043,.098,i%2 ? 0x729438 : 0x466b29);
      }
      if (r < .4) drum(0,h+.38,0,.024,.15,.024,0x867447);
    } else {
      if (both.some((i) => both.some((j) => Math.abs(ground(x+c*i*.5-s*j*.39,z+s*i*.5+c*j*.39)-y) > .007))) continue;
      far = mark();
      box(0,base+.003,0,.99,.012,.77,r < .5 ? 0x857c70 : 0x716e63,kind === 'cover' ? 8 : 9);
    }
    items.push(x,y,z,...start,...(far || mark()),...(near || mark()),...mark());
  }
  const value = { boxes:new Float32Array(boxes), drums:new Float32Array(drums), items:new Float32Array(items), labels };
  return { value, transfer:[value.boxes.buffer,value.drums.buffer,value.items.buffer] };
}
