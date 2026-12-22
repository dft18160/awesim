// The battery the ground station charges, with its supply cable. Rendering only, no physics.
// Own axes: x along the front (to the right for someone facing it), the front faces -y, z up, its foot on the ground.
//   const battery = buildBattery({ logo, aniso });    logo: a canvas with the dark word mark
//   battery.group, battery.socket (Vector3, its own axes): where the cable plugs in
// 1.45 x 1.20 x 1.87 m, the size of a 60 to 75 kWh unit for building sites (length and height from a maker's page, the depth is an estimate).
import * as THREE from "three";
import { makeKit, yardMaterials } from "awesim/parts";

const LIGHT = 0xc9ccca, SHADE = 0xb3b7b6, INK = 0x2a2e33, ZINC = 0xa9aeb2, BLACK = 0x17191c, RED = 0xb3261e, BLUE = 0x2458a6, YELLOW = 0xe3b409, GREEN = 0x3f8f3a, BROWN = 0x6b4226, GREY = 0x80868a;

// one sheet of labels, 1024 x 1024: [x, y, w, h] as shares
const CELL = { danger: [0, 0, 0.25, 0.25], class9: [0.25, 0, 0.25, 0.25], screen: [0.5, 0, 0.5, 0.25], plate: [0, 0.25, 0.5, 0.25], logo: [0, 0.52, 1, 0.338], stop: [0.5, 0.25, 0.25, 0.25], amps: [0.75, 0.25, 0.25, 0.125] };
function labelSheet(logo, plate, aniso) {
  const c = document.createElement("canvas"); c.width = c.height = 1024; const g = c.getContext("2d"), font = (s, w = 600) => { g.font = `${w} ${s}px "Barlow Semi Condensed", sans-serif`; };
  const poly = (fill, ...p) => { g.fillStyle = fill; g.beginPath(); p.forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fill(); };
  // the yellow triangle with the voltage flash
  poly("#111", [128, 16], [250, 232], [6, 232]); poly("#f2c200", [128, 46], [224, 217], [32, 217]); poly("#111", [140, 82], [96, 158], [124, 158], [112, 206], [160, 136], [132, 136]);
  // the lithium battery diamond: stripes above, cells below
  poly("#fff", [384, 6], [506, 128], [384, 250], [262, 128]); g.save(); g.beginPath(); [[384, 22], [490, 128], [384, 234], [278, 128]].forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.strokeStyle = "#111"; g.lineWidth = 4; g.stroke(); g.clip();
  g.fillStyle = "#111"; for (let i = 0; i < 7; i++) g.fillRect(284 + i * 31, 10, 15, 112); for (let i = 0; i < 4; i++) g.fillRect(338 + i * 25, 152, 17, 32); g.restore(); font(34, 600); g.fillStyle = "#111"; g.textAlign = "center"; g.fillText("9", 384, 218);
  // the screen: charge and power
  g.fillStyle = "#0d1216"; g.fillRect(512, 0, 512, 256); g.textAlign = "left"; g.fillStyle = "#e9ecee"; font(30, 500); g.fillText("State of charge", 540, 50); font(84, 600); g.fillText("68 %", 540, 136); font(30, 500); g.fillText("Charging   12.4 kW", 540, 226);
  g.fillStyle = "#2b333a"; g.fillRect(540, 160, 456, 22); g.fillStyle = "#58c27d"; g.fillRect(540, 160, 310, 22);
  // the rating plate
  g.fillStyle = "#e6e8e7"; g.fillRect(0, 256, 512, 256); g.strokeStyle = "#555"; g.lineWidth = 3; g.strokeRect(10, 266, 492, 236); g.fillStyle = "#22262a"; plate.forEach((t, i) => { font(i ? 34 : 46, i ? 500 : 600); g.fillText(t, 30, 322 + i * 46); });
  // the logo
  const k = Math.min(1000 / logo.width, 330 / logo.height); g.drawImage(logo, 12, 538, logo.width * k, logo.height * k);
  g.fillStyle = "#e3b409"; g.beginPath(); g.arc(640, 384, 124, 0, 7); g.fill(); g.textAlign = "center"; g.fillStyle = "#111"; font(38, 600); g.fillText("EMERGENCY", 640, 300); g.fillText("STOP", 640, 494);
  g.fillStyle = "#e6e8e7"; g.fillRect(768, 256, 256, 128); g.fillStyle = "#22262a"; font(44, 600); g.fillText("400 V  63 A", 896, 336);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t;
}

// a red, blue or black round socket facing -y with its hinged cap, and one with a plug in it
function socket(kit, hex, [x, y, z], r) {
  kit.rod("matte", hex, [x, y, z], [x, y - 0.05, z], r, 18); kit.rod("matte", hex, [x, y - 0.05, z], [x, y - 0.068, z], r * 1.16, 18); kit.box("matte", hex, [r * 0.8, 0.03, 0.02], [x, y - 0.045, z + r * 1.2]);
}
function plug(kit, hex, [x, y, z], r) {                // it hangs at a slant
  kit.rod("matte", hex, [x, y, z], [x, y - 0.06, z], r * 1.12, 18); kit.rod("matte", 0xd8dad8, [x, y - 0.06, z], [x, y - 0.075, z], r * 1.15, 18); kit.rod("matte", hex, [x, y - 0.075, z], [x, y - 0.21, z - 0.035], r, 18, r * 0.72); kit.rod("matte", BLACK, [x, y - 0.21, z - 0.035], [x, y - 0.27, z - 0.055], r * 0.62, 14, r * 0.45);
  return new THREE.Vector3(x, y - 0.27, z - 0.055);
}
// the connections under a rain hood, w x h, facing -y with its back at y: the station's plug, spare sockets, the five single-core connectors
function connections(kit, [x, y, z], w, h) {
  kit.box("matte", 0x1f2327, [w, 0.012, h], [x, y, z]);
  for (const s of [-1, 1]) { kit.box("paint", INK, [0.022, 0.11, h], [x + s * w / 2, y - 0.05, z]); }
  kit.box("paint", INK, [w + 0.06, 0.17, 0.018], [x, y - 0.075, z + h / 2 + 0.012], [0.14, 0, 0]); kit.box("paint", INK, [w + 0.022, 0.11, 0.022], [x, y - 0.05, z - h / 2]);
  const top = z + h * 0.2, low = z - h * 0.24;
  const at = plug(kit, RED, [x - w * 0.3, y - 0.01, top - 0.02], 0.052);
  socket(kit, RED, [x - w * 0.02, y - 0.006, top], 0.045); for (const d of [0.21, 0.37]) socket(kit, BLUE, [x + w * d, y - 0.006, top], 0.034);
  [BROWN, BLACK, GREY, BLUE, GREEN].forEach((c, i) => { const px = x + w * (-0.36 + 0.18 * i); kit.rod("matte", c, [px, y, low], [px, y - 0.05, low], 0.034, 16); kit.rod("matte", 0x3a3f44, [px, y - 0.05, low], [px, y - 0.062, low], 0.029, 16); });
  return at;
}
// a cabinet door facing -y: a folded sheet with a gap round it, hinges on one side and a swing handle on the other
function door(kit, hex, w, h, [x, y, z], side = 1) {
  kit.box("matte", 0x202428, [w + 0.014, 0.006, h + 0.014], [x, y - 0.001, z]); kit.soft("paint", hex, [w, 0.03, h], [x, y - 0.017, z], 0.007);
  for (const d of [-0.4, 0, 0.4]) kit.rod("steel", ZINC, [x - side * (w / 2 + 0.004), y - 0.036, z + d * h - 0.05], [x - side * (w / 2 + 0.004), y - 0.036, z + d * h + 0.05], 0.011, 8);
  const hx = x + side * (w / 2 - 0.07); kit.soft("matte", BLACK, [0.042, 0.022, 0.24], [hx, y - 0.042, z], 0.008); kit.soft("matte", 0x33383d, [0.026, 0.024, 0.15], [hx, y - 0.056, z + 0.02], 0.008); kit.rod("steel", ZINC, [hx, y - 0.05, z - 0.09], [hx, y - 0.058, z - 0.09], 0.011, 10);
}
// a fan under its guard, facing up
function fan(kit, [x, y, z], r) {
  kit.rod("paint", INK, [x, y, z], [x, y, z + 0.05], r + 0.03, 24); kit.rod("matte", 0x0e1012, [x, y, z + 0.05], [x, y, z + 0.052], r, 24);
  for (let i = 0; i < 5; i++) kit.box("matte", 0x3a4046, [r * 0.86, 0.11, 0.004], [x + r * 0.48 * Math.cos(i * 1.2566), y + r * 0.48 * Math.sin(i * 1.2566), z + 0.058], [0.35, 0, i * 1.2566]);
  for (const k of [0.35, 0.68, 1]) kit.ring("steel", 0x8d9397, [x, y, z + 0.078], r * k, 0.004, [0, 0, 0], 24, 4); kit.rod("matte", 0x2b3035, [x, y, z + 0.05], [x, y, z + 0.08], r * 0.2, 12);
  for (const a of [0.4, 1.97]) kit.rod("steel", 0x8d9397, [x - r * Math.cos(a), y - r * Math.sin(a), z + 0.078], [x + r * Math.cos(a), y + r * Math.sin(a), z + 0.078], 0.004, 5);
}
const eye = (kit, [x, y, z]) => { kit.rod("steel", ZINC, [x, y, z], [x, y, z + 0.02], 0.028, 12); kit.ring("steel", ZINC, [x, y, z + 0.055], 0.03, 0.009, [Math.PI / 2, 0.5, 0], 16, 6); };
const beacon = (kit, [x, y, z]) => { kit.rod("matte", BLACK, [x, y, z], [x, y, z + 0.05], 0.04, 14); kit.rod("lamp", 0x9fe0b4, [x, y, z + 0.05], [x, y, z + 0.13], 0.034, 14); kit.rod("matte", BLACK, [x, y, z + 0.13], [x, y, z + 0.145], 0.037, 14); };
const stop = (kit, L, [x, y, z]) => { kit.label(L, CELL.stop, [0.13, 0.13], [x, y - 0.004, z]); kit.rod("matte", 0xd6d6d0, [x, y, z], [x, y - 0.03, z], 0.018, 12); kit.rod("matte", 0xc21d16, [x, y - 0.03, z], [x, y - 0.05, z], 0.032, 16); };

// a compact unit as rented for building sites: a canopy with folded edges on a dark base, a lifting beam on top. Returns where the plug's cable starts
function unit(kit) {
    const L = 1.45, W = 1.2, H = 1.8, z0 = 0.2, f = -W / 2;
    kit.soft("paint", INK, [L, W, z0], [0, 0, z0 / 2], 0.014); for (const x of [-0.34, 0.34]) for (const s of [-1, 1]) kit.box("matte", 0x0d0f11, [0.24, 0.01, 0.1], [x, s * (W / 2 + 0.001), 0.11]);
    for (const x of [-1, 1]) for (const y of [-1, 1]) kit.soft("matte", 0x15171a, [0.07, 0.07, 0.34], [x * (L / 2 - 0.02), y * (W / 2 - 0.02), 0.19], 0.014);     // rubber corners
    kit.soft("paint", LIGHT, [L - 0.03, W - 0.03, H - z0 - 0.02], [0, 0, z0 + (H - z0) / 2], 0.04); kit.soft("paint", INK, [L - 0.05, W - 0.05, 0.03], [0, 0, H + 0.003], 0.012);
    kit.soft("steel", ZINC, [0.7, 0.07, 0.05], [0, 0, H + 0.04], 0.008); kit.ring("steel", ZINC, [0, 0, H + 0.1], 0.05, 0.014, [Math.PI / 2, 0, 0], 20, 8); fan(kit, [-0.42, 0.25, H + 0.012], 0.15); fan(kit, [0.42, 0.25, H + 0.012], 0.15);
    const y = f + 0.013;
    door(kit, LIGHT, 0.6, 1.36, [-0.37, y, 1.02], -1); kit.louvre("paint", SHADE, 0.4, 0.4, [-0.36, y - 0.034, 0.66], 0.04, 0.018); kit.label("labels", CELL.danger, [0.14, 0.14], [-0.26, y - 0.036, 1.5]); kit.label("labels", CELL.class9, [0.13, 0.13], [-0.26, y - 0.036, 1.33]);
    kit.soft("matte", BLACK, [0.42, 0.03, 0.24], [0.33, y - 0.014, 1.5], 0.008); kit.label("screen", CELL.screen, [0.37, 0.185], [0.33, y - 0.0305, 1.5]); stop(kit, "labels", [0.18, y, 1.2]); kit.label("labels", CELL.plate, [0.24, 0.12], [0.44, y - 0.003, 1.2]);
    const at = connections(kit, [0.34, y - 0.002, 0.72], 0.62, 0.58);
    for (const s of [-1, 1]) { kit.frame = new THREE.Matrix4().makeTranslation(s * (L / 2 - 0.015), 0, 0).multiply(new THREE.Matrix4().makeRotationZ(s * Math.PI / 2)); kit.louvre("paint", SHADE, 0.7, 0.42, [0, -0.004, 0.62], 0.042, 0.022); kit.label("logo", CELL.logo, [0.78, 0.265], [0, -0.004, 1.35]); }
    kit.frame = null; beacon(kit, [0.62, -0.48, H + 0.01]);
    return at;
}
const PLATE = ["AWESim battery", "60 kWh   45 kW", "400 V 3N~ 50 Hz", "1.5 t   IP55"];

export function buildBattery({ logo, aniso = 4 }) {
  const kit = makeKit(), slab = makeKit(), group = new THREE.Group(), body = new THREE.Group(), at = unit(kit), sheet = labelSheet(logo, PLATE, aniso), top = 0.07;
  slab.soft("matte", 0xa5a299, [1.97, 1.97, 0.12], [0, 0, 0.01], 0.012);      // a concrete slab, as laid under heavy things on a field; its top at z = 0.07
  const onTop = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 };
  const labels = new THREE.MeshStandardMaterial({ map: sheet, roughness: 0.55, transparent: true, depthWrite: false, ...onTop });
  const mats = { ...yardMaterials(), labels, logo: labels, screen: new THREE.MeshStandardMaterial({ map: sheet, roughness: 0.2, emissive: 0xffffff, emissiveMap: sheet, emissiveIntensity: 0.55, ...onTop }) };
  body.add(...kit.meshes(mats)); body.position.z = top; group.add(body, ...slab.meshes(mats));
  return { group, socket: at.add(new THREE.Vector3(0, 0, top)) };
}

// The supply cable, from the station's plug to the battery's, lying on the ground with some slack. pts: world points between the two
export function buildCable(pts, material, r = 0.02) {
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, "centripetal"), 14 * pts.length, r, 8), material);
  m.castShadow = m.receiveShadow = true; return m;
}
