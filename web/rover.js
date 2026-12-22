// The launch rover (issue 21): a small self-driving platform that holds the soft kite before a ground launch. Two arms hold
// the wing's tips, a centre arm its leading edge, and a platform on a telescopic pole the KCU. Rendering only, no physics.
//
//   const rover = buildRover({ kiteModel, logo });    logo: a canvas, white
//   rover.group                      add it to the scene
//   rover.tracks                     its wheel tracks on the grass, from beside the station: a mesh of their own, they stay
//   rover.place()                    stands it under the kite as the kite is now (at the start of a launch), and holds it
//   rover.release(k)                 0: held, 1: the pins are out and the arms down, clear of the kite
//   rover.leave(pole, fade)          after the launch, both 0 to 1: the pole pulls in, the rover fades out (at 1 it is gone)
//   rover.update()                   once a frame: the ports stay on the kite's tube
//   rover.shade                      the material of its shadow, if it has one: fades with it
import * as THREE from "three";

const INK = 0x2a2e33, DARK = 0x1d2024, GREY = 0x7f878e, STEEL = 0xb9bec4, MAGENTA = 0xc0399a, RUBBER = 0x1c1c1d, HUB = 0x9a9fa4, AMBER = 0xf2a21c, LAMP = 0xf4f4ee, RED = 0xc8241c;
const AHEAD = 10.75;                                   // [m] the chassis' centre, downwind of the KCU: under the wing
const DECK = 0.79;                                     // [m] the chassis' top
const WHEEL_R = 0.46;
const PIN_OUT = 0.45;                                  // [m] from the tube to the arm's end
const PIN_TRAVEL = 0.36;                               // [m]
const PINS = 0.22;                                     // the pins are out at this share of the release; only then do the arms move
const MAST_FALL = 1.05;                                // [rad] the centre arm falls back downwind
const POLE_Z = 0.6, POLE_N = 4;                        // [m] the pole's height; its sections
const PATH = [[-91, -34], [-52, -30], [-26, -13], [-12, -1.6], [-4, 0], [1.25, 0]];   // [m] its way in from the hangar's side, from the chassis' centre: straight at the end, up to the front wheels
const GAUGE = 1.3, BAND = 0.4;                         // [m] half the width between the wheels, a track's width
const Y = new THREE.Vector3(0, 1, 0), v3 = (x, y, z) => new THREE.Vector3(x, y, z);

// Many simple shapes in one mesh, each in its own colour (vertex colours): one draw per moving part
function maker(material) {
  const position = [], normal = [], color = [], c = new THREE.Color();
  const add = (geometry, hex, matrix) => {
    const g = geometry.toNonIndexed().applyMatrix4(matrix); c.setHex(hex);
    position.push(...g.attributes.position.array); normal.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) color.push(c.r, c.g, c.b);
  };
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = v3(1, 1, 1);
  const parts = {
    box(sx, sy, sz, x, y, z, hex) { add(new THREE.BoxGeometry(sx, sy, sz), hex, m.makeTranslation(x, y, z)); return parts; },
    rod(a, b, r, hex, rEnd = r) {                      // a round bar from a to b
      const d = b.clone().sub(a), l = d.length();
      add(new THREE.CylinderGeometry(rEnd, r, l, 16), hex, m.compose(a.clone().addScaledVector(d, 0.5), q.setFromUnitVectors(Y, d.divideScalar(l)), one)); return parts;
    },
    pipe(points, r, hex) { add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, "centripetal"), 12 * points.length, r, 12), hex, m.identity()); return parts; },
    wheel(x, y, r, w) { return parts.rod(v3(x, y - w / 2, r), v3(x, y + w / 2, r), r, RUBBER).rod(v3(x, y - w / 2 - 0.01, r), v3(x, y + w / 2 + 0.01, r), 0.55 * r, HUB); },
    mesh() {
      const g = new THREE.BufferGeometry();
      for (const [name, list] of [["position", position], ["normal", normal], ["color", color]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, 3));
      return new THREE.Mesh(g, material);
    },
  };
  return parts;
}

// the wheel tracks: two bands of pressed grass, faint where they begin and at their edges
function buildTracks() {
  const way = new THREE.CatmullRomCurve3(PATH.map(([x, y]) => v3(x, y, 0)), false, "centripetal"), N = 90, ACROSS = [[-0.5, 0], [-0.3, 1], [0.3, 1], [0.5, 0]];
  const position = [], color = [], index = [], w = ACROSS.length;
  for (const s of [-1, 1]) for (let i = 0; i <= N; i++) {
    const p = way.getPointAt(i / N), t = way.getTangentAt(i / N), first = position.length / 3;
    for (const [e, a] of ACROSS) { const d = s * GAUGE + e * BAND; position.push(p.x - t.y * d, p.y + t.x * d, 0.03); color.push(1, 1, 1, a * THREE.MathUtils.smoothstep(i / N, 0, 0.3)); }
    if (i < N) for (let k = 0; k + 1 < w; k++) index.push(first + k, first + w + k, first + k + 1, first + k + 1, first + w + k, first + w + k + 1);
  }
  const g = new THREE.BufferGeometry(); g.setIndex(index);
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(color, 4));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x26331a, vertexColors: true, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -20 }));
  m.visible = false; return m;
}

export function buildRover({ kiteModel, logo }) {
  const kite = kiteModel.group, tube = kiteModel.tubes.geometry.attributes;
  const group = new THREE.Group(); group.visible = false;
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 });   // its own, so nothing else fades with it
  const signs = [paint], tracks = buildTracks();
  let ports = null, arms = null, pole = null, shade = null, shadeFull = 1;

  // where a pin meets the kite's tube, coming from outside along `out` (world) towards `at`: the tube's nearest corner to that line
  function touch(at, out) {
    const p = v3(), d = v3(); let best = 0, least = Infinity;
    for (let i = 0; i < tube.position.count; i++) {
      d.copy(p.fromBufferAttribute(tube.position, i).applyMatrix4(kite.matrixWorld)).sub(at);
      const along = d.dot(out), off = Math.sqrt(Math.max(0, d.lengthSq() - along * along));
      if (along > 0 && along < 0.6 && off < least) { least = off; best = i; }
    }
    return { corner: best, at: p.fromBufferAttribute(tube.position, best).applyMatrix4(kite.matrixWorld).clone(), out };
  }
  // an arm's end: a dark sleeve, and in it the pin, the only part that touches the kite
  function pin(parent, origin, { at, out }) {
    const from = (t) => at.clone().addScaledVector(out, t).sub(origin);
    const m = maker(paint).rod(from(-0.05), from(0.05), 0.02, MAGENTA, 0.04).rod(from(0.05), from(0.13), 0.06, INK).rod(from(0.13), from(0.36), 0.04, STEEL).mesh();
    parent.add(m); return { mesh: m, out };
  }

  function build() {                                   // once, from the kite as it stands: everything from the KCU's place (the group's origin)
    kite.updateMatrixWorld(true);
    const K = kite.position.clone(), { le, te } = kiteModel, n = le.length, w = (p) => p.clone().applyMatrix4(kite.matrixWorld);
    group.position.copy(K); tracks.position.set(K.x + AHEAD, K.y, 0);
    const rel = (x, y, z) => v3(x, y, z - K.z), cx = AHEAD;   // y from the KCU, z from the ground
    // ---- the chassis ----
    const top = DECK, body = maker(paint);
    body.box(3.3, 2.0, 0.34, cx, 0, 0.62 - K.z, INK).box(3.5, 1.5, 0.12, cx, 0, 0.42 - K.z, DARK).box(2.5, 1.7, 0.04, cx, 0, top + 0.01 - K.z, GREY);
    for (const dx of [-1.25, 1.25]) for (const s of [-1, 1]) {
      const W = maker(paint).wheel(cx + dx, 1.3 * s, WHEEL_R, 0.34).mesh(); W.position.z = -K.z; group.add(W);
      body.box(0.5, 0.36, 0.1, cx + dx, 1.3 * s, 0.98 - K.z, INK).rod(rel(cx + dx, 0.95 * s, 0.6), rel(cx + dx, 1.12 * s, WHEEL_R), 0.07, GREY);
    }
    body.box(0.05, 1.3, 0.07, cx - 1.66, 0, 0.66 - K.z, LAMP).box(0.05, 1.3, 0.07, cx + 1.66, 0, 0.66 - K.z, RED);
    body.rod(rel(cx, 0, top + 0.03), rel(cx, 0, top + 0.09), 0.7, MAGENTA).rod(rel(cx, 0, top + 0.03), rel(cx, 0, top + 0.11), 0.62, INK);
    body.rod(rel(cx + 1.4, -0.75, top), rel(cx + 1.4, -0.75, top + 0.14), 0.03, INK).rod(rel(cx + 1.4, -0.75, top + 0.14), rel(cx + 1.4, -0.75, top + 0.24), 0.05, AMBER);   // the beacon
    group.add(body.mesh());
    const map = new THREE.CanvasTexture(logo); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const sign = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }); signs.push(sign);
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.86 * logo.height / logo.width), sign);
      m.position.set(cx, 1.005 * s, 0.63 - K.z); m.up.set(0, 0, 1); m.lookAt(v3(cx, 5 * s, 0.63 - K.z).add(K)); m.userData.flat = true; group.add(m);
    }

    // ---- the arms ----
    arms = []; const spots = [];
    for (const [end, s] of [[0, Math.sign(w(le[0]).y - K.y)], [n - 1, Math.sign(w(le[n - 1]).y - K.y)]]) {
      // low out from the chassis under the wing to an elbow beside the tip, and up from there to the pin
      const spot = touch(w(le[end]), v3(0, s, 0)); spots.push(spot);
      const grip = spot.at.clone().addScaledVector(spot.out, PIN_OUT).sub(K), shoulder = rel(cx - 0.5, 0.95 * s, 0.72), elbow = v3(grip.x + 0.15, grip.y + 0.12 * s, 0.78 - K.z);
      const lower = new THREE.Group(), upper = new THREE.Group(); lower.position.copy(shoulder); upper.position.copy(elbow).sub(shoulder); lower.add(upper); group.add(lower);
      const hinge = (r) => [v3(-0.12, 0, 0), v3(0.12, 0, 0), r, INK], o = v3(0, 0, 0), g = grip.clone().sub(elbow);
      lower.add(maker(paint).rod(...hinge(0.11)).rod(o, upper.position, 0.055, GREY).mesh());
      upper.add(maker(paint).rod(...hinge(0.07)).rod(o, g, 0.045, GREY).rod(g.clone().addScaledVector(spot.out, 0.06), g.clone().addScaledVector(spot.out, -0.25), 0.075, INK).mesh());
      // down: the elbow on the grass, the upright folded outwards flat beside it
      const { y, z } = upper.position, height = (a) => shoulder.z + K.z - Math.abs(y) * Math.sin(a) + z * Math.cos(a);
      let drop = 0; while (drop < 0.6 && height(drop) > 0.08) drop += 0.002;
      arms.push({ s, lower, upper, drop, fold: 1.44 - drop, pin: pin(upper, elbow.clone().add(K), spot) });
    }
    {                                                  // a mast behind the canopy, bent over the leading edge
      const spot = touch(w(le[n >> 1]).add(w(le[(n >> 1) - 1])).multiplyScalar(0.5), v3(0.75, 0, 0.66).normalize()); spots.push(spot);
      const grip = spot.at.clone().addScaledVector(spot.out, PIN_OUT).sub(K), back = Math.max(...te.map((p) => w(p).x)) - K.x + 0.85, foot = rel(cx + 1.35, 0, top + 0.05);
      const mast = new THREE.Group(); mast.position.copy(foot); group.add(mast);
      const r = (p) => p.clone().sub(foot);
      mast.add(maker(paint).rod(v3(0, -0.15, 0), v3(0, 0.15, 0), 0.12, INK)
        .pipe([foot, v3(back, 0, 1.7 - K.z), v3(back + 0.15, 0, 2.6 - K.z), v3(back - 0.1, 0, grip.z - 0.15), grip.clone().addScaledVector(spot.out, 0.2), grip].map(r), 0.055, GREY)
        .rod(r(grip).addScaledVector(spot.out, 0.06), r(grip).addScaledVector(spot.out, -0.25), 0.075, INK).mesh());
      arms.push({ s: 0, lower: mast, pin: pin(mast, foot.clone().add(K), spot) });
    }

    // ---- the KCU's platform on its pole ----
    const box = new THREE.Box3().setFromObject(kiteModel.kcu), from = cx - 1.62, piece = from / POLE_N, floor = box.min.z - K.z;
    pole = { from, piece, pieces: [], platform: new THREE.Group() };
    for (let i = 0; i < POLE_N; i++) {                 // each inside the one before it
      const r = 0.07 - 0.012 * i, m = maker(paint).rod(v3(0, 0, 0), v3(-piece, 0, 0), r, i % 2 ? GREY : INK).rod(v3(0.12 - piece, 0, 0), v3(-piece, 0, 0), r + 0.014, MAGENTA).mesh();
      m.position.z = POLE_Z - K.z; group.add(m); pole.pieces.push(m);
    }
    const P = maker(paint).rod(v3(0, 0, 0.35 - K.z), v3(0, 0, floor - 0.04), 0.04, INK).rod(v3(0, 0.05, 0.15 - K.z), v3(0, 0.13, 0.15 - K.z), 0.15, RUBBER).rod(v3(0, 0, 0.15 - K.z), v3(0, 0.14, 0.15 - K.z), 0.08, HUB).rod(v3(0, 0, 0.13 - K.z), v3(0, 0, 0.4 - K.z), 0.025, STEEL).box(1.0, 0.7, 0.05, 0, 0, floor - 0.035, INK).box(0.9, 0.6, 0.01, 0, 0, floor - 0.005, RUBBER);
    for (const s of [-1, 1]) P.box(1.0, 0.03, 0.05, 0, 0.35 * s, floor, MAGENTA);
    pole.platform.add(P.mesh()); group.add(pole.platform);

    // ---- a black port on the kite's tube for each pin: it stays there in flight, black on black ----
    ports = spots.map(({ corner }) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.03, 20), new THREE.MeshStandardMaterial({ color: 0x141516, roughness: 0.6 }));
      m.layers.mask = kiteModel.tubes.layers.mask; kite.add(m); return { m, corner };
    });
  }

  function setPole(k) {                                // 0: out under the KCU, 1: pulled in
    pole.pieces.forEach((m, i) => { m.position.x = pole.from - i * pole.piece * (1 - k); });
    pole.platform.position.x = pole.from - pole.piece - (POLE_N - 1) * pole.piece * (1 - k);
  }

  function release(k) {
    if (!arms) return;
    const out = THREE.MathUtils.smoothstep(k, 0, PINS), t = THREE.MathUtils.clamp((k - PINS) / (1 - PINS), 0, 1), fall = t * t * (2.2 - 1.2 * t);   // the arms start slowly and swing down
    for (const { s, lower, upper, drop, fold, pin } of arms) {
      pin.mesh.position.copy(pin.out).multiplyScalar(PIN_TRAVEL * out);
      if (s) { lower.rotation.x = -s * drop * fall; upper.rotation.x = -s * fold * fall; } else lower.rotation.y = MAST_FALL * fall;
    }
  }
  function leave(k, fade) {
    if (!arms) return;
    setPole(THREE.MathUtils.smoothstep(k, 0, 1));
    group.visible = fade < 1;
    for (const m of signs) { m.opacity = 1 - fade; const t = m !== paint || fade > 0; if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; } }
    if (shade) shade.opacity = shadeFull * (1 - fade);
  }

  const n = v3();
  return {
    group, tracks, release, leave,
    set shade(m) { shade = m; shadeFull = m.opacity; },
    get built() { return arms !== null; },
    place() { if (!arms) build(); release(0); leave(0, 0); tracks.visible = true; },
    update() {
      for (const { m, corner } of ports ?? []) { n.fromBufferAttribute(tube.normal, corner).normalize(); m.position.fromBufferAttribute(tube.position, corner); m.quaternion.setFromUnitVectors(Y, n); }
    },
  };
}
