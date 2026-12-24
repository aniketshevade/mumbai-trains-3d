/* One draw per car type. The live map's groups each have their own vertices, so bake the slot
   and sheet crop into the vertices. The source buffers and the city's texture cache stay shared. */
function batch(ctx, V, key, n, cool) {
  const T = ctx.THREE, def = V.defs[key], { geo, mats } = V.models[def.model], a = geo.attributes;
  const g = new T.BufferGeometry(), uv = a.uv.array.slice(), paint = new Float32Array(uv.length * 2), indices = [];
  const uniforms = {};
  for (const group of geo.groups) {
    const slot = mats[group.materialIndex], spec = def.mats[slot] ?? V.DEFAULT[slot];
    if (slot === 'metal' && key.includes(':mid:')) continue;     // leave the small axle fittings to the cabs
    const face = slot === 'end_front' ? 2 : slot === 'end_rear' ? 3 : spec?.map ? 1 : 0;
    if (face) uniforms[['', 'uSide', 'uFront', 'uRear'][face]] = { value: ctx.loadTexture(spec.map, { srgb: true, repeat: false }) };
    const c = new T.Color(face ? '#ffffff' : spec?.color || spec);
    for (let j = group.start; j < group.start + group.count; j++) {
      const i = geo.index.array[j]; indices.push(i);
      if (spec?.u) uv[i * 2] = spec.u[0] + spec.u[1] * a.uv.array[i * 2];
      paint[4 * i] = c.r; paint[4 * i + 1] = c.g; paint[4 * i + 2] = c.b; paint[4 * i + 3] = face;
    }
  }
  for (const k of ['position', 'normal']) g.setAttribute(k, new T.BufferAttribute(a[k].array, 3));
  g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setAttribute('aPaint', new T.BufferAttribute(paint, 4)); g.setIndex(indices);
  const sheets = !!uniforms.uSide;
  const mat = ctx.material({
    params: { roughness: .48, metalness: .16 }, uniforms,
    vertexHead: 'attribute vec4 aPaint; varying vec4 vPaint; varying vec2 vSheet;',
    vertex: 'vPaint = aPaint; vSheet = uv;', depthVertex: '',
    fragmentHead: 'varying vec4 vPaint; varying vec2 vSheet;' + (sheets ? 'uniform sampler2D uSide, uFront, uRear;' : ''),
    color: 'diffuseColor.rgb = vPaint.rgb;' + (sheets ? `
      if (vPaint.w > .5) {
        vec3 px = vPaint.w < 1.5 ? texture2D(uSide, vSheet).rgb :
          vPaint.w < 2.5 ? texture2D(uFront, vSheet).rgb : texture2D(uRear, vSheet).rgb;
        diffuseColor.rgb = px;
        if (vPaint.w < 1.5) {
          float pane = (1. - smoothstep(.035, .10, dot(px, vec3(.3, .6, .1)))) *
            smoothstep(.40, .48, vSheet.y) * (1. - smoothstep(.80, .86, vSheet.y));
          roughnessFactor = mix(.42, .12, pane);
          emis = ${cool ? 'vec3(.85, .93, 1.)' : 'vec3(1., .86, .62)'} * pane * uDark * 1.6;
        }
      }` : ''),
  });
  const m = new T.InstancedMesh(g, mat, n);
  m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = m.receiveShadow = true;
  m.customDepthMaterial = mat.depth; m.userData.cast = Math.min(n, key.includes(':cab:') ? 1 : 3);
  ctx.castFirst(m); ctx.scene.add(m); return m;
}

export function rake(ctx, V, id, route) {
  const metro = !!route.lift, cool = id !== 'local', { line, count, step } = route;
  const type = metro ? line === 'M1' ? 'metro_l1' : line === 'NM1' ? 'metro_nm1' : 'metro_beml'
    : cool ? 'ac' : line === 'WR' ? 'siemens_wr' : line === 'VD' ? 'medha' : 'siemens_cr';
  const suffix = metro ? '_metro' : '', keys = [type + ':cab:hi', type + ':mid:hi', 'part:panto' + suffix];
  if (cool) keys.push('part:roof_ac' + suffix);
  if (!keys.every(k => V?.models[V.defs[k]?.model])) return null;
  const meshes = keys.map((k, i) => batch(ctx, V, k, [2, count - 2, count / 3, count][i], cool));
  const [cab, mid, panto, ac] = meshes, root = new ctx.THREE.Object3D(), car = new ctx.THREE.Object3D(), o = {};
  car.scale.x = (step - .6) / (metro ? 22 : 20.7);
  ctx.scene.add(root);
  let shadow = -1;
  function draw(r, s) {
    for (let i = 0; i < count; i++) {
      r.car(s - step * i, o);
      const rear = i === count - 1;
      car.position.set(o.x, o.y, o.z); car.rotation.set(0, o.yaw + (rear ? Math.PI : 0), rear ? -o.pitch : o.pitch, 'YZX'); car.updateMatrix();
      if (!i) { root.position.copy(car.position); root.rotation.copy(car.rotation); }
      if (!i || rear) cab.setMatrixAt(rear ? 1 : 0, car.matrix); else mid.setMatrixAt(i - 1, car.matrix);
      if (i % 3 === 1) panto.setMatrixAt((i - 1) / 3, car.matrix);
      ac?.setMatrixAt(i, car.matrix);
    }
    for (const m of meshes) m.instanceMatrix.needsUpdate = true;
    if (Math.abs(s - shadow) > .65) { ctx.shadowsChanged(); shadow = s; }
  }
  function dispose() {
    ctx.scene.remove(root);
    for (const m of meshes) { ctx.scene.remove(m); m.dispose(); m.geometry.dispose(); m.material.depth.dispose(); m.material.dispose(); }
    ctx.shadowsChanged();
  }
  return { root, draw, dispose, parts: meshes };
}
