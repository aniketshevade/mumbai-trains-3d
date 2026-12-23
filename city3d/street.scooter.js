/* The rider's view of a plain scooter: front apron, handlebar, two mirrors. Metres, origin at the eye, forward -z.
   Our own shapes; the bars turn with the steering. */
export function makeScooter(ctx) {
  const T = ctx.THREE, root = new T.Group(), bars = new T.Group(), geos = [];
  const paint = ctx.material({ params: { color: '#2f5d62', roughness: 0.35, metalness: 0.3 } });
  const black = ctx.material({ params: { color: '#2a2b2d', roughness: 0.7 } });
  const metal = ctx.material({ params: { color: '#b9bec4', roughness: 0.25, metalness: 0.9 } });
  const glass = ctx.material({ params: { color: '#c4d2dc', roughness: 0.04, metalness: 1 } });
  const add = (to, g, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); to.add(o); geos.push(g); return o; };
  const rod = (to, m, r, a, b) => {
    const A = new T.Vector3(...a), B = new T.Vector3(...b), d = B.clone().sub(A), o = add(to, new T.CylinderGeometry(r, r, d.length(), 10), m, 0, 0, 0);
    o.position.copy(A).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
  };
  const ball = (to, m, sx, sy, sz, x, y, z) => add(to, new T.SphereGeometry(1, 20, 12), m, x, y, z).scale.set(sx, sy, sz);
  // bars pivot about the steering column
  bars.position.set(0, -0.4, -0.74);
  ball(bars, paint, 0.14, 0.065, 0.1, 0, -0.005, -0.02);                      // headlamp cowl
  add(bars, new T.CylinderGeometry(0.048, 0.048, 0.014, 24), black, 0, 0.058, 0.02, 0.45);   // dial
  add(bars, new T.TorusGeometry(0.048, 0.006, 8, 24), metal, 0, 0.065, 0.023, 0.45 - Math.PI / 2);
  for (const s of [-1, 1]) {
    rod(bars, black, 0.017, [s * 0.1, 0, 0], [s * 0.25, 0.012, 0.035]);
    rod(bars, black, 0.025, [s * 0.25, 0.012, 0.035], [s * 0.36, 0.014, 0.05]);    // grip
    ball(bars, metal, 0.022, 0.026, 0.026, s * 0.368, 0.014, 0.051);
    rod(bars, metal, 0.007, [s * 0.22, 0.015, 0.01], [s * 0.36, 0.015, -0.02]);    // brake lever
    rod(bars, black, 0.008, [s * 0.18, 0.02, 0.02], [s * 0.34, 0.215, -0.01]);     // mirror stalk
    const head = new T.Group(); head.position.set(s * 0.355, 0.232, -0.01); head.rotation.set(-0.08, -s * 0.3, 0); bars.add(head);
    ball(head, black, 0.066, 0.042, 0.022, 0, 0, 0);
    add(head, new T.CircleGeometry(1, 28), glass, 0, 0, 0.023).scale.set(0.055, 0.033, 1);
  }
  root.add(bars);
  ball(root, paint, 0.2, 0.3, 0.09, 0, -0.78, -0.82);                          // front apron
  ball(root, paint, 0.1, 0.045, 0.2, 0, -0.85, -1.02);                         // front mudguard
  rod(root, black, 0.035, [0, -0.42, -0.74], [0, -0.74, -0.8]);
  return { root, steer(a) { bars.rotation.y = -a; }, dispose() { root.removeFromParent(); geos.forEach((g) => g.dispose()); [paint, black, metal, glass].forEach((m) => m.dispose()); } };
}
