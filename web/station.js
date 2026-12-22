// The ground station (issue 17): a barrel vault of blue glass on a dark skid, open toward the kite where two curved
// hatches slid apart; inside it the drum, its gearboxes and motors, and the level wind. Rendering only, no physics:
// the simulation's tether starts at the origin. Sizes are estimates.
// Station axes: x toward the kite, y along the drum, z up from the platform's underside. One group, so it can swivel.
//
//   const station = buildStation({ scene, renderer, tether, logo, tud });   tether: the kite data's; logo, tud: canvases with the white word mark and TU Delft's logo
//   station.update(o, dt)     once a frame: the drum turns, the wound band and the level wind follow the tether length o.L
//   station.exit()            where the tether leaves the guide rollers (world)
//   station.drum              the drum's centre (station axes), for the drum view's camera
import * as THREE from "three";

const LIFT = 0.16;                                     // [m] the platform's underside over the grass: room for the skid
const DECK = 0.3;                                      // [m] the platform's top, and everything on it
const DECK_W = 3.08, DECK_L = 6.0, SKID_W = 3.18, SKID_L = 6.2;
export const SKID_HALF = [SKID_W / 2, SKID_L / 2];     // [m] its foot on the ground, for the contact shadow
const DRUM_R = 0.5, DRUM_LEN = 1.8, DRUM_X = 0.1, DRUM_Z = DECK + 1.0;
const FLANGE_R = DRUM_R + 0.15;
const SHEAVE_R = 0.2, SHEAVE_X = DRUM_X + DRUM_R + 0.18, SHEAVE_Z = DRUM_Z - DRUM_R + 0.02;   // the tether runs under it
const GUIDE_X = SHEAVE_X + 0.24, GUIDE_Z = SHEAVE_Z + 0.2;   // the guide rollers
const VAULT_X = 1.43, VAULT_Z = 2.3, VAULT_L = 5.8;    // [m] half width, height, length of the glass
const OPENING = 1.45;                                  // [m] half the opening's length; each hatch is as long
const HATCH_TOP = 0.6 * Math.PI;                       // the opening's upper edge, as an angle round the vault from the kite side
const HATCH_K = 1.035;                                 // the hatches run this much outside the fixed glass
const TETHER_RESERVE = 25;                             // [m] always left on the drum (visual only)
const BAND = 1.11;                                     // [m] the whole tether on the drum: the V3's 440 m of 8 mm, 139 turns
export const ROPE_R = 0.007;                           // [m] the drawn tether, a little thicker than the real one so it shows

const INK = 0x2a2e33, MAGENTA = 0xc0399a, GLASS = 0x41699a, GREY = "#7f878e";

// One mesh per material out of all of a group's meshes: some 500 parts in about 25 draw calls. Meshes marked keep stay as they are
function bake(group) {
  const by = new Map();
  for (const m of [...group.children]) {
    if (!m.isMesh || m.userData.keep) continue;
    m.updateMatrix(); m.geometry.applyMatrix4(m.matrix); group.remove(m);
    if (!by.has(m.material)) by.set(m.material, []);
    by.get(m.material).push(m.geometry);
  }
  for (const [mat, gs] of by) {
    const out = new THREE.BufferGeometry(), index = [];
    let n = 0;
    for (const g of gs) {
      const c = g.attributes.position.count;
      if (g.index) for (const i of g.index.array) index.push(n + i); else for (let i = 0; i < c; i++) index.push(n + i);
      n += c;
    }
    for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]]) {
      const a = new Float32Array(size * n);
      let o = 0;
      for (const g of gs) { a.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
      out.setAttribute(name, new THREE.BufferAttribute(a, size));
    }
    out.setIndex(index);
    for (const g of gs) g.dispose();
    const mesh = new THREE.Mesh(out, mat);
    mesh.castShadow = mesh.receiveShadow = !mat.transparent;
    if (mat.transparent) mesh.renderOrder = mat.userData.order ?? 5;
    group.add(mesh);
  }
}

export function buildStation({ scene, renderer, tether, logo, tud }) {
  const G = new THREE.Group(), drum = new THREE.Group(), runner = new THREE.Group();   // the whole; what turns; what follows the band's edge
  G.position.z = LIFT; drum.position.set(DRUM_X, 0, DRUM_Z); G.add(drum, runner); scene.add(G);
  const aniso = renderer.capabilities.getMaxAnisotropy();
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // ---- materials ----
  const std = (color, roughness, metalness = 0, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...o });
  const drawn = (w, h, draw, repeat, color = true) => {  // a texture drawn in code
    const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
    const t = new THREE.CanvasTexture(c);
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
    if (repeat) t.repeat.set(...repeat);
    return t;
  };
  const lines = (lo, hi) => (g, w, h) => { for (let y = 0; y < h; y++) { const v = lo + rnd() * (hi - lo) | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, w, 1); } };
  const paint = std(GREY, 0.45, 0.15), paintD = std(0x5d646a, 0.53, 0.15);                  // the machinery
  const skid = std(INK, 0.5, 0.3), skidD = std(0x1d2024, 0.6, 0.3), accent = std(MAGENTA, 0.45);
  const frame = std(0x23262a, 0.4, 0.6), anth = std(0x2c3035, 0.55, 0.3), deckDark = std(0x2a3038, 0.8, 0.3);
  const black = std(0x141516, 0.55), rubber = std(0x1c1c1d, 0.9), dark = std(0x0c0d0e, 0.8);
  const steel = std(0xb9bec4, 0.32, 0.9), zinc = std(0xa9adb0, 0.55, 0.7), white = std(0xe9e9e6, 0.5);
  const yellow = std(0xe8b21c, 0.5), red = std(0xc8241c, 0.4), earthGreen = std(0x8fbf2a, 0.6), copper = std(0xb87333, 0.4, 0.8), boxGrey = std(0x8c9196, 0.5, 0.3);
  const brushed = std(0xc9ccce, 0.34, 0.95, { roughnessMap: drawn(64, 512, lines(150, 220), null, false), map: drawn(64, 512, lines(222, 252)) });
  const grating = std(0xffffff, 0.6, 0.6, { map: drawn(128, 128, (g) => {
    g.fillStyle = "#9da2a6"; g.fillRect(0, 0, 128, 128); g.fillStyle = "#3a3e42";
    for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) g.fillRect(i * 16 + 3, j * 32 + 4, 10, 24);
  }, [14, 34]) });
  // flat blue glass: one see-through layer, no reflection; it doesn't write depth, so what stands behind it still draws
  const glass = new THREE.MeshBasicMaterial({ color: GLASS, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide });
  const logoTex = new THREE.CanvasTexture(logo); logoTex.colorSpace = THREE.SRGBColorSpace; logoTex.anisotropy = aniso;
  const LOGO_H = logo.height / logo.width;
  const print = std(0xffffff, 0.5, 0, { map: logoTex, transparent: true, depthWrite: false, emissive: 0xffffff, emissiveMap: logoTex, emissiveIntensity: 0.25 });
  print.userData.order = 6;                              // on the glass
  const tudTex = new THREE.CanvasTexture(tud); tudTex.colorSpace = THREE.SRGBColorSpace; tudTex.anisotropy = aniso;
  const tudPrint = print.clone(); tudPrint.map = tudPrint.emissiveMap = tudTex;

  // ---- parts ----
  const add = (geo, mat, x, y, z, parent = G) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
  const box = (sx, sy, sz, x, y, z, mat, parent) => add(new THREE.BoxGeometry(sx, sy, sz), mat, x, y, z, parent);
  const cylY = (r, len, x, y, z, mat, parent, seg = 32) => add(new THREE.CylinderGeometry(r, r, len, seg), mat, x, y, z, parent);
  const cylZ = (r, len, x, y, z, mat, parent, seg = 24) => { const m = cylY(r, len, x, y, z, mat, parent, seg); m.rotation.x = Math.PI / 2; return m; };
  const cylX = (r, len, x, y, z, mat, parent, seg = 24) => { const m = cylY(r, len, x, y, z, mat, parent, seg); m.rotation.z = Math.PI / 2; return m; };
  const plate = (pts, t, y, mat, parent) => {            // cut from an outline in the x-z plane, thickness along y
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z))), { depth: t, bevelEnabled: false });
    g.rotateX(Math.PI / 2); g.translate(0, t / 2, 0);
    return add(g, mat, 0, y, 0, parent);
  };
  const bolt = (x, y, z, axis, parent = G, r = 0.014) => (axis === "x" ? cylX : axis === "y" ? cylY : cylZ)(r, 0.012, x, y, z, zinc, parent, 6);
  const tube = (pts, r, mat, parent = G, n = 40, seg = 8) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n, r, seg), mat, 0, 0, 0, parent);
  const eye = (x, y, z, turn, r = 0.035, t = 0.011, mat = zinc) => { const m = add(new THREE.TorusGeometry(r, t, 8, 16), mat, x, y, z); m.rotation[turn] = Math.PI / 2; };   // a lifting eye

  // ---- skid, slewing ring, platform ----
  {
    const b = 0.18, h = 0.24, z = -LIFT + h / 2;
    for (const s of [-1, 1]) {
      box(b, SKID_L, h, s * (SKID_W / 2 - b / 2), 0, z, skid); box(SKID_W - 2 * b, b, h, 0, s * (SKID_L / 2 - b / 2), z, skid);
      for (const y of [-0.85, 0.85]) box(0.02, 0.42, 0.1, s * (SKID_W / 2 + 0.001), y, z, dark);        // forklift pockets
      for (const e of [-1, 1]) eye(s * (SKID_W / 2 - 0.09), e * (SKID_L / 2 + 0.05), z + 0.03, "y", 0.06, 0.022, skidD);
    }
    for (const y of [-1.9, -0.95, 0.95, 1.9]) box(SKID_W - 2 * b, 0.12, h * 0.8, 0, y, z - 0.02, skidD);
    box(SKID_W - 2 * b, SKID_L - 2 * b, 0.02, 0, 0, -LIFT + 0.05, deckDark);
    const teeth = drawn(512, 16, (g) => { g.fillStyle = "#8b9095"; g.fillRect(0, 0, 512, 16); g.fillStyle = "#2c2f33"; for (let i = 0; i < 128; i++) g.fillRect(i * 4, 0, 1.6, 16); }, [1.5, 1]);
    cylZ(0.78, 0.075, 0, 0, 0.117, std(0xffffff, 0.5, 0.7, { map: teeth }), G, 96); cylZ(0.66, 0.085, 0, 0, 0.12, anth, G, 48);
    box(DECK_W, DECK_L, 0.12, 0, 0, 0.22, skid);
    box(DECK_W - 0.16, DECK_L - 0.16, 0.022, 0, 0, DECK - 0.009, grating);
  }

  // ---- drum: brushed steel between two flanges; the word mark and a white arc on each flange show it turning ----
  add(new THREE.CylinderGeometry(DRUM_R, DRUM_R, DRUM_LEN, 96, 1, true), brushed, 0, 0, 0, drum);
  for (const s of [-1, 1]) {
    const face = drawn(1024, 1024, (g) => {
      g.fillStyle = "#2a2e33"; g.fillRect(0, 0, 1024, 1024); g.translate(512, 512);
      g.drawImage(logo, -200, -425, 400, 400 * LOGO_H);
      g.fillStyle = "#e9e9e6"; g.beginPath(); g.arc(0, 0, 470, 1.35, 1.8); g.arc(0, 0, 430, 1.8, 1.35, true); g.fill();
    });
    cylY(FLANGE_R, 0.035, 0, s * (DRUM_LEN / 2 + 0.0175), 0, skid, drum, 96);
    add(new THREE.CircleGeometry(FLANGE_R - 0.004, 96), std(0xffffff, 0.45, 0.15, { map: face }), 0, s * (DRUM_LEN / 2 + 0.0355), 0, drum).rotation.x = -s * Math.PI / 2;
    add(new THREE.TorusGeometry(FLANGE_R - 0.012, 0.014, 10, 96), accent, 0, s * (DRUM_LEN / 2 + 0.03), 0, drum).rotation.x = Math.PI / 2;
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; bolt(0.2 * Math.cos(a), s * (DRUM_LEN / 2 + 0.04), 0.2 * Math.sin(a), "y", drum, 0.012); }
  }

  // The wound tether: one layer, turns side by side from the -y flange. A band one rope thick on the drum's surface;
  // its last turn is a ring as thick as the rope, which closes the edge. The turns' round backs are a normal map
  // (it tilts the light, not the surface), one repeat per turn.
  const turnMap = drawn(1024, 32, (g) => {
    const shade = g.createLinearGradient(0, 0, 0, 32);
    for (const [at, c] of [[0, "#15171a"], [0.22, "#3a4047"], [0.5, "#5b636c"], [0.78, "#3a4047"], [1, "#15171a"]]) shade.addColorStop(at, c);
    g.fillStyle = shade; g.fillRect(0, 0, 1024, 32);
    g.strokeStyle = "rgba(15,17,20,0.35)"; g.lineWidth = 1.2;                                             // the braid
    for (let x = -32; x < 1024; x += 8) { g.beginPath(); g.moveTo(x, 2); g.lineTo(x + 14, 30); g.stroke(); }
  });
  const turnNormal = drawn(4, 32, (g) => {               // green: the tilt along the drum, down to one side and up to the other
    for (let y = 0; y < 32; y++) { const t = -0.85 * (y - 15.5) / 16, n = Math.sqrt(1 - t * t); g.fillStyle = `rgb(128,${Math.round(127.5 + 127.5 * t)},${Math.round(127.5 + 127.5 * n)})`; g.fillRect(0, y, 4, 1); }
  }, null, false);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(DRUM_R + 2 * ROPE_R, DRUM_R + 2 * ROPE_R, 1, 96, 1, true), std(0xffffff, 0.6, 0.15, { map: turnMap, normalMap: turnNormal }));
  const rope = std(0x4a5158, 0.65);
  const lastTurn = new THREE.Mesh(new THREE.TorusGeometry(DRUM_R + ROPE_R, ROPE_R, 10, 96), rope);
  lastTurn.rotation.x = Math.PI / 2;
  for (const m of [band, lastTurn]) { m.userData.keep = true; m.castShadow = m.receiveShadow = true; drum.add(m); }

  // ---- drive train, at both ends: gearbox, finned motor on a slotted pedestal, emergency stop ----
  {
    const mx = DRUM_X + 0.16, mz = DRUM_Z - 0.2, R = 0.27, bodyL = 0.62;                                  // the motor [m]
    const slots = std(0xffffff, 0.45, 0.15, { map: drawn(256, 128, (g) => { g.fillStyle = GREY; g.fillRect(0, 0, 256, 128); g.fillStyle = "#0b1220"; for (const x of [44, 104, 164, 224]) { g.beginPath(); g.roundRect(x - 13, 30, 26, 72, 13); g.fill(); } }) });
    const grille = std(0xffffff, 0.5, 0, { map: drawn(256, 256, (g) => {
      g.fillStyle = GREY; g.fillRect(0, 0, 256, 256); g.fillStyle = "#0a0f1a"; g.beginPath(); g.arc(128, 128, 104, 0, 7); g.fill();
      g.strokeStyle = GREY; g.lineWidth = 5;
      for (let r = 14; r < 104; r += 15) { g.beginPath(); g.arc(128, 128, r, 0, 7); g.stroke(); }
      for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + 104 * Math.cos(i * Math.PI / 3), 128 + 104 * Math.sin(i * Math.PI / 3)); g.stroke(); }
    }) });
    for (const s of [-1, 1]) {
      const y0 = s * (DRUM_LEN / 2 + 0.04), yg = y0 + s * 0.25;
      box(0.56, 0.42, 0.74, DRUM_X, yg, DRUM_Z - 0.02, paint);                                            // gearbox, its foot, round covers
      box(0.5, 0.36, DRUM_Z - 0.39 - DECK, DRUM_X, yg, (DRUM_Z - 0.39 + DECK) / 2, paintD); box(0.74, 0.5, 0.03, DRUM_X, yg, DECK + 0.015, paintD);
      cylY(0.21, 0.05, DRUM_X, y0 + s * 0.48, DRUM_Z, paint); cylY(0.12, 0.03, DRUM_X, y0 + s * 0.515, DRUM_Z, paintD);
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.39; bolt(DRUM_X + 0.175 * Math.cos(a), y0 + s * 0.508, DRUM_Z + 0.175 * Math.sin(a), "y"); }
      for (const e of [-1, 1]) cylX(0.15, 0.04, DRUM_X + e * 0.3, yg, DRUM_Z + 0.12, paint);
      box(0.3, 0.3, 0.05, DRUM_X, yg, DRUM_Z + 0.375, paintD); eye(DRUM_X, yg, DRUM_Z + 0.43, "y");
      for (const dx of [-0.24, 0.24]) for (const dz of [-0.33, 0.33]) bolt(DRUM_X + dx, y0 + s * 0.464, DRUM_Z - 0.02 + dz, "y");
      const ym = y0 + s * 0.46, yb = ym + s * (0.07 + bodyL / 2), yc = yb + s * (bodyL / 2 + 0.11);        // motor: adapter, body, fan cowl
      cylY(R + 0.02, 0.07, mx, ym + s * 0.035, mz, paint); box(0.5, 0.1, 0.5, (mx + DRUM_X) / 2, ym - s * 0.03, mz + 0.08, paint);
      cylY(R - 0.035, bodyL, mx, yb, mz, paintD);
      for (let i = 0; i < 30; i++) { const a = i * Math.PI / 15; box(0.05, bodyL * 0.94, 0.012, mx + (R - 0.02) * Math.cos(a), yb, mz + (R - 0.02) * Math.sin(a), paint).rotation.y = -a; }   // fins
      for (const e of [-1, 1]) cylY(R + 0.012, 0.035, mx, yb + e * (bodyL / 2 - 0.017), mz, paint);
      cylY(R + 0.02, 0.22, mx, yc, mz, paint, G, 48);
      const dome = add(new THREE.SphereGeometry(R + 0.02, 32, 8, 0, 2 * Math.PI, 0, Math.PI / 2), paint, mx, yc + s * 0.11, mz);
      dome.scale.y = 0.28; if (s < 0) dome.rotation.x = Math.PI;
      add(new THREE.CircleGeometry(R - 0.06, 40), grille, mx, yc + s * (0.11 + 0.28 * (R + 0.02) + 0.002), mz).rotation.x = -s * Math.PI / 2;
      box(0.24, 0.28, 0.15, mx, yb - s * 0.05, mz + R + 0.05, paint); box(0.26, 0.3, 0.02, mx, yb - s * 0.05, mz + R + 0.135, paintD);   // terminal box
      eye(mx, yb + s * 0.2, mz + R + 0.03, "x");
      const h = mz - R - 0.03 - DECK, yp = yb + s * 0.02;                                                // pedestal
      box(0.66, 0.74, h, mx, yp, DECK + h / 2, paint);
      for (const e of [-1, 1]) { add(new THREE.PlaneGeometry(h, 0.74), slots, mx + e * 0.332, yp, DECK + h / 2).rotation.y = e * Math.PI / 2; }
      box(0.72, 0.8, 0.03, mx, yp, DECK + h + 0.015, paint); box(0.76, 0.84, 0.025, mx, yp, DECK + 0.0125, paintD);
      for (const e of [-1, 1]) for (const f of [-1, 1]) { box(0.1, 0.14, 0.03, mx + e * 0.24, yb + f * 0.2, DECK + h + 0.045, paintD); bolt(mx + e * 0.24, yb + f * 0.2, DECK + h + 0.066, "z"); }
      box(0.09, 0.09, 0.09, mx + 0.375, yp - s * 0.25, DECK + h - 0.03, yellow); cylX(0.026, 0.03, mx + 0.43, yp - s * 0.25, DECK + h - 0.03, red);
      tube([[mx - 0.1, yb - s * 0.05, mz + R + 0.06], [mx - 0.4, yb - s * 0.1, mz + 0.2], [mx - 0.55, yb - s * 0.2, DECK + 0.25], [mx - 0.7, yb - s * 0.3, DECK + 0.03]], 0.018, black);
    }
  }

  // ---- level wind: a beam low in front of the drum; the carriage on it carries the sheave and the guide rollers ----
  {
    const x = SHEAVE_X + 0.24, z = DECK + 0.2, len = DRUM_LEN + 0.5;                                      // the beam
    box(0.16, len, 0.12, x, 0, z, paint); box(0.02, len - 0.1, 0.05, x + 0.09, 0, z + 0.01, steel); cylY(0.016, len - 0.08, x - 0.02, 0, z + 0.085, steel, G, 12);   // guide rail, lead screw
    for (const s of [-1, 1]) {
      const y = s * (len / 2 + 0.03);
      plate([[x - 0.16, DECK], [x + 0.16, DECK], [x + 0.12, z + 0.13], [x - 0.12, z + 0.13]], 0.025, y, paintD);
      box(0.4, 0.14, 0.02, x, y, DECK + 0.01, paintD); for (const e of [-1, 1]) bolt(x + e * 0.15, y + 0.04 * s, DECK + 0.026, "z");
      if (s > 0) { cylY(0.07, 0.16, x - 0.02, y + 0.1, z + 0.085, paintD, G, 20); box(0.1, 0.1, 0.08, x - 0.02, y + 0.1, z + 0.17, paint); }   // its own small motor
    }
    box(0.1, len, 0.012, x + 0.2, 0, DECK + 0.012, zinc);                                                // cable chain in a tray
    box(0.07, len - 0.1, 0.04, x + 0.2, 0, DECK + 0.04, std(0xffffff, 0.7, 0, { map: drawn(16, 64, (g) => { g.fillStyle = "#1a1b1c"; g.fillRect(0, 0, 16, 64); g.fillStyle = "#050505"; g.fillRect(0, 0, 16, 5); }, [1, 60]) }));

    const P = runner, sx = SHEAVE_X, sz = SHEAVE_Z;                                                       // from here on: what follows the band's edge
    box(0.3, 0.3, 0.2, x, 0, z, paintD, P); box(0.34, 0.24, 0.03, x, 0, z + 0.105, paint, P);
    for (const e of [-1, 1]) for (const f of [-1, 1]) cylY(0.025, 0.05, x + 0.1, e * 0.1, z + f * 0.07, rubber, P, 14);
    const arm = (x0, z0, x1, z1, w, y) => {
      const L = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / L * w / 2, nz = (x1 - x0) / L * w / 2;
      plate([[x0 + nx, z0 + nz], [x0 - nx, z0 - nz], [x1 - nx, z1 - nz], [x1 + nx, z1 + nz]], 0.012, y, paint, P);
    };
    for (const e of [-1, 1]) { arm(x - 0.03, z + 0.1, sx, sz, 0.085, e * 0.062); arm(sx, sz, GUIDE_X + 0.02, GUIDE_Z + 0.02, 0.05, e * 0.062); cylY(0.045, 0.012, sx, e * 0.062, sz, paint, P, 20); }
    box(0.1, 0.136, 0.05, x - 0.03, 0, z + 0.13, paint, P);
    const rim = [[0.03, -0.028], [0.06, -0.028], [0.07, -0.012], [SHEAVE_R - 0.05, -0.012], [SHEAVE_R - 0.035, -0.026], [SHEAVE_R + 0.012, -0.026], [SHEAVE_R + 0.012, -0.012], [SHEAVE_R - 0.012, 0]];   // the sheave's half section: hub, web, grooved rim
    add(new THREE.LatheGeometry([...rim, ...rim.slice(0, -1).reverse().map(([r, y]) => [r, -y])].map(([r, y]) => new THREE.Vector2(r, y)), 64), black, sx, 0, sz, P);
    cylY(0.022, 0.2, sx, 0, sz, steel, P, 16); for (const e of [-1, 1]) cylY(0.04, 0.012, sx, e * 0.075, sz, zinc, P, 6);
    const keeper = new THREE.Shape(); keeper.moveTo(0.05, 0); keeper.absarc(0, 0, SHEAVE_R + 0.03, -0.1, 1.05, false); keeper.lineTo(0.05 * Math.cos(1.05), 0.05 * Math.sin(1.05));   // keeps the tether in the groove
    for (const e of [-1, 1]) { const g = new THREE.ExtrudeGeometry(keeper, { depth: 0.008, bevelEnabled: false }); g.rotateX(Math.PI / 2); add(g, accent, sx, e * 0.04 + 0.004, sz, P); }
    cylY(0.032, 0.07, sx, -0.125, sz, steel, P, 16); box(0.07, 0.05, 0.05, sx - 0.02, -0.1, sz + 0.06, zinc, P);   // encoder, load pin
    const c = Math.SQRT1_2;                                                                             // two pairs of rollers, square to a tether going up at 45 degrees
    for (const e of [-1, 1]) {
      cylY(0.03, 0.11, GUIDE_X - e * 0.038 * c, 0, GUIDE_Z + e * 0.038 * c, rubber, P, 20);
      cylY(0.03, 0.1, GUIDE_X + 0.075 * c, e * 0.038, GUIDE_Z + 0.075 * c, rubber, P, 20).rotation.set(0, Math.PI / 4, Math.PI / 2, "YZX");
      box(0.17, 0.008, 0.1, GUIDE_X + 0.04, e * 0.074, GUIDE_Z + 0.04, paint, P).rotation.y = -Math.PI / 4;
    }
    box(0.14, 0.06, 0.085, sx, 0.11, sz + 0.13, white, P).rotation.y = -0.5; box(0.03, 0.03, 0.1, sx, 0.085, sz + 0.06, zinc, P);   // sensor box
    tube([[sx + 0.03, 0.13, sz + 0.1], [sx + 0.07, 0.13, sz], [sx + 0.12, 0.1, sz - 0.14], [x, 0.09, z + 0.12]], 0.006, earthGreen, P);
    tube([[sx, -0.16, sz], [sx + 0.05, -0.2, sz - 0.12], [x - 0.02, -0.17, z + 0.02], [x + 0.12, -0.12, z - 0.06], [x + 0.2, -0.05, DECK + 0.06]], 0.008, black, P);

    // the tether from the drum's underside, under and round the sheave, up to the guide rollers. Its shape stays
    // the same, so it simply moves along with the carriage. Tangent to both circles: at angle a on each
    const r1 = DRUM_R + ROPE_R, r2 = SHEAVE_R - 0.012 + ROPE_R, dx = sx - DRUM_X, dz = sz - DRUM_Z, gx = GUIDE_X - sx, gz = GUIDE_Z - sz;
    const a = Math.atan2(dz, dx) - Math.acos((r1 - r2) / Math.hypot(dx, dz)), b = Math.atan2(gz, gx) - Math.acos(r2 / Math.hypot(gx, gz));
    const on = (cx, cz, r, t) => [cx + r * Math.cos(t), 0, cz + r * Math.sin(t)], path = [];
    for (let i = 3; i >= 0; i--) path.push(on(DRUM_X, DRUM_Z, r1, a - 0.06 * i));
    for (let i = 0; i <= 12; i++) path.push(on(sx, sz, r2, a + (b - a) * i / 12));
    path.push([GUIDE_X, 0, GUIDE_Z]);
    const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)), false, "centripetal");
    add(new THREE.TubeGeometry(curve, 90, ROPE_R, 10), rope, 0, 0, 0, P);
  }

  // ---- cabinet, low and upwind so the drum stays in view ----
  {
    const x = -0.8, y = -1.95, w = 0.36, l = 1.1, h = 0.78;
    box(w, l, h, x, y, DECK + 0.06 + h / 2, anth); box(w - 0.04, l - 0.04, 0.06, x, y, DECK + 0.03, dark);
    box(0.006, 0.006, h - 0.06, x + w / 2 + 0.002, y, DECK + 0.06 + h / 2, dark);
    for (const e of [-1, 1]) box(0.02, 0.03, 0.12, x + w / 2 + 0.012, y + e * 0.08, DECK + 0.6, zinc);
    cylZ(0.03, 0.05, x, y + 0.45, DECK + h + 0.085, yellow);
  }

  // ---- the vault ----
  {
    const at = (t, y, k = 1) => new THREE.Vector3(VAULT_X * k * Math.cos(t), y, DECK + VAULT_Z * k * Math.sin(t));   // t: angle from the kite side over the top
    const E = VAULT_L / 2, ys = [-E, -OPENING, OPENING, E];
    const pane = (t0, t1, y0, y1, k = 1) => {
      const n = Math.ceil((t1 - t0) / 0.1), g = new THREE.PlaneGeometry(1, 1, n, 1), p = g.attributes.position;
      for (let i = 0; i <= n; i++) for (const row of [0, 1]) { const q = at(t0 + (t1 - t0) * i / n, row ? y1 : y0, k); p.setXYZ(row * (n + 1) + i, q.x, q.y, q.z); }
      add(g, glass, 0, 0, 0);
    };
    const rib = (y, t0 = 0, t1 = Math.PI, k = 1, r = 0.028) => tube(Array.from({ length: 25 }, (_, i) => at(t0 + (t1 - t0) * i / 24, y, k).toArray()), r, frame, G, 48);
    const rail = (t, y0, y1, k = 1, r = 0.024) => { const q = at(t, 0, k); cylY(r, y1 - y0, q.x, (y0 + y1) / 2, q.z, frame, G, 10); };
    pane(0, Math.PI, ys[0], ys[1]); pane(0, Math.PI, ys[2], ys[3]); pane(HATCH_TOP, Math.PI, ys[1], ys[2]);
    for (const y of ys) rib(y);
    rail(0, -E, E, 1, 0.035); rail(Math.PI, -E, E, 1, 0.035); rail(HATCH_TOP, -E, E); rail(0.8 * Math.PI, -E, E, 1, 0.018);
    const end = new THREE.Shape(Array.from({ length: 33 }, (_, i) => new THREE.Vector2(VAULT_X * Math.cos(Math.PI * i / 32), VAULT_Z * Math.sin(Math.PI * i / 32))));
    for (const s of [-1, 1]) {
      rail(0.3 * Math.PI, s > 0 ? OPENING : -E, s > 0 ? E : -OPENING, 1, 0.018);
      add(new THREE.ShapeGeometry(end), glass, 0, s * E, DECK).rotation.x = Math.PI / 2;
      box(0.04, 0.04, VAULT_Z, 0, s * E, DECK + VAULT_Z / 2, frame);
      // the hatches, slid open over the end sections: nothing is left across the opening for the tether to touch
      const y0 = s > 0 ? OPENING : -E, y1 = y0 + OPENING, inner = s > 0 ? y0 : y1, a = y0 + 0.02, b = y1 - 0.02;
      pane(0.03, HATCH_TOP, a, b, HATCH_K);
      for (const y of [a, b]) rib(y, 0.03, HATCH_TOP, HATCH_K, 0.022);
      for (const t of [0.03, HATCH_TOP]) rail(t, a, b, HATCH_K, 0.02);
      const h = at(0.42, inner + s * 0.12, HATCH_K * 1.02); box(0.03, 0.3, 0.03, h.x, h.y, h.z, zinc);     // handle
      const q = at(0.2, inner + s * 0.08, HATCH_K * 1.012); box(0.022, 0.12, 0.03, q.x, q.y, q.z, zinc);     // slide bolt
    }
    // the word mark, white on the glass: low on the pilot's side, and on a hatch toward the kite
    const mark = (t, y, w, k, side, high = LOGO_H, what = print) => {
      const n = new THREE.Vector3(VAULT_Z * Math.cos(t), 0, VAULT_X * Math.sin(t)).normalize(), right = new THREE.Vector3(0, side, 0), up = new THREE.Vector3().crossVectors(n, right);
      const m = add(new THREE.PlaneGeometry(w, w * high), what, 0, 0, 0);
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, n)); m.position.copy(at(t, y, k)).addScaledVector(n, 0.03);
    };
    mark(0.9 * Math.PI, 0, 1.9, 1, -1); mark(0.5, -(OPENING + E) / 2, 1.05, HATCH_K, 1);
    // TU Delft's logo on the other hatch, its letters on one line with the word mark's (0.03 m up the glass: its letters reach lower in its picture)
    mark(0.5 + 0.03 / Math.hypot(VAULT_X * Math.sin(0.5), VAULT_Z * Math.cos(0.5)), (OPENING + E) / 2, 0.95, HATCH_K, 1, tud.height / tud.width, tudPrint);
    // tracks: a floor channel with a running rail on the deck's edge, a tube along the top; carriages and end stops
    const lo = at(0, 0, HATCH_K).x + 0.005, hi = at(HATCH_TOP + 0.035, 0, HATCH_K + 0.012), T = VAULT_L + 0.16;
    box(0.085, T, 0.03, lo, 0, DECK + 0.015, zinc); box(0.018, T, 0.028, lo, 0, DECK + 0.044, steel); cylY(0.017, T, hi.x, 0, hi.z, steel, G, 12);
    for (const y of [...ys, -(OPENING + E) / 2, (OPENING + E) / 2, 0]) { const q = at(HATCH_TOP + 0.035, y); box(0.075, 0.03, 0.028, (q.x + hi.x) / 2, y, (q.z + hi.z) / 2, frame).rotation.y = Math.PI / 2 - HATCH_TOP; }
    for (const s of [-1, 1]) {
      box(0.07, 0.05, 0.085, lo, s * (T / 2 + 0.025), DECK + 0.045, rubber); box(0.06, 0.05, 0.06, hi.x, s * (T / 2 + 0.025), hi.z, rubber); box(0.085, 0.012, 0.11, lo, s * (T / 2 + 0.055), DECK + 0.055, zinc);
      for (const y of [s * (OPENING + 0.16), s * (E - 0.16)]) {
        box(0.05, 0.15, 0.05, lo, y, DECK + 0.085, anth); for (const d of [-0.045, 0.045]) cylX(0.024, 0.03, lo, y + d, DECK + 0.07, black, G, 14);
        box(0.06, 0.13, 0.05, hi.x, y, hi.z, anth); for (const d of [-0.04, 0.04]) cylX(0.02, 0.07, hi.x, y + d, hi.z, black, G, 12);
      }
    }
    // a bolted sill where the fixed glass meets the deck, clamps along the ribs
    const sill = (x0, y0, x1, y1) => {
      const w = Math.abs(x1 - x0) + 0.05, l = Math.abs(y1 - y0) + 0.05, n = Math.round(Math.max(w, l) / 0.45);
      box(w, l, 0.06, (x0 + x1) / 2, (y0 + y1) / 2, DECK + 0.03, anth);
      for (let i = 0; i <= n; i++) bolt(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, DECK + 0.064, "z", G, 0.011);
    };
    sill(-VAULT_X, -E, -VAULT_X, E); for (const s of [-1, 1]) { sill(-VAULT_X, s * E, VAULT_X, s * E); sill(VAULT_X, s * OPENING, VAULT_X, s * E); }
    for (const y of ys) for (let i = 1; i < 12; i++) { const q = at(Math.PI * i / 12, y, 1.022); add(new THREE.SphereGeometry(0.013, 6, 4), zinc, q.x, q.y, q.z); }
    // service door in the end by the cabinet: frame, kick plate, hinges, lever, warning sign
    {
      const y = -E - 0.022, x0 = 0.07, x1 = 0.85, xm = (x0 + x1) / 2, h = 1.72, f = 0.036;
      for (const x of [x0, x1]) box(f, f, h, x, y, DECK + 0.06 + h / 2, frame);
      box(x1 - x0 + f, f, f, xm, y, DECK + 0.06 + h, frame); box(x1 - x0, 0.012, 0.22, xm, y, DECK + 0.17, anth);
      for (const z of [0.3, 0.95, 1.6]) cylZ(0.014, 0.1, x1 + 0.02, y - 0.012, DECK + z, zinc, G, 10);
      box(0.05, 0.02, 0.14, x0 + 0.07, y - 0.02, DECK + 1.02, zinc); box(0.13, 0.02, 0.022, x0 + 0.12, y - 0.045, DECK + 1.05, steel);
      const tri = (g, c, ...p) => { g.fillStyle = c; g.beginPath(); for (const q of p) g.lineTo(...q); g.closePath(); g.fill(); };
      const sign = std(0xffffff, 0.6, 0, { alphaTest: 0.4, side: THREE.DoubleSide, map: drawn(256, 256, (g) => {
        tri(g, "#111", [128, 14], [248, 236], [8, 236]); tri(g, "#f2c200", [128, 46], [220, 220], [36, 220]);
        g.fillStyle = "#111"; g.fillRect(118, 96, 20, 74); g.beginPath(); g.arc(128, 194, 12, 0, 7); g.fill();
      }) });
      add(new THREE.PlaneGeometry(0.2, 0.2), sign, xm, y - 0.014, DECK + 1.42).rotation.x = Math.PI / 2;
    }
    // louvred vent low in the other end, amber beacon on the crown
    {
      const x = -0.55, y = E + 0.02;
      box(0.62, 0.03, 0.42, x, y, DECK + 0.36, std(0xffffff, 0.6, 0.4, { map: drawn(64, 128, (g) => { g.fillStyle = "#3a3f45"; g.fillRect(0, 0, 64, 128); for (let i = 0; i < 8; i++) { g.fillStyle = "#15171a"; g.fillRect(4, i * 16 + 9, 56, 6); g.fillStyle = "#5b6168"; g.fillRect(4, i * 16 + 6, 56, 3); } }) }));
      for (const z of [0.135, 0.585]) box(0.68, 0.045, 0.03, x, y, DECK + z, frame);
      for (const d of [-0.34, 0.34]) box(0.03, 0.045, 0.48, x + d, y, DECK + 0.36, frame);
      const top = DECK + VAULT_Z;
      cylZ(0.05, 0.03, 0, E, top + 0.035, black, G, 16); cylZ(0.04, 0.08, 0, E, top + 0.09, std(0xff9a14, 0.25, 0, { emissive: 0xff7a00, emissiveIntensity: 0.9 }), G, 16); cylZ(0.042, 0.01, 0, E, top + 0.135, black, G, 16);
    }
  }

  // ---- power inlet on the back with its cable, which goes underground at the edge of the pad; earth rod ----
  {
    const x = -DECK_W / 2 - 0.06, y = -2.3, z = DECK - 0.06, g = -LIFT;
    box(0.1, 0.3, 0.26, x, y, z, boxGrey); cylX(0.05, 0.09, x - 0.09, y + 0.05, z - 0.02, red, G, 16); cylX(0.058, 0.02, x - 0.055, y + 0.05, z - 0.02, rubber, G, 16);
    tube([[x - 0.13, y + 0.05, z - 0.02], [x - 0.26, y + 0.05, z - 0.1], [x - 0.34, y + 0.02, g + 0.03], [x - 0.9, y - 0.25, g + 0.02], [x - 1.8, y - 0.1, g + 0.02], [x - 3.2, y - 0.5, g + 0.02], [x - 3.6, y - 0.6, g - 0.05]], 0.017, rubber, G, 60);
    const ex = -DECK_W / 2 - 0.35, ey = 2.75;
    cylZ(0.011, 0.26, ex, ey, g + 0.11, copper, G, 8); tube([[ex, ey, g + 0.2], [ex + 0.12, ey - 0.03, g + 0.1], [ex + 0.26, ey - 0.05, g + 0.14]], 0.007, earthGreen);
  }

  for (const g of [G, drum, runner]) bake(g);

  // ---- following the simulation ----
  // width of the band: one layer, all of the tether BAND wide, so in proportion to what is on the drum. True to scale for
  // the V3. The aircraft's is scaled to it, as their station is drawn the same size: AP2's thin tether would fill 0.4 m,
  // MegAWES's thick one 9.9 m of the 1.8 m drum
  const d = tether.diameter, rTurn = DRUM_R + d / 2;     // tether centre-line radius
  function follow(L) {
    const onDrum = Math.max(tether.length_max + TETHER_RESERVE - L, 0);
    const width = Math.max(2 * ROPE_R, Math.min(onDrum / (tether.length_max + TETHER_RESERVE) * BAND, DRUM_LEN)), last = -DRUM_LEN / 2 + width - ROPE_R;   // last: the last turn's middle, on the drum
    const flat = Math.max(width - ROPE_R, 0.001);        // the band up to there
    band.scale.y = flat; band.position.y = -DRUM_LEN / 2 + flat / 2;
    for (const t of [turnMap, turnNormal]) t.repeat.set(1, flat / d);
    lastTurn.position.y = runner.position.y = last;
  }
  return {
    group: G, drum: new THREE.Vector3(DRUM_X, 0, DRUM_Z),
    update(o, dt) {
      follow(o.L);
      drum.rotation.y -= o.vWinch / rTurn * dt;          // rim speed = tether speed; the tether leaves from the bottom
    },
    exit(L) { follow(L); return G.localToWorld(new THREE.Vector3(GUIDE_X, runner.position.y, GUIDE_Z)); },
  };
}

// The windsock's mast, height [m] from the ground to the swivel: a tapered white pole on a hinged foot (such masts tilt
// down to change the sock), two orange bands so it shows against a pale sky, a bearing and a red light on top.
export function buildMast(height) {
  const g = new THREE.Group(), std = (o) => new THREE.MeshStandardMaterial(o);
  const white = std({ color: 0xeceeee, roughness: 0.45, metalness: 0.1 }), orange = std({ color: 0xf0641c, roughness: 0.5 }), steel = std({ color: 0xa8adb1, roughness: 0.5, metalness: 0.75 }),
        dark = std({ color: 0x2a2e33, roughness: 0.6 }), concrete = std({ color: 0x9c9a94, roughness: 0.95 }), red = std({ color: 0xd21f1a, roughness: 0.25, emissive: 0x7a0c08, emissiveIntensity: 0.8 });
  const add = (geometry, m, x, y, z) => { const o = new THREE.Mesh(geometry, m); o.position.set(x, y, z); g.add(o); return o; };
  const box = (w, d, h, m, x, y, z) => add(new THREE.BoxGeometry(w, d, h), m, x, y, z);
  const post = (r0, r1, h, z, m, x = 0, y = 0, seg = 24) => { add(new THREE.CylinderGeometry(r1, r0, h, seg), m, x, y, z + h / 2).rotation.x = Math.PI / 2; };   // upright, z: its foot
  // the foot: concrete, the base plate with its bolts, two cheeks with the hinge pin and the locking pin
  box(0.7, 0.7, 0.1, concrete, 0, 0, 0.05); box(0.34, 0.34, 0.02, steel, 0, 0, 0.11);
  for (const x of [-0.13, 0.13]) for (const y of [-0.13, 0.13]) { post(0.014, 0.014, 0.05, 0.11, steel, x, y, 8); post(0.022, 0.022, 0.012, 0.12, steel, x, y, 6); }
  for (const x of [-0.085, 0.085]) box(0.012, 0.2, 1.05, steel, x, 0, 0.645);
  for (const [r, z] of [[0.018, 1.05], [0.014, 0.35]]) add(new THREE.CylinderGeometry(r, r, 0.24, 10), steel, 0, 0, z).rotation.z = Math.PI / 2;
  // the pole and its bands
  const z0 = 0.12, h = height - 0.1 - z0, radius = (z) => 0.075 - 0.035 * (z - z0) / h;
  post(radius(z0), radius(z0 + h), h, z0, white); post(0.085, 0.085, 0.03, z0, dark);
  for (const z of [height - 1.25, height - 2.25]) post(radius(z) + 0.003, radius(z + 0.45) + 0.003, 0.45, z, orange);
  // the head: the bearing under the swivel, a cap over it and the light
  post(0.05, 0.05, 0.1, height - 0.15, steel); post(0.06, 0.03, 0.05, height + 0.06, steel);
  post(0.012, 0.012, 0.16, height + 0.1, steel, 0, 0, 8); post(0.035, 0.035, 0.03, height + 0.25, dark, 0, 0, 16);
  add(new THREE.SphereGeometry(0.04, 16, 12), red, 0, 0, height + 0.3).scale.z = 1.25;
  bake(g);
  return g;
}
