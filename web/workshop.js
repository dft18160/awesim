// The workshop beside the station: a profiled steel hall as on a Dutch farm or business park. Rendering only.
// Own axes as LAYOUT.hangar: x the long side, its big door at +x (toward the station), +y the side that faces upwind, z up.
//   const hall = buildWorkshop({ size: { l, w, eave, ridge }, sign, roofSign, aniso });
//   sign: a texture of the logo on white; roofSign: a canvas with the logo in white, painted on the upwind roof, or null: rooflights there instead
import * as THREE from "three";
import { makeKit, yardMaterials } from "awesim/parts";
import { onLook } from "awesim/timeofday";

const WALL = "#41474b", TRIM = 0x2a2e33, LIGHT = 0xc6cac9, ZINC = 0xa3a9ad, DARK = 0x16191c, CONCRETE = 0x9b9992, GLASS = 0x27343d, WOOD = 0xa58a63, WOOD2 = 0x8c7452;

function drawn(w, h, draw, aniso, color = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); if (color) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t;
}
// the folds of the sheet as a normal map, one fold across: flat, slope, flat, slope
function foldMap(aniso) {
  return drawn(64, 4, (g, w, h) => { for (let i = 0; i < w; i++) { const u = i / w, s = u > 0.36 && u < 0.5 ? 1 : u > 0.86 ? -1 : 0; g.fillStyle = `rgb(${128 + 82 * s},128,${s ? 225 : 255})`; g.fillRect(i, 0, 1, h); } }, aniso, false);
}

export function buildWorkshop({ size, sign, roofSign = null, aniso = 4 }) {
  const { l: L, w: W, eave: E, ridge: R } = size, group = new THREE.Group(), kit = makeKit(), slope = Math.atan2(R - E, W / 2), run = Math.hypot(R - E, W / 2);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const folds = foldMap(aniso), mats = yardMaterials();
  mats.glass.emissive.setHex(0xffb060); onLook((look) => { mats.glass.emissiveIntensity = look.windows; });     // lit from inside after dark
  // weather on a sheet w x h [m]: sheets of slightly different age, laps, streaks from the top, mud splashed up from the ground
  const weather = (base, w, h, mud, lap) => {
    const K = Math.min(64, 1536 / w), t = drawn(Math.round(w * K), Math.round(h * K), (g, pw, ph) => {
      g.fillStyle = base; g.fillRect(0, 0, pw, ph);
      for (let x = 0; x < w; x += 1) { g.fillStyle = `rgba(${rnd() < 0.5 ? "0,0,0" : "255,255,255"},${0.045 * rnd()})`; g.fillRect(x * K, 0, K, ph); g.fillStyle = "rgba(0,0,0,0.22)"; g.fillRect(x * K, 0, 1.5, ph); }
      for (let x = 0; x < w; x += 0.25) { g.fillStyle = "rgba(0,0,0,0.13)"; g.fillRect((x + 0.09) * K, 0, 0.035 * K, ph); g.fillStyle = "rgba(255,255,255,0.05)"; g.fillRect((x + 0.215) * K, 0, 0.035 * K, ph); }
      if (lap) { g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(0, ph * lap, pw, 2); }
      for (let i = 0; i < 7 * w; i++) { const x = rnd() * pw, l = (0.1 + 0.55 * rnd() * rnd()) * ph, y = rnd() < 0.75 ? 0 : ph * (lap || 0.3); const f = g.createLinearGradient(0, y, 0, y + l), c = rnd() < 0.6 ? "20,22,22" : "205,205,195", a = 0.05 + 0.1 * rnd(); f.addColorStop(0, `rgba(${c},${a})`); f.addColorStop(1, `rgba(${c},0)`); g.fillStyle = f; g.fillRect(x, y, 1 + 3 * rnd(), l); }
      if (mud) for (let i = 0; i < 130 * w; i++) { const y = -Math.log(1 - 0.999 * rnd()) * 0.16 * K, s = 0.8 + 2.4 * rnd(); g.fillStyle = `rgba(150,138,112,${0.05 + 0.2 * rnd()})`; g.fillRect(rnd() * pw, ph - y - s, s, s); }
    }, aniso);
    return t;
  };
  const sheet = (base, w, h, o = {}) => { const n = folds.clone(); n.repeat.set(w / 0.25, 1); n.needsUpdate = true; return new THREE.MeshStandardMaterial({ map: weather(base, w, h, o.mud, o.lap), normalMap: n, normalScale: new THREE.Vector2(0.8, 0.8), roughness: o.rough ?? 0.62, metalness: 0.25 }); };
  const mesh = (g, m) => { const o = new THREE.Mesh(g, m); group.add(o); return o; };

  // ---- walls: the two gables and the two long sides, each its own sheet; z from the plinth up ----
  const PL = 0.5, V = (pts, uv, idx) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pts.flat(), 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv.flat(), 2)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  const longM = sheet(WALL, L, E - PL, { mud: true }), gableM = sheet(WALL, W, R - PL, { mud: true });
  for (const s of [-1, 1]) {
    mesh(V([[s * L / 2, s * W / 2, PL], [-s * L / 2, s * W / 2, PL], [-s * L / 2, s * W / 2, E], [s * L / 2, s * W / 2, E]], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 1, 2, 0, 2, 3]), longM);
    const v = (z) => (z - PL) / (R - PL);
    mesh(V([[s * L / 2, -s * W / 2, PL], [s * L / 2, s * W / 2, PL], [s * L / 2, s * W / 2, E], [s * L / 2, 0, R], [s * L / 2, -s * W / 2, E]], [[0, 0], [1, 0], [1, v(E)], [0.5, 1], [0, v(E)]], [0, 1, 2, 0, 2, 3, 0, 3, 4]), gableM);
  }
  // ---- roof ----
  const over = 0.35, rl = run + 0.3, roofM = sheet("#8f9598", L + 2 * over, rl, { lap: 0.5, rough: 0.55 });
  const roofFrame = (s) => new THREE.Matrix4().makeTranslation(0, 0, R + 0.1).multiply(new THREE.Matrix4().makeRotationZ(s > 0 ? Math.PI : 0)).multiply(new THREE.Matrix4().makeRotationX(slope));   // x along the ridge, -y down the slope, z out of the roof
  for (const s of [-1, 1]) {
    const g = V([[-L / 2 - over, -rl, 0], [L / 2 + over, -rl, 0], [L / 2 + over, 0, 0], [-L / 2 - over, 0, 0]], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 1, 2, 0, 2, 3]); mesh(g.applyMatrix4(roofFrame(s)), roofM);
    kit.frame = roofFrame(s);
    kit.box("paint", 0x7d8386, [L + 2 * over, rl, 0.05], [0, -rl / 2, -0.035]);
    for (const e of [-1, 1]) kit.soft("paint", TRIM, [0.16, rl + 0.05, 0.2], [e * (L / 2 + over), -rl / 2, -0.05], 0.01);                                  // verge trims
    kit.box("steel", 0x9aa0a3, [L + 2 * over, 0.3, 0.012], [0, -0.15, 0.045]);                                                                             // ridge cap
    for (let x = -L / 2; x <= L / 2; x += 1) for (const y of [-0.25, -rl / 2, -rl + 0.2]) kit.rod("steel", 0x6f767a, [x + 0.05, y, 0], [x + 0.05, y, 0.022], 0.018, 6);   // screws
    if (!(roofSign && s > 0)) for (const x of [-5.4, -1.8, 1.8, 5.4]) {                                                                                    // rooflights: ribbed polycarbonate in a frame
      kit.box("glass", 0xb9c6c8, [1.0, 3.6, 0.03], [x, -2.7, 0.03]); for (let k = 1; k < 4; k++) kit.box("glass", 0x9fadb0, [0.03, 3.6, 0.02], [x - 0.5 + 0.25 * k, -2.7, 0.05]);
      for (const e of [-1, 1]) { kit.box("steel", 0x8b9194, [0.06, 3.7, 0.05], [x + e * 0.52, -2.7, 0.03]); kit.box("steel", 0x8b9194, [1.1, 0.07, 0.055], [x, -2.7 + e * 1.83, 0.03]); }
    }
    // gutter with its brackets, and the downpipes
    kit.frame = new THREE.Matrix4().makeRotationZ(s > 0 ? Math.PI : 0);
    const gy = -W / 2 - 0.2, gz = E - 0.09;
    kit.add("steel", ZINC, new THREE.CylinderGeometry(0.09, 0.09, L + 0.5, 12, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2 + Math.PI), [0, gy, gz]); kit.add("steel", 0x6d7377, new THREE.CylinderGeometry(0.084, 0.084, L + 0.5, 12, 1, true, 0, Math.PI).scale(-1, 1, 1).rotateZ(Math.PI / 2).rotateX(Math.PI / 2 + Math.PI), [0, gy, gz]);
    kit.rod("steel", ZINC, [-L / 2 - 0.25, gy - 0.09, gz], [L / 2 + 0.25, gy - 0.09, gz], 0.012, 8);
    for (let x = -L / 2; x <= L / 2 + 0.1; x += 1.5) kit.box("steel", 0x858b8f, [0.03, 0.02, 0.13], [x, gy - 0.1, gz - 0.04]);
    for (const x of [-L / 2 + 0.35, L / 2 - 0.35]) { const py = -W / 2 - 0.09; kit.pipe("steel", ZINC, [[x, gy, gz - 0.08], [x, gy, gz - 0.22], [x, py, gz - 0.42], [x, py, gz - 0.7]], 0.05, 5, 10); kit.rod("steel", ZINC, [x, py, gz - 0.68], [x, py, 0.32], 0.05, 10); kit.pipe("matte", 0x4a4f53, [[x, py, 0.5], [x, py, 0.2], [x, py - 0.12, 0.06]], 0.06, 5, 10); for (const z of [1.2, 2.8, 4]) kit.ring("steel", 0x7b8185, [x, py, z], 0.056, 0.01, [0, 0, 0], 14, 5); }
    kit.frame = null;
  }
  // roof furniture: wind-driven ventilators on the ridge, a flue, an aerial with a small anemometer
  for (const x of [-6, 0, 6]) { kit.rod("steel", 0x8b9194, [x, 0, R + 0.05], [x, 0, R + 0.38], 0.2, 16); for (let i = 0; i < 14; i++) { const a = i / 14 * 2 * Math.PI; kit.box("steel", 0xb4babd, [0.012, 0.1, 0.3], [x + 0.25 * Math.cos(a), 0.25 * Math.sin(a), R + 0.54], [0, 0, a + 0.7]); } kit.rod("steel", 0xb4babd, [x, 0, R + 0.69], [x, 0, R + 0.76], 0.28, 18, 0.12); kit.rod("steel", 0x8b9194, [x, 0, R + 0.37], [x, 0, R + 0.4], 0.28, 18); }
  kit.rod("steel", 0x9da3a6, [-7.4, 2.2, E + 0.8], [-7.4, 2.2, R + 0.9], 0.09, 14); kit.rod("steel", 0x6d7377, [-7.4, 2.2, R + 0.94], [-7.4, 2.2, R + 1.02], 0.16, 14, 0.05); kit.rod("matte", 0x33383c, [-7.4, 2.2, E + 0.98], [-7.4, 2.2, E + 1.12], 0.17, 14, 0.1);
  { const x = 8.4, z = R + 2.1; kit.rod("steel", ZINC, [x, 0, R], [x, 0, z], 0.022, 8); kit.rod("steel", ZINC, [x, -0.3, z - 0.5], [x, 0.3, z - 0.5], 0.012, 6); for (let i = 0; i < 3; i++) { const a = i * 2.094; kit.rod("steel", ZINC, [x, 0, z], [x + 0.13 * Math.cos(a), 0.13 * Math.sin(a), z], 0.006, 5); kit.add("matte", DARK, new THREE.SphereGeometry(0.035, 8, 6), [x + 0.13 * Math.cos(a), 0.13 * Math.sin(a), z]); } kit.rod("matte", 0xe8e8e4, [x, -0.3, z - 0.5], [x, -0.3, z - 0.18], 0.014, 6); }

  // ---- each side in its own frame: x to the right for someone facing it, -y out of the wall ----
  const face = (a, off) => { kit.frame = new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeTranslation(0, -off, 0)); };
  const DOOR = 5.6, DH = 4.3;
  const plinth = (len, gaps) => { const edges = [-len / 2, ...gaps.flat(), len / 2]; for (let i = 0; i < edges.length; i += 2) { const n = Math.max(1, Math.round((edges[i + 1] - edges[i]) / 3)), w = (edges[i + 1] - edges[i]) / n; for (let k = 0; k < n; k++) kit.soft("matte", [CONCRETE, 0x94928b, 0xa19f98][Math.floor(3 * rnd())], [w - 0.012, 0.1, PL], [edges[i] + (k + 0.5) * w, -0.01, PL / 2], 0.012); kit.box("steel", TRIM, [edges[i + 1] - edges[i], 0.1, 0.02], [(edges[i] + edges[i + 1]) / 2, -0.03, PL + 0.012], [0.25, 0, 0]); } };
  const corner = (len) => { for (const e of [-1, 1]) kit.soft("paint", TRIM, [0.2, 0.05, E - PL], [e * (len / 2 - 0.08), -0.012, (E + PL) / 2], 0.008); };
  const windowAt = (x, z, w, h, n) => {                  // a frame, n panes with their own reflection, a sill
    kit.box("matte", 0x0c0f11, [w, 0.02, h], [x, 0.0, z]); const pw = w / n;
    for (let i = 0; i < n; i++) kit.box("glass", GLASS, [pw - 0.07, 0.012, h - 0.1], [x - w / 2 + (i + 0.5) * pw, -0.018, z], [0, 0, 0.012 * (rnd() - 0.5)]);
    for (let i = 0; i <= n; i++) kit.soft("paint", LIGHT, [0.06, 0.07, h + 0.06], [x - w / 2 + i * pw, -0.02, z], 0.006); for (const e of [-1, 1]) kit.soft("paint", LIGHT, [w + 0.06, 0.07, 0.06], [x, -0.02, z + e * h / 2], 0.006);
    kit.soft("steel", ZINC, [w + 0.2, 0.16, 0.025], [x, -0.07, z - h / 2 - 0.05], 0.005, [0.12, 0, 0]);
  };
  const lamp = (x, z) => { kit.soft("paint", TRIM, [0.09, 0.12, 0.09], [x, -0.05, z + 0.05], 0.01); kit.soft("paint", TRIM, [0.3, 0.2, 0.05], [x, -0.17, z], 0.012, [-0.35, 0, 0]); kit.box("matte", 0xe9ebe6, [0.25, 0.15, 0.008], [x, -0.18, z - 0.028], [-0.35, 0, 0]); };
  const smallDoor = (x) => {
    kit.box("paint", TRIM, [1.12, 0.08, 2.16], [x, -0.01, 1.08]); kit.soft("paint", LIGHT, [0.98, 0.05, 2.04], [x, -0.035, 1.05], 0.006); kit.box("glass", GLASS, [0.34, 0.012, 0.7], [x + 0.1, -0.063, 1.52]); for (const e of [-1, 1]) { kit.box("paint", TRIM, [0.025, 0.02, 0.75], [x + 0.1 + e * 0.18, -0.066, 1.52]); kit.box("paint", TRIM, [0.38, 0.02, 0.025], [x + 0.1, -0.066, 1.52 + e * 0.36]); }
    kit.box("steel", ZINC, [0.9, 0.008, 0.24], [x, -0.063, 0.17]); kit.soft("steel", ZINC, [0.04, 0.014, 0.2], [x - 0.42, -0.066, 1.02], 0.004); kit.rod("steel", ZINC, [x - 0.42, -0.06, 1.06], [x - 0.42, -0.115, 1.06], 0.01, 8); kit.rod("steel", ZINC, [x - 0.42, -0.115, 1.06], [x - 0.29, -0.115, 1.06], 0.01, 8); for (const z of [0.3, 1.05, 1.8]) kit.rod("steel", ZINC, [x + 0.5, -0.065, z - 0.05], [x + 0.5, -0.065, z + 0.05], 0.012, 8);
    kit.soft("matte", CONCRETE, [1.4, 0.8, 0.12], [x, -0.42, 0.05], 0.012); kit.box("matte", 0x24272a, [0.9, 0.5, 0.02], [x, -0.36, 0.115]);
    kit.box("steel", TRIM, [1.6, 0.8, 0.035], [x, -0.4, 2.46], [0.08, 0, 0]); for (const e of [-1, 1]) kit.rod("steel", ZINC, [x + e * 0.7, -0.02, 2.85], [x + e * 0.7, -0.72, 2.46], 0.011, 6);
  };
  // the gable toward the station: a sectional door between its rails, lamps, posts that keep cars off it, the meter cabinet
  face(Math.PI / 2, L / 2); plinth(W, [[-DOOR / 2 - 0.1, DOOR / 2 + 0.1]]); corner(W);
  kit.box("matte", DARK, [DOOR + 0.1, 0.02, DH + 0.04], [0, 0, DH / 2]);
  for (let i = 0; i < 8; i++) { const h = DH / 8, z = (i + 0.5) * h; kit.soft("paint", i % 3 ? 0xc3c7c6 : 0xbfc4c3, [DOOR - 0.04, 0.05, h - 0.008], [0, -0.03, z], 0.01);
    if (i === 4) for (let k = 0; k < 6; k++) { const x = (k - 2.5) * 0.9; kit.soft("matte", DARK, [0.7, 0.02, 0.36], [x, -0.058, z], 0.008); kit.box("glass", GLASS, [0.62, 0.012, 0.28], [x, -0.067, z]); } else for (const d of [-0.12, 0.12]) kit.box("matte", 0xa7acac, [DOOR - 0.06, 0.004, 0.012], [0, -0.0555, z + d]); }
  kit.box("matte", 0x101214, [DOOR, 0.07, 0.05], [0, -0.04, 0.025]); kit.soft("steel", ZINC, [0.22, 0.03, 0.05], [0, -0.07, 0.75], 0.008);
  for (const e of [-1, 1]) kit.soft("paint", TRIM, [0.16, 0.1, DH + 0.16], [e * (DOOR / 2 + 0.07), -0.03, DH / 2 + 0.08], 0.01); kit.soft("paint", TRIM, [DOOR + 0.3, 0.12, 0.18], [0, -0.035, DH + 0.09], 0.01);
  for (const e of [-1, 1]) { const x = e * (DOOR / 2 + 0.45); for (let k = 0; k < 5; k++) kit.rod("paint", k % 2 ? 0x1b1d1f : 0xd9ab12, [x, -0.6, 0.2 * k], [x, -0.6, 0.2 * (k + 1)], 0.07, 16); kit.add("paint", 0xd9ab12, new THREE.SphereGeometry(0.07, 14, 6, 0, 2 * Math.PI, 0, Math.PI / 2).rotateX(Math.PI / 2), [x, -0.6, 1]); lamp(e * 3.5, 4.55); }
  kit.soft("paint", 0x9aa19f, [0.8, 0.26, 1.25], [4.55, -0.15, 1.2], 0.012); for (const e of [-1, 1]) kit.soft("paint", 0xa3aaa8, [0.37, 0.02, 1.13], [4.55 + e * 0.19, -0.285, 1.2], 0.006); kit.soft("matte", DARK, [0.03, 0.02, 0.14], [4.52, -0.3, 1.2], 0.006); kit.rod("steel", ZINC, [4.35, -0.07, 1.8], [4.35, -0.07, 4.4], 0.022, 8); kit.rod("steel", ZINC, [4.45, -0.07, 1.8], [4.45, -0.07, 3.2], 0.016, 8);
  kit.soft("paint", 0xb3261e, [0.3, 0.2, 0.62], [-3.55, -0.12, 1.3], 0.02); kit.box("glass", GLASS, [0.18, 0.006, 0.4], [-3.55, -0.222, 1.33]);
  // the far gable: a door and a window
  face(-Math.PI / 2, L / 2); plinth(W, [[-3.56, -2.44]]); corner(W); smallDoor(-3); windowAt(2.2, 2.0, 2.4, 1.0, 3); lamp(-3, 3.2);
  // the upwind side, with the sign: small door, windows
  face(Math.PI, W / 2); plinth(L, [[-7.06, -5.94]]); corner(L); smallDoor(-6.5); windowAt(-3.9, 1.75, 2.2, 1.0, 3); windowAt(7.0, 1.75, 2.2, 1.0, 3); lamp(-6.5, 3.3); lamp(5.9, 4.2);
  // the downwind side: windows, the heat pump
  face(0, W / 2); plinth(L, []); corner(L); for (const x of [-6, -2, 2]) windowAt(x, 2.6, 2.2, 0.9, 3);
  kit.soft("paint", 0xd0d2ce, [1.05, 0.4, 1.3], [5.2, -0.42, 0.82], 0.02); for (const z of [0.52, 1.14]) { kit.rod("matte", 0x14171a, [5.1, -0.62, z], [5.1, -0.625, z], 0.27, 24); for (const k of [0.3, 0.6, 1]) kit.ring("steel", 0x8d9397, [5.1, -0.635, z], 0.27 * k, 0.005, [Math.PI / 2, 0, 0], 22, 4); } for (const x of [4.8, 5.6]) kit.soft("matte", CONCRETE, [0.14, 0.5, 0.16], [x, -0.42, 0.08], 0.01);

  // ---- what lies about: pallets, a reel of spare tether, bins, a bicycle ----
  face(Math.PI / 2, L / 2);
  const pallet = (x, y, z, a) => { const f = kit.frame; kit.frame = f.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationZ(a))); for (let i = 0; i < 7; i++) kit.box("matte", i % 2 ? WOOD : WOOD2, [1.2, 0.1, 0.022], [0, -0.35 + i * 0.1167, 0.133]); for (const dy of [-0.35, 0, 0.35]) { kit.box("matte", WOOD2, [1.2, 0.1, 0.022], [0, dy, 0.011]); for (const dx of [-0.53, 0, 0.53]) kit.box("matte", WOOD, [0.14, 0.1, 0.1], [dx, dy, 0.072]); } kit.frame = f; };
  kit.frame.multiply(new THREE.Matrix4().makeTranslation(-4.9, -0.75, 0)); for (let i = 0; i < 5; i++) pallet(0.03 * Math.sin(i * 2.3), 0.03 * Math.cos(i * 3.1), 0.144 * i, 0.02 * Math.sin(i * 5));
  { const z = 0.72 + 0.42; for (const e of [-1, 1]) { kit.rod("matte", WOOD, [e * 0.33, 0, z], [e * 0.37, 0, z], 0.42, 28); kit.ring("steel", 0x6d7377, [e * 0.375, 0, z], 0.12, 0.014, [0, Math.PI / 2, 0], 16, 5); for (let i = 0; i < 6; i++) { const a = i * 1.047; kit.rod("steel", ZINC, [e * 0.37, 0.3 * Math.cos(a), z + 0.3 * Math.sin(a)], [e * 0.385, 0.3 * Math.cos(a), z + 0.3 * Math.sin(a)], 0.014, 6); } } for (let i = 0; i < 22; i++) kit.ring("matte", i % 2 ? 0xbfc3bf : 0xb0b5b2, [-0.315 + i * 0.03, 0, z], 0.29, 0.016, [0, Math.PI / 2, 0], 20, 4); kit.rod("matte", 0xaeb3b0, [-0.32, 0, z], [0.32, 0, z], 0.29, 22); }
  face(Math.PI, W / 2);
  const bin = (x, lid) => { kit.add("matte", 0x3b4145, new THREE.CylinderGeometry(0.4, 0.33, 0.92, 4, 1).rotateY(Math.PI / 4).rotateX(Math.PI / 2), [x, -0.42, 0.55]); kit.soft("matte", lid, [0.6, 0.68, 0.06], [x, -0.42, 1.04], 0.015, [0.06, 0, 0]); kit.rod("matte", DARK, [x - 0.24, -0.12, 0.98], [x + 0.24, -0.12, 0.98], 0.016, 6); for (const e of [-1, 1]) kit.rod("matte", DARK, [x + e * 0.25, -0.14, 0.1], [x + e * 0.29, -0.14, 0.1], 0.1, 14); };
  bin(-8.1, 0x2b5d8c); bin(-7.45 - 1.35 + 0.02 + 0.0, 0x3f7a3c);
  { const f = kit.frame.clone(); kit.frame.multiply(new THREE.Matrix4().makeTranslation(-1.6, -0.34, 0).multiply(new THREE.Matrix4().makeRotationX(-0.12))); const T = 0x1f4d3a, r = 0.34, A = [-0.53, 0, r], B = [0.53, 0, r], bb = [-0.08, 0, 0.29], st = [-0.26, 0, 0.84], hd = [0.36, 0, 0.86];   // it leans on the wall
    for (const p of [A, B]) { kit.ring("matte", 0x17191b, p, r - 0.02, 0.019, [Math.PI / 2, 0, 0], 24, 5); kit.ring("steel", ZINC, p, r - 0.045, 0.008, [Math.PI / 2, 0, 0], 24, 3); kit.rod("steel", ZINC, [p[0], -0.05, r], [p[0], 0.05, r], 0.022, 8); for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; kit.rod("steel", 0xb9bec1, [p[0], 0.02 * (i % 2 ? 1 : -1), r], [p[0] + (r - 0.04) * Math.cos(a), 0, r + (r - 0.04) * Math.sin(a)], 0.0022, 3); } }
    for (const [a, b, q] of [[bb, st, 0.017], [bb, [0.4, 0, 0.7], 0.018], [st, hd, 0.016], [A, st, 0.009], [A, bb, 0.011], [hd, B, 0.013]]) kit.rod("paint", T, a, b, q, 8);
    kit.rod("steel", ZINC, st, [-0.3, 0, 0.96], 0.013, 8); kit.soft("matte", 0x15171a, [0.27, 0.15, 0.06], [-0.3, 0, 0.99], 0.02); kit.rod("steel", ZINC, hd, [0.33, 0, 1.03], 0.013, 8); kit.pipe("steel", ZINC, [[0.12, -0.29, 1.02], [0.3, -0.24, 1.06], [0.34, 0, 1.03], [0.3, 0.24, 1.06], [0.12, 0.29, 1.02]], 0.011, 4, 6);
    kit.ring("steel", 0x55595c, [-0.08, 0.04, 0.29], 0.09, 0.006, [Math.PI / 2, 0, 0], 18, 4); for (const e of [-1, 1]) { kit.rod("steel", ZINC, [-0.08, e * 0.06, 0.29], [-0.08 + e * 0.12, e * 0.07, 0.29 - e * 0.11], 0.009, 6); kit.soft("matte", DARK, [0.09, 0.07, 0.022], [-0.08 + e * 0.12, e * 0.11, 0.29 - e * 0.11], 0.006); } kit.box("steel", 0x3a3e41, [0.32, 0.12, 0.012], [-0.6, 0, 0.72]); kit.rod("steel", 0x3a3e41, [-0.6, 0.05, 0.72], A, 0.005, 5); kit.box("matte", 0x17191b, [0.5, 0.014, 0.09], [-0.32, 0.055, 0.32]);
    kit.frame = f; }
  kit.frame = null;
  group.add(...kit.meshes(mats));

  // ---- signs: boards on posts off the wall; the roof's is paint on the sheets ----
  const signM = new THREE.MeshStandardMaterial({ map: sign, roughness: 0.5, emissive: 0xffffff, emissiveMap: sign, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), side = makeKit();
  const board = (a, off, x, z, w, h) => { side.frame = new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeTranslation(x, -off, z)); side.soft("steel", ZINC, [w + 0.06, 0.05, h + 0.06], [0, -0.05, 0], 0.008); side.label("sign", [0, 0, 1, 1], [w, h], [0, -0.077, 0]); };
  board(Math.PI / 2, L / 2, 0, 5.18, 3.9, 1.14);
  onLook((look) => { signM.emissiveIntensity = look.sign; });
  group.add(...side.meshes({ steel: mats.steel, sign: signM }));
  if (roofSign) {
    const w = 10.5, h = w * roofSign.height / roofSign.width, c = document.createElement("canvas"); c.width = 2048; c.height = Math.round(2048 * h / w); const g = c.getContext("2d"); g.drawImage(roofSign, 0, 0, c.width, c.height);
    g.globalCompositeOperation = "destination-out"; for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(0,0,0,${0.3 * rnd()})`; g.fillRect(rnd() * c.width, rnd() * c.height, 1 + 3 * rnd(), 4 + 50 * rnd()); }           // worn by the weather, down the slope
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; const n = folds.clone(); n.repeat.set(w / 0.25, 1); n.needsUpdate = true;
    const p = V([[-w / 2, -h / 2, 0], [w / 2, -h / 2, 0], [w / 2, h / 2, 0], [-w / 2, h / 2, 0]], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 1, 2, 0, 2, 3]).translate(0, -rl / 2 - 0.05, 0.02).applyMatrix4(roofFrame(1));
    mesh(p, new THREE.MeshStandardMaterial({ map: t, normalMap: n, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, depthWrite: false }));
  }
  return { group };
}
