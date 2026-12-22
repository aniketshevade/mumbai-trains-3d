/* Places worth the trip: hand-built landmarks in the 3D city (floodlit after dark) and a card for each place with the
   nearest stations and how far they are on foot. data/landmarks.json lists them; scripts/build_city.py leaves out the plain
   buildings they replace. Registers with app.js via window.MTL. */
(() => {
  'use strict';
  const MTL = window.MTL, V = MTL && MTL.v3d;
  if (!MTL) return;
  const RAD = Math.PI / 180;
  let map = null, places = [], sel = null, built = false;

  /* ---------- models: x along the building, y up, z to its front, metres ---------- */
  const STONE = '#d9b98a', PALE = '#efe6d2', WHITE = '#f6f4ee', RED = '#b5503c', GREY = '#8f959c', GOLD = '#e3b23c', DARK = '#4a4a52', GREEN = '#6aa860', SLATE = '#7c6a62', BASALT = '#cdb27e';
  function kit() {
    const pos = [], nor = [], col = [];
    const add = (g0, c, x = 0, y = 0, z = 0, ry = 0) => {
      const g = g0.index ? g0.toNonIndexed() : g0; if (ry) g.rotateY(ry); g.translate(x, y, z); g.computeVertexNormals();
      const p = g.attributes.position.array, n = g.attributes.normal.array, C = new THREE.Color(c).convertLinearToSRGB();
      for (let i = 0; i < p.length; i += 3) { pos.push(p[i], p[i + 1], p[i + 2]); nor.push(n[i], n[i + 1], n[i + 2]); col.push(C.r, C.g, C.b); }
    };
    const k = {
      pos, nor, col,
      box: (w, h, d, c, x, y, z, ry) => add(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), c, x, y, z, ry),
      cyl: (r0, r1, h, c, x, y, z, n = 16) => add(new THREE.CylinderGeometry(r1, r0, h, n).translate(0, h / 2, 0), c, x, y, z, Math.PI / n),
      dome: (r, h, c, x, y, z, n = 18) => add(new THREE.SphereGeometry(r, n, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, h / r, 1), c, x, y, z),
      onion: (r, h, c, x, y, z) => add(new THREE.LatheGeometry([[.82, 0], [1, .18], [.98, .36], [.74, .58], [.36, .76], [.1, .9], [0, 1]].map(([a, b]) => new THREE.Vector2(a * r, b * h)), 14), c, x, y, z),
      gable: (w, h, d, c, x, y, z, ry) => { const s = new THREE.Shape([[-w / 2, 0], [w / 2, 0], [0, h]].map(([a, b]) => new THREE.Vector2(a, b))); add(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2), c, x, y, z, ry); },
      arch: (w, h, d, aw, ah, c, x, y, z, ry) => {                 // a wall with a round-headed opening
        const s = new THREE.Shape([[-w / 2, 0], [-aw / 2, 0], [-aw / 2, ah - aw / 2]].map(([a, b]) => new THREE.Vector2(a, b)));
        s.absarc(0, ah - aw / 2, aw / 2, Math.PI, 0, true); s.lineTo(aw / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.lineTo(-w / 2, h);
        add(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -d / 2), c, x, y, z, ry);
      },
      ring: (rx, rz, r0, h0, r1, h1, c, n = 48) => {                // a sloping oval band, for stands and roofs
        const p = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2, P = (t, r, h) => [Math.cos(t) * (rx + r), h, Math.sin(t) * (rz + r)];
          p.push(...P(a, r0, h0), ...P(a, r1, h1), ...P(b, r1, h1), ...P(a, r0, h0), ...P(b, r1, h1), ...P(b, r0, h0)); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); add(g, c);
      },
      // a front of round-headed windows on a long wall
      windows: (n, w, y, h, z, c, x0 = 0, ry = 0, step = 0) => { for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * (step || w * 2); const a = Math.cos(ry), b = Math.sin(ry); add(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), c, x0 + x * a + z * b, y, -x * b + z * a, ry); } },
    };
    return k;
  }
  const MODELS = {
    gateway(k) {
      for (const s of [-1, 1]) { k.arch(15, 20, 14, 5, 11, BASALT, s * 14.5, 0, 0); k.box(15.6, 1.4, 14.6, STONE, s * 14.5, 20, 0); k.dome(4, 3, STONE, s * 14.5, 21.4, 0); }
      k.arch(16, 24, 15, 10.4, 19, STONE, 0, 0, 0); k.box(17, 1.6, 16, BASALT, 0, 24, 0); k.dome(7, 3.2, BASALT, 0, 25.4, 0); k.box(46, .8, 24, GREY, 0, 0, 0);
      for (const x of [-7.6, 7.6]) for (const z of [-7, 7]) { k.cyl(1.7, 1.5, 28, STONE, x, 0, z, 8); k.cyl(2.2, 2.2, .7, BASALT, x, 28, z, 8); k.onion(1.8, 4, BASALT, x, 28.7, z); }
    },
    taj(k) {
      const X = -23; k.box(108, 27, 26, '#cfc4b4', X, 0, -6); k.box(110, 1.2, 28, WHITE, X, 27, -6); k.gable(24, 6, 104, RED, X, 28, -6, Math.PI / 2);
      for (let f = 0; f < 6; f++) { k.windows(28, 1.8, 2 + f * 4.3, 2.8, 7.1, '#6d6f78', X, 0, 3.7); k.box(108.6, .45, 27, WHITE, X, 4.9 + f * 4.3, -6); }
      k.cyl(11, 11, 34, PALE, X, 0, -4, 8); k.cyl(8.5, 8.5, 6, WHITE, X, 34, -4, 12); k.dome(9, 12, RED, X, 40, -4); k.cyl(1.2, 1, 4, WHITE, X, 51.5, -4, 8); k.onion(1.2, 3, RED, X, 55, -4);
      for (const x of [-75, 29]) { k.cyl(6, 6, 32, PALE, x, 0, 4, 10); k.dome(6.3, 8, RED, x, 32, 4); k.cyl(.6, .3, 5, WHITE, x, 39.5, 4, 6); }
      for (const x of [-49, 3]) { k.cyl(3.4, 3.4, 33, PALE, x, 0, 7, 8); k.onion(3.8, 6.5, RED, x, 33, 7); }
      k.box(40, 70, 22, '#e9e3d8', 51, 0, -18); for (let f = 0; f < 19; f++) k.box(40.8, .8, 22.8, '#b9b2a8', 51, 4 + f * 3.4, -18); k.arch(40, 7, 23, 6, 5, WHITE, 51, 69, -18);
    },
    csmt(k) {                                                       // open court to the west (-x), the dome over the middle
      const W = '#d8b487', R = '#9c5a44';
      const wing = (w, d, x, z, h = 20) => { k.box(w, h, d, W, x, 0, z); k.box(w + 1, 1, d + 1, PALE, x, h, z); k.gable(w > d ? d : w, 7, w > d ? w : d, R, x, h + 1, z, w > d ? Math.PI / 2 : 0); };
      wing(26, 104, 30, 0, 22); wing(70, 22, -16, -42); wing(70, 22, -16, 42);
      for (const z of [-53.2, -30.8, 30.8, 53.2]) for (const y of [3, 11]) for (let i = 0; i < 12; i++) k.box(2.6, 6, .3, '#5b5f6b', -47 + i * 5.6, y, z);
      for (const y of [3, 11]) for (let i = -7; i <= 7; i++) k.box(.3, 6, 2.6, '#5b5f6b', 16.9, y, i * 4);
      k.box(24, 32, 24, W, 24, 0, 0); k.gable(16, 9, 3, PALE, 11.5, 30, 0, Math.PI / 2); k.cyl(9.5, 9, 12, PALE, 24, 32, 0, 8); k.dome(9.6, 15, '#a99b86', 24, 44, 0, 8); k.cyl(1.6, 1.2, 4, PALE, 24, 58, 0, 8); k.cyl(.8, .5, 5, WHITE, 24, 62, 0, 6);
      for (const [x, z] of [[12, -12], [12, 12], [36, -12], [36, 12]]) { k.cyl(2.2, 2, 42, W, x, 0, z, 8); k.cyl(2.5, .1, 9, R, x, 42, z, 8); }
      for (const z of [-42, 42]) { k.gable(22, 11, 2, PALE, -51, 20, z, Math.PI / 2); for (const s of [-10.5, 10.5]) { k.cyl(2.4, 2.2, 30, W, -50, 0, z + s, 8); k.cyl(2.7, .1, 10, R, -50, 30, z + s, 8); } }
      for (const z of [-52, 52]) { k.box(9, 36, 9, W, 40, 0, z); k.cyl(5.6, .1, 13, R, 40, 36, z, 4); }
    },
    bmc(k) {
      const W = '#cfae86', R = '#8f4e3d';
      for (const [w, d, x, z] of [[84, 20, 0, 30], [20, 64, 32, -8], [62, 18, -8, -30]]) { k.box(w, 24, d, W, x, 0, z); k.box(w + 1, 1, d + 1, PALE, x, 24, z); k.gable(w > d ? d : w, 7, Math.max(w, d), R, x, 25, z, w > d ? Math.PI / 2 : 0); }
      for (const y of [3, 10, 17]) k.windows(18, 2.2, y, 4.6, 40.1, '#575b66', 0, 0, 4.4);
      k.box(15, 48, 15, W, 34, 0, 34); k.cyl(8, 7.6, 10, PALE, 34, 48, 34, 8); k.dome(8, 13, '#d9cfbd', 34, 58, 34, 8); k.cyl(1.2, .3, 9, PALE, 34, 70, 34, 6);
      for (const [x, z] of [[27, 27], [41, 27], [27, 41], [41, 41]]) { k.cyl(1.8, 1.7, 54, W, x, 0, z, 8); k.cyl(2, .1, 8, R, x, 54, z, 8); }
      for (const [x, z] of [[-41, 21], [-41, 39], [41, -38], [23, -38]]) { k.cyl(2.4, 2.2, 34, W, x, 0, z, 8); k.dome(2.8, 5, PALE, x, 34, z, 8); }
    },
    rajabai(k) {
      const W = '#d3b88c';
      k.arch(17, 14, 17, 5, 9, W, 0, 0, 0); k.box(12, 34, 12, W, 0, 14, 0); k.box(13.4, 1, 13.4, PALE, 0, 30, 0); k.box(11, 12, 11, PALE, 0, 48, 0);
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; k.windows(2, 2.4, 18, 9, 6.1, '#5a5f69', 0, a, 5); k.windows(1, 6, 51, 6, 5.6, '#fffbe8', 0, a); k.windows(1, .5, 54, 2.6, 5.7, DARK, 0, a); }
      k.cyl(6.4, 5.6, 9, W, 0, 60, 0, 8); k.cyl(6, .2, 14, '#b89a6c', 0, 69, 0, 8); k.cyl(.3, .1, 3, GOLD, 0, 82.5, 0, 6);
      for (const x of [-6, 6]) for (const z of [-6, 6]) { k.cyl(1.2, 1.1, 46, W, x, 14, z, 6); k.cyl(1.4, .1, 6, '#b89a6c', x, 60, z, 6); }
      k.box(58, 14, 14, W, -36, 0, 0); k.gable(14, 7, 58, RED, -36, 14, 0, Math.PI / 2);
    },
    museum(k) {
      k.box(76, 15, 24, '#b9a48b', 0, 0, 0); k.box(78, 1, 26, PALE, 0, 15, 0); k.windows(16, 2.6, 2, 5, 12.1, '#54565f', 0, 0, 4.6); k.windows(16, 2.6, 9, 4, 12.1, '#54565f', 0, 0, 4.6);
      k.arch(18, 21, 30, 8, 13, '#c4ae92', 0, 0, 2); k.cyl(11, 10.5, 6, PALE, 0, 21, 0, 16); k.onion(11.6, 18, '#eceae2', 0, 27, 0); k.cyl(.5, .1, 4, GOLD, 0, 44, 0, 6);
      for (const x of [-9, 9]) for (const z of [-11, 15]) { k.cyl(1.8, 1.7, 26, '#c4ae92', x, 0, z, 8); k.onion(2.2, 4, WHITE, x, 26, z); }
      for (const x of [-37, 37]) { k.cyl(4.5, 4.5, 18, '#b9a48b', x, 0, 9, 8); k.onion(4.6, 7, WHITE, x, 18, 9); }
    },
    townhall(k) {                                                   // the portico faces west (-x)
      k.box(38, 12, 82, WHITE, 3, 3, 0); k.box(40, 1.2, 84, PALE, 3, 15, 0); for (let i = 0; i < 8; i++) k.box(1.4 * (8 - i) + 4, .42, 54, '#cfcac0', -16 - (8 - i) * .7, i * .42, 0);
      for (let i = 0; i < 10; i++) k.cyl(.95, .8, 11.6, WHITE, -21, 3.4, (i - 4.5) * 4.6, 12);
      k.box(8, 1.6, 48, PALE, -19, 15, 0); k.gable(48, 6, 9, WHITE, -19, 16.6, 0, Math.PI / 2); for (const z of [-34, 34]) for (const y of [5]) k.box(.3, 7, 3.4, '#5c616b', -16.2, y, z);
    },
    gpo(k) {
      const W = '#b9a184';
      k.box(152, 22, 34, W, 0, 0, 0); k.box(154, 1.2, 36, PALE, 0, 22, 0); k.windows(28, 3, 2, 7, 17.1, '#555963', 0, 0, 5.2); k.windows(28, 3, 12, 6, 17.1, '#555963', 0, 0, 5.2);
      k.box(40, 28, 44, W, 0, 0, 2); k.cyl(17, 16.5, 7, PALE, 0, 28, 0, 16); k.dome(16.8, 16, '#d8cdb8', 0, 35, 0, 24); k.cyl(1, .2, 5, GOLD, 0, 50.5, 0, 6);
      for (const x of [-20, 20]) for (const z of [-19, 23]) { k.cyl(2.6, 2.4, 34, W, x, 0, z, 8); k.onion(3, 6, PALE, x, 34, z); } for (const x of [-75, 75]) for (const z of [-16, 16]) { k.cyl(2.4, 2.4, 27, W, x, 0, z, 8); k.onion(2.8, 5, PALE, x, 27, z); }
    },
    hajiali(k) {
      k.cyl(42, 40, 3, '#b8b2a6', 0, 0, 0, 20); k.box(22, 9, 22, WHITE, 2, 3, 6); k.cyl(7.4, 7.2, 3, WHITE, 2, 12, 6, 16); k.onion(7.8, 12, '#fbfaf5', 2, 15, 6); k.cyl(.3, .1, 3, GOLD, 2, 26.5, 6, 6);
      for (const x of [-9, 13]) for (const z of [-5, 17]) { k.cyl(1, .9, 14, WHITE, x, 3, z, 8); k.onion(1.3, 2.6, WHITE, x, 17, z); }
      k.box(30, 7, 12, WHITE, 0, 3, -16); k.windows(9, 1.8, 4, 4, -9.9, '#7fa79f', 0, 0, 3.2); for (const x of [-9, 0, 9]) k.onion(3, 4.6, WHITE, x, 10, -16);
      k.cyl(2, 1.7, 23, WHITE, -18, 3, -4, 10); k.cyl(2.7, 2.7, .7, WHITE, -18, 20, -4, 10); k.onion(2, 4, WHITE, -18, 26, -4); k.box(6, 1.4, 260, '#aaa69c', 30, 0, 150, -.42);
    },
    siddhivinayak(k) {
      k.box(26, 9, 20, '#e9c9a0', 0, 0, 0); k.cyl(11.5, 10.8, 13, '#f0d5b0', 0, 9, 0, 8); for (let i = 0; i < 4; i++) k.cyl(12 - i * .3, 12 - i * .3, .6, '#c98d5a', 0, 9 + i * 4.1, 0, 8);
      k.cyl(8.6, 7.6, 5, '#e9c9a0', 0, 22, 0, 8); k.onion(7.4, 11, GOLD, 0, 27, 0); k.cyl(.5, .1, 4, GOLD, 0, 37.5, 0, 6); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; k.onion(1.7, 3.6, GOLD, Math.cos(a) * 9.6, 22.4, Math.sin(a) * 9.6); }
    },
    pagoda(k) {
      const G = '#e2b63d'; k.box(118, 5, 118, '#c9a24a', 0, 0, 0); k.cyl(52, 50, 6, '#f1dca0', 0, 5, 0, 32); k.cyl(48, 45, 5, G, 0, 11, 0, 32);
      const pr = [[44, 16], [42, 26], [37, 36], [29, 46], [20, 55], [14, 62], [11, 67], [12, 69], [9, 74], [6, 81], [5, 86], [2.4, 91], [.4, 99]]; for (let i = 0; i < pr.length - 1; i++) k.cyl(pr[i][0], pr[i + 1][0], pr[i + 1][1] - pr[i][1], i % 3 === 2 ? '#d1a02c' : G, 0, pr[i][1], 0, 32);
      for (const x of [-52, 52]) for (const z of [-52, 52]) { k.cyl(7, 6, 5, G, x, 5, z, 16); k.onion(6, 14, G, x, 10, z); k.cyl(.8, .1, 7, G, x, 23, z, 6); } for (const s of [-1, 1]) { k.arch(20, 16, 8, 7, 10, RED, 0, 5, s * 58); k.cyl(9, .2, 12, G, 0, 21, s * 58, 4); }
    },
    stadium(k, [rx, rz, h]) {
      k.ring(0, 0, 0, .4, Math.min(rx, rz), .4, '#74b567'); k.ring(rx, rz, -14, .38, 3, .38, '#5f9f57'); k.box(20, .1, 3.4, '#d8c08a', 0, .45, 0, Math.PI / 2);
      k.ring(rx, rz, 3, 1.5, 17, h * .38, '#4f79b8'); k.ring(rx, rz, 17, h * .38, 17, h * .5, WHITE); k.ring(rx, rz, 17, h * .5, 31, h * .86, '#6f94c9'); k.ring(rx, rz, 32, 0, 32, h * .9, '#d9d7d2');
      if (h > 20) { k.ring(rx, rz, 12, h * 1.02, 35, h * 1.14, '#fbfbf8'); k.ring(rx, rz, 35, h * 1.14, 35, h * 1.05, GREY); }
      for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2, x = Math.cos(a) * (rx + 38), z = Math.sin(a) * (rz + 38); k.cyl(1.4, .8, h + 26, GREY, x, 0, z, 6); k.box(13, 8, 1.2, '#fffbe6', x, h + 24, z, Math.PI / 2 - a); }
    },
    church(k) {                                                     // twin spires to the west (-x)
      k.box(46, 13, 17, '#b8b0a4', 5, 0, 0); k.gable(18, 9, 46, RED, 5, 13, 0, Math.PI / 2); for (const s of [-1, 1]) for (let i = 0; i < 8; i++) k.box(1.8, 6, .3, '#5c6470', -14 + i * 5.4, 3, s * 8.6);
      for (const z of [-8, 8]) { k.box(7, 24, 7, '#c6beb0', -20, 0, z); k.cyl(5, .1, 15, '#8c8379', -20, 24, z, 8); } k.gable(11, 6, 5, '#c6beb0', -20, 16, 0, Math.PI / 2); k.box(5, 16, 11, '#c6beb0', -20, 0, 0);
    },
    planetarium(k) { k.cyl(25, 25, 6, '#d9d3c7', 0, 0, 0, 24); k.cyl(15, 14.6, 6, WHITE, 0, 6, 0, 24); k.dome(14.6, 11, WHITE, 0, 12, 0, 24); for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; k.box(1.2, 6, 2.4, '#b8b1a4', Math.cos(a) * 25, 0, Math.sin(a) * 25, -a); } },
  };

  const MAT = {};
  function materials() {
    const U = MTL.city.U, head = 'uniform float uDark; uniform vec3 uSun, uSunC, uSky;';
    MAT.solid = new THREE.ShaderMaterial({ uniforms: U, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 tint; varying vec3 vC, vN; varying float vY; void main() { vC = tint; vN = mat3(modelMatrix) * normal; vY = position.y; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
      fragmentShader: `${head} varying vec3 vC, vN; varying float vY; void main() { vec3 n = normalize(gl_FrontFacing ? vN : -vN); float d = max(dot(normalize(vN), uSun), 0.0);
        vec3 c = vC * (uSky * (0.72 + 0.12 * n.y + 0.06 * n.x) + uSunC * d * 0.45) * mix(1.0, 0.42, uDark);
        c += vC * vec3(1.0, .74, .42) * uDark * (0.85 - 0.45 * smoothstep(0.0, 70.0, vY)) * (1.0 - 0.55 * max(n.y, 0.0));   // floodlights from below
        gl_FragColor = vec4(c, 1.0); }` });
    for (const m of Object.values(MAT)) m.dispose = () => {};
  }
  // called by vehicles.js for the area round the anchor; every landmark within reach is placed again when the view moves
  const cache = new Map();
  function scenery(c, kx, ground) {
    if (!MAT.solid) materials();
    const root = new THREE.Group();
    for (const p of places) {
      if (!p.model) continue; const x = (p.lon - c.lng) * kx, z = c.z(p.lat); if (Math.hypot(x, z) > (p.far ? 26000 : 9000)) continue;
      let g = cache.get(p.id);
      if (!g) {
        const k = kit(), geo = new THREE.BufferGeometry(), keep = (o) => { o.dispose = () => {}; return o; };   // kept between rebuilds
        MODELS[p.model](k, p.size); g = new THREE.Group(); cache.set(p.id, g);
        for (const [n, v] of [['position', k.pos], ['normal', k.nor], ['tint', k.col]]) geo.setAttribute(n, new THREE.Float32BufferAttribute(v, 3));
        g.add(new THREE.Mesh(keep(geo), MAT.solid));
      }
      const o = g; o.position.set(x, ground(p.lon, p.lat), z); o.rotation.y = (p.rot || 0) * RAD; o.traverse((m) => { m.frustumCulled = false; }); root.add(o);
    }
    return root;
  }

  /* ---------- the card ---------- */
  const $ = (id) => document.getElementById(id), esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function fly(p, near) { const [lon, lat] = p.view || [p.lon, p.lat]; MTL.moveTo([lon, lat], near || (p.far ? 15.2 : p.model ? 17 : 16), 66); }
  function select(p, go = true) {
    sel = p; MTL.stopFollow(false); MTL.setSheet(true); MTL.show('place'); $('l-title').textContent = p.name; $('l-fact').textContent = p.fact;
    const near = MTL.nearestStations(p.lon, p.lat, 3);
    $('l-near').innerHTML = near.map((s) => `<li><button type="button" data-si="${s.si}"><span><span class="nm">${esc(s.name)}</span><span class="sub">${esc(s.lines)}</span></span><span class="num">${s.km < 3 ? `${Math.max(1, Math.round(s.km * 1.3 / 4.6 * 60))} min walk` : `${s.km.toFixed(1)} km`}</span></button></li>`).join('');
    $('l-go').href = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=transit`;
    if (go) fly(p);
    MTL.onView && MTL.onView();
  }
  // once round the place, slowly; any touch of the map ends it
  function circle() { if (MTL.reduceMotion) return; map.once('moveend', () => map.easeTo({ bearing: map.getBearing() + 175, duration: 16000, easing: (t) => t })); }
  async function init(m) {
    map = m; places = await (await fetch(MTL.asset('data/landmarks.json'))).json();
    const star = new Image(48, 48);
    star.onload = () => {
      if (!map.hasImage('place')) map.addImage('place', star, { pixelRatio: 2 });
      map.addSource('places', { type: 'geojson', data: { type: 'FeatureCollection', features: places.map((p, i) => ({ type: 'Feature', properties: { i, n: p.name, r: p.model ? 0 : 1 }, geometry: { type: 'Point', coordinates: p.view || [p.lon, p.lat] } })) } });
      map.addLayer({ id: 'places', type: 'symbol', source: 'places', minzoom: 11.5, layout: { 'icon-image': 'place', 'icon-size': ['interpolate', ['linear'], ['zoom'], 11.5, .55, 16, .95], 'icon-allow-overlap': false, 'symbol-sort-key': ['get', 'r'],
        'text-field': ['step', ['zoom'], '', 13.4, ['get', 'n']], 'text-font': ['Noto Sans Bold'], 'text-size': 12.5, 'text-anchor': 'top', 'text-offset': [0, 1], 'text-optional': true, 'text-max-width': 9 },
      paint: { 'text-color': '#7a1f4b', 'text-halo-color': '#ffffff', 'text-halo-width': 1.8 } });
    };
    star.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><circle cx="24" cy="25" r="19" fill="#1d1a26" fill-opacity=".28"/><circle cx="24" cy="23" r="18" fill="#ff7ab0" stroke="#1d1a26" stroke-width="3"/><path d="m24 12 3.4 7 7.6 1-5.6 5.300 1.500 7.700-6.900-3.800-6.900 3.800 1.500-7.700L13 20l7.600-1z" fill="#fff" stroke="#1d1a26" stroke-width="2" stroke-linejoin="round"/></svg>');
    if (V && MTL.city) V.addStatic(scenery, (z) => MTL.city.on && z >= 12.5);
    $('l-near').addEventListener('click', (e) => { const b = e.target.closest('button[data-si]'); if (b) MTL.selectStation(+b.dataset.si); });
    $('l-plan').addEventListener('click', () => MTL.plan(null, MTL.nearestStations(sel.lon, sel.lat, 1)[0].name));
    $('l-fly').addEventListener('click', () => { if (sel) { fly(sel, sel.far ? 15.6 : 17.4); circle(); } });
    const li = document.createElement('li'); li.className = 'group';
    li.innerHTML = `<button type="button" class="group-toggle" aria-expanded="false"><span class="label">Places to go</span><span class="gcount">${places.length}</span>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
      <ul class="places" hidden>${places.map((p, i) => `<li><button type="button" data-place="${i}">${esc(p.name)}</button></li>`).join('')}</ul>`;
    $('lines').prepend(li); li.addEventListener('click', (e) => { const b = e.target.closest('button[data-place]'); if (b) { e.stopPropagation(); select(places[+b.dataset.place]); } });
    built = true;
  }
  MTL.layers.push({
    id: 'landmarks', init, late: true,
    pick(pt) { if (!built || !map.getLayer('places')) return null; const f = map.queryRenderedFeatures([[pt.x - 8, pt.y - 8], [pt.x + 8, pt.y + 8]], { layers: ['places'] }); return f.length ? { i: f[0].properties.i, at: f[0].geometry.coordinates } : null; },
    label: (h) => places[h.i].name, select: (h) => select(places[h.i], false), clear() { sel = null; },
    search: (q) => places.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 4).map((p) => ({ name: p.name, sub: 'Place', go: () => select(p) })),
    current: () => sel, all: () => places, open: (id) => { const p = places.find((x) => x.id === id); if (p) select(p); return !!p; },
  });
})();
