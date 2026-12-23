// The soft kite as drawn (V3, issue 17): an inflated leading edge that turns the tip corner and runs down to the
// trailing edge, eight inflated struts under a cloth canopy that billows between them, thin bridle lines with knots,
// and the padded control unit (KCU). Rendering only, no physics.
//
// The kite data's shapes are the wing's deformed states on a grid of depower (u_p) and steering (u_s); setShape
// interpolates between them, and everything drawn hangs on the ribs' leading- and trailing-edge points.
// Kite frame [m]: the KCU at the origin, z along the bridle, x from the leading to the trailing edge.
//
//   const kiteModel = buildKite({ shapes: DATA.shapes, logo });   logo: a canvas with the word mark, for the underside
//   kiteModel.group                 what the game moves and turns
//   kiteModel.setShape(up, us)      once a frame; works only when the shape changes
//   kiteModel.ghost(color, opacity) a see-through copy that takes the same shape
//   kiteModel.canopy, .top, .under, .tubes, .struts, .bridle, .cords, .knots, .kcu     the parts (canopy: a geometry; the rest meshes)
//   kiteModel.le, .te     the leading and trailing edge now, a point per rib [m]
import * as THREE from "three";

const R_MID = 0.125, R_TIP = 0.098, R_END = 0.032;     // [m] the leading-edge tube's radius: mid-span, at the tip corner, where it ends
const FILLET = 0.40;                                   // [m] radius of the tip corner
const SEAM = 0.45;                                     // [rad] where the canopy leaves the tube, behind its top
const STRUT_END = 0.9, STRUT_R = 0.62;                 // the struts end at this share of the chord; their radius as a share of the leading edge's
const CAMBER = 0.085;                                  // the canopy's height over the chord: the data has no airfoil, so a fixed one (visual)
const CHORD_N = 18, TUBE_RING = 16, STRUT_RING = 10, STRUT_N = 18;   // points along the chord, round the tubes, along a strut
const TIP_N = 14, CAP_N = 5;                           // points down a tip's edge; extra rings that round off a tube's end
// The bridle at its real size: how thick each of the data's lines is [mm], in their order. Measured on the V3, from TU Delft's
// open data (github.com/awegroup/TUDELFT_V3_KITE, bridle_line_measurements.yaml), matched to the data's lines by length; for the
// last eight, up to the leading edge, the match is not exact (2 or 3 mm). TAPE: the three at the KCU are flat tapes
const TAPE = 0, BRIDLE = [5, 5, 5, 5, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 6, 6, 4, 4, 4, 4, 4, 4, 4, 4, TAPE, TAPE, TAPE, 2, 2, 2, 2, 2, 2, 2, 2];
const TAPE_W = 0.012, TAPE_T = 0.0015;                 // [m] a tape's width and thickness
const PULLEY = 0.012, PULLEY_BIG = 0.035;              // [m] drawn radius of a pulley or knot; the two big ones, over the KCU
const KCU_R = 0.22, KCU_L = 0.53;                      // [m] about the real size

const smooth = (x) => x * x * (3 - 2 * x);
const camberAt = (t) => Math.sin(Math.PI * Math.pow(Math.min(1, Math.max(0, t)), 0.72));
const tubeR = (u) => R_TIP + (R_MID - R_TIP) * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u))), 0.6);   // u: 0 to 1, tip to tip
// bracket of x in a sorted grid: index i and weight f of g[i + 1], clamped to the grid
function bracket(g, x) {
  if (x <= g[0]) return [0, 0];
  if (x >= g[g.length - 1]) return [g.length - 2, 1];
  let i = 0; while (x > g[i + 1]) i++;
  return [i, (x - g[i]) / (g[i + 1] - g[i])];
}

// The cloth as an image: across it the panels from tip to tip, down it the chord. top: the struts show through as soft bands
function clothTexture(panels, top, logo) {
  const W = 4096, H = 1024, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"), grey = (a) => `rgba(40,44,50,${a})`, end = H * (STRUT_END - 0.03), hw = 24;
  g.fillStyle = top ? "#f3f3ee" : "#f6f6f2"; g.fillRect(0, 0, W, H);
  g.globalAlpha = 0.028; g.fillStyle = "#5a6068";      // ripstop: a fine grid, barely there
  for (let x = 0; x < W; x += 8) g.fillRect(x, 0, 1, H);
  for (let y = 0; y < H; y += 8) g.fillRect(0, y, W, 1);
  g.globalAlpha = 1;
  for (let p = 0; p < panels; p++) {                     // a touch darker toward the seams
    const x = p / panels * W, w = W / panels, s = g.createLinearGradient(x, 0, x + w, 0);
    for (const [at, a] of [[0, 0.1], [0.18, 0], [0.82, 0], [1, 0.1]]) s.addColorStop(at, `rgba(90,96,104,${a})`);
    g.fillStyle = s; g.fillRect(x, 0, w, H);
  }
  for (let r = 1; r < panels; r++) {
    const x = r / panels * W;
    if (top) {
      const s = g.createLinearGradient(x - hw, 0, x + hw, 0), e = g.createRadialGradient(x, end, 0, x, end, hw);
      for (const [at, a] of [[0, 0], [0.3, 0.2], [0.7, 0.2], [1, 0]]) s.addColorStop(at, grey(a));
      for (const [at, a] of [[0, 0.2], [0.4, 0.2], [1, 0]]) e.addColorStop(at, grey(a));
      g.fillStyle = s; g.fillRect(x - hw, 0, 2 * hw, end); g.fillStyle = e; g.fillRect(x - hw, end, 2 * hw, hw);
    }
    g.fillStyle = "rgba(60,66,74,0.55)"; g.fillRect(x - 1.5, 0, 3, H);                                    // the seam and its stitching
    g.fillStyle = "rgba(255,255,255,0.5)"; g.fillRect(x + 2.5, 0, 1.5, H); g.fillRect(x - 4, 0, 1.5, H);
  }
  g.fillStyle = "rgba(60,66,74,0.28)"; g.fillRect(0, 0.42 * H, W, 2);                                     // the cross seam
  g.fillStyle = "#23262b"; g.fillRect(0, H - 14, W, 14);                                                 // the trailing edge's tape
  if (logo) {                                            // in the centre panel; the cloth is about 10.4 m x 2.2 m, so its pixels aren't square
    const w = 0.86 * W / panels, h = w * logo.height / logo.width * (H / 2.2) / (W / 10.4);
    g.globalAlpha = 0.92; g.drawImage(logo, (W - w) / 2, 0.47 * H - h / 2, w, h); g.globalAlpha = 1;
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// a grid of rows x cols points as triangles; ring: the last column joins the first; flip: the other side is the front;
// skip(row): no triangles from this row to the next
function gridGeometry(rows, cols, ring, flip, skip = () => false) {
  const g = new THREE.BufferGeometry(), idx = [];
  for (const name of ["position", "normal"]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * rows * cols), 3));
  for (let i = 0; i < rows - 1; i++) if (!skip(i)) for (let k = 0; k < (ring ? cols : cols - 1); k++) {
    const a = i * cols + k, b = i * cols + (k + 1) % cols, c = a + cols, d = b + cols;
    if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  return g.setIndex(idx);
}

// The openings in the KCU's cover: where they are along the KCU (x) and round it, and their half sizes [m]. Wide enough for
// what goes through: the bridle lines at full steering and depower, the tether from straight down to 31 degrees forward (a launch)
const OPENINGS = [{ up: 1, x: 0, l: 0.075, w: 0.125 }, { up: -1, x: -0.045, l: 0.115, w: 0.055 }];
const openingEdge = ({ x, l, w }, n = 48) => Array.from({ length: n }, (_, i) => {   // [along x, round the cover], a rounded slot
  const c = Math.cos(2 * Math.PI * i / n), s = Math.sin(2 * Math.PI * i / n), k = Math.pow(c ** 4 + s ** 4, -0.25);
  return [x + l * k * c, w * k * s];
});

// The KCU: a black padded cover along the flight direction with two webbing straps, and the KCU itself inside it: its frame
// holds a steel pin, and the bridle lines and the tether are attached to that, each through its own opening in the cover
function buildKcu() {
  const g = new THREE.Group(), n = 12, h = KCU_L / 2, prof = [[0.001, -h]];
  const std = (color, roughness, metalness = 0, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...more });
  const put = (geometry, mat) => { const m = new THREE.Mesh(geometry, mat); g.add(m); return m; };
  for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + Math.PI / 2 * i / n; prof.push([KCU_R - 0.05 + 0.05 * Math.cos(a), -h + 0.05 + 0.05 * Math.sin(a)]); }
  for (let i = 0; i <= n; i++) { const a = Math.PI / 2 * i / n; prof.push([KCU_R - 0.05 + 0.05 * Math.cos(a), h - 0.05 + 0.05 * Math.sin(a)]); }
  prof.push([0.001, h]);
  const lathe = (p) => new THREE.LatheGeometry(p.map(([r, y]) => new THREE.Vector2(r, y)), 48, Math.PI / 2);   // from its side round: below at a quarter, on top at three quarters
  // the cover, its openings cut out by an image (black: nothing there)
  const W = 1024, H = 512, c = document.createElement("canvas"); c.width = W; c.height = H;
  const d = c.getContext("2d"); d.fillStyle = "#fff"; d.fillRect(0, 0, W, H); d.fillStyle = "#000";
  for (const o of OPENINGS) {
    d.beginPath();
    for (const [x, s] of openingEdge(o)) d.lineTo(W * ((o.up > 0 ? 0.75 : 0.25) + o.up * s / (2 * Math.PI * KCU_R)), H * (0.5 + x / KCU_L));
    d.fill();
  }
  const cover = lathe(prof), at = cover.attributes;
  for (let i = 0; i < at.position.count; i++) at.uv.setY(i, at.position.getY(i) / KCU_L + 0.5);
  put(cover, std(0x1b1c1e, 0.85, 0, { alphaMap: new THREE.CanvasTexture(c), alphaTest: 0.5, side: THREE.DoubleSide })).rotation.z = Math.PI / 2;
  const web = std(0x7d838a, 0.8);
  for (const y of [-0.186, 0.186]) put(lathe([[KCU_R - 0.002, y - 0.022], [KCU_R + 0.005, y - 0.02], [KCU_R + 0.005, y + 0.02], [KCU_R - 0.002, y + 0.022]]), web).rotation.z = Math.PI / 2;
  // a bound edge round each opening
  const edge = std(0x4a4f55, 0.8);
  for (const o of OPENINGS) {
    const line = new THREE.CatmullRomCurve3(openingEdge(o).map(([x, s]) => new THREE.Vector3(x, KCU_R * Math.sin(s / KCU_R), o.up * KCU_R * Math.cos(s / KCU_R))), true);
    put(new THREE.TubeGeometry(line, 96, 0.008, 8, true), edge);
  }
  // inside: the KCU's two housings, a frame plate on each, and the pin between them with its two eyes
  const alu = std(0x9aa0a6, 0.5, 0.5), steel = std(0xb9bec4, 0.35, 0.9);
  for (const s of [-1, 1]) {
    put(new THREE.BoxGeometry(0.07, 0.24, 0.24), std(0x3a3f46, 0.6)).position.x = 0.165 * s;
    put(new THREE.BoxGeometry(0.012, 0.2, 0.2), alu).position.x = 0.118 * s;
    const eye = put(new THREE.TorusGeometry(0.024, 0.007, 10, 24), steel); eye.rotation.y = Math.PI / 2; eye.position.x = 0.02 * s;
  }
  put(new THREE.CylinderGeometry(0.014, 0.014, 0.24, 16), steel).rotation.z = Math.PI / 2;
  return g;
}

export function buildKite({ shapes, logo }) {
  const kite = new THREE.Group(), NR = shapes.ribs.length, NP = NR - 1;                                   // ribs, panels between them
  const V = () => new THREE.Vector3();

  // The canopy's stations along the span: panel p, g (0 to 1) across it. A rib has one from each side, so the cloth
  // creases there. In the two tip panels the first ones go through the tip corner: turn 0 at the tip edge, 1 clear of it
  const stations = [], tip = [];
  for (let k = 0; k <= 9; k++) tip.push({ corner: true, turn: k / 9 });
  for (let j = 1; j <= 6; j++) tip.push({ turn: 1, rest: j / 6 });
  for (const s of tip) stations.push({ ...s, p: 0 });
  for (let p = 1; p < NP - 1; p++) for (let m = 0; m <= 10; m++) stations.push({ p, g: m / 10, turn: 1 });
  for (const s of tip.reverse()) stations.push({ ...s, p: NP - 1, mirror: true });
  const NS = stations.length, SIDE = TIP_N + CAP_N, NL = NS + 2 * SIDE;                                   // NL: rings of the leading-edge tube, with both tips

  // ---- parts ----
  const mesh = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; kite.add(m); return m; };   // the shape changes: never cull it
  const canopy = gridGeometry(NS, CHORD_N, false, false, (i) => stations[i].p !== stations[i + 1].p);
  canopy.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(2 * NS * CHORD_N), 2));
  const under = clothTexture(NP, false, logo);
  const topMesh = mesh(canopy, new THREE.MeshStandardMaterial({ map: clothTexture(NP, true), roughness: 0.82 }));
  const underMesh = mesh(canopy, new THREE.MeshStandardMaterial({ color: 0xd2d6da, map: under, roughness: 0.85, side: THREE.BackSide, emissive: 0xffffff, emissiveMap: under, emissiveIntensity: 0.08 }));   // emissive: some daylight comes through the cloth
  const black = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.62 });
  const NQ = STRUT_N + CAP_N, NT = NR - 2;                                                               // rings of a strut; struts
  const tubes = mesh(gridGeometry(NL, TUBE_RING, true, false), black);
  const struts = mesh(gridGeometry(NT * NQ, STRUT_RING, true, true, (i) => i % NQ === NQ - 1), black);
  // the bridle: cords (real thickness, from close by) over hairlines (never under a pixel, from far)
  const lines = new THREE.BufferGeometry();
  lines.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6 * shapes.lines.length), 3));
  const bridle = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0xb6b8ba, transparent: true, opacity: 0.75 }));
  bridle.frustumCulled = false; kite.add(bridle);
  const ends = {};
  for (const l of shapes.lines) for (const n of l) ends[n] = (ends[n] || 0) + 1;
  const branches = Object.keys(ends).map(Number).filter((n) => ends[n] >= 3 && n !== 0);
  const bigPulley = new Set([33, 34]);                 // (the data's nodes)
  const many = (geo, color, n) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.7 }), n); m.frustumCulled = false; kite.add(m); return m; };
  const cords = many(new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), 0xd9d8d0, shapes.lines.length);
  const knots = many(new THREE.SphereGeometry(1, 10, 8), 0x2a2c2f, branches.length);
  const kcu = buildKcu(); kite.add(kcu);

  // ---- the shape ----
  const nodes = new Float32Array(shapes.nodes[0][0].length), node = (n, out) => out.fromArray(nodes, 3 * n);
  const curve = () => new THREE.CatmullRomCurve3(Array.from({ length: NR }, V), false, "centripetal");
  const leCurve = curve(), teCurve = curve();            // splined along the span through the ribs' points
  const LE = V(), TE = V(), chord = V(), span = V(), up = V(), S = V(), E = V(), a = V(), b = V(), c = V(), centre = V(), T = V(), I = V(), N = V();
  const line = Array.from({ length: NL }, () => ({ P: V(), N: V(), T: V(), r: 0, r0: 0, tip: false }));       // the leading-edge tube's line: where the canopy joins it; r0: its radius before the rounded end
  const quat = new THREE.Quaternion(), mat = new THREE.Matrix4(), size = V(), Y = new THREE.Vector3(0, 1, 0);

  const put = (arr, i, v) => { arr[3 * i] = v.x; arr[3 * i + 1] = v.y; arr[3 * i + 2] = v.z; };
  // ring i of a tube round c, radius r, across the directions u and v: its points, and their normals straight out
  function ring(g, n, i, c, u, v, r) {
    const pos = g.attributes.position.array, nor = g.attributes.normal.array;
    for (let k = 0; k < n; k++) {
      const t = 2 * Math.PI * k / n;
      a.set(0, 0, 0).addScaledVector(u, Math.cos(t)).addScaledVector(v, Math.sin(t)); put(nor, i * n + k, a);
      a.multiplyScalar(r).add(c); put(pos, i * n + k, a);
    }
  }
  function frame(u) {                                    // at u ribs along the span: edges, unit chord and span, up (away from the KCU); returns the chord's length
    const t = u / NP;
    leCurve.getPoint(t, LE); teCurve.getPoint(t, TE);
    chord.subVectors(TE, LE); const l = chord.length(); chord.divideScalar(l);
    leCurve.getPoint(Math.min(1, t + 0.004), a); leCurve.getPoint(Math.max(0, t - 0.004), b); span.subVectors(a, b).normalize();
    up.crossVectors(chord, span).normalize(); if (up.dot(LE) < 0) up.negate();
    return l;
  }

  function shapeCanopy() {
    const pos = canopy.attributes.position.array, uv = canopy.attributes.uv.array, ribs = leCurve.points;
    for (let i = 0; i < NS; i++) {
      const s = stations[i], w = ribs[s.p].distanceTo(ribs[s.p + 1]), end = s.p === 0 || s.p === NP - 1;      // w: the panel's width
      let g = s.g;
      if (end) { const f = Math.min(0.6, FILLET / w); g = s.corner ? f * s.turn * s.turn : f + (1 - f) * s.rest; if (s.mirror) g = 1 - g; }
      const u = s.p + g, l = frame(u), full = smooth(s.turn), arch = Math.sin(Math.PI * g) * w * full;
      const back = (1 - s.turn) ** 2 * FILLET;           // round the corner the canopy starts further back
      S.copy(LE).addScaledVector(chord, back); E.copy(TE).addScaledVector(chord, -0.075 * arch);           // the trailing edge is scalloped
      const cloth = S.distanceTo(E);
      for (let q = 0; q < CHORD_N; q++) {
        const t = q / (CHORD_N - 1), o = i * CHORD_N + q;
        a.lerpVectors(S, E, t).addScaledVector(up, CAMBER * cloth * camberAt(t) * (0.35 + 0.65 * full) + (end ? 0.035 : 0.06) * arch * Math.pow(Math.sin(Math.PI * Math.min(1, 1.02 * t)), 0.7));   // camber, and the billow between the struts
        put(pos, o, a); uv[2 * o] = u / NP; uv[2 * o + 1] = 1 - (back + t * cloth) / (back + cloth);
      }
      const p = line[SIDE + i]; p.P.copy(S); p.N.copy(up); p.r = p.r0 = tubeR(u / NP);
      if (i > 0 && i < NS - 1) continue;
      for (let j = 1; j <= SIDE; j++) {                  // from the tip corner down the tip's edge to the trailing edge, thinner, with a rounded end
        const q = line[i === 0 ? SIDE - j : SIDE + NS - 1 + j], w = Math.min(1, j / TIP_N), e = Math.max(0, (j - TIP_N) / CAP_N);
        q.r = e > 0 ? R_END * Math.sqrt(1 - e * e) + 0.0005 : R_TIP + (R_END - R_TIP) * Math.pow(w, 1.25); q.r0 = Math.max(q.r, R_END); q.tip = true;
        q.P.lerpVectors(S, E, w).addScaledVector(chord, 1.6 * R_END * e); q.N.copy(up); q.T.subVectors(E, S).normalize().multiplyScalar(i === 0 ? -1 : 1);
      }
    }
  }
  function shapeTubes() {
    centre.set(0, 0, 0); for (const k of [leCurve, teCurve]) for (const p of k.points) centre.addScaledVector(p, 0.5 / NR);
    for (let i = 0; i < NL; i++) {
      const o = line[i];
      if (o.tip) T.copy(o.T); else T.subVectors(line[i + 1].P, line[i - 1].P).normalize();
      I.crossVectors(o.N, T).normalize(); if (I.dot(a.subVectors(centre, o.P)) < 0) I.negate();             // inward, over the wing
      N.crossVectors(T, I).normalize(); if (N.dot(o.N) < 0) N.negate();
      c.copy(o.P).addScaledVector(N, -o.r0 * Math.cos(SEAM)).addScaledVector(I, -o.r0 * Math.sin(SEAM));
      ring(tubes.geometry, TUBE_RING, i, c, N, I, o.r);
    }
  }
  function shapeStruts() {
    for (let s = 0; s < NT; s++) {
      const l = frame(s + 1), r0 = STRUT_R * tubeR((s + 1) / NP), r1 = 0.6 * r0, last = STRUT_END - r1 / l;
      const on = (t, out) => out.copy(LE).addScaledVector(chord, t * l).addScaledVector(up, CAMBER * l * camberAt(t));
      for (let q = 0; q < NQ; q++) {
        let t, r;
        if (q < STRUT_N) { t = -0.02 + (last + 0.02) * q / (STRUT_N - 1); const k = Math.max(0, t) / last; r = r0 + (r1 - r0) * (k < 0.55 ? 0.25 * k / 0.55 : 0.25 + 0.75 * smooth((k - 0.55) / 0.45)); }
        else { const e = (q - STRUT_N + 1) / CAP_N; t = last + e * r1 / l; r = r1 * Math.sqrt(1 - e * e) + 0.001; }
        on(t + 0.01, a); on(t - 0.01, b); T.subVectors(a, b).normalize(); N.crossVectors(T, span).normalize(); if (N.dot(up) < 0) N.negate();
        on(t, c).addScaledVector(N, -(q < STRUT_N ? r : r1) - 0.004);                                     // it hangs from the cloth
        ring(struts.geometry, STRUT_RING, s * NQ + q, c, N, span, r);
      }
    }
  }
  function shapeBridle() {
    const pos = lines.attributes.position.array;
    shapes.lines.forEach(([n0, n1], k) => {
      node(n0, a); node(n1, b); put(pos, 2 * k, a); put(pos, 2 * k + 1, b);
      const l = a.distanceTo(b), r = BRIDLE[k] / 2000;
      c.addVectors(a, b).multiplyScalar(0.5); quat.setFromUnitVectors(Y, b.sub(a).normalize());
      cords.setMatrixAt(k, mat.compose(c, quat, r ? size.set(r, l, r) : size.set(TAPE_W / 2, l, TAPE_T / 2)));
    });
    quat.identity();
    branches.forEach((n, k) => knots.setMatrixAt(k, mat.compose(node(n, a), quat, size.setScalar(bigPulley.has(n) ? PULLEY_BIG : PULLEY))));
    lines.attributes.position.needsUpdate = cords.instanceMatrix.needsUpdate = knots.instanceMatrix.needsUpdate = true;
  }

  let key = "";
  function setShape(uPower, uSteer) {
    const k = uPower.toFixed(3) + "/" + uSteer.toFixed(3);
    if (k === key) return;
    key = k;
    const [i, fi] = bracket(shapes.u_p, uPower), [j, fj] = bracket(shapes.u_s, uSteer), at = shapes.nodes;
    for (let n = 0; n < nodes.length; n++) nodes[n] = (1 - fi) * ((1 - fj) * at[i][j][n] + fj * at[i][j + 1][n]) + fi * ((1 - fj) * at[i + 1][j][n] + fj * at[i + 1][j + 1][n]);
    shapes.ribs.forEach(([le, te], r) => { node(le, leCurve.points[r]); node(te, teCurve.points[r]); });
    shapeCanopy(); shapeTubes(); shapeStruts(); shapeBridle();
    canopy.attributes.uv.needsUpdate = true;
    canopy.attributes.position.needsUpdate = true; canopy.computeVertexNormals();
    for (const m of [tubes, struts]) m.geometry.attributes.position.needsUpdate = m.geometry.attributes.normal.needsUpdate = true;
  }
  // The same kite as one see-through shape in one colour. It is first drawn into the depth only (no colour), so of its
  // own parts only the nearest shows and the wing doesn't shine through itself
  function ghost(color, opacity) {
    const g = new THREE.Group(), tint = { color, transparent: true, depthWrite: false };
    const depth = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, side: THREE.DoubleSide }), body = new THREE.MeshBasicMaterial({ ...tint, opacity, side: THREE.DoubleSide });
    for (const [material, order] of [[depth, 3.8], [body, 4]]) for (const of of [topMesh, tubes, struts, ...kcu.children]) {
      const m = new THREE.Mesh(of.geometry, material); m.position.copy(of.position); m.quaternion.copy(of.quaternion); m.renderOrder = order; m.frustumCulled = false; g.add(m);
    }
    const l = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ ...tint, opacity: 0.8 * opacity })); l.renderOrder = 4; l.frustumCulled = false; g.add(l);
    return g;
  }
  return { group: kite, setShape, ghost, canopy, top: topMesh, under: underMesh, tubes, struts, bridle, cords, knots, kcu, le: leCurve.points, te: teCurve.points };
}
