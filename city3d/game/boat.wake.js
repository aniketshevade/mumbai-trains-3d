/* A line of old transom positions in world space. Each keeps its heading as the foam spreads. */
export function wake(ctx,q) {
  const T = ctx.THREE, { L, W } = q.size, rows = 40, spray = 12, count = rows*9+2*spray*4;
  const g = new T.BufferGeometry(), p = new T.BufferAttribute(new Float32Array(count*3),3), a = new T.BufferAttribute(new Float32Array(count),1);
  const n = new T.BufferAttribute(new Float32Array(count*3),3), index = [];
  for (let i = 0; i < count; i++) n.array[3*i+1] = 1;
  g.setAttribute('position',p); g.setAttribute('normal',n); g.setAttribute('froth',a);
  function strip(start,rows,w,stride) {
    for (let i = 1; i < rows; i++) for (let j = 1; j < w; j++) {
      const k = start+i*stride+j;
      index.push(k-stride-1,k-stride,k,k,k-1,k-stride-1);
    }
  }
  for (let i = 0; i < 3; i++) strip(i*3,rows,3,9);
  for (let i = 0; i < 2; i++) strip(rows*9+i*spray*4,spray,4,4);
  g.setIndex(index);
  const mat = ctx.material({
    key:'game-wake', params:{ transparent:true, depthWrite:false, side:T.DoubleSide, forceSinglePass:true },
    vertexHead:'attribute float froth; varying float vFoam;', vertex:'vFoam = froth;', depthVertex:'',
    fragmentHead:'varying float vFoam;', normal:'normal = viewMatrix[1].xyz;',
    color:`
      vec2 uvFoam = vWorld.xz + vec2(vWorld.y*.51, -vWorld.y);
      float foam = vnoise(uvFoam*3. - uTime*.55)*.74 + vnoise(uvFoam*9.+uTime*.7)*.38;
      float up = smoothstep(.07,.3,vWorld.y), drops = smoothstep(.42,.72, vnoise(uvFoam*13.+vec2(0.,uTime*3.))*.6 + vnoise(uvFoam*31.)*.5);   // what flies is drops, not a sheet
      diffuseColor = vec4(mix(vec3(.55,.72,.71),vec3(.86,.93,.95),up), vFoam * mix(smoothstep(.15,.82,foam), drops*.7, up));
      emis = vec3(.032,.06,.08) * uDark;
    `
  });
  const mesh = new T.Mesh(g,mat); mesh.frustumCulled = false; mesh.visible = false;
  const trail = new Float64Array(rows*5);
  let tick = 0, age = 5, j = 0;
  function vertex(x,y,z,alpha) {
    p.array[3*j] = x; p.array[3*j+1] = y; p.array[3*j+2] = z; a.array[j++] = alpha;
  }
  function update(dt) {
    const power = Math.min(1,Math.max(0,(q.v-.45)/5));
    age = power ? 0 : age+dt;
    if (age > 4) { mesh.visible = false; return; }
    const s = Math.sin(q.head*Math.PI/180), c = Math.cos(q.head*Math.PI/180), time = ctx.U?.uTime?.value || 0;
    if (!mesh.visible) trail.fill(0);
    mesh.visible = true; tick += dt;
    if (tick >= .1) { tick -= .1; trail.copyWithin(5,0); }
    trail[0] = q.x-s*L*.447; trail[1] = q.z+c*L*.447; trail[2] = c; trail[3] = s; trail[4] = power;
    j = 0;
    for (let i = 0; i < rows; i++) {
      const k = 5*i, t = i ? (i-1)*.1+tick : 0, u = trail[k+4], fade = u*(1-t/3.9)**2;
      if (!u && i) { trail[k] = trail[k-5]; trail[k+1] = trail[k-4]; trail[k+2] = trail[k-3]; trail[k+3] = trail[k-2]; }
      const spread = W*.42+t*(1.4+1.9*u), width = .35+.24*W+t*.55;
      for (let h = -1; h <= 1; h++) for (let b = -1; b <= 1; b++) {
        const offset = h*spread+b*(h ? width : W*.49+t*.6);
        vertex(trail[k]+trail[k+2]*offset,.044,trail[k+1]+trail[k+3]*offset,b ? 0 : h ? fade : fade/(1+t));
      }
    }
    const lift = Math.min(1,Math.max(0,(q.v-2)/10));
    for (let side = -1; side <= 1; side += 2) for (let i = 0; i < spray; i++) {
      const f = i/(spray-1), arc = Math.sin(f*Math.PI);
      for (let b = 0; b < 4; b++) {
        const v = b/3, x = L*(.44-.87*f)-lift*v*1.3, z = side*(W*(.18+.34*Math.min(1,f*4))+v*(.4+lift*1.25)*arc);
        const y = .05+arc*lift*Math.sin(v*Math.PI)*(.5+.14*Math.sin(i*4+time*11));
        vertex(q.x+s*x+c*z,y,q.z-c*x+s*z,power*arc*(1-v)*(b ? 1 : .8));
      }
    }
    p.needsUpdate = a.needsUpdate = true;
  }
  return { mesh, update };
}
