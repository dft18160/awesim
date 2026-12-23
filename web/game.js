// Rendering, input and HUD for the kite simulator. Physics lives in physics.js.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildScenery, SCENERY_LAYER } from "awesim/scenery";
import { buildStation, buildMast, ROPE_R } from "awesim/station";
import { buildKite } from "awesim/kite";
import { applyView, flyIn, pilotView, chaseView, sideView, topView, orbitView } from "awesim/views";
import { buildTether, buildTrail, buildOptimum, MAGENTA } from "awesim/trails";
import { buildWindow, buildStreamers } from "awesim/wind";
import { buildKcuCam } from "awesim/kcucam";
import { TIME, onLook, setTime } from "awesim/timeofday";
import { SHOTS, SHOW_WIND, SHAPE, pickShot } from "awesim/showcase";
import { buildNight } from "awesim/night";
import { buildRover } from "awesim/rover";
import { LESSONS } from "awesim/tutorial";
import { C3, PW, ptsOf, axText, minus, niceStep, subscr, hl, vl, DOTTED, DASHED, lineLab, dotAt, plotFrame, ticksOf, optNum, plotPower, boldRoom } from "awesim/plots";
import { buildReview } from "awesim/review";
import { flights, addFlight, removeFlight, clearFlights, flightDate, statusWord } from "awesim/flightlog";
import { buildRecorder, saveRecording, removeRecording, recording, recorded, dropOldest, clearRecordings, openRecording } from "awesim/recorder";
import { buildReplayBar } from "awesim/replay";

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);   // physics frame: z up, x downwind
const DATA = globalThis.KITE_DATA;
// The kite (web/kites/): the LEI-V3 (default), or with ?kite=ap2 | megawes a rigid-wing
// aircraft (experimental) with its own tether and ground station for the HUD, the plots
// and the limits; the V3's optimum (and its ghost) does not apply. The menu reloads the
// page with the kite chosen there.
const KITES = { v3: DATA, ap2: globalThis.AP2_DATA, megawes: globalThis.MEGAWES_DATA };
const KITE = (() => { const k = new URLSearchParams(location.search).get("kite"); return k && KITES[k] ? k : "v3"; })();
const PLANE = KITE === "v3" ? null : KITES[KITE];
const V3 = { ...DATA };                                // the V3's data as they are: it flies behind the menus on every page
if (PLANE) {
  const { linear_density, ...teth } = PLANE.tether;
  DATA.tether = { ...teth, density: linear_density / (Math.PI * (teth.diameter / 2) ** 2) };
  DATA.winch = { ...PLANE.winch };
  delete DATA.optimum;
}
// every kite in the same words, from its data: name, type, span, area, mass
function kiteFacts(k) {
  const d = KITES[k];
  if (!d) return null;
  if (k === "v3") {
    const ref = (d.coeffs6dof || {}).reference, rb = (d.coeffs6dof || {}).rigid_body;
    return { name: "V3", type: "soft wing", b: ref ? ref.b_ref : null, S: ref ? ref.S_ref : null, m: rb ? rb.mass : d.mass, extra: " with its KCU" };
  }
  return { name: k === "ap2" ? "Ampyx AP2" : "MegAWES", type: "rigid wing", b: d.b, S: d.S, m: d.mass, extra: "" };
}
const factsText = (f) => [f.b && `${f.b.toFixed(1)} m span`, f.S && `${f.S.toFixed(f.S < 100 ? 1 : 0)} m²`].filter(Boolean).join(", ");
const massText = (m) => m >= 1000 ? `${(m / 1000).toFixed(1)} t` : `${m.toFixed(1)} kg`;
// the aircraft's texts: menu, help, the tether span shown
const PLANE_TEXTS = {
  ap2: { short: "AP2", span: "flown", spanNote: "Malz 2019's flown cycle, est.", windDefault: 8,
         sub: "Aerodynamics, mass, inertia and tether from the published reference model of Malz et al. 2019, a rigid-body aircraft on the dynamic tether. The ground station is read off the paper's flown pumping cycle; parts are estimates. No optimum is known for the AP2.",
         winch: "Automatic winch (reel-out on the paper's flown force–speed line, reel-in at 8 m/s)",
         hard: "Hands off it flies trimmed for a few seconds, then spirals." },
  megawes: { short: "MegAWES", span: "MegAWES", spanNote: "MegAWES's reel-out end and retraction target", windDefault: 12,
         sub: "TU Delft's reference aircraft for a 3 MW system. Aerodynamics, mass, inertia, tether, winch and shape from the open-source MegAWES simulator (Apache-2.0), a rigid-body aircraft on the dynamic tether; parts are estimates. No optimum in AWESim yet.",
         winch: "Automatic winch as in MegAWES (reel-out T = 4C v², 0.5–1 MN; reel-in at 470 kN)",
         hard: "It is heavy and slow to answer: plan the turns early; the ailerons alone barely roll it." },
};
const PLANE_TEXT = PLANE_TEXTS[KITE] || null;
const { KiteSim, vec } = globalThis.KitePhysics;

// ---------------- scene ----------------
// The whole page is drawn at UI x its size (CSS zoom on the body, --ui in index.html;
// 06 visual identity step 45), the 3D view included: its CSS px are UI screen px, so
// it is sized in page px (pageW, pageH) and given UI x the device's pixels per CSS px.
// The View tab's UI scale sets it (setUI, remembered); &ui=1 shows it unscaled, to compare.
const UI_KEY = "awesim-ui", UI_MIN = 0.7, UI_MAX = 1.3, UI_STEP = 0.05;
const params0 = new URLSearchParams(location.search);
let UI = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui")) || 1;   // the default, 0.9
try { const v = +localStorage.getItem(UI_KEY); if (v >= UI_MIN && v <= UI_MAX) UI = v; } catch (e) { /* storage off */ }
if (params0.has("ui")) UI = +params0.get("ui") || 1;
document.documentElement.style.setProperty("--ui", UI);
const pageW = () => window.innerWidth / UI, pageH = () => window.innerHeight / UI;   // [page px] the window
const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });   // (stencil: the kite's shadow on the grass)
renderer.setPixelRatio(window.devicePixelRatio * UI);
// the 3D view: the whole window, or at layer 2 the part left of the sidebar (layoutView)
const SIDE_W = 380;                                    // [CSS px] the sidebar (layer 2)
// the sidebar's share of its width on screen: 0 out, 1 in; while it slides
// (from layoutView to the end of its CSS transition), read from where it is,
// so the view follows it frame by frame
let sideMoving = false, sideMoveTimer = null;
function sideFrac() {
  if (inMenu) return 0;
  if (!sideMoving) return sideOn() ? 1 : 0;
  const r = sideEl.getBoundingClientRect(), page = document.body.getBoundingClientRect();   // (one unit, whatever the zoom)
  return Math.min(1, Math.max(0, (page.right - r.left) / r.width));
}
const viewW = () => Math.round(pageW() - SIDE_W * sideFrac());
// the heads, rows and picture at 85 % with the sidebar (body.side-shrunk), but never while it slides:
// shrunk before it slides in, grown back once it has slid out (06 step 104). 0 full size, 1 at 85 %, eased over SHRINK_MS
const SHRINK_MS = 250;                                 // [ms] as index.html's .l2col transform transition
let shrinkTo = 0, shrinkFrom = 0, shrinkT0 = 0;
function shrinkFrac() {
  const t = Math.min(1, (performance.now() - shrinkT0) / SHRINK_MS), e = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
  return shrinkFrom + (shrinkTo - shrinkFrom) * e;
}
function setShrink(on, now) {
  const to = on ? 1 : 0;
  if (to !== shrinkTo) { shrinkFrom = now ? to : shrinkFrac(); shrinkTo = to; shrinkT0 = performance.now(); }
  else if (now) shrinkFrom = to;
  document.body.classList.toggle("side-shrunk", on);
}   // the view you see: left of the sidebar (the canvas is always full width)
renderer.setSize(pageW(), pageH());
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, pageW() / pageH(), 0.5, 9000);
camera.position.set(-20, 0, 2);

// the land, the sky and the light (scenery.js). Every material here is a MeshStandardMaterial, so the sky photo lights it too
await Promise.all([500, 600].map((w) => document.fonts.load(`${w} 40px "Barlow Semi Condensed"`))).catch(() => {});   // the battery's labels are drawn with them
onLook(() => { document.documentElement.dataset.tod = TIME; });   // the panels are less see-through after dark (index.html)
const scenery = buildScenery({ scene, renderer, camera, logo: await logoCanvas("#ffffff"), logoDark: await logoCanvas() });
// how much is drawn (the View tab, remembered; &quality=high|normal): High is for recording and fast computers
const QUALITY_KEY = "awesim-quality";
let quality = "normal";
try { if (localStorage.getItem(QUALITY_KEY) === "high") quality = "high"; } catch (e) { /* storage off */ }
if (params0.has("quality")) quality = params0.get("quality") === "high" ? "high" : "normal";
scenery.setQuality(quality);
function setQuality(q) {
  quality = q; scenery.setQuality(q);
  try { localStorage.setItem(QUALITY_KEY, q); } catch (e) { /* storage off */ }
}
// Everything the game will show is prepared once, before the first frame, under the veil. Shaders (the small programs that
// draw each material) are made by the browser's own threads if they are all asked for together and not used before they are
// done; asked for one by one, as things first show, each freezes the page. The sky lights every material and so is in every
// shader: the images come first, or all of them would be made twice.
let sceneryIn = false, ready = false;                  // its images are in (or took too long: play on plain colours); all is prepared
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function prepare() {
  const { images } = scenery; let got = 0;             // (loading: the bar on the veil, index.html)
  loading(0.45); for (const i of images) i.then(() => loading(0.45 + 0.2 * ++got / images.length), () => {});
  await Promise.race([scenery.ready, pause(20000)]).catch((e) => console.error("scenery:", e));
  sceneryIn = true;
  try {
    renderer.compile(scene, camera);
    await pause(0); buildCards(); cards.r.compile(cards.sc, cards.cam);
    const programs = [...renderer.info.programs, ...cards.r.info.programs], t0 = performance.now();
    for (let n = 0; n < programs.length && performance.now() - t0 < 20000; await pause(20)) { n = programs.filter((p) => p.isReady()).length; loading(0.65 + 0.3 * n / programs.length); }
    loading(1);
    // one picture with everything in it: hands the shapes and the last images to the graphics card
    const hidden = [], culled = [];
    scene.traverse((o) => { if (!o.visible && !o.isLight) { hidden.push(o); o.visible = true; } if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
    renderer.shadowMap.needsUpdate = true;
    try { renderer.render(scene, camera); } finally { for (const o of hidden) o.visible = false; for (const o of culled) o.frustumCulled = true; }
    await pause(0); warmCards();
  } catch (e) { console.error("prepare:", e); }        // (then things are prepared as they first show)
  ready = true;
}
const litMat = (o) => new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, ...o });

// a logo in one flat colour, from the page's own drawing (the word mark, or TU Delft's): a canvas for textures, filled as soon as the drawing is decoded
function logoCanvas(color, id = "logo-src", w = 1160, h = 392) {
  const c = document.createElement("canvas"), svg = document.getElementById(id).content.firstElementChild.cloneNode(true), img = new Image();
  c.width = w; c.height = h; svg.setAttribute("width", c.width); svg.setAttribute("height", c.height);
  img.src = "data:image/svg+xml," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  const ready = img.decode().then(() => {
    const g = c.getContext("2d"); g.drawImage(img, 0, 0, c.width, c.height);
    if (color) { g.globalCompositeOperation = "source-in"; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height); }
  });
  return ready.then(() => c);
}

// ground station (station.js, issue 17): the simulation only knows the origin; the rest is drawn
const station = buildStation({ scene, renderer, tether: DATA.tether, logo: await logoCanvas("#ffffff"), tud: await logoCanvas("#ffffff", "tud-src", 1030, 410) });
const groundStation = station.group;

// windsock ahead-left of the pilot, in the default view: points downwind (+x).
// It stands upwind of the station, where the V3's tether can't reach it: that
// went at most 73 deg to the side in test flights. Only an aircraft can bring
// its tether there, by flying right round the station.
// Like a real one it inflates stripe by stripe, after the aviation standard:
// five stripes (orange at both ends), stripe n full at 3n kt, straight out at
// 15 kt, so the number of stripes up reads the wind. The sock sees the profile's
// wind at its height (the V3's wind is set at 6 m, so there it is the set wind).
// Built like a real one: a rigid hoop at the mouth, hung from a swivel at the
// pole top by four strings, and a fabric tube behind it (one mesh, bent along a
// smooth curve each frame, so it never kinks; limp fabric flattens and wrinkles).
const SOCK_AT = [-3.6, 2.6];                               // [m] where the mast stands: also clear of the battery (scenery.js) and its cable
const SOCK_POLE = 6, SOCK_LEN = 2.4, SOCK_BANDS = 5;        // [m] pole height, fabric length; stripes
const SOCK_R = 0.42, SOCK_R_TIP = 0.14, POLE_R = 0.06;      // [m] hoop (mouth), tip, pole radius
const SOCK_LINE = 0.55;                                     // [m] swivel to the hoop's centre (the strings' reach)
const KNOT = 0.5144;                                        // [m/s]
const SOCK_U0 = 0, SOCK_FULL_WIND = 15 * KNOT;              // [m/s] the first stripe starts to lift; all up (15 kt = 7.7 m/s)
const SOCK_HANG = 1.45, SOCK_UP = 0.04;                     // [rad] below level: limp fabric, lifted fabric
const SOCK_EASE = 0.5;                                      // [s] time constant: the bands ease to a new wind
// limp, the hoop hangs until its rim rests on the pole: SOCK_LINE cos p - SOCK_R sin p = POLE_R
const SOCK_HOOP_HANG = (() => { let lo = 0, hi = Math.PI / 2;
  for (let i = 0; i < 40; i++) { const p = (lo + hi) / 2; if (SOCK_LINE * Math.cos(p) - SOCK_R * Math.sin(p) > POLE_R + 0.005) lo = p; else hi = p; }
  return lo; })();
const sockPole = buildMast(SOCK_POLE); sockPole.position.set(...SOCK_AT, 0); scene.add(sockPole);   // the mast (station.js)
const windsock = new THREE.Group();                         // the swivel at the pole top; world-aligned axes
windsock.position.set(...SOCK_AT, SOCK_POLE); scene.add(windsock);
const sockSwivel = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 24), litMat({ color: 0xa8adb1, roughness: 0.5, metalness: 0.75 }));
sockSwivel.rotation.x = Math.PI / 2; windsock.add(sockSwivel);
const sockHoop = new THREE.Mesh(new THREE.TorusGeometry(SOCK_R, 0.014, 10, 48), litMat({ color: 0xa8adb1, roughness: 0.5, metalness: 0.75 }));
windsock.add(sockHoop);
const sockStrings = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(8 * 3), 3)),
  new THREE.LineBasicMaterial({ color: 0x55595e }));
sockStrings.frustumCulled = false; windsock.add(sockStrings);
// the fabric: SOCK_RINGS rings of SOCK_SEG + 1 vertices (the seam doubled for the stripes' texture)
const SOCK_RINGS = 25, SOCK_SEG = 16;
const sockTex = (() => {                                    // the stripes along the tube, orange first, on woven cloth with stitched seams
  const W = 256, H = 512, band = H / SOCK_BANDS, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"), fill = (color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  for (let i = 0; i < SOCK_BANDS; i++) fill(i % 2 ? "#f1efea" : "#f0601a", 0, i * band, W, band);
  for (let x = 0; x < W; x += 4) fill("rgba(0,0,0,0.07)", x, 0, 1, H);                       // the weave
  for (let y = 0; y < H; y += 4) fill("rgba(0,0,0,0.07)", 0, y, W, 1);
  for (let i = 1; i < SOCK_BANDS; i++) {                                                     // between the bands: the seam and its stitches
    fill("rgba(60,40,30,0.45)", 0, i * band - 1.5, W, 3);
    for (let x = 0; x < W; x += 8) fill("rgba(255,255,255,0.35)", x, i * band + 3, 4, 1.5);
  }
  fill("#c9c6bf", 0, 0, W, 10); fill("rgba(60,40,30,0.4)", 0, H - 10, W, 10); fill("rgba(60,40,30,0.3)", 126, 0, 3, H);   // the hems and the seam along it
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;                      // canvas colours are sRGB, like the material colours elsewhere
  return t;
})();
const sockGeom = new THREE.BufferGeometry();
{
  const nv = SOCK_RINGS * (SOCK_SEG + 1), uv = new Float32Array(nv * 2), idx = [];
  for (let k = 0; k < SOCK_RINGS; k++) for (let j = 0; j <= SOCK_SEG; j++) {
    const v = k * (SOCK_SEG + 1) + j; uv[2 * v] = j / SOCK_SEG; uv[2 * v + 1] = 1 - k / (SOCK_RINGS - 1);
    if (k < SOCK_RINGS - 1 && j < SOCK_SEG) { const n = v + SOCK_SEG + 1; idx.push(v, n, v + 1, v + 1, n, n + 1); }
  }
  sockGeom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
  sockGeom.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
  sockGeom.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  sockGeom.setIndex(idx);
}
// (it glows a little in its own colours: daylight through the cloth)
const sockFabric = new THREE.Mesh(sockGeom, litMat({ map: sockTex, side: THREE.DoubleSide, roughness: 0.85, emissive: 0xffffff, emissiveMap: sockTex }));
onLook((look) => { sockFabric.material.emissiveIntensity = look.cloth; });
sockFabric.frustumCulled = false; windsock.add(sockFabric);
const sockLift = new Array(SOCK_BANDS).fill(0);             // per band: 0 limp .. 1 lifted (eased)
let sockTime = 0;                                           // [s] the flutter's clock
// The wind the sock sees [m/s]: the profile's at its height. The one place to
// add gusts and turbulence (#15, #16) later; the sock then follows them by itself.
function sockWind() { return globalThis.KitePhysics.windSpeed(sim.cmd.windRef, SOCK_POLE); }
// the direction at pitch p (below level) and yaw y (to the side), and the two
// axes across it: side (stays near the world's y) and n (up when level, downwind when hanging)
function sockFrame(p, y) {
  const t = new THREE.Vector3(Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), -Math.sin(p));
  const side = new THREE.Vector3(0, 1, 0).addScaledVector(t, -t.y).normalize();
  return { t, side, n: new THREE.Vector3().crossVectors(t, side) };
}
function updateWindsock(dt) {
  const u = sockWind(), step = (SOCK_FULL_WIND - SOCK_U0) / SOCK_BANDS;
  const k = 1 - Math.exp(-dt / SOCK_EASE);                  // the share of the way to the target this frame
  sockTime += dt;
  // flutter: faster and larger with the wind, a wave running down the sock (each
  // band a little behind the one before), larger at the tail, none on a limp band
  const w = 2 * Math.PI * (0.6 + 0.25 * u), amp = 0.03 + 0.05 * Math.min(u / 12, 1);
  // control points along the fabric (arc length s): the hoop at 0, the band centres
  const cs = [0], cp = [], cy = [], cl = [1];
  for (let i = 0; i < SOCK_BANDS; i++) {
    const x = THREE.MathUtils.clamp((u - SOCK_U0 - i * step) / step, 0, 1);
    sockLift[i] += (x * x * (3 - 2 * x) - sockLift[i]) * k;   // smoothstep: eases in and out of the band's step
    const lift = sockLift[i], a = amp * lift * (0.4 + 0.6 * i / (SOCK_BANDS - 1));
    cs.push((i + 0.5) * SOCK_LEN / SOCK_BANDS); cl.push(lift);
    cp[i + 1] = SOCK_HANG + (SOCK_UP - SOCK_HANG) * lift + a * Math.sin(w * sockTime - 0.9 * i);
    cy[i + 1] = 0.8 * a * Math.sin(1.3 * w * sockTime - 0.9 * i + 1.7);
  }
  // the hoop: the first band's lift and flutter, but limp only down to where its rim meets the pole
  const a0 = amp * sockLift[0] * 0.3;
  cp[0] = SOCK_HOOP_HANG + (SOCK_UP - SOCK_HOOP_HANG) * sockLift[0] + a0 * Math.sin(w * sockTime + 0.9);
  cy[0] = 0.8 * a0 * Math.sin(1.3 * w * sockTime + 2.6);
  const at = (arr, s) => { let i = 0; while (i < cs.length - 2 && s > cs[i + 1]) i++;
    const f = THREE.MathUtils.clamp((s - cs[i]) / (cs[i + 1] - cs[i]), 0, 1); return arr[i] + (arr[i + 1] - arr[i]) * f; };
  const h = sockFrame(cp[0], cy[0]), c = h.t.clone().multiplyScalar(SOCK_LINE);   // the hoop's centre
  sockHoop.position.copy(c); sockHoop.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), h.t);
  const sp = sockStrings.geometry.attributes.position;
  for (let q = 0; q < 4; q++) {                             // four strings: the swivel to the hoop's rim
    const th = Math.PI / 4 + q * Math.PI / 2;
    const r = c.clone().addScaledVector(h.side, SOCK_R * Math.cos(th)).addScaledVector(h.n, SOCK_R * Math.sin(th));
    sp.setXYZ(2 * q, 0, 0, 0); sp.setXYZ(2 * q + 1, r.x, r.y, r.z);
  }
  sp.needsUpdate = true;
  // the fabric: rings along the curve from the hoop; round where full, a flat
  // wrinkled sleeve where limp (it stays open right behind the hoop)
  const pos = sockGeom.attributes.position, nor = sockGeom.attributes.normal, ds = SOCK_LEN / (SOCK_RINGS - 1);
  const p = c.clone();
  for (let kk = 0; kk < SOCK_RINGS; kk++) {
    const s = kk * ds;
    if (kk > 0) { const m = sockFrame(at(cp, s - ds / 2), at(cy, s - ds / 2)); p.addScaledVector(m.t, ds); }
    const fr = sockFrame(at(cp, s), at(cy, s));
    const full = Math.max(at(cl, s), 1 - s / 0.3), r = SOCK_R + (SOCK_R_TIP - SOCK_R) * s / SOCK_LEN;
    const ra = r * (1 + 0.35 * (1 - full)), rb = r * (0.15 + 0.85 * full);   // across: wider and flatter when limp
    for (let j = 0; j <= SOCK_SEG; j++) {
      const th = 2 * Math.PI * j / SOCK_SEG, wr = 1 + 0.12 * (1 - full) * Math.sin(5 * th + 9 * s);   // wrinkles
      const ca = Math.cos(th), sa = Math.sin(th), v = kk * (SOCK_SEG + 1) + j;
      pos.setXYZ(v, p.x + wr * (ra * ca * fr.side.x + rb * sa * fr.n.x), p.y + wr * (ra * ca * fr.side.y + rb * sa * fr.n.y), p.z + wr * (ra * ca * fr.side.z + rb * sa * fr.n.z));
      const nn = fr.side.clone().multiplyScalar(rb * ca).addScaledVector(fr.n, ra * sa).normalize();   // the ellipse's normal
      nor.setXYZ(v, nn.x, nn.y, nn.z);
    }
  }
  pos.needsUpdate = true; nor.needsUpdate = true;
}

// the sun's soft shadows on the windsock (the station sets its own)
for (const g of [windsock, sockPole]) g.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });

const DEG = Math.PI / 180;
// ---------------- kite model (kite.js: deformed shapes from the ROM identification sweep) ----------------
// DATA.shapes: the coupled VSM + wireframe states on a (u_p, u_s) grid, every
// node in the kite frame (KCU at the origin, z along the bridle resultant,
// x leading -> trailing edge).
const SH = DATA.shapes;
const kiteModel = buildKite({ shapes: SH, logo: await logoCanvas() });
const kite = kiteModel.group;
scene.add(kite);

// tether (sags when slack), as thick as the rope in the station; from far away a faint line of one pixel (trails.js)
// After a break: two pieces, the drum's and the one the kite carries off.
const TETHER_N = 120;   // smooth curve through the physics nodes
const tetherPoints = new Float32Array(3 * TETHER_N);
function makeTetherLine() {
  const line = buildTether({ max: TETHER_N, diameter: 2 * ROPE_R });
  scene.add(line.mesh);
  return line;
}
const tether = makeTetherLine(), tetherTop = makeTetherLine();
function drawTether(line, nodes, start) {   // start: optional point to draw from instead of nodes[0]
  line.mesh.visible = nodes.length >= 2;
  if (!line.mesh.visible) return;
  const pts = new THREE.CatmullRomCurve3(nodes.map((n) => V(n))).getSpacedPoints(TETHER_N - 1);
  // moving the start: shift each point by (start - first point), fading linearly to zero at the kite,
  // so a straight tether stays straight and the kite end stays put
  const shift = start ? V(start).sub(pts[0]) : null;
  pts.forEach((q, i) => {
    if (shift) q.addScaledVector(shift, 1 - i / (pts.length - 1));   // the points are evenly spaced along the curve
    q.toArray(tetherPoints, 3 * i);
  });
  line.set(tetherPoints, TETHER_N);
}

// the path flown; like all guides in the sky it is left out of the drum view (the scenery's layer)
const outOfDrumView = (group) => { group.traverse((m) => m.layers.set(SCENERY_LAYER)); scene.add(group); };
const windWindow = await buildWindow();                  // the grid near the kite (wind.js)
outOfDrumView(windWindow.group);
const trail = buildTrail();
outOfDrumView(trail.group);

// ---------------- ghost: AWETrim's optimal cycle at the nearest optimised wind ----------------
// The path (reel-out magenta, reel-in violet) in its zone, and a ghost kite that flies it in
// real time, restarted at each of the player's reel-out starts. Two choices: how much of the path shows (O: a few
// seconds of it around the kite, all of it, none) and the ghost (G). The short path runs from just behind the ghost to ahead of it, or of the player's own kite without one.
const GHOSTS = DATA.optimum?.ghost || [];
const PATH_TEXT = { part: "Partial", full: "Full", none: "None" }, PATHS = Object.keys(PATH_TEXT);
const PATH_AHEAD = 7;                                  // [s] of the path that "Partial" shows, fading out over the second half ...
const PATH_BEHIND = 5;                                 // [s] ... and behind the kite, fading over the older half: the part just flown, to see how well it was followed
let pathShow = "part", ghostOn = false, ghostIdx = -1, ghostT0 = 0, ghostPhase = null;
const optimum = buildOptimum({ ghost: kiteModel.ghost(MAGENTA, 0.34) });
outOfDrumView(optimum.group);
function ghostWindIndex(w) {
  let best = -1, dBest = Infinity;
  V3.optimum.wind.forEach((ww, k) => { if (Math.abs(ww - w) < dBest) { dBest = Math.abs(ww - w); best = k; } });
  return best;
}
function updateGhost(o) {
  const show = (ghostOn || pathShow !== "none") && GHOSTS.length > 0 && !inMenu && skyK > 0 && gridK > 0;
  optimum.group.visible = show;
  if (!show) return;
  const k = ghostWindIndex(sim.cmd.windRef);
  if (k !== ghostIdx) { ghostIdx = k; optimum.set(GHOSTS[k]); }
  // restart the ghost when the player's reel-out starts
  const ph = o.launching ? null : o.phase;
  if (replay) ghostT0 = replay.rec.reelOut(o.t);
  else if (ph === "out" && ghostPhase !== "out") ghostT0 = o.t;
  ghostPhase = ph;
  const g = GHOSTS[k], n = g.out.length;
  const f = (((o.t - ghostT0) / g.dt) % n + n) % n;
  optimum.at(f);
  optimum.show({ path: pathShow !== "none", ghost: ghostOn });
  if (pathShow === "part") optimum.piece(ghostOn ? f : optimum.near(V(sim.nodes.at(-1)), V(o.heading), o.phase !== "in"), PATH_AHEAD / g.dt, PATH_BEHIND / g.dt);
  else optimum.piece(0, 0);
}
const nextPath = (d = 1) => PATHS[(PATHS.indexOf(pathShow) + d + PATHS.length) % PATHS.length];
function toggleGhost() { if (!GHOSTS.length) return; ghostOn = !ghostOn; keyNote("G", ghostOn ? "Ghost on" : "Ghost off"); }
function stepPath() { if (!GHOSTS.length) return; pathShow = nextPath(); keyNote("O", `Optimum path: ${PATH_TEXT[pathShow].toLowerCase()}`); }

// the tether span shown: AWETrim's optimum (V3), the aircraft's reference cycle (no optimum known)
const SPAN = PLANE ? PLANE_TEXT.span : "recommended";
// ---------------- aircraft (body axes FRD: x forward, y starboard, z down) ----------------
// AP2: simple boxes, the surfaces on their hinges; MegAWES: its own mesh (below)
// Visual sizes: span, chord and areas from AP2_DATA, the rest a guess. Surfaces
// turn about their hinges: + = trailing edge down (elevator), the right aileron
// up / left down (+aileron), the rudder trailing edge to port (+rudder).
const plane = new THREE.Group();
const ap2Surf = {};
// (built by functions, so the Flight setup cards can draw every aircraft, not only the one flown)
function buildAp2(plane, A, ap2Surf) {
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x30363c, roughness: 0.5 }), accent = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.6 });
  const box = (sx, sy, sz, mat, x = 0, y = 0, z = 0, parent = plane) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); parent.add(m); return m; };
  // a control surface: hinge at (x, y, z), chord cs behind it
  const surface = (sx, sy, sz, mat, x, y, z) => {
    const g = new THREE.Group(); g.position.set(x, y, z); plane.add(g);
    box(sx, sy, sz, mat, -sx / 2, 0, 0, g); return g; };
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.07, 3.2, 16), dark);
  fus.rotation.z = Math.PI / 2; fus.position.set(-0.55, 0, 0); plane.add(fus);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 10), dark); nose.position.set(1.05, 0, 0); plane.add(nose);
  const ca = 0.2 * A.c, cw = A.c - ca;                                  // aileron chord, wing box chord
  box(cw, A.b, 0.06, white, 0.15, 0, -0.08);                            // wing
  box(cw, 0.08, 0.07, accent, 0.15, A.b / 2, -0.08);                    // tips
  box(cw, 0.08, 0.07, accent, 0.15, -A.b / 2, -0.08);
  const hinge = 0.15 - cw / 2;
  box(ca, A.b * 0.5, 0.04, white, hinge - ca / 2, 0, -0.08);            // inboard trailing edge (flaps, fixed)
  ap2Surf.ar = surface(ca, A.b * 0.25, 0.04, accent, hinge, A.b * 0.375, -0.08);
  ap2Surf.al = surface(ca, A.b * 0.25, 0.04, accent, hinge, -A.b * 0.375, -0.08);
  box(0.25, 1.6, 0.04, white, -1.95, 0, 0);                             // horizontal tail
  ap2Surf.e = surface(0.15, 1.6, 0.03, accent, -2.075, 0, 0);
  box(0.3, 0.04, 0.55, white, -1.95, 0, -0.3);                          // fin (up: -z)
  ap2Surf.r = surface(0.15, 0.03, 0.55, accent, -2.1, 0, -0.3);
}
// MegAWES: its mesh (plane_image.mat, scaled to the span), about the CoM; the
// surfaces are not separate parts of it
function buildMegawes(plane, M) {
  const g = new THREE.BufferGeometry(), v = Float32Array.from(M.mesh.v);
  for (let i = 0; i < v.length; i += 3) for (let k = 0; k < 3; k++) v[i + k] -= M.cog[k];
  g.setAttribute("position", new THREE.BufferAttribute(v, 3)); g.setIndex(M.mesh.f); g.computeVertexNormals();
  plane.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6, side: THREE.DoubleSide, flatShading: true })));
}
if (PLANE) {
  if (KITE === "ap2") buildAp2(plane, PLANE, ap2Surf); else buildMegawes(plane, PLANE);
  scene.add(plane);
}
function updatePlane(o) {
  if (!o.surf || !ap2Surf.ar) return;
  const [da, de, dr] = o.surf;
  ap2Surf.ar.rotation.y = -da; ap2Surf.al.rotation.y = da; ap2Surf.e.rotation.y = de; ap2Surf.r.rotation.z = dr;
}

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
// the aileron as the aircraft gives it: in degrees, or normalised (MegAWES, +-1)
scenery.shadowOf(kite); if (PLANE) scenery.shadowOf(plane);
// the launch rover (rover.js, issue 21): holds the soft kite before a ground launch, so in free flight only
const rover = PLANE ? null : buildRover({ kiteModel, logo: await logoCanvas("#ffffff") });
const RELEASE_BY = 0.3, RELEASE_MIN = 0.6;             // [s] the arms are down this long before the count is over; and take at least this long
const POLE_IN = 1.6, ROVER_FADE = 3;                   // [s] after the launch
let roverK = 0, roverUp = null, roverDone = null;      // the release, 0 to 1; [s] when the KCU was clear of its platform, when the launch was over
let roverNew = false;                                  // a flight has just been set up: the rover isn't placed yet
if (rover) scene.add(rover.group);
function placeRover() {
  const first = !rover.built;
  rover.place();
  if (first) { outOfDrumView(rover.group); rover.shade = scenery.shadowOf(rover.group); }
}
function updateRover(o, dt) {
  if (!rover) return;
  if (roverNew) {
    roverNew = false; roverK = 0; roverUp = roverDone = null;
    if (!inMenu && o.launching) placeRover(); else rover.group.visible = false;
  }
  if (replay) {                                        // by the recording's times: it may go back
    if (!replay.rover) return;
    const after = (t0) => t0 === null ? -Infinity : o.t - t0;
    rover.leave(THREE.MathUtils.clamp(after(replay.rec.airborne) / POLE_IN, 0, 1), THREE.MathUtils.clamp((after(replay.rec.launched) - 1) / ROVER_FADE, 0, 1));
  } else if (rover.group.visible) {
    // the release runs over the 3, 2, 1 of a flight that hasn't started; the kite only moves once it is over
    const left = (countEnd - performance.now()) / 1000, to = sim.t > 0.02 ? 1 : counting() ? THREE.MathUtils.clamp((COUNT - left) / (COUNT - RELEASE_BY), 0, 1) : 0;
    roverK += THREE.MathUtils.clamp(to - roverK, -dt / RELEASE_MIN, dt / RELEASE_MIN);
    rover.release(roverK);
    // then, in flight time (a pause holds it), the pole pulls in and the rover fades out
    if (roverUp === null && sim.pos[2] > 4) roverUp = o.t;
    if (roverDone === null && !o.launching) roverDone = o.t;
    rover.leave(roverUp === null ? 0 : Math.min(1, (o.t - roverUp) / POLE_IN), roverDone === null ? 0 : THREE.MathUtils.clamp((o.t - roverDone - 1) / ROVER_FADE, 0, 1));
  }
  rover.update();
}

// ---------------- simulation ----------------
// kite model: the rigid-body 6-DOF kite by default (needs KITE_DATA.coeffs6dof);
// ?model=rom flies AWETrim's reduced-order point-mass model instead
const MODEL = (() => {
  if (PLANE) return KITE;
  const m = new URLSearchParams(location.search).get("model");
  if (m === "rom") return "rom";
  if (!DATA.coeffs6dof) { console.warn("the kite data has no coeffs6dof: flying the ROM"); return "rom"; }
  return "6dof";
})();
// &rigid=NAME: a mass variant of the 6-DOF kite, the same aerodynamic tables with the
// rigid body of KITE_DATA.rigid_body_variants[NAME] (flown2019: the 2019 flights' 22 kg KCU;
// the default is system.yaml's 8.4 kg KCU, as the ROM, the optimum and the ghost)
(() => {
  const name = new URLSearchParams(location.search).get("rigid");
  if (!name || !DATA.coeffs6dof) return;
  const variant = (DATA.rigid_body_variants || {})[name];
  if (variant) DATA.coeffs6dof.rigid_body = variant;
  else console.warn(`&rigid=${name}: no such rigid_body_variants entry, flying the file's rigid body`);
})();
const runSim = new KiteSim(DATA, { windRef: PLANE_TEXT ? PLANE_TEXT.windDefault : 8, launch: true, model: MODEL });
const showSim = new KiteSim(V3, { windRef: SHOW_WIND, launch: true, model: PLANE ? "6dof" : MODEL });   // the V3 behind the menus
let sim = runSim;                                      // the one that is drawn
// which craft that is: the page's, or behind the menus always the soft kite
const softKite = () => !PLANE || sim === showSim;
function showFlyer() { kite.visible = softKite(); plane.visible = !kite.visible; }
showFlyer();
let paused = false, leaveAsk = false, camMode = 0;       // leaveAsk: Esc mid-run, the "Leave this run?" card (06 step 107); camMode: the Pilot view
// game modes: the winch is automatic in both (force curve on the reel-out,
// tension on the reel-in, trip after a break); the player holds Space to reel
// in and releases it to reel out. "easy" = the depower is automatic too,
// "hard" = the depower is the player's (↑/↓).
let mode = "easy", inMenu = true;
let replay = null;                                     // a recorded flight being watched (startReplay); null: none
let viewBuilt = false;                                 // layoutView needs the sidebar and the drum inset, built further down
const CAM_MODES = ["pilot", "chase", "side", "top", "orbit"];
let firstFrame = true, zbCentre = [0, 0, 1];
// the camera's distances scale with the aircraft (MegAWES: ~5x the V3's span)
const VIEW = PLANE ? Math.max(1, PLANE.b / 8.3) : 1;
// the wind's streamers (wind.js): the air they fill grows with the tether, the ones round the kite with its span
const V3_TETHER = 415;                                 // [m] what their sizes were chosen for
const streamers = buildStreamers({ airScale: Math.max(1, DATA.tether.length_max / V3_TETHER), kiteScale: VIEW });
outOfDrumView(streamers.group);
const windAt = (z) => globalThis.KitePhysics.windSpeed(sim.cmd.windRef, z);
const views = { pilot: pilotView(), chase: chaseView(VIEW), side: sideView(), top: topView(), orbit: orbitView() };   // the cameras (views.js)
const seenBox = new THREE.Box3();
// Free look: dragging in the picture turns the camera round the kite (in the Orbit view round the whole system), scrolling
// zooms; C goes back to the views. OrbitControls moves a camera of its own, and the picture takes its place from there.
const lookCam = new THREE.PerspectiveCamera(50, 1, 0.5, 9000), canvas3d = renderer.domElement;
const orbit = new OrbitControls(lookCam, canvas3d);
Object.assign(orbit, { enablePan: false, minDistance: 8 * VIEW, maxDistance: 1500, maxPolarAngle: 0.97 * Math.PI });
let freeLook = false, press = null;                    // press: where the mouse went down, until it has moved far enough to be a drag
const pivot = new THREE.Vector3();                     // what the free look turns round
const canLook = () => !inMenu && !flying();
function startLook() {
  freeLook = true; press = null;
  startGlide(0.4);
  lookCam.position.copy(camera.position); lookCam.fov = camera.fov; orbit.target.copy(pivot);
}
canvas3d.addEventListener("pointerdown", (e) => { press = canLook() && !freeLook && e.button === 0 ? [e.clientX, e.clientY] : null; });
window.addEventListener("pointermove", (e) => { if (press && Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 4) startLook(); }, true);   // (before OrbitControls hears of it)
window.addEventListener("pointerup", () => { press = null; });
canvas3d.addEventListener("wheel", () => { if (canLook() && !freeLook) startLook(); }, { capture: true, passive: true });
function lookView() {
  if (freeLook === "off") { lookCam.position.copy(pivot).add(orbitOffset); orbit.target.copy(pivot); freeLook = true; }   // &off=
  lookCam.position.add(pivot).sub(orbit.target); orbit.target.copy(pivot);
  return { pos: lookCam.position.clone().setZ(Math.max(lookCam.position.z, 1)), at: pivot, fov: lookCam.fov };
}
// Changing view glides: the picture goes from where it was to where the new view is, in just under a second
const GLIDE = 0.9;                                     // [s]
const glide = { t: 1, T: 0, pos: new THREE.Vector3(), turn: new THREE.Quaternion(), fov: 50 };
function startGlide(T = GLIDE) {
  if (motionOff || inMenu) return;
  Object.assign(glide, { t: 0, T, fov: camera.fov }); glide.pos.copy(camera.position); glide.turn.copy(camera.quaternion);
}
function glideOn(dt) {                                 // the camera stands in the new view: put it part of the way there
  if (glide.t >= glide.T) return;
  glide.t += dt;
  const k = THREE.MathUtils.smootherstep(glide.t, 0, glide.T);
  camera.position.lerpVectors(glide.pos, camera.position, k); camera.quaternion.slerp(glide.turn, 1 - k);
  camera.fov = glide.fov + (camera.fov - glide.fov) * k; camera.updateProjectionMatrix();
}
const orbitOffset = new THREE.Vector3(-20, -20, 6).multiplyScalar(VIEW);
// debug URL options: ?model=rom (reduced-order kite; 6dof is the default) &warm=SECONDS (pre-simulate) &cam=0..4 &off=x,y,z (free look, from there off the kite) &fov=DEG &us=STEERING
// &brk=SECONDS (tether break during the warm-up)
const params = new URLSearchParams(location.search);
if (params.has("cam")) camMode = Math.min(+params.get("cam"), CAM_MODES.length - 1);
if (params.has("off")) { orbitOffset.fromArray(params.get("off").split(",").map(Number)); freeLook = "off"; }   // the free look, from there
const fovFixed = params.has("fov") ? +params.get("fov") : null;
const holdSteer = params.has("us") ? +params.get("us") : null;
const keys = new Set();

window.addEventListener("keydown", (e) => {
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " ", "Tab"].includes(e.key)) e.preventDefault();
  keys.add(e.key.toLowerCase());
  if (review.open) { reviewKey(e); return; }
  if (inMenu) { menuKey(e); return; }
  if (replay) { replayKey(e); return; }
  // the countdown: Esc back where it came from (the resume countdown: the pause card); in the fly-in any other key skips to the landing
  if (counting()) {
    if (e.key === "Escape") { if (countResume) stopCount(); else { stopCount(); showMenu(countFrom, true); } }
    else if (flying() && !e.repeat) skipFlyIn();
    return;
  }
  if (tour && tourKey(e)) return;
  // Esc mid-run (06 step 107): paused, "Leave this run?"; Esc again leaves, P resumes, nothing else
  if (leaveAsk) { if (e.key === "Escape") showMenu(); else if (e.key.toLowerCase() === "p") resume(); return; }
  if (e.key === "Escape" && !paused && !run.over) { paused = true; leaveAsk = true; return; }
  if (run.over && e.key === "Enter") { relaunch(); return; }
  // a key for what is needed with the hands on the kite; the rest has a button (the sidebar's settings, the cards)
  switch (e.key.toLowerCase()) {
    case "p": if (!run.over) { if (paused) resume(); else paused = true; } break;
    case "escape": showMenu(); break;
    case "r": if (paused || run.over) relaunch(); break;   // (only from a card: a flight not saved is gone)
    case "c": setCam(freeLook ? camMode : (camMode + 1) % CAM_MODES.length); break;   // out of the free look: back to the view it was
    case "g": toggleGhost(); break;
    case "o": stepPath(); break;
    case "b": insetView = insetView + 1 < insetViews.length ? insetView + 1 : -1;   // on -> off (with view 2: 1 -> 2 -> off)
      if (insetView < 0) insetBig = false; break;
    case "i": setLayer(infoLayer % 3 + 1); keyNote("I", `Info: ${LAYER_TEXT[infoLayer]}`); break;
    case "x": if (!PLANE) breakLine(true); break;      // (soft kite only, as its button)
    case "h": setHelpOpen(!helpOpen); break;
  }
});
window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener("blur", () => keys.clear());   // no key stuck down (Space: reel-in) when the window loses focus
window.addEventListener("resize", () => { layoutView(); if (review.open) review.draw(); });
// Fit the 3D view to the window: the renderer's size, and the camera's aspect to
// match (or the scene stretches); then its projection must be rebuilt from it.
// At layer 2 the canvas stays full width under the see-through sidebar, and the
// view's centre moves left by half the sidebar's width (06 step 48), so the kite
// stays centred in the space beside it. While the sidebar slides (CSS, index.html)
// only that offset changes, every frame (sizeView from frame).
function layoutView() {
  const side = sideOn() && !inMenu;                    // the menus show the scene whole
  const b = document.body.classList;
  const still = inMenu || motionOff;
  clearTimeout(sideInTimer);
  // opening: everything shrinks first, then the sidebar slides in; closing: it slides out, then sideStopped grows them back
  const opening = side && !b.contains("side-on") && !still && shrinkTo === 0;
  if (side || still || !b.contains("side-on")) setShrink(side, still);
  if (b.contains("side-on") !== side && !still) {
    sideMoving = true;                                  // until #side's transitionend (viewBuilt), or 1 s at most
    clearTimeout(sideMoveTimer); sideMoveTimer = setTimeout(sideStopped, 1000 + (opening ? SHRINK_MS : 0));
  }
  const rows = rowsOn() && !inMenu;
  clearTimeout(sideOffTimer);
  if (!rows && b.contains("rows-on")) rowsLeaving();  // the rows ladder up, bottom first (the drop-in reversed)
  // detailed to minimal: the rows leave first, with the sidebar still there (so they don't resize), then the sidebar
  const stagger = !rows && b.contains("rows-on") && b.contains("side-on") && !side && !inMenu && !motionOff;
  // the message stacks live in the columns' last row while the rows are on screen (placeStacks docks them; 06 step 101):
  // in at once, so they ladder in with the rows; out to the top corners only once the whole switch is over (rows, then sidebar)
  clearTimeout(undockTimer); undockOnSide = false;
  if (rows || inMenu || motionOff) stacksDocked = rows;
  else if (stacksDocked && stagger) undockOnSide = true;   // when the sidebar has slid out (sideStopped)
  else if (stacksDocked) undockTimer = setTimeout(() => { stacksDocked = rowsOn() && !inMenu; }, rowsOutMs);
  b.toggle("rows-on", rows);
  if (stagger) sideOffTimer = setTimeout(() => { if (!sideOn() || inMenu) { b.toggle("side-on", false); sizeView(); } }, rowsOutMs);
  else if (opening) sideInTimer = setTimeout(() => { if (sideOn() && !inMenu) { b.toggle("side-on", true); sizeView(); } }, SHRINK_MS);
  else { b.toggle("side-on", side); sizeView(); }
}
let sideInTimer = 0, sideOffTimer = 0, rowsOutMs = 0, stacksDocked = false, undockTimer = 0, undockOnSide = false;   // stacksDocked: the message stacks in the columns
const ROW_OUT = 120, ROW_STEP = 15;                    // [ms] a row's fade-out and the stagger between rows (index.html .l2col .l2r)
// each column's shown rows get --j, their place counted from the bottom, and the column --n, its count (for its visibility's wait)
function rowsLeaving() {
  let n = 0;
  for (const col of [l2Kite, l2Gs]) {
    const shown = [...col.children].filter((r) => r.style.display !== "none" && !r.classList.contains("l2h"));   // (the head stays)
    shown.forEach((r, k) => r.style.setProperty("--j", shown.length - 1 - k));
    col.style.setProperty("--n", shown.length);
    n = Math.max(n, shown.length);
  }
  rowsOutMs = ROW_OUT + Math.max(n - 1, 0) * ROW_STEP + 30;   // + a margin, so the sidebar moves only once the rows are gone
}
function sideStopped() {
  sideMoving = false; clearTimeout(sideMoveTimer); sizeView();
  if (!document.body.classList.contains("side-on")) setShrink(false);   // the sidebar gone: the heads, rows and picture grow back
  if (undockOnSide && !sideOn()) { undockOnSide = false; stacksDocked = rowsOn() && !inMenu; }   // the messages to the corners, the switch over
}
let viewSize = "", viewOff = 0, clearShift = 0;        // clearShift: 0..1, how far the scene moves right, clear of the left column
// On a narrow window the kite's column covers the ground station in the Pilot view: there the scene moves right
const CLEAR = 140, NARROW = [1420, 1780];              // [page px] the shift: clear of the left column, and the kite not under the right one; whole up to the first width, none from the second
// the part of the picture the panels leave free, from the scene's centre, as shares of half the height (views.js s.free)
const COLUMN = 244;                                    // [page px] a column with its margin (index.html .l2col)
function freePicture() {
  const H = pageH() / 2, k = insetScale(), col = rowsOn() ? COLUMN * k : 0, mid = viewW() / 2 + CLEAR * clearShift;   // [page px] mid: the scene's centre
  return { l: -Math.max(mid - col, 80) / H, r: Math.max(viewW() - mid - col, 80) / H, t: 1 - 56 * k / H, b: (footH() + 8) / H - 1 };   // under the tags at the top, over the strip
}
function clearColumn(on, dt, now) {
  const to = on ? THREE.MathUtils.clamp((NARROW[1] - viewW()) / (NARROW[1] - NARROW[0]), 0, 1) : 0;
  clearShift = now || Math.abs(to - clearShift) < 0.002 ? to : to + (clearShift - to) * Math.exp(-dt / 0.25);
  sizeView();
}
// the part of the picture right of the menu's window [page px]: its middle and its width (the title's window, index.html #m-win; an open page covers more, but the scene stays put)
const MENU_WIN = [320, 920];                           // [page px] the title's width, a page's
function menuFree() {
  const W = pageW(), left = (W - Math.min(MENU_WIN[1], W - 32)) / 2 + MENU_WIN[0];
  return { x: (left + W) / 2, w: W - left };
}
function sizeView() {
  const W = Math.round(pageW()), H = Math.round(pageH());
  const off = inMenu ? Math.round(W / 2 - menuFree().x) : Math.round(SIDE_W * sideFrac() / 2 - CLEAR * clearShift);    // [px] the projection's centre this far left of the canvas's
  if (viewSize !== `${W}x${H}@${UI}`) {
    viewSize = `${W}x${H}@${UI}`;
    renderer.setSize(W, H);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    viewOff = -1;                                      // (the offset is in pixels of the old size)
  }
  if (off !== viewOff) {
    viewOff = off;
    if (off) camera.setViewOffset(W, H, off, 0, W, H); // a window as big as the canvas, shifted right: the scene moves left
    else camera.clearViewOffset();
  }
}

// Training: break the tether, with the sidebar's buttons. At kite (X too): the weak link at the KCU; Along it: a
// rupture somewhere along the line (the kite carries the piece above it off).
// The ground station trips the drum by itself and the depower is yours (↑/↓).
function breakLine(atKcu) {
  if (run.over || paused || sim.crashed || sim.broken !== null) return;
  const N = globalThis.KitePhysics.N_SEG;
  const seg = atKcu ? N - 1 : 1 + Math.floor(Math.random() * (N - 2));
  const left = sim.L * (N - 1 - seg) / N;              // line the kite carries off
  sim.breakTether(seg);
  noteBreak(atKcu ? "Weak link released at the KCU" : "Tether ruptured", atKcu ? "" : `the kite carries ${left.toFixed(0)} m of line`);
}
// the break: what happened to the line, for the "tether broken" warning on the
// message line (which adds what to do)
function noteBreak(what, detail = "") {
  run.breakWhat = what; run.breakDetail = detail;
}
// paid out to the end, the tether runs off the drum and snaps there (physics.js reelTether)
let snapSeen = false;
function checkSnap(o) {
  if (o.broken === null) { snapSeen = false; return; }
  if (snapSeen || o.breakCause !== "max length") return;
  snapSeen = true;
  noteBreak("Tether ran off the drum and snapped", `at ${DATA.tether.length_max.toFixed(0)} m`);
}

// each new run opens at the standard layer and the sidebar's first tab (06 step 54); Resume keeps them
function freshView() {
  infoLayer = 1;
  if (viewBuilt) { setTab(SIDE_TABS[0]); layoutView(); }   // (before the sidebar is built both are at their start anyway)
}
function relaunch() {
  sceneFade();                                         // the ended run fades into the new one
  const wait = [results, pauseEl, leaveEl, reviewEl].some(ovBusy) && !motionOff ? OV_OUT + OV_GAP : 0;   // a card closes first
  freshView();
  startSim(sim.cmd.windRef);
  trail.clear(); leaveAsk = false; stopCount(); if (tour) tour.m = {};
  resetRun();
  // the new run held under a 3, 2, 1, as a resume (06 consistency, Dario); Esc in it: the pause card
  if (!sim.out.er) sim.step(1 / 240);                 // a first state, so the scene and the rows are set up
  paused = true; countResume = true; countShow(COUNT, wait);
}

// ---------------- run: timer, score, overload strikes ----------------
// Score: the net energy of the completed, valid pumping cycles (physics.js
// updateCycle). A timed run ends at the clock, a crash, or the third overload
// (tension above the tether rating for OVERLOAD_STRIKE_TIME).
// A strike: tension above the rating for OVERLOAD_STRIKE_TIME (the drum
// yields, so only when it cannot yield fast enough), or the drum above its
// nominal top reel-out speed for OVERSPEED_STRIKE_TIME (the drive's margin is
// for gusts, not for flying on it).
// The drum's inertia (GS1, 300.7 kg at the tether) puts short spikes above
// the rating whenever the kite pulls the drum faster: an overload strike is
// tension above OVERLOAD_TRIP x the rating for OVERLOAD_STRIKE_TIME.
const STRIKES_MAX = 3, OVERLOAD_STRIKE_TIME = 0.3, OVERSPEED_STRIKE_TIME = 2;   // [-], [s], [s]
const OVERLOAD_TRIP = 1.1;                                                     // x the tether rating
// Easy is for learning the cycle: overloads only warn there (strikes in Hard).
let runLength = 300;                                   // [s]; 0 = free flight
// Information layers: 1 = the strip with the kite and ground-station rows (the
// default), 2 = also the sidebar's tabs, 3 = the clear view (the strip only).
// I or the Info button; remembered. The key was "awesim-layer" before
// the 19 Dec renumbering: a new key, so everyone starts on the new layer 1.
// (The rows' code is named l2… from the old numbering.)
let infoLayer = 1;                                     // every run starts at 1, standard (step 54: not saved)
const LAYER_TEXT = [null, "Standard", "Detailed", "Minimal"];   // the layers' names, as the View tab and the key note show them
const rowsOn = () => infoLayer !== 3, sideOn = () => infoLayer === 2;   // the rows at 1 and 2, the sidebar at 2
const motionOff = window.matchMedia("(prefers-reduced-motion: reduce)").matches;   // no slides: an instant swap
// Window transitions (06 step 85), as the menu's title to Flight setup: opening, the dark backdrop fades in and the card
// grows (0.25 s), then its content fades in; closing, the content fades out, then the card shrinks and the backdrop fades
// (index.html, .ov-in). One helper for the menu, the pause card, the stop cards and the countdown, instead of style.display.
const OV_OUT = 220;                                    // [ms] closing: content, card and backdrop out together (0.2 s; 06 step 110)
const OV_GAP = 380;                                    // [ms] a beat between a card closing and the countdown, and back (06 step 110)
const ovShown = (el) => el.dataset.ov ? el.dataset.ov === "in" : el.classList.contains("ov-in");
const ovBusy = (el) => el.dataset.ov === "in" || el.dataset.ov === "out";   // shown, or still closing
function setShown(el, on, wait = 0) {                 // wait [ms]: open only after another window has closed
  if (!on && !ovShown(el)) { if (el.dataset.ov !== "out") { el.style.display = "none"; el.dataset.ov = "off"; } return; }
  if (on && ovShown(el)) return;
  clearTimeout(el._ovT);
  if (on) {
    el.dataset.ov = "in"; el.style.display = "";
    const go = () => {
      void el.offsetWidth; el.classList.add("ov-in", "ov-open");   // .ov-open: the content waits for the window to grow
      setTimeout(() => el.classList.remove("ov-open"), motionOff ? 0 : 450);
    };
    if (wait && !motionOff) el._ovT = setTimeout(go, wait); else go();
  } else {
    clearTimeout(el._ovT);                             // (closed again before it opened)
    el.dataset.ov = "out"; el.classList.remove("ov-in");
    el._ovT = setTimeout(() => { el.style.display = "none"; el.dataset.ov = "off"; }, motionOff ? 0 : OV_OUT);
  }
}
// "Info [I]  Help [H]", floating above the strip at the right (the Ground station bar is at the top, 06 step 103);
// the buttons take no focus, or Space would press them
const infoBtn = document.getElementById("btn-info"), helpBtn = document.getElementById("btn-help");
for (const b of [infoBtn, helpBtn]) b.addEventListener("mousedown", (e) => e.preventDefault());
infoBtn.addEventListener("click", () => { setLayer(infoLayer % 3 + 1); keyNote("I", `Info: ${LAYER_TEXT[infoLayer]}`); });
helpBtn.addEventListener("click", () => setHelpOpen(!helpOpen));
// Key feedback: a keycap and a word to the left of Info and Help for 1.5 s (not on the message line)
const keyNoteEl = document.getElementById("keynote");
let keyNoteTimer = null;
function keyNote(key, text) {
  keyNoteEl.innerHTML = `${key ? keycap(key) : ""}<span>${text}</span>`; keyNoteEl.style.opacity = 1;
  clearTimeout(keyNoteTimer); keyNoteTimer = setTimeout(() => { keyNoteEl.style.opacity = 0; }, 1500);
}
// the UI scale, in UI_STEP steps from UI_MIN to UI_MAX: the page's zoom, the view's pixels to match
function setUI(v) {
  UI = Math.min(Math.max(Math.round(v / UI_STEP) * UI_STEP, UI_MIN), UI_MAX);
  UI = +UI.toFixed(2);
  document.documentElement.style.setProperty("--ui", UI);
  renderer.setPixelRatio(window.devicePixelRatio * UI);
  try { localStorage.setItem(UI_KEY, String(UI)); } catch (e) { /* storage off */ }
  layoutView();
}
function setLayer(n) {
  const had = rowsOn();
  infoLayer = n;
  if (had !== rowsOn()) layerAt = performance.now();   // (the bottom bar's fields slide)
  if (replay && had !== rowsOn()) { insetView = rowsOn() ? 0 : -1; insetK = 0; insetBig = false; }   // the drum view comes and goes with the numbers
  if (replay) refill();
  layoutView();                                        // layer 2 opens the sidebar
}
const run = { over: false, reason: "", strikes: 0, overT: 0, inOverload: false, speedT: 0, inOverspeed: false, lastClosed: 0, lastCycleEnd: null, breakWhat: "", breakDetail: "",
  cycles: [], strikeLog: [], zMax: 0, peakT: 0, title: "", savedAt: null };
const results = document.getElementById("results"), pauseEl = document.getElementById("pause"), leaveEl = document.getElementById("leave");
// the pause and stop cards' buttons: no focus (Space and Enter would press them), the same as their keys
for (const el of [results, pauseEl, leaveEl]) {
  el.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const a = b.dataset.act;
    if (a === "P") resume();
    else if (a === "R") relaunch();
    else if (a === "S") showMenu("setup");
    else if (a === "T") startReplay(flown, "card");
    else if (a === "F") reviewFlight();
    else if (a === "V") saveFlight();
    else showMenu();
  });
}
// Messages for the message bars (drawn by updateMessages, further down; here
// because a run's start already posts one).
// Icons at a bar's right end: red = a white disc with "!", amber = an ink hazard triangle
const ICON_WARNING = `<svg width="20" height="20" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9" fill="#fff"/><rect x="9" y="4.5" width="2" height="7.5" fill="#d6332b"/><rect x="9" y="13.5" width="2" height="2" fill="#d6332b"/></svg>`;
const ICON_CAUTION = `<svg width="22" height="20" viewBox="0 0 22 20"><path d="M11 2 L20.5 18.5 H1.5 Z" fill="#1a1d21" stroke="#1a1d21" stroke-width="1.5" stroke-linejoin="round"/><rect x="10" y="7.5" width="2" height="6" fill="#f2b233"/><rect x="10" y="15" width="2" height="2" fill="#f2b233"/></svg>`;
const keycap = (k) => `<span class="kc"><span>${k}</span></span>`;
// a message: { kind (warning, caution, prompt, result), key (what it is, for the calm rules), html }
function msg(kind, key, head, sub = "") {
  const icon = kind === "caution" ? ICON_CAUTION : kind === "warning" ? ICON_WARNING : "";
  return { kind, key, html: `<span class="tx"><span class="hd">${head}</span>${sub ? `<span class="do">${sub}</span>` : ""}</span>${icon}` };
}
// The cycle results, at the top centre (06 steps 55, 59): one at a time, a new one replaces it.
// "Cycle 4 complete", then label-over-box columns; or "Cycle not counted" with an amber triangle and the reason.
const ICON_NC = `<svg width="20" height="18" viewBox="0 0 20 18"><path d="M10 1.5 L19 17 H1 Z" fill="#f2b233" stroke="#1a1d21" stroke-width="1.5" stroke-linejoin="round"/><rect x="9.1" y="6.5" width="1.8" height="5.5" fill="#1a1d21"/><rect x="9.1" y="13.3" width="1.8" height="1.8" fill="#1a1d21"/></svg>`;
// a result card: a title, then label-over-box columns (the cycle at the centre, the wind at the start: 06 step 66)
const isOpt = (lab) => /optimum/i.test(lab) ? " opt" : "";   // the optimum's numbers are magenta everywhere (index.html .opt)
const cardMsg = (key, head, items) => ({ kind: "result", key, html: `<span class="ct">${head}</span><span class="c3" style="--n:${items.length}">` +
  items.map(([lab, num, unit]) => `<span><span class="cl">${lab}</span><span class="cv${isOpt(lab)}"><b>${num}</b><span class="u2">${unit}</span></span></span>`).join("") + `</span>` });
const cycleMsg = (n, items) => cardMsg("cyc", `Cycle ${n} complete`, items);
const notCountedMsg = (why) => ({ kind: "result", key: "cyc", html: `<span class="ct">${ICON_NC}<span>Cycle not counted</span></span><span class="cr">${why}</span>` });
const timeUpMsg = () => ({ kind: "result", key: "timeup", html: `<span class="ct">Time is up</span><span class="cr">finish this cycle</span>` });
const CENTRE_TIME = 7;                                 // [s] a cycle result shows (was 4: gone before a glance came back to it; 06 step 100)
const centreEl = document.getElementById("centre");
let centreEv = null;
function postCentre(m) { centreEv = { ...m, left: CENTRE_TIME }; }
// Events (timed messages): a list per side, oldest first, a new one at the end (so the bars shown never move
// down; 06 step 101); the same one again replaces it in place (its bar stays, with the new text and time).
const events = { L: [], R: [] };
const conds = { L: new Map(), R: new Map() };          // the conditions seen, by key (see updateMessages)
const stackEl = { L: document.getElementById("warn-l"), R: document.getElementById("warn-r") };
function postEvent(side, m, seconds) {
  const list = events[side], i = list.findIndex((e) => e.key === m.key), e = { ...m, left: seconds };
  if (i >= 0) list[i] = e; else list.push(e);
}
function hideResults() { setShown(results, false); }
function resetRun() {
  Object.assign(run, { over: false, reason: "", strikes: 0, overT: 0, inOverload: false, speedT: 0, inOverspeed: false, lastClosed: 0, lastCycleEnd: null, breakWhat: "", breakDetail: "",
  cycles: [], strikeLog: [], zMax: 0, peakT: 0, title: "", savedAt: null });
  saveNote = "";
  hideResults();
  events.L = []; events.R = []; conds.L.clear(); conds.R.clear(); centreEv = null;   // a new run starts with no bars
  stackEl.L.replaceChildren(); stackEl.R.replaceChildren(); centreEl.replaceChildren();
}
function updateRun(o, dtSim) {
  if (run.over || inMenu || replay || !o.cycle) return;
  checkSnap(o);
  const Tmax = DATA.tether.force_max, scored = runLength > 0;
  // (in Easy the overload is only the warning on the message line)
  const strikesLeft = () => STRIKES_MAX - run.strikes;
  if (scored && mode === "hard" && o.T > OVERLOAD_TRIP * Tmax) {
    run.overT += dtSim;
    if (!run.inOverload && run.overT > OVERLOAD_STRIKE_TIME) {
      run.inOverload = true; run.strikes++;
      run.strikeLog.push({ t: sim.t, cause: "Overload", peak: o.T });
      updateMessages(sim.out, 1); updateMessages(sim.out, 1); postEvent("R", msg("warning", "strike", `Overload strike, ${strikesLeft()} left`, `above ${(OVERLOAD_TRIP * Tmax / 1000).toFixed(1)} kN<br>depower or fly less crosswind`), 3);
    }
  } else if (o.T < 0.95 * Tmax) { run.overT = 0; run.inOverload = false; }
  const lastStrike = run.strikeLog[run.strikeLog.length - 1];   // a strike's peak: the highest value while it lasts
  if (run.inOverload && lastStrike?.cause === "Overload") lastStrike.peak = Math.max(lastStrike.peak, o.T);
  if (run.inOverspeed && lastStrike?.cause === "Overspeed") lastStrike.peak = Math.max(lastStrike.peak, o.vWinch);
  if (scored && o.overspeed) {
    run.speedT += dtSim;
    if (!run.inOverspeed && run.speedT > OVERSPEED_STRIKE_TIME) {
      run.inOverspeed = true; run.strikes++;
      run.strikeLog.push({ t: sim.t, cause: "Overspeed", peak: o.vWinch });
      updateMessages(sim.out, 1); updateMessages(sim.out, 1); postEvent("R", msg("warning", "strike", `Overspeed strike, ${strikesLeft()} left`, "depower or fly less crosswind"), 3);
    }
  } else if (o.vWinch < DATA.winch.speed_max - 0.2) { run.speedT = 0; run.inOverspeed = false; }
  const cy = o.cycle;
  if (cy.closed > run.lastClosed) {
    run.lastClosed = cy.closed;
    const c = cy.last;
    // every cycle, for the Complete card: its reel-out energy from the reel-in cost (E = eOut (1 - cost))
    run.cycles.push({ power: c.power, valid: c.valid, why: c.why, E: c.energy, eOut: c.reelInCost < 1 ? c.energy / (1 - c.reelInCost) : 0 });
    // the rest (energy, time, stroke, reel-in cost) is in the sidebar's Cycle tab
    const Po = optPower();
    if (c.valid)
      postCentre(cycleMsg(run.cycles.length, [["Last", ...powerIn(c.power)], ["Best", ...powerIn(cy.bestPower)],
        ...(Po ? [["Optimum", (100 * c.power / Po).toFixed(0), "%"]] : [])]));
    else postCentre(notCountedMsg(whyWords(c.why)));
  }
  run.zMax = Math.max(run.zMax, o.height); run.peakT = Math.max(run.peakT, o.T);
  if (run.strikes >= STRIKES_MAX) endRun("strikeout");
  else if (o.crashed && o.landing) endRun(o.breakCause === "max length" ? "ranout" : "broke");
  else if (o.crashed) endRun("crash");
  else if (runLength > 0 && o.t >= runLength && o.broken === null) {   // after a break: until the kite is down
    // 0:00 in the middle of a cycle: it may be finished (issue 13), within a limit. The run ends when it closes, counted or
    // not (the next one then opens after 0:00), or at the limit, and then it does not count.
    if (!(cy.open && cy.tStart < runLength)) endRun("time");
    else if (run.lastCycleEnd === null) { run.lastCycleEnd = runLength + lastCycleLimit(); postCentre(timeUpMsg()); }
    else if (o.t >= run.lastCycleEnd) endRun("time");
  }
}
// [s] the time to finish the cycle open at 0:00: 1.5 x the optimum's cycle at the set wind (102 s at 8 m/s; the autopilot
// needs 51 to 84 s), LAST_CYCLE_PLANE for the aircraft, which have no optimum
const LAST_CYCLE_K = 1.5, LAST_CYCLE_PLANE = 120;
const lastCycleLimit = () => sim.optimum ? LAST_CYCLE_K * sim.optimum.at("cycle_time", sim.cmd.windRef) : LAST_CYCLE_PLANE;
// ---- the stop cards (06 menus; _dev/references/06-B/menus, M-06 to M-11): one template for every way a run ends ----
// A heading row (a red square or the strike blocks, the title, the logo), columns of label-and-field rows,
// then [R] (ink; Enter too), Flight setup, Main menu [Esc] below a line. Complete adds the power of
// every cycle as bars against the optimum. Beyond the references: the crash cause, "New best", and why a
// cycle was not counted (decided 19 Dec).
const fvBox = (val, unit = "", cls = "") => `<span class="fv${cls}">${val}${unit ? `<small>${unit}</small>` : ""}</span>`;
const fld = (lab, val, unit = "") => `<span class="lab">${lab}</span>${fvBox(val, unit, isOpt(lab))}`;
const fcol = (head, rows) => `<div class="fcol">${head ? `<div class="sec">${head}</div>` : ""}${rows.filter(Boolean).join("")}</div>`;
const ICON_STOP = '<i class="stop-sq"></i>';
const strikeBlocks = (n) => `<span class="pips big">${Array.from({ length: STRIKES_MAX }, (_, i) => `<i${i < n ? ' class="used"' : ""}></i>`).join("")}</span>`;
const cardKey = (k, label) => `<button class="mb${k === "R" ? " on" : ""}" data-act="${k}">${label}${CARD_KEYS.includes(k) ? ` ${keycap(k)}` : ""}</button>`;
const CARD_KEYS = ["R", "Esc"];                         // (the others are only clicked)
// the crash cause in a few words (physics' collapseReason; a rigid wing has none: it hit the ground)
function causeWords(r) {
  return !r ? "Hit the ground" : r.includes("sideslip") ? "Out of the window" : r === "no airspeed" ? "No airspeed"
    : r.includes("reversed") ? "Canopy load reversed" : r.includes("front collapse") ? "Front collapse" : r;
}
// why a cycle was not counted, in the words shown (physics' text, also as recordings hold it)
const whyWords = (why) => why.replace(/^stroke (\S+ m) < (\S+ m)$/, "reeled out $1, needs at least $2").replace("tether not reeled back in", "tether not reeled in to where the cycle started");
const signedTxt = (x, d = 0) => (x < 0 ? "−" : "") + Math.abs(x).toFixed(d);
// the run's net energy [J], as the strip shows it: the counted cycles plus the open one (06 consistency W2)
function netEnergy(o) { const cy = o.cycle; return cy.energyValid + (cy.open ? o.energy - cy.eStart : 0); }
// the run's score: the mean power of its counted cycles, % of the optimum's cycle power at the set wind (issue 13; the strip,
// the stop cards all show this one). null for the aircraft, without an optimum at this wind, or before the first counted cycle
function runOptPct() {
  const cy = sim.cycle, Po = optPower();
  return !PLANE && Po && cy.validTime > 0 ? 100 * (cy.energyValid / cy.validTime) / Po : null;
}
// the run so far: net energy (as the strip), cycles counted, optimum (or, short, energy and cycles)
function runColumn(short = false) {
  const cy = sim.cycle, pct = runOptPct();
  return fcol("Run", [fld("Net energy", ...energyIn(netEnergy(sim.out) / 3600, signedTxt)), fld("Cycles counted", cy.count),
    !short && pct !== null && fld("Optimum", signed(pct, 0), "%")]);
}
// endRun(kind): "strikeout", "broke", "ranout", "crash" or "time"
function endRun(kind) {
  if (tour) { tourStop(kind); return; }                // the guided flight has no stop card
  run.over = true; run.reason = kind;
  const o = sim.out, cy = sim.cycle, timed = runLength > 0, l = o.landing;
  const at = { t: sim.t };                             // the moment it ended
  let icon = ICON_STOP, title, cols, again = "Restart run", extra = "", rc = false;
  if (kind === "crash" && !timed) {                     // free flight: what was flown
    title = "Crashed"; again = "Restart run";           // the crash, then the run (06 consistency V2)
    cols = [fcol("Crash", [fld("Cause", causeWords(o.collapseReason)), fld("Time", fmtTime(at.t)), fld("Highest altitude", run.zMax.toFixed(0), "m")]),
            runColumn()];
  } else if (kind === "crash") {
    title = "Crashed"; again = "Restart run";
    cols = [fcol("Crash", [fld("Cause", causeWords(o.collapseReason)), fld("Time", fmtTime(at.t)), fld("Highest altitude", run.zMax.toFixed(0), "m")]),
      runColumn()];                                    // (the altitude and α at the crash said little: ~0 m on the ground; 06 consistency)
  } else if (kind === "broke") {
    title = "Tether broke"; again = "Restart run";
    cols = [fcol("Landing", [fld("Distance from the station", l.distance.toFixed(0), "m"), fld("Downwind", l.x.toFixed(0), "m"),
              fld(`To the ${l.y >= 0 ? "left" : "right"}`, Math.abs(l.y).toFixed(0), "m"), fld("Time after the break", l.time.toFixed(0), "s")]),
            fcol("Touchdown", [fld("Ground speed", l.speed.toFixed(1), "m/s"), fld("Sink rate", l.sink.toFixed(1), "m/s"),
              o.winchStopTime !== null ? fld("Drum stopped after", o.winchStopTime.toFixed(1), "s") : fld("Drum", "running"),
              fld("Canopy", o.collapsed ? "collapsed" : "intact")])];
  } else if (kind === "ranout") {
    title = "Tether ran out"; again = "Restart run";
    cols = [fcol("Landing", [fld("Distance from the station", l.distance.toFixed(0), "m"), fld("Time after the break", l.time.toFixed(0), "s")]), runColumn(true)];
  } else if (kind === "strikeout") {
    title = "Strikeout"; icon = strikeBlocks(run.strikes);
    cols = [`<div class="fcol stbl"><div class="sec">Strikes</div><span class="hd">Cause</span><span class="hd">Peak</span><span class="hd">Time</span>` +
      run.strikeLog.map((s) => `<span class="lab">${s.cause}</span>` +
        `<span class="fv">${s.cause === "Overload" ? (s.peak / 1000).toFixed(1) : s.peak.toFixed(1)}<small>${s.cause === "Overload" ? "kN" : "m/s"}</small></span>` +
        `<span class="fv">${fmtTime(s.t)}</span>`).join("") + `</div>`, runColumn()];
  } else {
    title = "Complete"; icon = "";                      // not a stop: no red square
    ({ cols, extra, rc } = runComplete());
  }
  run.title = title; saveNote = "";
  flown = recordingNow(title);
  results.innerHTML = `<div class="win scard"><div class="shead">${icon}<h2>${title}</h2><span data-logo></span></div>
<div class="scols${rc ? " rc" : ""}">${cols.join("")}</div>${extra}
<div class="cact">${cardKey("V", "Save flight")}${flown ? cardKey("F", "Review flight") + cardKey("T", "Watch replay") : ""}</div><div class="cact">${cardKey("R", again)}${cardKey("S", "Flight setup")}${cardKey("Esc", "Main menu")}</div></div>`;
  fillLogos();
  drawSave(); setShown(results, true);
}
// ---- the flight log (issue 19; flightlog.js): only the flights the player saves, from the stop card, the Paused card or
// "Leave this run?". A flight saved while paused and then flown on can be saved again: the new one takes its place ----
let saveNote = "";                                     // the button's text: this one, until the flight goes on
function drawSave() {
  document.querySelectorAll('[data-act="V"]').forEach((b) => {
    const html = saveNote || "Save flight";
    if (b.dataset.now !== html) { b.dataset.now = html; b.innerHTML = html; }
    b.disabled = !!saveNote; b.style.display = tour ? "none" : "";   // (the guided flight isn't saved)
  });
}
function saveFlight() {
  if (saveNote || inMenu || tour) return;
  const cy = sim.cycle, round = (x, d = 0) => x === null ? null : +x.toFixed(d);
  const rec = run.over ? flown : recordingNow("Stopped"), at = rec?.at ?? Date.now();
  if (run.savedAt !== null) { removeFlight(run.savedAt); removeRecording(run.savedAt); }
  run.savedAt = at;
  // (the energy as the card shows it: Complete has the counted cycles, the others everything flown)
  const stored = addFlight({ at, kite: KITE, pilot: mode, wind: sim.cmd.windRef, result: run.over ? run.title : "Stopped", time: round(sim.t, 1), optimum: round(runOptPct(), 1), energy: round(run.reason === "time" ? cy.energyValid : netEnergy(sim.out)),
    power: round(cy.validTime > 0 ? cy.energyValid / cy.validTime : 0), best: round(cy.bestPower), cycles: cy.count, highest: round(run.zMax), force: round(run.peakT) }, dropOldest);
  const replayed = !rec || saveRecording(at, rec);
  saveNote = stored && replayed ? "Saved" : "Saved until the page closes";   // (the browser's storage is off or full)
  drawSave();
}
const recordingNow = (result) => recorder.finish(sim, { at: Date.now(), pilot: mode, run: runLength, wind: sim.cmd.windRef, result, strikes: run.strikeLog.map((s) => ({ ...s })), breakWhat: run.breakWhat });
// Complete: the score against the best run here and the optimum; the power of each cycle
function runComplete() {
  const cy = sim.cycle, meanP = cy.validTime > 0 ? cy.energyValid / cy.validTime : 0;   // the best run is by mean power, as the Optimum %
  const pct = runOptPct(), Po = optPower();
  // the best run at this kite, pilot, wind and run length (the V3's keys as before, the aircraft's with their name)
  // ("best2": the runs saved under "best" were scored by energy, with an Optimum % that could be too high)
  const key = `awesim-best2-${mode}-${sim.cmd.windRef}-${runLength}${PLANE ? `-${KITE}` : ""}`;
  let best = null;
  try { best = JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { best = null; }
  const record = meanP > 0 && (best === null || meanP > best.meanP);
  const bestPct = Math.max(best?.bestPct ?? -Infinity, pct ?? -Infinity);
  const saved = record ? { meanP, cycles: cy.count, bestPower: cy.bestPower, pct, bestPct, date: new Date().toISOString() }
    : best ? { ...best, bestPct } : null;
  if (saved) { try { localStorage.setItem(key, JSON.stringify(saved)); } catch (e) { /* storage off */ } }
  // pumping efficiency of the counted cycles: their net energy over their reel-out energy
  const counted = run.cycles.filter((c) => c.valid), eOut = counted.reduce((a, c) => a + c.eOut, 0);
  const etaP = eOut > 0 ? 100 * counted.reduce((a, c) => a + c.E, 0) / eOut : null;   // (counted cycles gain, so it is above 0)
  // (06 step 67) three columns of label and box, row for row, then the plot across the card. "New best" beside the box it marks
  const bestRun = saved ? powerIn(saved.meanP, signedTxt) : ["–", "kW"];
  const cols = [
    fcol("This run", [fld("Mean power", ...powerIn(meanP, signedTxt)), pct !== null && fld("Optimum", signed(pct, 0), "%"), fld("Energy", ...energyIn(cy.energyValid / 3600, signedTxt))]),
    fcol("Cycles", [fld("Counted", counted.length), fld("Best cycle", ...powerIn(cy.bestPower, signedTxt)), fld("Pumping efficiency", etaP !== null ? etaP.toFixed(0) : "–", "%")]),
    fcol("Reference", [record ? `<span class="lab">Best run</span><span class="fvw">${fvBox(...bestRun)}<span class="newtag">New best</span></span>`
                              : fld("Best run", ...bestRun),
      !PLANE && fld("Best optimum", isFinite(bestPct) ? bestPct.toFixed(0) : "–", "%"), Po && fld("Optimum power", ...powerIn(Po, signedTxt))]),
  ];
  const notes = run.cycles.map((c, i) => c.valid ? "" : `<div class="bars-note">Cycle ${i + 1} not counted: ${whyWords(c.why)}.</div>`).join("");
  const extra = `<div class="rc-chart"><div class="sec">Power per cycle</div>${cycleBars(run.cycles, Po, cy.bestPower, RC_PLOT_W)}${notes}</div>`;
  return { cols, extra, rc: true };
}
// the cycles' mean power as bars: counted grey, the best ink, not counted dashed; the optimum a dashed magenta line
const RC_PLOT_W = 722;                                  // [px] the card's inner width, less the plot's border
function cycleBars(cycles, Po, bestP, W = 376) {
  const H = 140, L = 30, R = 10, T = 10, B = 22;
  if (!cycles.length) return `<svg class="bars" width="${W}" height="${H}"><text x="${W / 2}" y="${H / 2}" text-anchor="middle">No full cycle flown</text></svg>`;
  const [pd, pu] = plotPower(...cycles.map((c) => c.power), Po ?? 0);
  const ps = cycles.map((c) => c.power / pd), po = Po ? Po / pd : null;
  const hi = Math.max(...ps, po ?? 0, 0.1), lo = Math.min(...ps, 0);
  const step = [0.5, 1, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000].find((d) => (hi - lo) / d <= 4) || 2000;   // about 3 to 4 gridlines
  const top = Math.ceil(hi / step) * step, bot = Math.floor(lo / step) * step;
  const Y = (p) => T + (H - T - B) * (top - p) / (top - bot), slot = (W - L - R) / cycles.length, bw = Math.min(28.8, 0.6 * slot);
  let s = "";
  for (let v = bot; v <= top + 1e-9; v += step)
    s += `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="#e3e6e9"/><text x="${L - 5}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${+v.toFixed(1)}</text>`;
  const iBest = cycles.findIndex((c) => c.valid && c.power === bestP);
  cycles.forEach((c, i) => {
    const x = L + slot * (i + 0.5) - bw / 2, y = Math.min(Y(ps[i]), Y(0)), h = Math.max(Math.abs(Y(ps[i]) - Y(0)), 1);
    s += c.valid ? `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${i === iBest ? "#1a1d21" : "#8a919a"}"/>`
      : `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="#fff" stroke="#8a919a" stroke-dasharray="3 2"/>`;
    s += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 7}" text-anchor="middle">${i + 1}</text>`;
  });
  if (po !== null) s += `<line x1="${L}" x2="${W - R}" y1="${Y(po).toFixed(1)}" y2="${Y(po).toFixed(1)}" stroke="#c0399a" stroke-width="1.5" stroke-dasharray="4 3"/>` +
    `<text class="opt-t" x="${W - R - 2}" y="${(Y(po) - 4).toFixed(1)}" text-anchor="end">optimum ${po.toFixed(1)}</text>`;
  s += `<text x="${L + 3}" y="${T + 10}">${pu}</text>`;
  return `<svg class="bars" width="${W}" height="${H}">${s}</svg>`;
}
// time spent in valid cycles, for the run's average cycle power
function cyclesTime(cy) { return cy.validTime || 0; }
// cycle power against AWETrim's optimal cycle at the set wind
const WIND_HREF = DATA.wind ? DATA.wind.height_ref : 10;
function optPower() { return sim.optimum ? sim.optimum.power(sim.cmd.windRef) : null; }
function pctOpt(P) { const Po = optPower(); return Po ? ` (${(100 * P / Po).toFixed(0)} % of optimum)` : ""; }
function fmtTime(sec) { sec = Math.max(0, Math.ceil(sec)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; }

// ---------------- entry screen ----------------
const ROM_MIN_TENSION = ((DATA.rom.validity || {}).min_tether_force_n ?? 602);
const menu = document.getElementById("menu");
let menuWind = PLANE_TEXT ? PLANE_TEXT.windDefault : 8;
// The key list (H), 06 step 80: a first line (the pilot: what is automatic, what is manual), then the keys in three
// columns by what they are for, Fly, View and Run; each row is the key caps, then the action
const helpCaps = (...ks) => ks.map((k) => keycap(k)).join("");
const helpKey = (keys, what) => `<span class="hkc">${keys}</span><span>${what}</span>`;
const helpHead = (who, text) => `<div class="hhead"><b>${who}:</b> ${text}</div>`;
const helpCol = (title, rows) => `<div class="hcol"><div class="hsec">${title}</div>${rows.join("")}</div>`;
const helpBody = (head, fly, view, run) => head + `<div class="hcols">${helpCol("Fly", fly)}${helpCol("View", view)}${helpCol("Run", run)}</div>`;
const H_STEER = helpKey(`${helpCaps("←", "→")} or ${helpCaps("A", "D")}`, "steer"), H_SPACE = helpKey(helpCaps("Space"), "hold to reel in"),
      H_BREAK = helpKey(helpCaps("X"), "break the tether (training)");
const H_VIEW = [helpKey(helpCaps("C"), "camera"), helpKey(helpCaps("B"), "ground station view"), helpKey(helpCaps("I"), "info: standard / detailed / minimal")];
const H_GHOST = [helpKey(helpCaps("O"), "optimum path"), helpKey(helpCaps("G"), "ghost")];
const H_RUN = [helpKey(helpCaps("P"), "pause"), helpKey(helpCaps("R"), "restart run (when paused)"),
  helpKey(helpCaps("H"), "help"), helpKey(helpCaps("Esc"), "menu")];
const HELP = {
  easy: helpBody(helpHead("Easy", "Manual steering, reel-in and reel-out. Automatic winch force and depower."),
    [H_STEER, H_SPACE, H_BREAK], [...H_VIEW, ...H_GHOST], H_RUN),
  hard: helpBody(helpHead("Hard", "Manual steering, depower, reel-in and reel-out. Automatic winch force."),
    [H_STEER, helpKey(helpCaps("↑", "↓"), "power / depower"), H_SPACE, H_BREAK], [...H_VIEW, ...H_GHOST], H_RUN),
};
if (PLANE) {
  HELP.easy = helpBody(helpHead(`${PLANE_TEXT.short}, Easy`, "Manual turning, reel-in and reel-out. An assist sets the bank and the angle of attack."),
    [helpKey(`${helpCaps("←", "→")} or ${helpCaps("A", "D")}`, "turn, as you see it"), H_SPACE], H_VIEW, H_RUN);
  HELP.hard = helpBody(helpHead(`${PLANE_TEXT.short}, Hard`, "Manual control surfaces, reel-in and reel-out. No assist."),
    [helpKey(helpCaps("←", "→"), "aileron"), helpKey(helpCaps("↑", "↓"), "elevator trim (stays)"), helpKey(helpCaps("Q", "E"), "rudder"),
     H_SPACE], H_VIEW, H_RUN);
}
HELP.auto = helpBody(helpHead("Autopilot", "The autopilot flies the optimum cycle."),
  [helpKey(helpCaps("←", "→"), "correct the steering"), H_BREAK], [...H_VIEW, ...H_GHOST], H_RUN);
HELP.replay = helpBody(helpHead("Replay", "A recorded flight."),
  [helpKey(helpCaps("Space"), "play / pause"), helpKey(helpCaps("←", "→"), "5 s back / forward")],
  [...H_VIEW, ...H_GHOST], [helpKey(helpCaps("H"), "help"), helpKey(helpCaps("Esc"), "close")]).replace(">Fly<", ">Play<").replace(">Run<", ">Replay<");
// The keys: a list opened by H or the Help button.
const helpEl = document.getElementById("help"), helpKeys = document.getElementById("help-keys");
let helpOpen = false;
function setHelpOpen(on) {
  helpOpen = on;
  helpEl.style.display = on ? "" : "none";
  helpBtn.classList.toggle("on", on);
}
// ---- the menus (06): title, Flight setup, Tutorial, Background ----
// The logo: one source for every place it shows (the title, the rail, the pause and stop cards): the
// <template id="logo-src"> in index.html; each place sizes it with CSS.
const logoSrc = document.getElementById("logo-src"); const tudSrc = document.getElementById("tud-intl-src");
function fillLogos() {
  document.querySelectorAll("[data-logo]").forEach((el) => { if (!el.firstChild) el.append(logoSrc.content.cloneNode(true)); });
  document.querySelectorAll("[data-tud]").forEach((el) => { if (!el.firstChild) el.append(tudSrc.content.cloneNode(true)); });   // TU Delft
}
fillLogos();
// The kite picked in Flight setup. The page is built for one kite (KITE), so picking a card only marks it:
// the scene behind plays on, and Fly on the Ready card reloads the page into the picked kite.
let flownTime = TIME;                                  // the time of day of the last run (the scene behind the menus has its own)
let pickedTime = flownTime;                            // the one picked: the scene changes to it on Fly
const otherPage = () => pickedKite !== KITE;           // does what is picked need another page load?
let pickedKite = KITE;
const pilotsOf = (k) => k === "v3" ? ["easy", "hard", "auto"] : ["easy", "hard"];
const hasGhost = (k) => k === KITE ? GHOSTS.length > 0 : k === "v3";   // the optimum's ghost: the V3's
// Flight setup opens on one standard form every time (Dario 20 Dec: the player sets each flight up on purpose),
// not on the last flight's choices. Two ways keep the form as set: back from the Ready card (showMenu keep), and Fly on the
// Ready card with another kite, whose page reload carries it in the address (&flight=mode,run,wind,ghost,path), dropped from the address after.
const FLIGHT_STD = { kite: "v3", mode: "easy", run: 300, path: "part", ghost: false };
const stdWind = (k) => PLANE_TEXTS[k]?.windDefault ?? 8;   // each kite's own standard wind: 8 m/s, MegAWES 12
// (ghostOn and pathShow are the choices; they show only where the kite has an optimum, updateGhost)
const TIME_TEXT = { day: "Day", dusk: "Dusk", night: "Night" };
const flightParam = () => [mode, runLength, menuWind, ghostOn ? 1 : 0, pathShow].join(",");
if (params.has("flight")) {
  const [m, r, w, g, p] = params.get("flight").split(",");
  if (pilotsOf(KITE).includes(m)) mode = m;
  if (+r === 0 || +r === 300) runLength = +r;
  if (+w >= 4 && +w <= 16) menuWind = +w;
  ghostOn = g === "1";
  if (PATHS.includes(p)) pathShow = p;
}
// the kite cards: a click picks the kite (see pickedKite above)
const KITE_ORDER = ["v3", "ap2", "megawes"].filter((k) => KITES[k]);
const kitesEl = document.getElementById("m-kites");
// name, type, origin. The picked card grows (06 menus step 15); its Details (a toggle, closed again on a new pick)
// slide up from the bottom with these and the span and area, pushing the name up and shrinking the drawing.
const KITE_CARD = { v3: ["V3", "Soft wing,<br>leading-edge inflatable (LEI)", "TU Delft"], ap2: ["AP2", "Rigid wing", "Ampyx Power"],
                    megawes: ["MegAWES", "Rigid wing", "TU Delft"] };
for (const k of KITE_ORDER) {
  const [name, type, origin] = KITE_CARD[k], f = kiteFacts(k), b = document.createElement("button");
  b.className = "kcard"; b.dataset.kite = k;
  b.title = (({ name: n, type, m, ...f }) => `${n}: ${type}, ${massText(m)}, ${factsText(f)}`)(kiteFacts(k));   // the facts on hover
  const row = (t, v) => v ? `<dt>${t}</dt><dd>${v}</dd>` : "";
  b.innerHTML = `<span class="dl">Details</span><div class="pw"><canvas class="pic" data-kite="${k}"></canvas></div><b>${name}</b>` +
    `<div class="kdw"><dl class="kd">${row("Type", type)}${row("Origin", origin)}${row("Wingspan", f.b && `${f.b.toFixed(1)} m`)}${row("Area", f.S && `${f.S.toFixed(f.S < 100 ? 1 : 0)} m²`)}</dl></div>`;
  b.classList.toggle("on", k === KITE);
  b.addEventListener("click", (e) => {
    if (e.target.closest(".dl") && k === pickedKite) { showDetails(!b.classList.contains("open")); return; }
    pickKite(k);
  });
  kitesEl.append(b);
}
// The kite pictures (06 menus, step 4): a drawing of each kite, the chosen one turning slowly. One small
// renderer of its own draws the cards in turn and each card copies the picture into its canvas; only
// while Flight setup is open, and the still ones only once. The drawing: white faces that hide what is
// behind them, ink lines on the edges and creases (EdgesGeometry), the V3's bridle light grey, no KCU.
const CARD_TURN = 0.35;                                // [rad/s]
const CARD_ANGLE0 = -0.6;                              // [rad] the still pictures' angle, and where a turning one starts
const CARD_CREASE = 35;                                // [deg] an edge between faces bent more than this is drawn
let cards = null;                                      // built when Flight setup first opens
const CARD_EL = 0.5;                                   // [rad] the camera's height angle
// The outline of curved parts (the crease lines miss a smooth fuselage): an "inverted hull", an ink copy of
// the part pushed out along its normals by OUTLINE_W (in screen units, so the same width at any size)
// with only its back faces drawn, so only a rim shows round the part. Closed parts only (the aircraft).
const OUTLINE_W = 0.022;                               // [half-heights of the picture] about 1 px on a card
const outlineMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  vertexShader: `uniform float w; attribute vec3 smoothNormal;
    void main() {
      vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      vec2 n = (projectionMatrix * vec4(normalize(normalMatrix * smoothNormal), 0.0)).xy;
      if (length(n) > 1e-6) p.xy += normalize(n) * w * p.w;   // out along the normal, as seen on screen
      gl_Position = p;
    }`,
  fragmentShader: "void main() { gl_FragColor = vec4(0.102, 0.114, 0.129, 1.0); }",
  uniforms: { w: { value: OUTLINE_W } },
});
// normals averaged over the faces meeting at a point (a box's corners share one), so the pushed-out
// copy has no gaps at the corners
function withSmoothNormals(g) {
  if (!g.attributes.normal) g.computeVertexNormals();
  const pos = g.attributes.position, nrm = g.attributes.normal, sum = new Map(), key = (i) =>
    `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i), v = sum.get(k) || [0, 0, 0];
    v[0] += nrm.getX(i); v[1] += nrm.getY(i); v[2] += nrm.getZ(i); sum.set(k, v);
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = sum.get(key(i)), l = Math.hypot(...v) || 1;
    out.set([v[0] / l, v[1] / l, v[2] / l], 3 * i);
  }
  g.setAttribute("smoothNormal", new THREE.BufferAttribute(out, 3));
  return g;
}
// fade: [z0, z1] in the model's frame: lines fade from grey at z1 to the white of the card at z0 (the V3's bridle)
// solid: parts drawn as solid ink (the V3's inflated tubes, dark in the 3D model: as lines alone a tube seen end-on looked hollow)
const sketchInk = new THREE.MeshBasicMaterial({ color: 0x1a1d21, side: THREE.DoubleSide });
function sketchOf(obj, skip = [], fade = null, outline = false, solid = []) {
  const out = new THREE.Group(), fill = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });   // faces pushed back, so their lines stay on top
  const ink = new THREE.LineBasicMaterial({ color: 0x1a1d21 }), thin = new THREE.LineBasicMaterial({ vertexColors: true });
  obj.updateMatrixWorld(true);
  const toObj = obj.matrixWorld.clone().invert();
  obj.traverse((m) => {
    if (skip.includes(m) || !(m.isMesh || m.isLineSegments)) return;
    const g = m.geometry.clone().applyMatrix4(toObj.clone().multiply(m.matrixWorld));   // into the model's own frame
    if (m.isMesh && solid.includes(m)) { out.add(new THREE.Mesh(g, sketchInk)); return; }
    if (m.isMesh) {
      out.add(new THREE.Mesh(g, fill)); out.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, CARD_CREASE), ink));
      if (outline) out.add(new THREE.Mesh(withSmoothNormals(g.clone()), outlineMat));
      return;
    }
    const pos = g.attributes.position, col = new Float32Array(pos.count * 3), grey = new THREE.Color(0xb4bac1), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const t = fade ? THREE.MathUtils.clamp((pos.getZ(i) - fade[0]) / (fade[1] - fade[0]), 0, 1) : 1;
      c.setRGB(1, 1, 1).lerp(grey, t); col.set([c.r, c.g, c.b], 3 * i);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    out.add(new THREE.LineSegments(g, thin));
  });
  return out;
}
function buildCards() {
  const r = new THREE.WebGLRenderer({ antialias: true });
  r.setPixelRatio(window.devicePixelRatio); r.setClearColor(0xffffff);
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(22, 2, 0.1, 100);
  cam.up.set(0, 0, 1);
  const models = {};
  for (const k of KITE_ORDER) {
    let m, box;
    if (k === "v3") {
      kiteModel.setShape(SH.u_p[0], 0);                            // powered, no steering (the flown kite's shape is set again next frame)
      kiteModel.canopy.computeBoundingBox();
      const canopyBox = kiteModel.canopy.boundingBox.clone();            // in the kite frame (the canopy sits in it unmoved)
      const z1 = canopyBox.min.z, z0 = 0.55 * z1;                  // the bridle fades out a little below the canopy
      m = sketchOf(kite, [kiteModel.under, kiteModel.cords, kiteModel.knots, ...kiteModel.kcu.children], [z0, z1], false, [kiteModel.tubes, kiteModel.struts]);
      box = canopyBox.clone(); box.min.z = 0.75 * z1;              // framed: the canopy and the top of the bridle
    } else {
      const g = new THREE.Group();
      if (k === "ap2") buildAp2(g, KITES.ap2, {}); else buildMegawes(g, KITES.megawes);
      m = sketchOf(g, [], null, true); box = new THREE.Box3().setFromObject(m);
      // the tether, from the CoM (the model's origin, where it attaches) down and a little aft (FRD z is down),
      // fading to the card's white like the V3's bridle; framed on the aircraft only (the tether may run off)
      const span = box.max.y - box.min.y, end = new THREE.Vector3(-0.25, 0, 1).normalize().multiplyScalar(0.8 * span);
      const tg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), end]);
      tg.setAttribute("color", new THREE.Float32BufferAttribute([0.35, 0.38, 0.42, 1, 1, 1], 3));
      m.add(new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ vertexColors: true })));
    }
    // centred on its box, scaled to a span of 2, in a holder that turns about z (z up: the V3 kite frame's
    // z is along the bridle, the canopy up; the aircraft's FRD z is down, so they are turned over)
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const s = 2 / Math.max(size.x, size.y);
    m.position.sub(c);
    const flip = new THREE.Group(); flip.add(m);
    if (k !== "v3") flip.rotation.x = Math.PI;
    const holder = new THREE.Group(); holder.add(flip); holder.scale.setScalar(s); holder.visible = false; sc.add(holder);
    // the start angle: the V3 frame's x runs from the leading edge back (the aircraft's forward), so it turns half round
    const angle0 = CARD_ANGLE0 + (k === "v3" ? Math.PI : 0);
    models[k] = { holder, angle0, angle: angle0, drawn: false, R: Math.hypot(size.x, size.y) / 2 * s, H: size.z * s };
  }
  cards = { r, sc, cam, models };
}
function warmCards() {                                 // each kite drawn once, before the page is seen
  const { r, sc, cam, models } = cards;
  r.setSize(240, 160, false); cam.position.set(8, 0, 4); cam.lookAt(0, 0, 0);
  for (const k in models) { for (const j in models) models[j].holder.visible = j === k; r.render(sc, cam); }
}
function drawKiteCards(dt) {
  if (!cards) buildCards();
  const { r, sc, cam, models } = cards;
  for (const el of document.querySelectorAll("canvas.pic")) {   // Flight setup's cards and the Ready card's picture
    if (!el.closest("#ready") === readyOpen()) continue;   // the Ready card's picture while it is open, else the cards (hidden ones keep a size)
    const k = el.dataset.kite, md = models[k], w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) continue;
    const turning = k === pickedKite;
    if (!turning && md.angle !== md.angle0) { md.angle = md.angle0; md.drawn = false; }   // unpicked: back to the start, drawn once
    if (!turning && md.drawn && el.width === Math.round(w * window.devicePixelRatio) && el.height === Math.round(h * window.devicePixelRatio)) continue;   // the still ones once (and when resized)
    if (turning) md.angle += CARD_TURN * dt;
    // a resize reallocates the renderer's buffer even at the same size: only on a change (two sizes a frame froze the Ready card, M1)
    if (r._w !== w || r._h !== h) { r.setSize(w, h, false); r._w = w; r._h = h; }
    cam.aspect = w / h;
    // far enough for the whole kite as it turns: its turning radius across, its height and depth up the picture
    const tv = Math.tan(cam.fov * Math.PI / 360), halfW = 1.08 * md.R, halfH = 1.1 * (md.H / 2 * Math.cos(CARD_EL) + md.R * Math.sin(CARD_EL));
    const d = Math.max(halfW / (tv * cam.aspect), halfH / tv) + 0.6 * md.R;
    cam.position.set(d * Math.cos(CARD_EL), 0, d * Math.sin(CARD_EL)); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix();
    for (const key in models) models[key].holder.visible = key === k;
    md.holder.rotation.z = md.angle;
    r.render(sc, cam);
    el.width = r.domElement.width; el.height = r.domElement.height;
    el.getContext("2d").drawImage(r.domElement, 0, 0);
    md.drawn = true;
  }
}
// pick a kite: its card turns, the pilots and settings become its own; nothing reloads yet
// the picked card's details, open or closed (the label reads Hide while open)
function showDetails(on) {
  kitesEl.querySelectorAll(".kcard").forEach((b) => {
    const open = on && b.dataset.kite === pickedKite;
    b.classList.toggle("open", open); b.querySelector(".dl").textContent = open ? "Hide" : "Details";
  });
}
// pickKite(k, true): the standard form (FLIGHT_STD) with kite k
function pickKite(k, std = false) {
  if (k === pickedKite && !std) return;
  pickedKite = k;
  kitesEl.querySelectorAll(".kcard").forEach((b) => b.classList.toggle("on", b.dataset.kite === k));
  showDetails(false);
  if (std) { mode = FLIGHT_STD.mode; runLength = FLIGHT_STD.run; ghostOn = FLIGHT_STD.ghost; pathShow = FLIGHT_STD.path; pickedTime = flownTime; }
  showMenuSettings(); setMenuWind(stdWind(k));         // the kite's own wind
}
// the settings shown in Flight setup, for the picked kite
function showMenuSettings() {
  const pilots = pilotsOf(pickedKite);
  menu.querySelector('[data-mode="auto"]').style.display = pilots.includes("auto") ? "" : "none";
  menu.querySelectorAll(".m-opt").forEach((e) => { e.style.display = hasGhost(pickedKite) ? "" : "none"; });
  selectMode(pilots.includes(mode) ? mode : "easy"); selectRun(runLength); selectGhost(ghostOn); selectPath(pathShow); selectTime(pickedTime); setMenuWind(menuWind);
}
// Fly on the Ready card with a different kite picked: the page reloads with it, into the countdown
// (each kite is its own page load: its data, model and scene)
// the veil over a kite change's reload (06 step 121, index.html #veil): dark before the reload, lifted once the new page has drawn
const veilEl = document.getElementById("veil"), VEIL = 350;   // [ms] its fade, as the CSS
function liftVeil(then = null, n = 0) {
  // eight frames after the scene's first: the first ones are slow, and would stutter the fade
  const up = sceneDrawn;                               // (not before all is prepared)
  if (!up || n < 8) { requestAnimationFrame(() => liftVeil(then, up ? n + 1 : 0)); return; }
  veilEl.classList.remove("now"); void veilEl.offsetWidth; veilEl.classList.remove("on");
  if (then) then();
}
function reloadPicked(into = "count", at = null) {        // at: the flight to replay or review, by its time in the log
  const q = new URLSearchParams(location.search);
  ["model", "rigid", "mode", "warm", "run"].forEach((p) => q.delete(p));
  q.set("flight", flightParam());                       // the form, over the reload
  if (pickedKite === "v3") q.delete("kite"); else q.set("kite", pickedKite);
  if (pickedTime === "day") q.delete("tod"); else q.set("tod", pickedTime);
  q.set("menu", into);
  if (at !== null) q.set("replay", at);
  veilEl.classList.remove("load"); veilEl.classList.add("on");   // dark first, then the reload
  setTimeout(() => { location.search = q.toString(); }, motionOff ? 0 : VEIL + 60);   // (fully dark first)
}
function selectMode(m) {
  mode = m;
  menu.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
}
function selectRun(len) {
  runLength = len;
  menu.querySelectorAll("[data-run]").forEach((b) => b.classList.toggle("on", +b.dataset.run === len));
}
function setMenuWind(w) {
  menuWind = Math.min(Math.max(w, 4), 16);
  document.getElementById("m-wind").textContent = menuWind;
}
function selectGhost(on) {
  ghostOn = on;
  menu.querySelectorAll("[data-ghost]").forEach((b) => b.classList.toggle("on", (b.dataset.ghost === "1") === ghostOn));
}
function selectTime(t) {
  pickedTime = t;
  menu.querySelectorAll("[data-tod]").forEach((b) => b.classList.toggle("on", b.dataset.tod === t));
}
function selectPath(p) {
  pathShow = p;
  menu.querySelectorAll("[data-path]").forEach((b) => b.classList.toggle("on", b.dataset.path === p));
}

// the heights the optimal cycle flies at this wind (for the start's wind message)
function ghostHeights(wind) {
  if (!GHOSTS.length) return null;
  const k = ghostWindIndex(wind), g = GHOSTS[k], zs = [];
  for (let i = 2; i < g.xyz.length; i += 3) zs.push(g.xyz[i]);
  const out = zs.filter((z, i) => g.out[i]);
  return { k, min: Math.min(...zs), max: Math.max(...zs), outMean: out.reduce((a, b) => a + b, 0) / Math.max(out.length, 1) };
}
// Scored runs start in flight where the ghost (the optimal cycle) starts its
// reel-out, so both fly from the same point; free flight starts on the ground.
function startOpts(wind) {
  if (PLANE) return { windRef: wind, launch: true, headingUp: true };   // in flight, nose up (no ground launch)
  if (runLength === 0 && mode !== "auto") return { windRef: wind, launch: true };   // (the autopilot starts in flight)
  return GHOSTS.length ? startOnGhost(GHOSTS[ghostWindIndex(wind)], wind) : { windRef: wind };
}
function startOnGhost(g, wind) {
  const p = g.xyz.slice(0, 3), q = g.xyz.slice(3, 6);
  // the drum at the optimum's mean reel-out speed (its cycle starts with the drum nearly stopped)
  const vOut = sim.optimum ? sim.optimum.at("reel_out_speed", wind) : undefined;
  return { windRef: wind, startPos: p, startVel: q.map((x, i) => (x - p[i]) / g.dt), depower: g.depower[0], vWinch: vOut,
           tension: sim.optimum ? sim.optimum.at("reel_out_tension", wind) : undefined };
}
function startSim(wind) {
  sim = runSim; showFlyer();
  sim.cmd.vWinch = 0;
  sim.reset(startOpts(wind));
  ghostPhase = null; roverNew = true;
  recorder.start(); flown = null;
  // the autopilot flies the ghost's cycle at this wind
  autopilot = mode === "auto" && GHOSTS.length ? new globalThis.KiteAutopilot.V3Autopilot(sim, GHOSTS[ghostWindIndex(wind)]) : null;
}
let autopilot = null;
const recorder = buildRecorder({ kite: KITE, lengthMax: DATA.tether.length_max, forceMax: DATA.tether.force_max });   // every flight, to replay and to plot (recorder.js)
let flown = null;                                      // the recording of the flight that ended
function startGame(m, wind, fromMenu) {
  sceneFade();                                         // the menu's flight fades into the run
  mode = m; tour = null; sim = runSim;
  setTime(flownTime = pickedTime);
  freshView();
  sim.cmd.winchMode = "auto";
  sim.cmd.autoDepower = m !== "hard";
  if (!PLANE) delete sim.cmd.pump.forceReelIn;       // (the autopilot's reel-in force, if it flew last; the aircraft's is their data)
  sim.cmd.assist = m === "easy";                     // aircraft: the attitude assist (Easy) or the surfaces direct (Hard)
  sim.cmd.pump.autoSwitch = false;                   // the phase is the player's: Space held = reel-in
  startSim(wind);
  trail.clear(); paused = false; leaveAsk = false; inMenu = false;
  firstFrame = true; glide.T = 0; if (fromMenu) freeLook = false;   // the flight camera starts fresh after the menu's
  resetRun();
  setShown(menu, false);
  document.body.classList.remove("in-menu");
  if (viewBuilt) layoutView();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  helpKeys.innerHTML = HELP[m];
  // the wind the run is flown in
  const gh = ghostHeights(wind);
  const zFly = gh ? gh.outMean : PLANE ? PLANE.start.tetherLength * Math.sin(PLANE.start.elevationDeg * Math.PI / 180) : 150;
  // the wind where it flies first, the reference wind and the optimum under it
  postEvent("L", cardMsg("start", "Wind", [
    [`at ${zFly.toFixed(0)} m`, globalThis.KitePhysics.windSpeed(wind, zFly).toFixed(1), "m/s"],
    ...(!PLANE && optPower() ? [["Optimum", (optPower() / 1000).toFixed(1), "kW"]] : [])]), 5);
}
// Behind the menus plays a fixed set of views (showcase.js): the V3 on autopilot in its own simulation (showSim), at random
// times of day, whatever was flown last or is picked in Flight setup. From shot to shot a cross-fade: the last frame of the
// ending one is copied into a 2D canvas over the 3D view, which fades out while the next plays underneath.
const MENU_FADE = 1.2;                                 // [s]
const menuCam = { now: null, t: 0, fresh: true };      // now: { shot, time }; [s] into it; fresh: it starts here, nothing to follow yet
const slow = { wing: new THREE.Vector3(), out: new THREE.Vector3(), heading: new THREE.Vector3() };   // the kite, following smoothly
const SLOW = { wing: 2.5, out: 0.4, heading: 0.4 };    // [s] each one's lag
const fadeEl = document.createElement("canvas");
fadeEl.id = "m-fade";
document.body.prepend(fadeEl);                         // over the 3D view (a static canvas), under the HUD and the cards (later in the page)
const fadeCtx = fadeEl.getContext("2d");
// Every cut of the 3D scene fades (06 step 122, Dario: all transitions smooth): the last picture is copied into fadeEl,
// which fades out while the new scene plays underneath. The menu's camera loop (1 s), menu to run and back, a restart,
// the menu's flight starting again (SCENE_FADE). Reduced motion: cuts.
const SCENE_FADE = 600;                                // [ms]
let fadeT0 = null, fadeMs = 0, sceneDrawn = false;     // sceneDrawn: a frame to copy (not before the first)
function sceneFade(ms = SCENE_FADE) {
  if (motionOff || !sceneDrawn) return;
  const src = renderer.domElement;
  if (fadeEl.width !== src.width || fadeEl.height !== src.height) { fadeEl.width = src.width; fadeEl.height = src.height; }
  renderer.render(scene, camera);                      // the scene as it is, once more, copied while its picture is still there
  fadeCtx.drawImage(src, 0, 0);
  fadeT0 = performance.now(); fadeMs = ms; fadeEl.style.opacity = 1;
}
function updateSceneFade(now) {
  if (fadeT0 === null) return;
  const k = 1 - (now - fadeT0) / fadeMs;
  fadeEl.style.opacity = Math.max(0, k);
  if (k <= 0) fadeT0 = null;
}
function startMenuFlight() {
  sim = showSim; showFlyer();
  Object.assign(sim.cmd, { winchMode: "auto", autoDepower: true, assist: false });
  sim.cmd.pump.autoSwitch = false;
  delete sim.cmd.pump.forceReelIn;
  const g = V3.optimum.ghost[ghostWindIndex(SHOW_WIND)];
  sim.cmd.vWinch = 0; sim.reset(startOnGhost(g, SHOW_WIND));
  ghostPhase = null; recorder.start(); flown = null;
  autopilot = new globalThis.KiteAutopilot.V3Autopilot(sim, g);
  trail.clear();
}
// The times of day the page has ready to show at once. The one it opens with is; the others follow one by one behind the
// menu, never in a flight: their images, their shaders (made by the browser's own threads) and one small picture, which
// hands it all to the graphics card. Until then they are not picked
const timesIn = new Set([TIME]);
let warming = null;                                    // [time, resolve]: the small picture is due
async function warmTimes() {
  for (const t of new Set(SHOTS.flatMap((s) => s.times))) {
    const idle = async () => { do await pause(300); while (!inMenu || readyOpen() || veilEl.classList.contains("on")); };
    if (timesIn.has(t)) continue;
    try {
      await scenery.fetch(t); await idle();
      const before = new Set(renderer.info.programs), t0 = performance.now();
      inTime(t, () => renderer.compile(scene, camera));
      const made = renderer.info.programs.filter((p) => !before.has(p));
      while (performance.now() - t0 < 20000 && !made.every((p) => p.isReady())) await pause(50);
      await idle(); await new Promise((done) => { warming = [t, done]; });
      timesIn.add(t);
    } catch (e) { console.error(`${t}:`, e); }         // (it stays out)
  }
}
function inTime(t, f) { const now = TIME; setTime(t); try { f(); } finally { setTime(now); } }
function warmPicture() {                               // just before the frame's own picture, which covers it
  const [t, done] = warming; warming = null;
  inTime(t, () => { renderer.setViewport(0, 0, 64, 36); renderer.render(scene, camera); renderer.setViewport(0, 0, Math.round(pageW()), Math.round(pageH())); });
  done();
}
function nextShot() {
  Object.assign(menuCam, { now: pickShot(menuCam.now, (t) => timesIn.has(t)), t: 0, fresh: true });
  setTime(menuCam.now.time);
}
// before the scene is updated: is it time for the next shot?
function stepShow(dt) {
  menuCam.t += dt;
  if (menuCam.t < menuCam.now.shot.seconds) return;
  sceneFade(MENU_FADE * 1000);
  nextShot();
}
function menuCamera(dt, seen) {
  const { fresh } = menuCam, { shot } = menuCam.now;
  menuCam.fresh = false;
  for (const k in slow) slow[k].lerp(seen[k], fresh ? 1 : 1 - Math.exp(-dt / SLOW[k]));
  slow.out.normalize(); slow.heading.normalize();
  applyView(camera, shot.view(menuCam.t / shot.seconds, { ...seen, slow, wide: Math.min(1, menuFree().w / pageH() / SHAPE) }));
}
// The menu window: the title (rail only) or a page beside the rail. Esc closes a page; Enter flies.
let menuPage = null;
document.fonts.ready.then(() => { if (inMenu) sizeTitle(); });   // the rail's height with the real font
// Opening a page (06 menus step 16): the window grows (CSS, 0.25 s), then the page fades in (0.15 s); closing it
// fades the page out, then the window shrinks; page to page fades out, swaps, fades in. Reduced motion: all at once.
const winEl = document.getElementById("m-win"), railEl = document.getElementById("m-rail"), pageEl = document.getElementById("m-page");
const MENU_GROW = 250, MENU_SWAP = 180;                // [ms] the window's change, the page's fade out (CSS --swap-out)
const menuStill = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let pageTimer = null, pageFadeOff = null;              // the page's pending step: its timer, and the off switch of its fade-out listener
const showSection = (p) => menu.querySelectorAll("#m-page > section").forEach((sec) => sec.classList.toggle("on", sec.dataset.page === p));
// the title window's height: the rail's own height (measured with the rail not stretched)
function sizeTitle() {
  railEl.style.alignSelf = "flex-start";
  const h = railEl.offsetHeight;
  railEl.style.alignSelf = "";
  if (h) winEl.style.setProperty("--th", `${h}px`);
}
// keep: the form as set (back from the Ready card); else opening or leaving Flight setup sets the standard form
function openPage(p, now = false, keep = false) {
  const from = menuPage;
  menuPage = p;
  if (p === "log") { readLog(); selectFlight(0); }
  if (p === "tutorial") { selectLesson(0); picT0 += MENU_GROW; drawLesson(picT0); playing = !motionOff; }   // (the picture starts once the page is there)
  if (!keep && (p === "setup") !== (from === "setup")) pickKite(FLIGHT_STD.kite, true);   // a pick not flown is dropped
  // the rail has no Fly (06 step 84): Flight setup is the main button, ink on the title too
  menu.querySelectorAll("#m-rail [data-go]").forEach((b) => b.classList.toggle("on", b.dataset.go === (p || "setup")));
  clearTimeout(pageTimer); if (pageFadeOff) { pageFadeOff(); pageFadeOff = null; }
  const later = (ms, f) => { if (menuStill) f(); else pageTimer = setTimeout(f, ms); };
  // once the page has faded out (its transitionend), not after a fixed time: the fade starts only at the next frame, and
  // after a slow one the timer swapped the page before its fade had shown, a blink (Dario 21 Dec); the timer stays as a fallback
  const afterFadeOut = (f) => {
    if (menuStill) { f(); return; }
    const ac = new AbortController(), go = () => { ac.abort(); clearTimeout(pageTimer); pageFadeOff = null; f(); };
    pageEl.addEventListener("transitionend", (e) => { if (e.target === pageEl && e.propertyName === "opacity") go(); }, { signal: ac.signal });
    pageFadeOff = () => ac.abort();
    pageTimer = setTimeout(go, MENU_SWAP + 250);
  };
  if (now) {                                           // no animation: opening the menu straight on a page, or on the title
    menu.classList.add("still");
    if (p) showSection(p);
    menu.classList.toggle("page", !!p); pageEl.classList.toggle("shown", !!p);
    void winEl.offsetWidth;                            // apply it before the transitions come back
    menu.classList.remove("still");
  } else if (p && !from) {                             // grow, then fade the page in
    showSection(p); menu.classList.add("page");
    later(MENU_GROW, () => pageEl.classList.add("shown"));
  } else if (!p && from) {                             // fade the page out, then shrink
    pageEl.classList.remove("shown");
    afterFadeOut(() => menu.classList.remove("page"));
  } else if (p && from && p !== from) {                // page to page: fade out, swap, fade in
    pageEl.classList.remove("shown");
    afterFadeOut(() => { showSection(p); pageEl.classList.add("shown"); });
  }
}
function menuKey(e) {
  if (veilEl.classList.contains("on")) return;          // going dark for a reload: no more keys
  const k = e.key.toLowerCase();
  if (readyOpen()) { readyKey(k); return; }
  if (k === "enter") { if (!menuPage) openPage("setup"); else if (menuPage === "log") openLogged("replay"); else if (menuPage !== "credits") fly(); return; }   // the title: Enter opens Flight setup (no Fly there)
  if (k === "escape") { if (menuPage) openPage(null); return; }
  if (menuPage === "tutorial" && (k === "arrowup" || k === "arrowdown")) { selectLesson(lesson + (k === "arrowup" ? -1 : 1)); return; }
  if (menuPage === "log" && (k === "arrowup" || k === "arrowdown")) { selectFlight(flight + (k === "arrowup" ? -1 : 1)); return; }
  if (menuPage !== "setup") return;
  switch (k) {
    case "arrowleft": setMenuWind(menuWind - 1); break;
    case "arrowright": setMenuWind(menuWind + 1); break;
  }
}
// keep: the form as set (back from the Ready card or its countdown); else the standard form
function showMenu(page = null, keep = false) {
  sceneFade();                                         // the run fades into the menu's flight
  tour = null;
  const wait = [results, pauseEl, leaveEl, countEl].some(ovBusy) ? OV_OUT : 0;   // a card or the countdown closes first (step 85)
  menu.classList.remove("ready", "leaving");
  inMenu = true; paused = true; leaveAsk = false;
  helpKeys.innerHTML = HELP[mode];
  if (!keep) pickKite(FLIGHT_STD.kite, true); else if (pickedKite !== KITE) pickKite(KITE); else showMenuSettings();
  hideResults();
  startMenuFlight(); nextShot();
  document.body.classList.add("in-menu");
  if (viewBuilt) layoutView();                      // the whole window for the scene (no sidebar)
  setShown(menu, true, wait);                       // (shown at once, so the rail can be measured; it fades in after the wait)
  sizeTitle();
  openPage(page, true, keep);
}
// buttons take no focus (or Enter and Space would press them as well)
menu.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
menu.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => {
  const g = b.dataset.go;
  if (g === "fly") fly();
  else if (g === "back") openPage(null);
  else if (g === "replay") openLogged("replay");
  else if (g === "review") openLogged("review");
  else if (g !== menuPage) openPage(g);                // (its own page's button does nothing: Back closes the page)
}));
// ---- Tutorial: the five lessons, and a picture of the selected one (tutorial.js) ----
// The page opens on the first and plays through them, each for two runs of its picture; choosing one stops that.
const PIC_RUNS = 2;
let lesson = 0, picT0 = 0, playing = false;            // the selected one; when its picture started [ms]
function selectLesson(i, byHand = true) {
  if (byHand) playing = false;
  lesson = Math.max(0, Math.min(LESSONS.length - 1, i));
  const page = menu.querySelector('[data-page="tutorial"]');
  placeLesson();
  page.querySelector('[data-lesson="-1"]').disabled = lesson === 0; page.querySelector('[data-lesson="1"]').disabled = lesson === LESSONS.length - 1;
  page.querySelector(".tpic").innerHTML = LESSONS[lesson].picture.back + "<g></g>";
  picT0 = performance.now(); drawLesson(picT0);
}
// the white box behind the selected lesson: it slides there, or is there at once (now: the list was just shown or resized)
function placeLesson(now = false) {
  const box = menu.querySelector(".thl"), step = menu.querySelectorAll(".tstep")[lesson];
  box.classList.toggle("now", now);
  box.style.transform = `translateY(${step.offsetTop}px)`; box.style.height = `${step.offsetHeight}px`;
}
function drawLesson(now) {                             // the picture's moving part: called every frame while the page is open
  if (playing && now - picT0 >= 1000 * PIC_RUNS * LESSONS[lesson].picture.time) {
    if (lesson < LESSONS.length - 1) { selectLesson(lesson + 1, false); return; }
    playing = false;
  }
  const p = LESSONS[lesson].picture;
  menu.querySelector(".tbar").style.transform = `scaleX(${playing ? Math.min(1, Math.max(0, now - picT0) / 1000 / (PIC_RUNS * p.time)) : 0})`;
  menu.querySelector(".tpic > g:last-child").innerHTML = p.move(motionOff ? p.rest : Math.max(0, now - picT0) / 1000);
}
{
  const steps = menu.querySelector(".tsteps");
  steps.innerHTML = `<div class="thl"></div>` + LESSONS.map((l, i) => `<div class="tstep"><span class="n">${i + 1}</span><div>${l.title}<div class="lab">${l.text.replace(/\[(.+?)\]/g, (_, k) => keycap(k))}</div></div></div>`).join("");
  steps.querySelectorAll(".tstep").forEach((s, i) => s.addEventListener("click", () => selectLesson(i)));
  menu.querySelectorAll("[data-lesson]").forEach((b) => b.addEventListener("click", () => selectLesson(lesson + +b.dataset.lesson)));
  new ResizeObserver(() => placeLesson(true)).observe(steps);   // (hidden, the list has no size)
  selectLesson(lesson);
}
// ---- Flight log: a line per flight, and the selected one's numbers ----
let logged = [], flight = 0, played = [];              // played: the times of the flights that can be replayed
const TRIANGLE = `<svg class="rt" viewBox="0 0 9 11"><polygon points="0,0 9,5.5 0,11" fill="currentColor"/></svg>`;
function readLog() {
  logged = flights();
  const all = recorded(), kept = recorded(true);       // another kite's flight plays after a reload, so it has to be stored
  played = logged.filter((f) => (f.kite === KITE ? all : kept).includes(f.at)).map((f) => f.at);
}
function openLogged(how) {                             // the selected flight: "replay" or "review"
  const f = logged[flight];
  if (!f || !played.includes(f.at)) return;
  if (f.kite !== KITE) { pickedKite = f.kite; reloadPicked(how, f.at); return; }
  const r = recording(f.at);
  if (r) how === "replay" ? startReplay(r, "log") : openReview(r, "log");
}
function selectFlight(i) {
  flight = Math.max(0, Math.min(logged.length - 1, i));
  const page = menu.querySelector('[data-page="log"]'), list = page.querySelector(".llist"), f = logged[flight];
  page.classList.toggle("none", !f); askClear(false);
  page.querySelectorAll('[data-go="replay"], [data-go="review"]').forEach((b) => { b.disabled = !f || !played.includes(f.at); });
  if (!f) return;
  const row = (l) => `<div class="lrow">${[played.includes(l.at) ? TRIANGLE : "", flightDate(l.at), KITE_CARD[l.kite]?.[0] ?? l.kite, PILOT_TEXT[l.pilot], `${l.wind} m/s`, statusWord(l.result), fmtTime(l.time), l.optimum === null ? "–" : `${signed(l.optimum, 0)} %`].map((t) => `<span>${t}</span>`).join("")}</div>`;
  list.innerHTML = logged.map(row).join("");
  list.children[flight].classList.add("on"); list.children[flight].scrollIntoView({ block: "nearest" });
  page.querySelector(".lnum").innerHTML = fld("Energy", ...energyIn(f.energy / 3600, signedTxt)) + fld("Mean power", ...(f.cycles ? powerIn(f.power, signedTxt) : ["–", "kW"])) + fld("Best cycle", ...(f.cycles ? powerIn(f.best, signedTxt) : ["–", "kW"])) +
    fld("Cycles", f.cycles) + fld("Highest altitude", f.highest, "m") + fld("Peak force", ...forceIn(f.force));
}
// Clear log asks once: the button turns into the question, with Clear and Keep
const clearEl = menu.querySelector(".lclear");
function askClear(ask) {
  clearEl.innerHTML = ask ? `Clear ${logged.length === 1 ? "this flight" : `all ${logged.length} flights`}?<button data-clear="yes">Clear</button><button data-clear="no">Keep</button>` : `<button data-clear="ask">Clear log</button>`;
}
clearEl.addEventListener("click", (e) => {
  const c = e.target.closest("[data-clear]")?.dataset.clear;
  if (c === "yes") { clearFlights(); clearRecordings(); readLog(); selectFlight(0); }
  else if (c) askClear(c === "ask");
});
menu.querySelector(".llist").addEventListener("click", (e) => { const r = e.target.closest(".lrow"); if (!r) return; const onIt = e.target.closest(".rt"); selectFlight([...r.parentElement.children].indexOf(r)); if (onIt) openLogged("replay"); });
// ---- Credits: its two views; the references are drawn from the one list (references.js) ----
function referenceText(r) {
  const at = r.doi ? [`https://doi.org/${r.doi}`, `doi:${r.doi}`] : r.url ? [r.url, r.url.replace("https://", "")] : null;
  const title = r.type === "software" && r.url ? `<i>${r.title}</i>` : r.title;
  const where = [r.journal && `<i>${r.journal}</i>${r.volume ? ` ${r.volume}` : ""}`, r.publisher, r.pages, r.year].filter(Boolean).join(", ");
  return [r.authors, title, where].filter(Boolean).map((t) => `${t}. `).join("") + (at ? `<a href="${at[0]}" target="_blank" rel="noopener">${at[1]}</a>` : "");
}
{
  const page = menu.querySelector('[data-page="credits"]'), list = page.querySelector(".crefs"), tabs = page.querySelectorAll("[data-credits]");
  const rows = (refs) => refs.map((r) => `<div><span class="k">${r.usedFor || ""}</span><span>${referenceText(r)}</span></div>`).join("");
  const more = REFERENCES.filter((r) => !r.usedFor).sort((a, b) => a.authors.localeCompare(b.authors));
  list.innerHTML = rows(REFERENCES.filter((r) => r.usedFor)) + (more.length ? `<div class="sec">Further reading</div>${rows(more)}` : "");
  tabs.forEach((b) => b.addEventListener("click", () => {
    page.classList.toggle("refs", b.dataset.credits === "refs"); list.scrollTop = 0;
    tabs.forEach((t) => t.classList.toggle("on", t === b));
  }));
}
menu.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => selectMode(b.dataset.mode)));
menu.querySelectorAll("[data-run]").forEach((b) => b.addEventListener("click", () => selectRun(+b.dataset.run)));
menu.querySelectorAll("[data-ghost]").forEach((b) => b.addEventListener("click", () => selectGhost(b.dataset.ghost === "1")));
menu.querySelectorAll("[data-tod]").forEach((b) => b.addEventListener("click", () => selectTime(b.dataset.tod)));
menu.querySelectorAll("[data-path]").forEach((b) => b.addEventListener("click", () => selectPath(b.dataset.path)));
document.getElementById("m-wind-down").addEventListener("click", () => setMenuWind(menuWind - 1));
document.getElementById("m-wind-up").addEventListener("click", () => setMenuWind(menuWind + 1));
// ---- the Ready card, and the countdown (06 menus step 19) ----
// One route (06 step 86, Dario 20 Dec): Fly in Flight setup shows the card, to confirm: the kite,
// the run and the keys, with Back to the page it came from (S, not shown: Flight setup). It flies by itself after READY_AUTO s, the last READY_SHOW counted
// on the Fly button with a magenta bar running down; Enter flies sooner, always through the full COUNT s countdown
// over the scene. Esc in the countdown returns to the page the card was opened from.
const READY_AUTO = 15, READY_SHOW = 5, COUNT = 3;      // [s]
const READY_FADE = 230;                                 // [ms] the card's content and its window box fading out together (0.2 s, a little margin) before the run or countdown (M1)
const WIN_IN = 460;                                     // [ms] back from the card: its content out (--swap-out, 0.18 s) as the window resizes, then the content in (--swap-in, 0.28 s)
const readyEl = document.getElementById("ready"), countEl = document.getElementById("count");
const readyFly = readyEl.querySelector(".rfl"), readyBar = readyEl.querySelector(".rbar");
let readyT0 = null, countEnd = null;                    // [ms] performance.now(): the card opened, the countdown ends
const readyOpen = () => readyT0 !== null, counting = () => countEnd !== null;
const runText = () => runLength > 0 ? ["Timed", runLength % 60 ? `${runLength} s` : `${runLength / 60} min`] : ["Free flight", ""];
const PILOT_TEXT = { easy: "Easy", hard: "Hard", auto: "Autopilot" };
function fly() {
  if (menuPage === "tutorial") { startTour(); return; }
  showReady();                                         // the scene keeps its kite until Fly on the Ready card (Dario 20 Dec)
}
let readyFrom = null;                                   // the page the card was opened from (Esc in the countdown goes back there)
// the Ready card's Flight rows: label and field, as the stop cards (06 step 75)
const readyRow = (label, value) => `<span class="lab">${label}</span><span class="fv">${value}</span>`;
const READY_DESC = { v3: "Soft wing LEI", ap2: "Rigid wing", megawes: "Rigid wing" };   // short, no maker (Flight setup keeps the long text)
// the keys for this pilot (as in HELP), then the ones everyone has
function readyKeys(plane) {
  const row = (ks, what) => `<span class="rkc">${ks.map((k) => keycap(k)).join("")}</span><span>${what}</span>`;
  const r = [];
  if (mode === "auto") r.push(row(["←", "→"], "correct the steering"));
  else if (plane && mode === "hard") r.push(row(["←", "→"], "aileron"), row(["↑", "↓"], "elevator trim"), row(["Q", "E"], "rudder"));
  else if (plane) r.push(row(["←", "→"], "turn"));
  else { r.push(row(["←", "→"], "steer the kite")); if (mode === "hard") r.push(row(["↑", "↓"], "power / depower")); }
  if (mode !== "auto") r.push(row(["Space"], "hold to reel in"));
  r.push(row(["C"], "camera"), row(["B"], "ground station view"), row(["I"], "info layer"), row(["P"], "pause"), row(["H"], "help"));
  return r.join("");
}
function showReady() {
  readyFrom = menuPage;
  const k = pickedKite, name = KITE_CARD[k][0], len = runText()[1];   // the picked kite (the page may fly another)
  readyEl.querySelector(".rk").innerHTML = `<div class="pw"><canvas class="pic" data-kite="${k}"></canvas></div>` +
    `<div class="rkn"><b>${name}</b><span class="lab">${READY_DESC[k] || ""}</span></div>`;
  readyEl.querySelector(".rflt").innerHTML = readyRow("Time", len || "Unlimited") + readyRow("Pilot", PILOT_TEXT[mode]) +
    readyRow("Wind speed", `${menuWind} m/s`);
  readyEl.querySelector(".rkeys").innerHTML = readyKeys(k !== "v3");
  winEl.style.setProperty("--rdw", `${readyEl.offsetWidth}px`);   // the menu window resizes to the card (step 85)
  winEl.style.setProperty("--rdh", `${readyEl.offsetHeight}px`);
  readyT0 = performance.now(); readyCount(null);
  menu.classList.add("ready");
  requestAnimationFrame(readyTick);
}
// the Fly button: "Fly", or "Fly in 5" … "Fly in 1" over the bar (left: [s] to go)
function readyCount(left) {
  const t = left === null ? "Fly" : `Fly in ${Math.ceil(left)}`;
  if (readyFly.textContent !== t) readyFly.textContent = t;
  readyBar.style.transform = `scaleX(${left === null ? 0 : left / READY_SHOW})`;
}
function readyTick() {
  if (!readyOpen()) return;
  const left = READY_AUTO - (performance.now() - readyT0) / 1000;
  if (left <= 0) { readyKey("enter"); return; }        // time: as Fly
  readyCount(left <= READY_SHOW ? left : null);
  requestAnimationFrame(readyTick);
}
// the card fades out, then the run (or the countdown) starts
function leaveReady(then) {
  readyT0 = null;
  menu.classList.add("leaving");
  setTimeout(() => {
    then();
    if (inMenu) menu.classList.remove("ready", "leaving");
    else setTimeout(() => { if (!inMenu) menu.classList.remove("ready", "leaving"); }, OV_OUT);   // the card stays out while the menu fades (step 85)
  }, motionOff ? 0 : READY_FADE);
}
function closeReady() {                                // the card leaves, then the menu window grows back in (CSS .from-ready)
  readyT0 = null;
  menu.classList.add("from-ready"); menu.classList.remove("ready");
  clearTimeout(menu._frT); menu._frT = setTimeout(() => menu.classList.remove("from-ready"), motionOff ? 0 : WIN_IN);
}   // back to the title (or on to Flight setup): the card fades out, then the window in (CSS)
function readyKey(k) {
  // another kite: the veil fades over the card itself (one motion), no card fade first: that would hand back to the menu,
  // whose window grew back in under the veil (Dario 20 Dec)
  if (k === "enter") { if (otherPage()) { readyT0 = null; reloadPicked(); } else leaveReady(() => { startCount(readyFrom); startFlyIn(); }); }
  else if (k === "s") { openPage("setup", true, true); closeReady(); }   // Flight setup set at full size while hidden, then it fades in as the card fades out (step 63)
  else if (k === "escape") closeReady();
}
readyEl.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
readyEl.querySelectorAll("[data-ready]").forEach((b) => b.addEventListener("click", () => readyKey(b.dataset.ready)));
// The countdown: the run is set up and held (paused, no pause card) while a big 3, 2, 1
// counts over the scene, with the kite and the run under it; Esc goes back to the menu.
let countFrom = null, countResume = false;               // the menu page Esc in the countdown returns to; a resume's countdown
// The run set up and held; the number comes with startFlyIn (under the veil: once it lifts, step 121)
function startCount(from = null) {
  countFrom = from; countResume = false;
  startGame(mode, menuWind, true);
  paused = true;
  if (!sim.out.er) sim.step(1 / 240);                 // a first state, so the scene and the rows are set up (as showMenu)
}
// The fly-in (issue 15): the camera comes down from high behind the station into the Pilot view (views.js flyIn), rests there
// a moment, and the 3, 2, 1 runs out over the last seconds of it. The run is held, the wind and the land keep moving.
// Reduced motion: only the 3, 2, 1.
const FLY_IN = 5, FLY_REST = 1.5;                      // [s]
let flyT0 = null;                                      // [ms] performance.now(): it started; null: none, or the count is over
const flying = () => flyT0 !== null && performance.now() - flyT0 < FLY_IN * 1000;
function startFlyIn(wait = 0) {
  if (motionOff) { flyT0 = null; countShow(COUNT); return; }
  camMode = 0; freeLook = false;
  flyT0 = performance.now() + wait;
  countShow(COUNT, wait + (FLY_IN + FLY_REST - COUNT) * 1000);
}
// the panels: away during the flight, then they fade in
let landT = 0;
const SKY_IN = 1.2;                                    // [s] the lines in the sky fade in with them: the land alone first, then the path to fly
let skyK = 1;
function showSky(dt) {
  const k = !inMenu && flying() ? 0 : Math.min(1, skyK + dt / SKY_IN);
  if (k === skyK) return;
  skyK = k;
  streamers.fade(THREE.MathUtils.smoothstep(k, 0, 1));
}
// the wind window, the optimum path and the ghost are for a kite on its tether: once it breaks they fade out
const GRID_OUT = 0.6;                                  // [s]
let gridK = 1;
function showGrid(dt) {
  gridK = THREE.MathUtils.clamp(gridK + (sim.broken === null ? dt : -dt) / GRID_OUT, 0, 1);
  windWindow.group.visible = !inMenu && gridK > 0;
  for (const lines of [optimum, windWindow]) lines.fade(THREE.MathUtils.smoothstep(skyK, 0, 1) * THREE.MathUtils.smoothstep(gridK, 0, 1));
}
function showLanding() {
  const b = document.body.classList, on = !inMenu && flying();
  if (on === b.contains("flying")) return;
  b.toggle("flying", on); b.toggle("landing", !on); clearTimeout(landT);
  if (on) insetK = 0;                                  // (the drum's picture is on the canvas: it slides out from under its bar)
  else landT = setTimeout(() => b.remove("landing"), 600);
}
function skipFlyIn() { sceneFade(); stopCount(); countShow(COUNT); }
// resuming a paused run (06 step 107): once the card has closed, the 3, 2, 1 over the held run, then it goes on
// (Esc: back to the pause card)
function resume() {
  if (counting()) return;                              // (a second click on Resume)
  leaveAsk = false; saveNote = "";
  countResume = true;
  countShow(COUNT, motionOff ? 0 : OV_OUT + OV_GAP);
}
// wait [ms]: a card closes first (the run held, keys off, as in the count)
function countShow(sec, wait = 0) {
  countEnd = performance.now() + wait + sec * 1000;
  setShown(countEl, true, wait);
  countEl.querySelector(".cn").textContent = "";
  requestAnimationFrame(countTick);
}
function countTick() {
  if (!counting()) return;
  const left = (countEnd - performance.now()) / 1000;
  if (left <= 0) { stopCount(); paused = false; return; }
  const n = countEl.querySelector(".cn"), t = String(Math.ceil(left));
  if (left <= COUNT && n.textContent !== t) {          // (not while a card is still closing)                            // each number pops in
    n.textContent = t;
    n.classList.remove("pop"); void n.offsetWidth; n.classList.add("pop");
  }
  requestAnimationFrame(countTick);
}
function stopCount() { countEnd = flyT0 = null; setShown(countEl, false); }

// ---- the guided flight (issue 18): the five lessons of tutorial.js in one flight, with a card at the bottom ----
// The flight is held at the start of every lesson (paused, without the Paused card) until Enter: a beginner who reads doesn't
// crash. The V3, Easy, by day, from the ground, free flight, no optimum path and no ghost. A crash or a broken tether: Enter flies the same lesson again.
const TOUR_FLY_IN = false;                             // true: the camera's fly-in plays first (not Dario's choice yet)
const TOUR_WIND = 10;                                  // [m/s]
const TOUR_QUIET = 1;                                  // [s] no stall warnings this long after take-off: the kite is stalled for its first half second, with nothing to press. 0: shown, as in every other flight
const tourEl = document.getElementById("tour");
let tour = null;                                       // { i: the lesson (past the last: the end), held, m: its memory, at: how far, stop: what ended the flight }
const onGround = () => sim.t < 0.02;                   // not taken off yet
function startTour() {
  pickKite(FLIGHT_STD.kite, true);
  if (otherPage()) { reloadPicked("tour"); return; }
  selectRun(0); selectGhost(false); selectPath("none"); setMenuWind(TOUR_WIND);
  const scene = flownTime;                             // the player's own scene, for the next flight
  selectTime("day"); startGame(mode, menuWind, true); flownTime = scene;
  tour = {}; tourLesson(0);
  if (!sim.out.er) sim.step(1 / 240);                 // a first state, so the scene and the rows are set up
  if (TOUR_FLY_IN && !motionOff) { camMode = 0; freeLook = false; flyT0 = performance.now(); }
}
function tourLesson(i) { Object.assign(tour, { i, held: true, m: {}, at: { k: 0, say: "" }, stop: "" }); paused = true; }
function tourStop(kind) {
  if (tour.held) return;                               // (seen already)
  tourLesson(tour.i);
  tour.stop = kind === "ranout" ? "The tether ran off the drum. Hold [Space] sooner to reel in." : kind === "broke" ? "The tether broke and the kite came down." : "The kite hit the ground. Steer it back up before it gets too low.";
}
function tourGo() {                                    // Enter on a held card
  if (tour.i >= LESSONS.length) { showMenu("setup"); return; }
  if (sim.crashed || sim.broken !== null) { tour.stop = ""; relaunch(); }   // (held under its 3, 2, 1)
  else if (onGround()) { countResume = true; countShow(COUNT); }
  else paused = false;
}
function tourLeave() { const i = tour.i; showMenu(i < LESSONS.length ? "tutorial" : null); selectLesson(i); }
// true: the key is used here. While held only the keys that change the view pass on
function tourKey(e) {
  if (paused && !tour.held) return false;              // the Paused card
  const k = e.key.toLowerCase();
  if (k === "escape") tourLeave();
  else if (flying()) { if (!e.repeat) { sceneFade(); flyT0 = null; } }
  else if (k === "enter") { if (tour.held && !e.repeat) tourGo(); }
  else return tour.held && !"cbih".includes(k);
  return true;
}
function updateTour(o) {
  if (tour && !paused) {
    tour.held = false;
    const [shortest, longest] = switchLengths(), cy = sim.cycle;
    tour.at = LESSONS[tour.i].step({ t: sim.t, launching: o.launching, elevation: o.elevation, azimuth: o.azimuth, length: o.L, phase: o.phase, shortest, longest, closed: cy.closed, last: cy.last }, tour.m);
    if (tour.at.done) { const flown = tour.i === LESSONS.length - 1 ? cy.last : null; tourLesson(tour.i + 1); tour.flown = flown; }
  }
  // on the ground the kite stands where the card goes: the card waits higher up, is away for the 3, 2, 1 and comes back at the bottom
  if (tour && !tourEl.classList.contains("ov-in")) tourEl.classList.toggle("up", onGround());
  setShown(tourEl, !!tour && !inMenu && !helpOpen && !counting() && (tour.held || !o.launching || o.elevation > 5));
  if (tour && !counting()) drawTour();                 // (as it was while it fades out)
}
function drawTour() {
  const { i, held, at, stop, flown } = tour, end = i >= LESSONS.length, l = LESSONS[i];
  const keyed = (t) => t.replace(/\[(.+?)\]/g, (_, k) => keycap(k)), btn = (k, what) => `<button data-tour="${k}">${k === "skip" ? "" : keycap(k)}${what}</button>`;
  let title = l?.title, text = l?.flight, say = held ? "Paused" : at.say;
  if (stop) { text = stop; say = "Same lesson again, from take-off"; }
  if (end) {
    title = flown ? "Full pumping cycle complete" : "That was the last lesson"; say = "";
    const E = flown && energyIn(Math.abs(flown.energy) / 3600, signedTxt).join(" ");
    text = !flown ? "Next: a timed run, to compare the power with the optimum."
      : flown.energy > 0 ? `It generated ${E} more than it consumed. Next: a timed run, to compare the power with the optimum.`
      : `It consumed ${E} more than it generated. Fly faster figure eights while reeling out to generate more.`;
  }
  const keys = end ? btn("Enter", "set up a timed run") + btn("Esc", "main menu")
    : (held ? btn("Enter", stop ? "try again" : "continue") : "") + btn("skip", "skip") + btn("Esc", "leave");
  const html = `<div class="th"><b>${title}</b><span>${end ? "" : `Lesson ${i + 1} of ${LESSONS.length}`}</span></div><p>${keyed(text)}</p>` +
    `<div class="tb">${LESSONS.map(() => "<i></i>").join("")}</div><div class="tf"><span>${keyed(say)}</span><div>${keys}</div></div>`;
  if (tour.html !== html) { tour.html = html; tourEl.innerHTML = html; }
  tourEl.classList.toggle("wait", held);
  tourEl.querySelectorAll(".tb i").forEach((b, j) => b.style.setProperty("--k", j < i ? 1 : j === i ? at.k.toFixed(3) : 0));
}
tourEl.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
tourEl.addEventListener("click", (e) => { const b = e.target.closest("[data-tour]"); if (!b || !tour) return; if (b.dataset.tour === "skip") tourLesson(tour.i + 1); else tourKey({ key: { Enter: "enter", Esc: "escape" }[b.dataset.tour] }); });

// debug URL options ?mode=easy|hard &warm=SECONDS skip the entry screen
if (params.has("run")) selectRun(+params.get("run"));   // 0: free flight
if (params.has("mode") || params.has("warm")) startGame(params.get("mode") || "hard", +(params.get("wind") || 8), false);
// &brk=SECONDS: break the tether then (weak link; &brk=-SECONDS: a rupture along the line)
const brk = params.has("brk") ? +params.get("brk") : null;
if (params.has("warm")) { const n = +params.get("warm") * 240; for (let i = 0; i < n; i++) {
  if (holdSteer !== null) sim.cmd.us = holdSteer;
  if (brk !== null && sim.t >= Math.abs(brk)) breakLine(brk >= 0);
  sim.step(1 / 240);
} }
// ?menu=setup: open on Flight setup; ?menu=ready: the Ready card over Flight setup; ?menu=count: the fly-in and the run
// (Fly on the Ready card with another kite reloads into it). The option then leaves the address.
const startPage = ["setup", "ready"].includes(params.get("menu")) ? "setup" : null;
if (params.has("menu") || params.has("flight")) { const q = new URLSearchParams(location.search); q.delete("menu"); q.delete("flight"); q.delete("replay"); if (q.has("tod") && params.has("menu")) q.delete("tod"); history.replaceState(null, "", `${location.pathname}${q.size ? `?${q}` : ""}`); }
const menuParam = params.get("menu");
if (menuParam === "count") { startCount("setup"); flyT0 = Infinity; liftVeil(() => startFlyIn()); }   // Fly on the Ready card with another kite:
else {                                                 // its page, the count once the veil has lifted
  if (menuParam === "tour") startTour();               // the Tutorial's Start with another kite loaded
  else if (inMenu) { showMenu(startPage, menuParam === "ready" || params.has("run")); if (menuParam === "ready") showReady(); }
  liftVeil();                                          // every page opens from dark (06 step 122)
}

// Steering is as you see it. From the ground you look at the kite's belly, in the Chase view at its back, so there the same
// turn goes the other way on the screen: the keys swap. A key keeps the sense it was pressed with until it is let go, so a
// change of view in the middle of a turn doesn't turn the kite round.
const heldSense = new Map();                           // key held -> true: pressed in the Chase view
function eitherSide(left, right) {                     // [key, key]: is one of them held, on each side as seen from the ground
  for (const k of [...left, ...right]) if (!keys.has(k)) heldSense.delete(k); else if (!heldSense.has(k)) heldSense.set(k, CAM_MODES[camMode] === "chase");
  const on = (own, other) => own.some((k) => heldSense.get(k) === false) || other.some((k) => heldSense.get(k) === true);
  return [on(left, right), on(right, left)];
}
// aircraft inputs: Easy commands the course rate, Hard the surfaces. The
// surfaces' signs differ between the aircraft (the AP2's +aileron rolls left, MegAWES's right):
// each key acts by the moment it makes, found once from the aircraft's own model
const PLANE_SIGN = PLANE ? (() => {
  const K = globalThis.KitePhysics, co = sim.coeffs6, a = PLANE.assist.alphaOut;
  const de = K.trimElevator(co, a, PLANE.surfaces.max[1]), cm = (sv) => co.evaluate(a, 0, 0, 0, 30, 0, 0, 0, sv).CM;
  return [0, 1, 2].map((k) => { const sv = [0, de, 0]; sv[k] += 0.05 * PLANE.surfaces.max[k]; return Math.sign(cm(sv)[k] - cm([0, de, 0])[k]) || 1; });
})() : null;
let planeLast = performance.now(), apOverride = false, apSteer = 0;   // apSteer: the pilot's steering, u_s
function readInputsPlane() {
  const now = performance.now(), dt = Math.min((now - planeLast) / 1000, 0.1); planeLast = now;
  const [left, right] = eitherSide(["arrowleft", "a"], ["arrowright", "d"]);
  if (!inMenu && !paused && !run.over && sim.broken === null) {
    const want = keys.has(" ") ? "in" : "out";
    if (sim.phase !== want) sim.setPhase(want);
  }
  const cmd = sim.cmd, A = PLANE.assist, m = PLANE.surfaces.max, [sa, se, sr] = PLANE_SIGN;
  if (cmd.assist) {
    cmd.turn = A.turnRate * ((right ? 1 : 0) - (left ? 1 : 0));   // > 0: right turn as seen from the ground
    cmd.alphaSet = sim.phase === "in" ? A.alphaIn : A.alphaOut;
    cmd.surf = sim.surf.slice();                       // bumpless to Hard
  } else {
    // the pilot sees the belly: a right turn (as seen from the ground) rolls the
    // aircraft to its left (M_x < 0), half the aileron's range
    cmd.surf[0] = -sa * 0.5 * m[0] * ((right ? 1 : 0) - (left ? 1 : 0));
    // ↑: more angle of attack (nose up, M_y > 0), the full range in 7.5 s; it stays
    const trim = se * m[1] / 7.5 * dt;
    if (keys.has("arrowup")) cmd.surf[1] = Math.min(Math.max(cmd.surf[1] + trim, -m[1]), m[1]);
    if (keys.has("arrowdown")) cmd.surf[1] = Math.min(Math.max(cmd.surf[1] - trim, -m[1]), m[1]);
    // E: the nose to the aircraft's left (M_z < 0: right as seen from the ground), a third of the range
    const [q, e] = eitherSide(["q"], ["e"]);
    cmd.surf[2] = -sr * m[2] / 3 * ((e ? 1 : 0) - (q ? 1 : 0));
  }
}
function readInputs() {
  if (PLANE) { readInputsPlane(); return; }
  const c = DATA.controls;
  const [left, right] = eitherSide(["arrowleft", "a"], ["arrowright", "d"]);
  // +u_s turns the kite left as seen by the pilot
  apOverride = left || right;
  apSteer = (left ? c.steering_range[1] : 0) + (right ? c.steering_range[0] : 0);
  if (autopilot) return;                             // the autopilot flies; ←/→ only correct its steering (frame())
  sim.cmd.us = apSteer;
  if (holdSteer !== null && !left && !right) sim.cmd.us = holdSteer;
  // the pumping phase: reel-in while Space is held
  if (!inMenu && !paused && !run.over && !sim.launching && sim.broken === null) {
    const want = keys.has(" ") ? "in" : "out";
    if (sim.phase !== want) sim.setPhase(want);
  }
  if (mode !== "hard" && !sim.tripped) return;       // the auto winch sets the depower (until it trips)
  if (keys.has("arrowup")) sim.cmd.up = c.depower_range[0];
  else if (keys.has("arrowdown")) sim.cmd.up = c.depower_range[1];
  else sim.cmd.up = sim.up;
}

// ---------------- the replay (issue 23) ----------------
// A recorded flight (recorder.js) played in the scene: every frame the simulation's state is taken from the recording
// (playReplay) instead of from sim.step(), so all that draws a flight draws this one. What the replay changes is kept and put
// back when it closes. It opens in the Pilot view with no panels; I brings them, with that moment's values.
const HANDS_OFF = 3;                                   // [s] without the mouse or a key: the time bar fades
const SKIP = 5;                                        // [s] an arrow key's jump
const SIM_KEPT = ["x", "L", "up", "us", "t", "broken", "cycle", "out", "crashed", "phase"];
const whoEl = document.getElementById("rwho"), replayBar = buildReplayBar(document.getElementById("rbar"), { keycap, fmtTime: (t) => fmtTime(t), on: replayDo });
const footH = () => replay && rowsOn() ? 2 * STRIP_H : STRIP_H;   // [px] taken at the page's bottom: the strip, the time bar
function startReplay(r, from) {                        // r: a recording; from: "card" (this run's stop card) or "log"
  sceneFade(); sim = runSim; showFlyer(); setTime(flownTime);
  const play = openRecording(r), pick = (o, ks) => Object.fromEntries(ks.map((k) => [k, o[k]]));
  replay = { rec: play, from, t: play.t0, speed: 1, playing: true, moved: performance.now(), jumped: false, rover: !!rover && play.flag(0, "launching") && play.t0 < 1,
    kept: { sim: pick(sim, SIM_KEPT), wind: sim.cmd.windRef, rate: sim.cmd.rateScale, pump: { ...sim.cmd.pump }, run: { ...run }, mode, runLength, camMode, freeLook, infoLayer, insetView, ghostOn, pathShow, kcuOn, kcuMini, paused, inMenu, lineCut, viewBefore, tab: sideTab,
            rover: rover?.group.visible, side: { ...rec }, dome: [domePts, domePtsT] } };
  Object.assign(run, { over: false, strikes: 0, strikeLog: [], lastCycleEnd: null, breakWhat: play.breakWhat || "", breakDetail: "" });
  mode = play.pilot; runLength = play.run; paused = inMenu = freeLook = false; camMode = 0; lineCut = false; viewBefore = null; infoLayer = 3; insetView = -1; insetK = 0; insetBig = false; setKcu(false); kcuMini = false; setHelpOpen(false);
  events.L = []; events.R = []; conds.L.clear(); conds.R.clear(); centreEv = null;   // no message of the flight before
  if (rover) { if (replay.rover) { placeRover(); rover.release(1); } else rover.group.visible = false; }
  hideResults(); setShown(menu, false); document.body.classList.remove("in-menu"); rec.axes = {};
  helpKeys.innerHTML = HELP.replay; setTab(SIDE_TABS[0]);
  whoEl.innerHTML = [["Kite", KITE_CARD[play.kite][0]], ["Pilot", PILOT_TEXT[play.pilot]], ["Wind", `${play.wind} m/s`], ["Date", flightDate(play.at)], ["Status", statusWord(play.result)]]
    .map(([lab, v]) => `<span><span class="lab">${lab}</span>${v}</span>`).join("");
  replayBar.open(play);
  glide.T = 0; seekReplay(play.t0); layoutView();
}
function closeReplay() {
  sceneFade();
  const { kept: k, from, rec: play } = replay;
  if (from === "card") { replay.t = play.t1; refill(); }   // the path flown, up to the end again
  Object.assign(sim, k.sim); Object.assign(sim.cmd, { windRef: k.wind, rateScale: k.rate }); Object.assign(sim.cmd.pump, k.pump);
  Object.assign(run, k.run); ({ mode, runLength, camMode, freeLook, infoLayer, insetView, ghostOn, pathShow, paused, inMenu, lineCut, viewBefore } = k);
  if (rover) rover.group.visible = k.rover;
  replay = null;
  document.body.classList.remove("replay", "num", "drum", "idle");
  Object.assign(rec, k.side); [domePts, domePtsT] = k.dome; setKcu(k.kcuOn); kcuMini = k.kcuMini; setTab(k.tab); setHelpOpen(false);
  helpKeys.innerHTML = HELP[mode]; firstFrame = true; glide.T = 0;
  if (from === "log") { showMenu("log"); selectFlight(Math.max(logged.findIndex((f) => f.at === play.at), 0)); return; }
  layoutView(); setShown(results, true);
}
function seekReplay(t) { replay.t = Math.max(replay.rec.t0, Math.min(replay.rec.t1, t)); replay.jumped = true; }
// after a jump: what builds up in flight, filled in as if it had been flown up to here (the path, the position view, the plots)
function refill() {
  const { rec: play, t } = replay, some = (span, step, f) => { for (let u = Math.max(play.t0, t - span); u < t; u += step) f(u); };
  trail.clear(); some(40, 0.05, (u) => trail.add(V(play.pos(u)), u));
  domePts = []; domePtsT = -1; ctlPts = []; ctlPtsT = -1; polarTrail = []; polarT = -Infinity;
  if (rowsOn()) some(DOME_TRAIL_T, DOME_TRAIL_DT, (u) => { const [x, y, z] = play.pos(u); domePts.push(domeXY(Math.atan2(z, Math.hypot(x, y)) / DEG, Math.atan2(y, x) / DEG)); domePtsT = u; });
  rec.ref = null;
  if (sideOn()) { const cs = play.cycles.filter((c) => c.t0 <= t), c = cs[cs.length - 2] ?? cs[0]; some(c ? t - c.t0 + 0.3 : 60, 0.2, (u) => recordCycle(play.state(u).out)); rec.bars = cs.filter((c) => c.t1 <= t && c.valid).map((c) => c.power); }
  conds.L.clear(); conds.R.clear(); flashT = apPhase = null;
}
// the simulation as it was then; returns the flight time that went by [s]
function playReplay(dt) {
  const { rec: play } = replay, from = replay.t;
  if (replay.jumped) { replay.jumped = false; firstFrame = true; glide.t = glide.T; refill(); }
  else if (replay.playing && !replayBar.held) { replay.t = Math.min(play.t1, from + dt * replay.speed); if (replay.t >= play.t1) replay.playing = false; }
  const s = play.state(replay.t), cmd = sim.cmd, w = s.settings.wind;
  Object.assign(sim, { x: s.nodes, L: s.L, up: s.up, us: s.us, t: s.out.t, broken: s.broken, cycle: s.cycle, out: s.out, crashed: s.out.crashed, phase: s.out.phase });
  run.strikes = s.strikes;
  cmd.windRef = w; cmd.rateScale = s.settings.rateScale; Object.assign(cmd.pump, settingsOf([0, w, s.settings.scaleOut, s.settings.scaleIn, s.settings.inMode]));
  const b = document.body.classList, idle = replay.playing && !replayBar.held && !helpOpen && performance.now() - replay.moved > 1000 * HANDS_OFF;
  b.add("replay"); b.toggle("num", rowsOn()); b.toggle("drum", insetView >= 0); b.toggle("idle", idle);
  replayBar.set({ t: replay.t, playing: replay.playing, speed: replay.speed, view: freeLook ? "Free" : CAM_TEXT[camMode], info: rowsOn() });
  return replay.t - from;
}
function replayDo(act, v) {
  replay.moved = performance.now();
  if (act === "play") { if (replay.t >= replay.rec.t1) { seekReplay(replay.rec.t0); replay.playing = true; } else replay.playing = !replay.playing; }
  else if (act === "seek") seekReplay(v);
  else if (act === "speed") replay.speed = v;
  else if (act === "view") setCam(freeLook ? camMode : (camMode + 1) % CAM_MODES.length);
  else if (act === "info") setLayer(infoLayer % 3 + 1);
  else if (act === "close") closeReplay();
}
function replayKey(e) {
  replay.moved = performance.now();
  switch (e.key.toLowerCase()) {
    case " ": if (!e.repeat) replayDo("play"); break;
    case "arrowleft": seekReplay(replay.t - SKIP); break;
    case "arrowright": seekReplay(replay.t + SKIP); break;
    case "c": replayDo("view"); break;
    case "i": replayDo("info"); break;
    case "g": toggleGhost(); break;
    case "o": stepPath(); break;
    case "b": insetView = insetView + 1 < insetViews.length ? insetView + 1 : -1; if (insetView < 0) insetBig = false; break;
    case "h": setHelpOpen(!helpOpen); break;
    case "escape": replayDo("close"); break;
  }
}
for (const ev of ["pointermove", "pointerdown", "wheel"]) window.addEventListener(ev, (e) => { if (replay && (ev !== "pointermove" || e.movementX || e.movementY)) replay.moved = performance.now(); }, { passive: true });

// ---------------- frame loop ----------------
const DT = 1 / 240;
let acc = 0, last = performance.now();
const basis = new THREE.Matrix4();
const FRD_TO_SHAPE = new THREE.Quaternion(0, 1, 0, 0);   // pi about y: (x, y, z) -> (-x, y, -z)

// ground-station inset: the scene rendered again from a fixed camera into a small top-right box,
// or enlarged into a centred one. I shows and hides it. A white frame around the picture, a
// "Ground station [B]" tab on its top edge; enlarge and close sit in the picture's bottom-right corner;
// the same tab alone brings it back when hidden. A second view (from inside the housing) is
// off for now: DRUM_VIEW_2 = true brings it back, with [1] [2] boxes on the tab and B cycling. Parked (06 consistency C4;
// a close-up for the award video, Oriol's shot ideas): its tab predates the step-103 Ground station bar and needs reworking first.
const INSET_W = 224, INSET_H = 119, INSET_M = 10;                    // [CSS px] picture size and margin
const INSET_FRAME = 4, INSET_TAB = 32;                               // [CSS px] frame (3 padding + 1 line), tab height
const INSET_BIG = 0.6;                                               // enlarged: this share of the window
const INSET_VIEWS = [                                                // ground-station frame [m]
  { name: "drum view 1", pos: new THREE.Vector3(2.6, -2.0, 1.6), at: station.drum.clone().add(new THREE.Vector3(0.2, -0.1, -0.25)), fov: 38 },
  { name: "drum view 2", pos: new THREE.Vector3(-0.95, 0.35, 1.75), at: new THREE.Vector3(3, -0.6, 2.6), fov: 70 },
];
const DRUM_VIEW_2 = false;
const insetViews = DRUM_VIEW_2 ? INSET_VIEWS : INSET_VIEWS.slice(0, 1);
let insetView = 0, insetBig = false, kcuBig = false;                                 // index into insetViews, or -1 = off; enlarged
const insetCam = new THREE.PerspectiveCamera(38, INSET_W / INSET_H, 0.05, 500);
// the frame lets clicks through to the game; only its buttons take them
const insetFrame = document.createElement("div");
insetFrame.className = "inset-frame";
function insetButton(text, title, onClick) {
  const b = document.createElement("button");
  b.className = "ib"; b.textContent = text; b.title = title; b.tabIndex = -1;
  b.addEventListener("mousedown", (e) => e.preventDefault());       // no focus, or Space would press it
  b.addEventListener("click", onClick);
  return b;
}
const insetTab = document.createElement("div");
insetTab.className = "itab"; insetTab.innerHTML = "<span>Ground station</span>";
const insetViewBtns = insetViews.length > 1 ? insetViews.map((v, i) => insetButton(String(i + 1), v.name, () => { insetView = i; })) : [];
if (insetViewBtns.length) insetTab.append(...insetViewBtns);
else insetTab.insertAdjacentHTML("beforeend", keycap("B"));
const insetBar = document.createElement("div");
insetBar.className = "inset-bts";
const insetBigBtn = insetButton("⤢", "enlarge", () => { insetBig = !insetBig; if (insetBig && kcuBig) kcuSmaller(); });
insetBar.append(insetBigBtn);                            // (no ✕: the Ground station bar hides it)
insetFrame.append(...(insetViewBtns.length ? [insetTab] : []), insetBar);   // one view: no tab ("Ground station [B]" is with Info / Help)
// the Ground station bar (06 step 103): always at the top right, the inset's width; a click (or B) opens the
// view, which slides down from under it (insetK), and closes it, sliding back up; the rows below follow
const GS_H = 36;                                                     // [CSS px] the bar's height, as the kite's head
const gsBar = document.createElement("button");
gsBar.className = "l2h gsbar"; gsBar.tabIndex = -1; gsBar.title = "the ground-station view (B)";
gsBar.innerHTML = `<b>Ground station</b><span class="gsk"><span class="chev"></span>${keycap("B")}</span>`;
gsBar.addEventListener("mousedown", (e) => e.preventDefault());     // no focus, or Space would press it
gsBar.addEventListener("click", () => { insetView = insetView + 1 < insetViews.length ? insetView + 1 : -1; if (insetView < 0) insetBig = false; });
document.body.insertBefore(gsBar, document.getElementById("results"));
let insetK = 0, insetKt = 0;                                         // the view's slide: 0 up under the bar .. 1 down; its clock [ms]
const INSET_SLIDE = 200;                                             // [ms]
const insetTabH = () => Math.round((GS_H + 4) * insetScale());        // the bar and a 4 px gap above the picture's frame
const gsBarBottom = () => INSET_M + Math.round(GS_H * insetScale());
const WHO_TOP = 14, WHO_H = 48;                                       // [CSS px] the replay's description at the top left (index.html #rwho)
// [CSS px] the drum view's bottom edge (white frame and grey ring included)
const insetBottom = () => INSET_M + insetTabH() + INSET_FRAME + Math.round(INSET_H * insetScale()) + 3 + 1;
document.body.insertBefore(insetFrame, document.getElementById("results"));   // under the end-of-run dimming, like the rest
// The sidebar (layer 2): five tabs (Winch, Kite, Cycle, Wind, View): a click
// switches them; each run opens on the first.
const sideEl = document.getElementById("side");
const SIDE_TABS = ["winch", "kite", "cycle", "wind", "view"];
let sideTab = SIDE_TABS[0];                            // not saved: each run opens on Winch (step 54)
function setTab(t) {
  sideTab = t;
  sideEl.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
  sideEl.querySelectorAll("section").forEach((sec) => { sec.style.display = sec.dataset.tab === t ? "" : "none"; });
}
sideEl.querySelectorAll(".tabs [data-tab]").forEach((b) => {   // (not the ✕, which is no tab)
  b.tabIndex = -1;
  b.addEventListener("mousedown", (e) => e.preventDefault());   // no focus, or Space would press it
  b.addEventListener("click", () => setTab(b.dataset.tab));
});
setTab(sideTab);
// the slide is over (a slide reversed mid-way has no end of its own: the new one ends it)
sideEl.addEventListener("transitionend", (e) => { if (e.target === sideEl && e.propertyName === "translate") sideStopped(); });
viewBuilt = true;
layoutView();
// the picture in CSS px from the top-left: small top-right under its tab, or enlarged and centred (same shape)
// (at layer 2 in the view left of the sidebar, small at 85 %, as the rows)
const insetScale = () => 1 - 0.15 * shrinkFrac();   // 85 % with the sidebar, as the rows (body.side-shrunk)
function insetRect() {
  const W = viewW(), H = Math.round(pageH());
  if (!insetBig) {
    const w = Math.round(INSET_W * insetScale()), h = Math.round(INSET_H * insetScale());
    return { left: W - w - INSET_M - INSET_FRAME, top: INSET_M + insetTabH() + INSET_FRAME, w, h };
  }
  return bigRect(INSET_W / INSET_H);
}
function bigRect(aspect) {                             // a picture enlarged: centred in the view, INSET_BIG of it at most
  const W = viewW(), H = Math.round(pageH()), w = Math.round(Math.min(INSET_BIG * W, INSET_BIG * H * aspect)), h = Math.round(w / aspect);
  return { left: Math.round((W - w) / 2), top: Math.round((H - h) / 2), w, h };
}
function renderInset() {
  const on = insetView >= 0, now = performance.now(), dt = insetKt ? Math.min(now - insetKt, 50) : 0;   // (a slow frame doesn't skip the slide)
  insetKt = now;
  insetK = motionOff || insetBig ? (on ? 1 : 0) : Math.min(1, Math.max(0, insetK + (on ? 1 : -1) * dt / INSET_SLIDE));
  // the bar: right-aligned over the picture, scaled with it (85 % with the sidebar)
  const s = insetScale(), W = viewW();
  Object.assign(gsBar.style, { right: `${Math.round(pageW()) - W + INSET_M}px`, top: `${INSET_M}px`, transform: s < 1 ? `scale(${s.toFixed(3)})` : "" });
  gsBar.classList.toggle("on", on);
  const shown = insetK > 0 || (on && insetBig);
  insetFrame.style.display = shown ? "" : "none";
  if (!shown || inMenu) return;
  if (flying()) { insetK = 0; return; }
  const v = insetViews[Math.max(insetView, 0)], r0 = insetRect();
  // sliding: the picture comes down from under the bar (moved up by what is still hidden, clipped at the bar)
  const ease = (x) => 1 - (1 - x) * (1 - x), hide = insetBig ? 0 : Math.round((1 - ease(insetK)) * (r0.h + INSET_FRAME + 4));
  const r = { ...r0, top: r0.top - hide }, clipTop = insetBig ? 0 : Math.max(0, gsBarBottom() + 1 - (r.top - 3));
  // the frame: a 3 px white border round the picture (the picture itself is in the canvas
  // underneath, so the frame has no background) and a 1 px grey ring drawn as a shadow
  Object.assign(insetFrame.style, { left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.w}px`, height: `${r.h}px`,
                                    boxShadow: "0 0 0 1px var(--b-field-line)" + (insetBig ? ", 0 4px 30px rgba(0,0,0,0.5)" : ""),
                                    clipPath: clipTop ? `inset(${clipTop}px -40px -40px -40px)` : "" });
  insetViewBtns.forEach((b, i) => b.classList.toggle("on", i === insetView));
  insetBigBtn.textContent = insetBig ? "⤡" : "⤢"; insetBigBtn.title = insetBig ? "smaller" : "enlarge";
  if (insetCam.fov !== v.fov) { insetCam.fov = v.fov; insetCam.updateProjectionMatrix(); }
  insetCam.position.copy(groundStation.localToWorld(v.pos.clone()));
  insetCam.up.set(0, 0, 1); insetCam.lookAt(groundStation.localToWorld(v.at.clone()));
  const H = Math.round(pageH()), y = H - r.top - r.h;   // the viewport's y counts from the bottom
  const cut = Math.max(0, gsBarBottom() + INSET_FRAME - r.top);     // [px] of the picture still under the bar
  if (!insetBig && cut >= r.h) return;
  renderer.setScissorTest(true);
  renderer.setViewport(r.left, y, r.w, r.h); renderer.setScissor(r.left, y, r.w, r.h - (insetBig ? 0 : cut));
  renderer.render(scene, insetCam);
  renderer.setScissorTest(false); renderer.setViewport(0, 0, Math.round(pageW()), H);   // back to the whole canvas
}

// after dark: the lamps and the stars (night.js)
const night = buildNight({ scene, renderer, crafts: [{ group: kite, kite: kiteModel }, ...(PLANE ? [{ group: plane }] : [])], rover, sock: [...SOCK_AT, SOCK_POLE + 0.3], beacon: station.beacon });

function frame(now) {
  requestAnimationFrame(frame);
  if (!ready) { last = now; return; }
  updateSceneFade(now); showLanding();
  if (sideMoving) sizeView();                           // the sidebar slides: the view follows it
  const elapsed = Math.min((now - last) / 1000, 0.1); last = now;
  showSky(elapsed);
  if (!replay) readInputs();
  let stepped = 0;
  if (replay) stepped = playReplay(elapsed);
  else if (inMenu || (!paused && !run.over)) {
    acc += elapsed;
    while (acc >= DT) {
      // the autopilot keeps tracking the path, the phase, the winch and the depower;
      // while ←/→ are held, only its steering is replaced by the pilot's
      if (autopilot) { autopilot.update(); if (apOverride && !inMenu) sim.cmd.us = apSteer; }
      sim.step(DT); acc -= DT; stepped += DT;
      if (!inMenu) recorder.step(sim);
    }
  }
  if (inMenu) stepShow(elapsed);
  if (inMenu && (sim.out.crashed || sim.broken !== null)) { sceneFade(); startMenuFlight(); menuCam.fresh = true; }   // the menu's flight starts again
  updateRun(sim.out, stepped); updateTour(sim.out);
  if (inMenu && menuPage === "tutorial" && !motionOff) drawLesson(performance.now());
  const o = sim.out;
  if (!o.er) { renderer.render(scene, camera); sceneDrawn = true; return; }
  const p = V(sim.pos);

  if (o.q) {
    // 6dof: the body attitude q (FRD -> world); the shapes' frame (x from leading
    // to trailing edge, z up the bridle) is FRD turned by pi about its y axis
    kite.quaternion.set(o.q[1], o.q[2], o.q[3], o.q[0]).multiply(FRD_TO_SHAPE);
    zbCentre = o.er;
  } else {
    // kite attitude: z along the bridle (away from the tether), x from leading to
    // trailing edge: the airflow turned onto the heading (keeps the pitch, shows sideslip)
    const vaR = vec.dot(o.va_vec, o.er);
    const vaT = vec.norm(vec.sub(o.va_vec, vec.mul(o.er, vaR)));
    const flowOnHeading = vec.sub(vec.mul(o.er, vaR), vec.mul(o.heading, Math.max(vaT, 1)));
    const zb = o.collapsed ? vec.unit(vec.add(o.er, vec.mul(o.heading, 0.8))) : vec.unit(o.er);   // the wing axis (bridle line)
    const xa = vec.unit(vec.sub(flowOnHeading, vec.mul(zb, vec.dot(flowOnHeading, zb))));
    const yb = vec.cross(zb, xa);
    basis.makeBasis(V(xa), V(yb), V(zb));
    zbCentre = zb;
    kite.quaternion.setFromRotationMatrix(basis);
  }
  kite.position.copy(p);
  if (!softKite()) { plane.position.copy(p); plane.quaternion.set(o.q[1], o.q[2], o.q[3], o.q[0]); updatePlane(o); }
  else kiteModel.setShape(sim.up, sim.us);

  updateRover(o, elapsed);

  // tether: smooth curve through the simulated nodes (drum -> kite)
  const j = sim.broken;
  const drumNodes = j === null ? sim.nodes : sim.nodes.slice(0, j + 1);
  drawTether(tether, drumNodes, station.exit(o.L, V(drumNodes[1] ?? [1, 0, 1]).sub(V(drumNodes[0])).normalize()).toArray());   // drawn from the guide rollers, not the origin
  drawTether(tetherTop, j === null ? [] : sim.nodes.slice(j + 1));
  if (j === null) windWindow.setLength(sim.L);                  // after a break the window stays where it was
  updateGhost(o);
  const live = inMenu || !paused || flyT0 !== null || (tour?.held && onGround());                       // the wind keeps moving behind the menus
  const windDt = replay ? stepped : live ? elapsed : 0, shown = paused || inMenu || run.over ? 0 : replay ? stepped : elapsed;   // [s] the wind's and the messages' time: in a replay the flight's, faster, slower or still
  updateWindsock(windDt);
  station.update(o, stepped);

  // trail
  trail.add(p, o.t);

  // camera
  followBreak(); showGrid(elapsed);
  const mode = CAM_MODES[camMode];
  const kiteCentre = p.clone().addScaledVector(V(zbCentre), softKite() ? 9 : 0);   // the wing, not the KCU (aircraft: the CoM)
  clearColumn(!inMenu && mode === "pilot" && !freeLook && rowsOn(), elapsed, firstFrame && glide.t >= glide.T);
  orbit.enabled = canLook();
  seenBox.min.set(-12, -10, 0); seenBox.max.set(20, 10, 10);    // the station and the windsock
  seenBox.expandByPoint(kiteCentre); trail.bounds(seenBox);
  if (optimum.group.visible) seenBox.union(optimum.box);
  const seen = { t: o.t, wing: kiteCentre, out: V(zbCentre), heading: V(o.heading), box: seenBox, free: freePicture() };   // what the views need (views.js)
  if (inMenu) menuCamera(elapsed, seen);
  else {
    let view = views[mode](seen, replay && mode !== "orbit" ? elapsed * Math.max(1, replay.speed) : elapsed, firstFrame);
    pivot.copy(mode === "orbit" ? view.at : kiteCentre);
    if (freeLook) view = lookView();
    if (fovFixed) view.fov = fovFixed;
    applyView(camera, flying() ? flyIn((performance.now() - flyT0) / (FLY_IN * 1000), view) : view);
    glideOn(elapsed);
  }
  firstFrame = false;

  streamers.update(windDt, elapsed, windAt, p, !inMenu && mode === "chase");
  updateHud(o);
  updatePhaseRing(o, shown);
  updateMessages(o, shown);
  if (windWindow.group.visible) windWindow.update(p, camera, canvas3d.clientWidth, canvas3d.clientHeight);
  night.update(elapsed, replay ? replay.playing : inMenu || (!paused && !run.over));   // (the countdown holds the run paused)
  scenery.beforeRender(windDt, sim.cmd.windRef);
  streamers.group.visible = trail.group.visible = !inMenu;   // behind the menus only what is really there (the optimum and the grid are hidden in updateGhost and showGrid)
  if (warming) warmPicture();
  renderer.render(scene, camera); sceneDrawn = true;
  placeStrip();
  renderKcu();
  renderInset();
  if (inMenu && (menuPage === "setup" || readyOpen())) drawKiteCards(elapsed);   // the kite cards (and the Ready card's)   // the kite cards, on their own renderer
}

// ---------------- HUD ----------------
// One bar for every meter (06, "S3 + I2"): a grey track, one solid fill (amber and
// red past their limits, where the bar has them), a fine ruler under the track
// (every 10 %, longer at 0, 50 and 100 %). Markers under the bar: solid magenta
// triangles, one size, at the reel-out and reel-in settings (06 step 71: the hollow one looked bigger), a 3 px
// magenta line (an optimum range). A centred bar fills from its zero and has a thin
// zero tick through it. Built once; set() and the markers only move what changed.
const SVGNS = "http://www.w3.org/2000/svg";
// reel speed: symmetric about zero, to past the top reel-out speed (overspeed)
const WINCH_BAR_TOP = Math.max(6, DATA.winch.speed_max + 1);   // [m/s] (AP2: past its 10 m/s)
const BAR_H = 14;                                      // [px] track height; ruler and markers take 10 px under it
// marks: false for a bar that never shows a marker under its ruler (no optimum: the aircraft; steering, α, β), so its
// box holds the track and ruler alone and centres them (06 consistency)
function makeBar(width, { lo, hi, zero = null, amber = null, red = null, amberLo = null, zones = false, marks = true }) {   // amberLo: amber below it too (centred bars); zones: ink then red, no amber (tether force, length)
  width = Math.round(width);                           // the track's ends on whole pixels
  const frac = (x) => Math.min(Math.max((x - lo) / (hi - lo), 0), 1);
  const svg = document.createElementNS(SVGNS, "svg");
  const svgH = BAR_H + (marks ? 10 : 5);
  svg.setAttribute("class", "bar6"); svg.setAttribute("width", width); svg.setAttribute("height", svgH);
  svg.setAttribute("viewBox", `0 0 ${width} ${svgH}`); svg.style.overflow = "visible";
  let s = `<rect class="trk" width="${width}" height="${BAR_H}"/>`;
  for (const c of ["ink", "amb", "red", "amb lo"]) s += `<rect class="${c}" height="${BAR_H}" width="0"/>`;
  for (let i = 0; i <= 10; i++) {                      // the ruler: 1 px lines on the pixel grid
    const x = Math.min(Math.round(i * width / 10) + 0.5, width - 0.5);
    s += `<line x1="${x}" x2="${x}" y1="${BAR_H + 1}" y2="${BAR_H + (i % 5 ? 3 : 4)}"/>`;
  }
  if (zero !== null) s += `<rect class="zero" x="${(frac(zero) * width - 0.75).toFixed(2)}" y="-2" width="1.5" height="${BAR_H + 4}"/>`;
  s += `<rect class="opt band" y="${BAR_H + (zones ? 1 : 5)}" height="3" width="0" style="display:none"/>` +   // zones: on the scale, just under the track
       `<polygon class="opt mk-out" points="0,${BAR_H + 2} -5,${BAR_H + 9} 5,${BAR_H + 9}" style="display:none"/>` +
       `<polygon class="opt mk-in" points="0,${BAR_H + 2} -5,${BAR_H + 9} 5,${BAR_H + 9}" style="display:none"/>`;
  svg.innerHTML = s;
  const fills = ["ink", "amb", "red"].map((c) => svg.querySelector("." + c + ":not(.lo)")), fillLo = svg.querySelector(".amb.lo");
  const fz = red !== null ? frac(red) : amber !== null ? frac(amber) : 2;   // zones: ink, then red past the limit (tether length: its "nearly out" zone), no amber
  const fa = zones ? fz : amber !== null ? frac(amber) : red !== null ? frac(red) : 2, fr = zones ? fz : red !== null ? frac(red) : 2;
  const fl = amberLo !== null ? frac(amberLo) : -1;
  const cache = new Map();
  const attr = (el, k, v) => { const key = el.getAttribute("class") + k; if (cache.get(key) !== v) { el.setAttribute(k, v); cache.set(key, v); } };
  const piece = (el, a, b) => { attr(el, "x", (a * width).toFixed(1)); attr(el, "width", Math.max(b - a, 0) * width > 0.05 ? ((b - a) * width).toFixed(1) : "0"); };
  const mark = (cls) => {
    const el = svg.querySelector("." + cls);
    return (x) => {
      attr(el, "style", x === null ? "display:none" : "");
      if (x !== null) attr(el, "transform", `translate(${(frac(x) * width).toFixed(1)} 0)`);
    };
  };
  const band = svg.querySelector(".band");
  return {
    svg,
    set(x) {
      const a0 = zero !== null ? frac(zero) : 0, b0 = frac(x), a = Math.min(a0, b0), b = Math.max(a0, b0);
      piece(fillLo, a, Math.min(b, fl)); piece(fills[0], Math.max(a, fl), Math.min(b, fa));
      piece(fills[1], Math.max(a, fa), Math.min(b, fr)); piece(fills[2], Math.max(a, fr), b);
    },
    out: mark("mk-out"),                               // the reel-out setting (solid), or null
    in: mark("mk-in"),                                 // the reel-in setting, or null
    band(x0, x1) {                                     // an optimum range under the bar, or null
      attr(band, "style", x0 === null ? "display:none" : "");
      if (x0 !== null) { attr(band, "x", (frac(x0) * width).toFixed(1)); attr(band, "width", ((frac(x1) - frac(x0)) * width).toFixed(1)); }
    },
  };
}
// ---------------- message bars ----------------
// (06 step 47) Kite messages stack under the left column, ground-station messages
// under the right one; with the rows off, both under the drum view's height.
// Top to bottom: conditions (red above amber; each stays while it is true), then
// events (newest on top, each leaves after its time). What to do about the phase is
// on the phase tag (top centre) or the strip's phase cell (step 59), not here. Calm rules: a caution must be true for 0.5 s before it
// shows; a condition shows at least 2 s. At most four bars a side: the oldest
// events leave early. Each bar slides in and fades out (CSS, index.html).
const MAX_LENGTH_WARN = 40;                            // [m] warn this far before the tether runs off the drum
const DEPOWER_TOL = 0.1;                               // [m] Hard: depower this far off the optimum's setting is prompted
const CAUTION_DELAY = 0.5, COND_HOLD = 3;              // [s] (hold: a shown condition stays at least this long, so a flicker doesn't churn the bars)
const MAX_BARS = 4, BAR_GAP = 4;                       // a side; [CSS px] between bars and under a column
const BAR_ROOM = 56, STRIP_H = 60;                    // [CSS px] one bar and its gap; the strip (index.html --strip-h)
const hudLogo = document.getElementById("hud-logo");
const BAR_OUT = 320;                                   // [ms] a leaving bar: fade 150, then its slot closes 150
let msgClock = 0;                                      // [s] runs while flying, not while paused
// what the situation shows now: conditions per side (L kite, R ground station)
function liveMessages(o) {
  const easy = mode !== "hard", more = rowsOn();
  const tip = (s) => mode === "auto" || replay ? "" : s;         // what to press or steer: not when the autopilot flies (06 step 66)
  const Lmax = DATA.tether.length_max, Tmax = DATA.tether.force_max;
  const L = [], R = [];
  if (o.broken !== null) {                             // the rest no longer applies
    const where = `${o.height.toFixed(0)} m up, ${Math.hypot(sim.pos[0], sim.pos[1]).toFixed(0)} m out`;
    R.push(msg("warning", "broken", run.breakWhat || "Tether broken",
      !o.tripped ? "drum stopping"
      : o.collapsed ? `kite collapsed: ${causeWords(o.collapseReason).toLowerCase()}`
      : [run.breakDetail, tip(`bring it down: <span style="white-space:nowrap">${keycap("↑")} power, ${keycap("↓")} depower</span>`), where].filter(Boolean).join("<br>")));   // one part per line, no middle dots (06 step 74)
    return { L, R };
  }
  // the kite
  if (o.collapsed) L.push(msg("warning", "collapsed", `Kite collapsed: ${causeWords(o.collapseReason).toLowerCase()}`,
    o.model === "6dof" ? "re-inflates when the wind hits the front again" : ""));
  else {
    const quiet = tour && sim.t < TOUR_QUIET;          // the guided flight's take-off: no stall warnings
    if (o.deepStall && !quiet) L.push(msg("warning", "deep-stall", "Deep stall", tip(`depower ${keycap("↓")} to recover`)));
    else if (o.stalled && !quiet) L.push(msg("warning", "stall", "Stall"));
    if (!o.taut) L.push(msg("caution", "slack", "Tether slack", tip("ease the turn or reel in faster")));
    if (o.sideslip && more) L.push(msg("caution", "sideslip", `Sideslip ${Math.abs(o.betaDeg).toFixed(0)}°`, tip("steer back")));
  }
  // the ground station
  if (o.overload) R.push(msg("warning", "overload", `Overload, ${(100 * o.T / Tmax).toFixed(0)} %`,
    tip(easy ? "fly higher or less crosswind" : "depower or fly less crosswind")));
  if (o.phase === "out" && o.L > Lmax - MAX_LENGTH_WARN) R.push(msg("caution", "nearly-out", "Tether nearly out", tip(`hold ${keycap("Space")}`)));
  if (o.overspeed && (more || !easy)) R.push(msg("caution", "overspeed", "Drum overspeed", tip("depower or fly less crosswind")));   // Hard: it strikes
  return { L, R };
}
function updateMessages(o, dt) {
  msgClock += dt;
  const lists = { L: [], R: [] };
  if (!inMenu && !run.over && !o.crashed && !paused) {   // crashed and paused keep their own sign
    const live = liveMessages(o);
    for (const side of ["L", "R"]) {
      // conditions: a caution waits CAUTION_DELAY; once shown, held COND_HOLD
      const seen = conds[side], now = new Set();
      for (const m of live[side]) {
        now.add(m.key);
        let c = seen.get(m.key);
        if (!c) seen.set(m.key, c = { since: msgClock, shown: false });
        c.m = m;
        if (!c.shown && (m.kind === "warning" || msgClock - c.since >= CAUTION_DELAY)) Object.assign(c, { shown: true, until: msgClock + COND_HOLD, t0: msgClock });
      }
      for (const [k, c] of seen) if (!now.has(k) && !(c.shown && msgClock < c.until)) seen.delete(k);
      const shownC = [...seen.values()].filter((c) => c.shown)
        .sort((a, b) => (b.m.kind === "warning") - (a.m.kind === "warning") || a.t0 - b.t0).map((c) => c.m);   // red first, then in arrival order
      const head = shownC;
      // events: count down; when the side is full the oldest (first) leave early
      events[side] = events[side].filter((e) => (e.left -= dt) > 0);
      const room = stackDocked[side] ? Math.max(sideMax[side] - 2, 1)   // docked: info cards under the two blocks, as many as fit
        : Math.max(sideMax[side] - head.length, 0);
      if (events[side].length > room) events[side].splice(0, events[side].length - room);
      lists[side] = [...head, ...events[side]];
    }
  }
  placeStacks(lists);
  for (const k of ["L", "R"]) {
    if (!blocksIn[k]) { drawStack(stackEl[k], lists[k]); continue; }
    // in a column: the warnings block, the cautions block (each one bar, quiet or lit), the info cards under them
    // (or beside the column when they don't fit under it, placeStacks)
    const isW = (m) => m.kind === "warning", isC = (m) => m.kind === "caution";
    setBlock(msgBlock[k].w, lists[k].filter(isW)); setBlock(msgBlock[k].c, lists[k].filter(isC));
    drawStack(stackEl[k], lists[k].filter((m) => !isW(m) && !isC(m)));
  }
  // the centre (06 steps 52, 55, 59, 96): Autopilot or the mode, the phase tag (every layer), the cycle result
  const C = [];
  if (!inMenu && !run.over && !paused && (replay || !o.crashed)) {
    if (replay) C.push({ kind: "mode", key: "replay", html: `<svg width="13" height="16" viewBox="0 0 13 16"><polygon points="0,0 13,8 0,16" fill="currentColor"/></svg><span>Replay</span>` });
    else if (autopilot && o.broken === null) C.push({ kind: "ap", key: "ap", html: `<svg class="apd" viewBox="0 0 14 14"><circle class="r" cx="7" cy="7" r="6.25"/><circle class="f" cx="7" cy="7" r="4"/></svg><span>Autopilot</span>` });   // one SVG: ring and dot share a centre at any zoom
    else if (o.broken === null) C.push({ kind: "mode", key: "mode", html: `<span>${PILOT_TEXT[mode]}</span>` });   // Easy / Hard, in the Autopilot tag's place (06 step 82)
    if (replay && (o.broken !== null || o.crashed)) C.push({ kind: "phase", key: "phase-end", html: `<span class="pr"><span class="pw">${phaseWord}</span></span>` });   // (no ring: nothing reels)
    else if (o.broken === null)                        // every layer, minimal too (06 step 96)
      C.push({ kind: "phase", key: "phase", html: `<span class="pr">${ringSvg(o.launching || o.phase === "out")}<span class="pw">${phaseWord}</span></span>` });
    if (phaseHtml) C.push({ kind: "cue", key: "cue", html: phaseHtml });   // what to do: a tab that slides out beside the phase tag (06 step 82)
    if (centreEv && (centreEv.left -= dt) <= 0) centreEv = null;
    if (centreEv) C.push(centreEv);
  }
  const x = `${Math.round(viewW() / 2)}px`;
  if (centreEl.style.left !== x) centreEl.style.left = tourEl.style.left = x;
  if (helpOpen && helpEl.style.left !== x) helpEl.style.left = x;   // the key list too (06 consistency B4)
  drawStack(centreEl, C);
  const tag = centreEl.querySelector('.wb.phase:not(.out):not([data-key="phase-end"]) .bar'), cueTab = centreEl.querySelector(".wb.cue:not(.out) .bar");
  if (tag) { paintPulse(tag, cueTab ? 0 : phaseK); tag.querySelector(".rg").setAttribute("transform", `rotate(${ringAngle.toFixed(1)} 16 16)`); }
  if (cueTab) paintPulse(cueTab, phaseK);        // the switch pulse on the tab that asks for the key; the autopilot's flash (no tab) on the phase tag
}
// the stacks' places: under the columns (scaled with them at layer 2); with the rows off,
// both at one height, under the drum view (the same when it is off: not in the corners)
function placeStacks(lists) {
  const s = insetScale(), rows = rowsOn(), sc = s < 1 ? `scale(${s.toFixed(3)})` : "";
  const clearTop = INSET_M + insetTabH() + INSET_FRAME + INSET_H + 3 + 1 + 6;   // [CSS px] under the small drum view
  const put = (el, top, right, left) => {
    const t = `${top}px`;
    if (el.style.top !== t) el.style.top = t;
    if (el.style.transform !== sc) el.style.transform = sc;
    if (right !== undefined && el.style.right !== `${right}px`) el.style.right = `${right}px`;
    if (left !== undefined && el.style.left !== `${left}px`) el.style.left = `${left}px`;
  };
  // with the rows: in each column's last row (docked); the kite side only if four bars fit under its column (the aircraft's
  // long column, short windows: beside it at the top instead). Minimal: the top corners, only while there are messages.
  // bars that fit from a column's slot down to above the strip, at most MAX_BARS
  const fitN = (top, col, low) => Math.min(MAX_BARS, Math.floor((pageH() - low - top - msgSlot[col].offsetTop * s) / (BAR_ROOM * s)));
  const nL = fitN(INSET_M, "L", footH() + BAR_GAP), nR = fitN(+l2Gs.dataset.top || INSET_M, "R", footH() + BAR_GAP);
  // the two blocks stay in the column when they fit; the info cards (Wind) under them only if they fit too, measured in
  // px (a card is taller than a bar), else beside the column at the top. No room for the blocks: the slot hides and every
  // message goes beside the column (the aircraft's long column, short windows; 06 consistency B3)
  for (const [k, n, col] of [["L", nL, l2Kite], ["R", nR, l2Gs]]) {
    blocksIn[k] = stacksDocked && n >= 2;
    const vis = n >= 2 ? "" : "hidden";                   // (by room only, so it doesn't flash back as the rows leave)
    if (msgSlot[k].style.visibility !== vis) msgSlot[k].style.visibility = vis;
    const top = k === "L" ? INSET_M : +l2Gs.dataset.top || INSET_M, slot = msgSlot[k];
    const room = pageH() - footH() - BAR_GAP - top - (slot.offsetTop + msgBlock[k].c.offsetTop + msgBlock[k].c.offsetHeight) * s;
    // the cards' full height, not their animated one (a new card grows from 0 as it slides in), so the choice holds
    const need = [...stackEl[k].children].reduce((h, c) => h + (c.classList.contains("out") ? 0 : (c.querySelector(".bar")?.offsetHeight ?? 0) + 4), 0) * s;
    const hold = stackDocked[k] ? 0 : 8;                // (a few px of hysteresis)
    dockStack(k, blocksIn[k] && need <= room - hold);
  }
  sideMax.L = blocksIn.L ? nL : MAX_BARS; sideMax.R = blocksIn.R ? nR : MAX_BARS;
  if (!stackDocked.L && (lists.L.length || stackEl.L.childElementCount))
    put(stackEl.L, rows && !stacksDocked ? INSET_M : clearTop, undefined, rows && stacksDocked ? INSET_M + Math.round((l2Kite.offsetWidth + 6) * s) : INSET_M);
  if (!stackDocked.R && (lists.R.length || stackEl.R.childElementCount))
    put(stackEl.R, clearTop, Math.round(pageW()) - viewW() + INSET_M);
}
// one side's bars, by key: new ones slide in, gone ones fade out (and are removed after), the rest stay put
function drawStack(box, list) {
  const live = [...box.children].filter((el) => !el.classList.contains("out"));
  const keep = new Set(list.map((m) => m.key)), fresh = [];
  for (const el of live) if (!keep.has(el.dataset.key)) {
    el.classList.remove("in"); el.classList.add("out");
    setTimeout(() => el.remove(), motionOff ? 0 : BAR_OUT);
  }
  let ref = box.firstElementChild;
  for (const m of list) {
    let el = live.find((e) => e.dataset.key === m.key);
    if (!el) {
      el = document.createElement("div");
      el.className = `wb ${m.kind}`; el.dataset.key = m.key; el.dataset.html = m.html;
      el.innerHTML = `<div><div class="bar">${m.html}</div></div>`;
      fresh.push(el);
    } else if (el.dataset.html !== m.html) { el.querySelector(".bar").innerHTML = m.html; el.dataset.html = m.html; }
    while (ref && ref.classList.contains("out")) ref = ref.nextElementSibling;   // leaving bars keep their slots
    if (el === ref) ref = ref.nextElementSibling;
    else box.insertBefore(el, ref);
  }
  if (!fresh.length) return;
  void box.offsetHeight;                               // their start (closed, see-through) is drawn first, so they slide
  for (const el of fresh) el.classList.add("in");

}
// the tether lengths where the optimum (or the fallback) switches phase
function switchLengths() { return sim.switchLengths(); }
// The status strip (06): readouts along the bottom. Each field is built once;
// each frame only its number changes. Left: what the kite does now; right:
// how well you are doing.
const stripEl = document.getElementById("strip");
function readout(label, unit, width, right) {
  const el = document.createElement("div");
  el.className = "ro";
  el.innerHTML = `<span class="lab">${label}</span><span class="f" style="min-width:${width}px"><span class="in"><b></b>` +
                 (unit ? `<span class="u">${unit}</span>` : "") + `</span></span>`;
  stripEl.insertBefore(el, right ? null : stripEl.querySelector(".gap"));
  const num = el.querySelector("b"), unitEl = el.querySelector(".u"), labEl = el.querySelector(".lab");
  let shown = null;
  return {
    el,
    set(text, u) {                                       // touch the page only on a change; a unit may change with the size
      if (text !== shown) { num.textContent = text; shown = text; }
      if (u && unitEl && unitEl.textContent !== u) unitEl.textContent = u;
    },
    label(text) { if (labEl.textContent !== text) labEl.textContent = text; },
    show(on) { el.style.display = on ? "" : "none"; },
  };
}
// a field with no number: label and an empty field, filled by the caller
function stripField(label, cls, right) {
  const el = document.createElement("div");
  el.className = cls === "meter" ? "ro stk" : "ro";    // meters: the label above (06 consistency B1)
  el.innerHTML = `<span class="lab">${label}</span><span class="f ${cls}"></span>`;
  stripEl.insertBefore(el, right ? null : stripEl.querySelector(".gap"));
  return { el, f: el.querySelector(".f"), show(on) { el.style.display = on ? "" : "none"; } };
}
const roPower = readout("Power", "kW", 104);
// Tether force meter: the bar from 0 to 125 % of the rating, ink up to the rating, red
// above (06 step 90). A magenta line on its scale around the optimum's tension for
// this phase (timed runs and free flight). Only at layer 3 (minimal); with the rows it is in the right column.
const TENSION_TOP = 1.25, OPT_BAND = 0.075;            // [x rating] scale end; the optimum's line is +-7.5 % of the rating
const roTension = stripField("Tether force", "meter");
const tensionBar = makeBar(100, { lo: 0, hi: TENSION_TOP, amber: 0.8, red: 1, zones: true, marks: !PLANE });
roTension.f.append(tensionBar.svg);
function updateTension(o) {
  roTension.show(!rowsOn());                           // layers 1 and 2: in the right column (step 59)
  const Tmax = DATA.tether.force_max;
  tensionBar.set(Math.max(o.T, 0) / Tmax);
  let k = null;                                        // the optimum's tension for this phase (timed runs and free flight)
  if (sim.optimum && !o.launching && o.broken === null)
    k = sim.optimum.at(o.phase === "out" ? "reel_out_tension" : "reel_in_tension", sim.cmd.windRef) / Tmax;
  tensionBar.band(k === null ? null : k - OPT_BAND, k + OPT_BAND);
}
// Hard, layer 3: a small depower bar (no number) after Tether force, as the depower is the
// pilot's; marks at the optimum's reel-out (left) and reel-in (right) settings
const roDepower = stripField("Depower", "meter");
const [DEPOWER_LO, DEPOWER_HI] = DATA.controls.depower_range;   // [m] power-tape length: more is more depowered
const depowerStripBar = makeBar(100, { lo: DEPOWER_LO, hi: DEPOWER_HI });   // as wide as the other meters (06 consistency)
roDepower.f.append(depowerStripBar.svg);
// Tether length meter (layer 3, as Tether force): black, red over the "nearly out" zone; the next switch's magenta triangle
// Reel speed meter (layer 3, 06 step 102; only with a manual winch since step 112): as the Reel speed row, centred at zero, red past the drum's limit
const roReel = stripField("Reel speed", "meter");
const reelStripBar = makeBar(100, { lo: -WINCH_BAR_TOP, hi: WINCH_BAR_TOP, zero: 0, red: DATA.winch.speed_max, marks: !PLANE });
roReel.f.append(reelStripBar.svg);
// the optimum's reel speed for this phase at the set wind (06 step 106): reel-out +, reel-in − (the table's sign);
// null without an optimum (the aircraft), at the launch or with the tether broken. A triangle on both Reel speed bars
const optReelSpeed = (o) => sim.optimum && !o.launching && o.broken === null
  ? sim.optimum.at(o.phase === "out" ? "reel_out_speed" : "reel_in_speed", sim.cmd.windRef) : null;
const roLength = stripField("Tether length", "meter");
const lengthStripBar = makeBar(100, { lo: 0, hi: DATA.tether.length_max, amber: DATA.tether.length_max - MAX_LENGTH_WARN, zones: true, marks: !PLANE });
roLength.f.append(lengthStripBar.svg);
function updateLength(o) {
  // layers 1 and 2: the Reel speed row. Minimal: only with a manual winch; the auto winch (every pilot mode now) sets its
  // own speed, so there is nothing to act on (06 consistency, Dario)
  roReel.show(!rowsOn() && o.winchMode !== "auto"); reelStripBar.set(o.vWinch); reelStripBar.out(optReelSpeed(o));
  roLength.show(!rowsOn());                            // layers 1 and 2: the Tether length row
  lengthStripBar.set(o.L);
  const [lIn, lOut] = switchLengths(), outPh = o.launching || o.phase === "out", on = !!sim.optimum && o.broken === null;
  lengthStripBar.in(on && outPh ? lOut : null); lengthStripBar.out(on && !outPh ? lIn : null);
}
const roOpt = readout("Optimum", "%", 70),
      roEnergy = readout("Net energy", "Wh", 92), roTime = readout("Time left", "", 74, true);
roOpt.el.classList.add("opt");                         // magenta, as the optimum everywhere
// the strip's order (06 steps 96, 102, 105), all on the left: Power, Net energy, Optimum, Reel speed, Tether force, Depower (Hard), Tether length;
// Strikes (Hard) then Time at the right, then the logo at the strip's right end (06 consistency B2)
for (const r of [roPower, roEnergy, roOpt, roReel, roTension, roDepower, roLength]) stripEl.insertBefore(r.el, stripEl.querySelector(".gap"));
// Strikes (Hard): three squares, red when used. Also shown if a strike happens in
// another mode (an overspeed strikes in Easy too).
const roStrikes = stripField("Strikes", "pips", true);
roStrikes.f.innerHTML = "<i></i>".repeat(STRIKES_MAX);
const pipEls = [...roStrikes.f.querySelectorAll("i")];
stripEl.insertBefore(roStrikes.el, roTime.el);
stripEl.append(hudLogo);                               // last, after every field (Strikes is made here, after the others)
// The fields only Minimal has: show() says whether one is wanted, placeStrip() puts it there. With the layer they slide in
// from the right one after another, and leave the other way round; at any other time they are just there or not.
const MOVERS = [roReel, roTension, roDepower, roLength, roStrikes], stripGap = stripEl.querySelector(".gap");
for (const m of MOVERS) { m.want = m.on = true; m.show = (on) => { m.want = on; }; }
const STRIP_STEP = 80, STRIP_SLIDE = 350, STRIP_FROM = 200;   // [ms] from one field to the next, a field's slide; [px] how far it comes, if there is room
let layerAt = -Infinity, slides = [], sliding = [];    // when the layer last changed [ms]; the animations running, and their fields
function endSlides() { for (const a of slides) { a.onfinish = null; a.cancel(); } slides = []; sliding = []; for (const m of MOVERS) m.el.style.display = m.on ? "" : "none"; }
function placeStrip() {
  const changed = MOVERS.filter((m) => m.want !== m.on);
  if (!changed.length) return;
  for (const m of changed) m.on = m.want;
  if (performance.now() - layerAt > 250 || motionOff || inMenu || replay) { endSlides(); return; }
  if (changed.length === sliding.length && changed.every((m) => sliding.includes(m))) { for (const a of slides) a.reverse(); return; }   // the layer changed back: turn round where they are
  const on = changed[0].on;
  endSlides(); sliding = changed;
  for (const m of changed) m.el.style.display = "";    // (while they leave too)
  const all = (changed.length - 1) * STRIP_STEP, far = Math.min(STRIP_FROM, stripGap.offsetWidth), lastLeft = changed.filter((m) => m !== roStrikes).pop();
  const slide = (el, i, frames) => slides.push(el.animate(frames, { duration: STRIP_SLIDE, delay: i * STRIP_STEP, endDelay: all - i * STRIP_STEP, fill: "both", easing: "cubic-bezier(.2,.7,.2,1)" }));
  const across = [{ transform: `translateX(${far}px)`, opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: "none", opacity: 1 }];
  changed.forEach((m, i) => {
    const w = m.el.offsetWidth;                        // Strikes, at the right: out from behind Time's left edge
    slide(m.el, i, m === roStrikes ? [{ transform: `translateX(${w}px)`, clipPath: `inset(0 ${w}px 0 0)` }, { transform: "none", clipPath: "inset(0)" }] : across);
    if (m === lastLeft) slide(stripGap, i, across);    // the line after the last field comes with it
  });
  slides[0].onfinish = endSlides;                      // (they all last equally long, with their waits)
  if (!on) for (const a of slides) { a.currentTime = all + STRIP_SLIDE; a.reverse(); }
}
let pipsShown = -1;
function updateStrikes() {
  roStrikes.show(runLength > 0 && (mode === "hard" || run.strikes > 0) && !rowsOn());   // with the rows: on the Tether force row
  if (run.strikes !== pipsShown) { pipEls.forEach((p, i) => p.classList.toggle("used", i < run.strikes)); pipsShown = run.strikes; }
}
function updateStrip(o) {
  roPower.set(...powerIn(o.power));                      // a real minus sign, and no "−0.0"
  updateTension(o);
  updateLength(o);
  updateStrikes();
  // Net energy: live, the counted cycles plus the open one so far (a cycle that ends not counted drops out again).
  // Optimum: the run's score (runOptPct), so "–" before the first counted cycle and a new number only when a cycle counts
  // (a live mean power would say nothing: about 200 % in the first reel-out).
  const pct = runOptPct();
  roOpt.show(!PLANE);                                    // the aircraft have no optimum
  roOpt.set(pct !== null ? signed(pct, 0) : "–");
  const timed = runLength > 0;                           // free flight: no clock; the energy shows (06 step 98), as the Optimum does
  roTime.show(timed && !replay);
  roEnergy.set(...energyIn(netEnergy(o) / 3600));
  // past 0:00 with a cycle to finish: the time left for that (updateRun)
  if (timed) { roTime.label(run.lastCycleEnd !== null ? "Last cycle" : "Time left"); roTime.set(fmtTime((run.lastCycleEnd ?? runLength) - o.t)); }
}
// a number with a real minus sign and no "−0"
function signed(x, digits) { const s = Math.abs(x).toFixed(digits); return (x < 0 && +s !== 0 ? "−" : "") + s; }
// big values (MegAWES) change unit so they fit their fields: kW to MW from 1000 kW, Wh to kWh from 10 000 Wh; [text, unit]
const powerIn = (W, f = signed) => Math.abs(W) >= 999.5e3 ? [f(W / 1e6, 2), "MW"] : [f(W / 1000, 1), "kW"];
const energyIn = (Wh, f = signed) => Math.abs(Wh) >= 9999.5 ? [f(Wh / 1000, 1), "kWh"] : Math.abs(Wh) >= 999.5 ? [f(Wh / 1000, 2), "kWh"] : [f(Wh, 0), "Wh"];   // kWh from 1000 Wh (06 step 102)
// The phase, as the tag at the top centre shows it (the strip's phase cell is gone, 06 consistency C2): the word, and
// the ring's gap turning clockwise on reel-out, anticlockwise on reel-in, at one
// turn per 2 s whatever the frame rate. Still while paused and with reduced motion.
let phaseWord = "";
const RING_SPEED = 180;                                // [deg/s]
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let ringAngle = -90;                                   // [deg] the gap's angle; SVG angles turn clockwise (y points down)
// Under the word, line 2 (06 steps 58, 61): what to do when it is time to switch ("hold
// [Space] to reel in"; Hard adds its depower hint), or Hard's depower hint mid-phase;
// nothing otherwise: the cue tab beside the phase tag at the top centre (step 82). At switch time the tag pulses pale
// pink, CUE_PERIOD per in-and-out, until the switch; the autopilot switches by itself, so
// it gets one longer pulse at each switch: up to pink, held, back (AP_FLASH; 06 step 71), a steady tint with reduced motion.
const CUE_PERIOD = 1.5;                                // [s]
const AP_FLASH = [0.4, 1.8, 3.4];                      // [s] the autopilot's switch: pink by, held until, grey again by
const MAG_RGB = [192, 57, 154], PINK_RGB = [246, 213, 236], WHITE_RGB = [255, 255, 255], LINE_RGB = [154, 161, 170];
let apPhase = null, flashT = null, cueT = 0;           // the autopilot's last phase; [s] into its pulse, or null; [s] into the cue
let phaseK = 0, phaseHtml = "";                        // this frame's pulse (0 grey .. 1 pink) and line 2
const mixRGB = (a, b, k) => a.map((c, i) => Math.round(c + (b[i] - c) * k)).join(",");
function paintPulse(el, k) {                           // a tag: translucent white to pink, its border to magenta
  const key = k ? k.toFixed(3) : "";
  if (el.dataset.k === key) return;
  el.dataset.k = key;
  if (!k) { el.style.background = el.style.borderColor = el.style.boxShadow = ""; return; }
  el.style.background = `rgba(${mixRGB(WHITE_RGB, PINK_RGB, k)},${(0.55 + 0.45 * k).toFixed(3)})`; el.style.borderColor = `rgb(${mixRGB(LINE_RGB, MAG_RGB, k)})`;
}
function phaseLineOf(o, cue) {
  if (o.broken !== null) return "";
  const pl = (t, act) => `<span class="pl${act ? " do" : ""}">${t}</span>`;
  if (mode === "auto" || replay) return "";            // nothing to press
  const easy = mode !== "hard", hand = !easy && !PLANE, pump = sim.cmd.pump;
  if (o.launching) return pl(easy ? "reel-out starts by itself" : `power up ${keycap("↑")} once airborne`, true);
  if (cue === "in") return pl(`hold ${keycap("Space")} to reel in${hand ? ` and depower ${keycap("↓")}` : ""}`, true);
  if (cue === "out") return pl(`release ${keycap("Space")} to reel out${hand ? ` and power up ${keycap("↑")}` : ""}`, true);
  if (hand && o.phase === "in" && o.up < pump.upIn - DEPOWER_TOL) return pl(`depower ${keycap("↓")} to the right mark`, true);
  if (hand && o.phase === "out" && o.up > pump.upOut + DEPOWER_TOL) return pl(`power up ${keycap("↑")} to the left mark`, true);
  return "";
}
// the phase tag's ring (06 step 61): the strip's, its gap a break in the stroke (the tag's background
// changes, so no patch over it), turned by ringAngle; + on reel-out
const ringSvg = (plus) => `<svg width="26" height="26" viewBox="-1 -1 34 34" aria-hidden="true">` +
  `<circle class="rg" cx="16" cy="16" r="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-dasharray="64 5.1" stroke-dashoffset="-2.55"/>` +
  `<line x1="11.5" y1="16" x2="20.5" y2="16" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>` +
  (plus ? `<line x1="16" y1="11.5" x2="16" y2="20.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>` : "") + `</svg>`;
function switchCue(o) {                                // "in" (time to reel in), "out", or null
  if (mode === "auto" || replay || o.broken !== null || o.collapsed || o.launching || inMenu || run.over) return null;
  const [lIn, lOut] = switchLengths();                // timed and free flight alike (Dario 21 Dec; was timed only)
  if (o.phase === "out" && o.L >= lOut) return "in";
  if (o.phase === "in" && (o.L < 60 || o.L <= lIn)) return "out";   // (also when the tether gets short)
  return null;
}
function updatePhaseCue(o, dt) {
  const cue = switchCue(o);
  if (mode === "auto" && !replay && !inMenu && !o.launching && o.broken === null) {
    if (apPhase !== null && o.phase !== apPhase) flashT = 0;   // it switched
    apPhase = o.phase;
  } else apPhase = null;
  if (flashT !== null && (flashT += dt) >= AP_FLASH[2]) flashT = null;
  cueT = cue ? cueT + dt : 0;
  const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * x), [up, hold, end] = AP_FLASH;
  phaseK = cue ? (reducedMotion ? 1 : 0.5 - 0.5 * Math.cos(2 * Math.PI * cueT / CUE_PERIOD))   // grey, pink, grey per period
    : flashT === null ? 0 : reducedMotion ? 1
    : flashT < up ? ease(flashT / up) : flashT < hold ? 1 : ease(1 - (flashT - hold) / (end - hold));
  phaseHtml = phaseLineOf(o, cue);
}
function updatePhaseRing(o, dt) {
  const out = o.launching || o.phase === "out";        // launching: the tether pays out
  const word = o.broken !== null ? "Tether broken" : replay && o.crashed ? "Crashed" : o.launching ? "Launch" : out ? "Reel-out" : "Reel-in";
  phaseWord = word;
  updatePhaseCue(o, dt);
  if (reducedMotion || o.broken !== null) return;
  ringAngle = (ringAngle + (out ? 1 : -1) * RING_SPEED * dt) % 360;   // angle += direction x speed x time (the tag turns it, updateMessages)
}
// ---------------- the rows, layers 1 and 2 (06, "B2"; was layer 2 before the renumbering) ----------------
// No panels: each item is a see-through row with a dark label; numbers and bars
// sit in solid white boxes (number boxes 72 px). Kite top left: position view,
// Elevation, Azimuth, Height, Depower, Steering, Wind at kite. Ground station
// under the drum inset (as wide as its frame): Reel speed, Tether.
const l2Kite = document.getElementById("l2kite"), l2Gs = document.getElementById("l2gs");
// the kite's name above the position dome (06 step 103): the column's head, shown at every layer (the rows ladder in
// from under it); in the column so it scales with it when the sidebar opens
const kiteHead = document.createElement("div");
kiteHead.className = "l2h"; kiteHead.innerHTML = `<b>${KITE_CARD[KITE][0]}</b><span class="lab">${READY_DESC[KITE] || ""}</span>${PLANE ? "" : `<span class="gsk"><span class="chev"></span></span>`}`;   // (chevron: Minimal only, there it opens the KCU's picture)
l2Kite.appendChild(kiteHead);
// [px] 232 column - row padding (9 + 4) and lines - 72 number box - gap 6 - box lines and padding (4 + 4) = 129, less 1 px:
// at UI 0.9 the 1 px lines round up to a whole screen pixel, and a 129 px bar pushed its row's number box 0.4 px right (06 step 70)
const L2_BAR_W = 128;
function l2Row(parent, cls, html) {
  const el = document.createElement("div");
  el.className = "l2r " + cls; el.innerHTML = html;
  el.style.setProperty("--i", parent.children.length);   // its place in the column: the slide-in is staggered top to bottom
  parent.appendChild(el);
  let on = true;
  return { el, show(v) { if (v !== on) { el.style.display = v ? "" : "none"; on = v; } } };
}
const l2NumBox = (unit) => `<span class="bx n"><span class="in"><b></b>${unit ? `<span class="u">${unit}</span>` : ""}</span></span>`;
function l2Setter(el) {
  const b = el.querySelector("b");
  return (text) => { if (b.textContent !== text) b.textContent = text; };
}
// a number row: label left, number box right
function l2Num(parent, label, unit) {
  const r = l2Row(parent, "num", `<span class="lab">${label}</span>${l2NumBox(unit)}`);
  return { ...r, set: l2Setter(r.el) };
}
// a bar row: label above, the bar box and the number box under it
function l2Bar(parent, label, unit, opts, note = "") {   // note: html at the right of the heading line
  const r = l2Row(parent, "bar", `<div class="hd"><span class="lab">${label}</span>${note}</div><div class="bb"><span class="bx b"></span>${l2NumBox(unit)}</div>`);
  const bar = makeBar(L2_BAR_W, opts);
  r.el.querySelector(".bx.b").appendChild(bar.svg);
  return { ...r, bar, set: l2Setter(r.el) };
}
// a text row (the aircraft's surfaces, the model's notes)
function l2Text(parent) {
  const r = l2Row(parent, "txt", "");
  return { ...r, set(html) { if (r.el.dataset.html !== html) { r.el.innerHTML = html; r.el.dataset.html = html; } } };
}
// Kite position (P1): the half dome of the wind window seen from the ground
// station looking downwind (orthographic), grid every 15°; the kite as a dot
// with a fading trail of the last 3 s; the optimum's figure-eight dashed magenta.
const DOME_R = 80, DOME_W = 2 * DOME_R + 8, DOME_H = DOME_R + 6, DOME_CX = DOME_W / 2, DOME_CY = DOME_R + 3;
// elevation and azimuth [deg] to the picture; +azimuth (+y) is on the left, as seen from behind the station
function domeXY(el, az) {
  const e = el * DEG, a = az * DEG;
  return [DOME_CX - DOME_R * Math.cos(e) * Math.sin(a), DOME_CY - DOME_R * Math.sin(e)];
}
const ptsText = (pts) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
const TRAIL_DT = 0.05, TRAIL_PARTS = 6;               // [s] the Controls trail's sample step; drawn in parts of rising opacity
// the dome's trail (06 steps 50, 53, 76): about one whole figure-eight, blue, oldest faintest
const DOME_TRAIL_T = 20, DOME_TRAIL_DT = 0.1, DOME_TRAIL_PARTS = 10;   // [s] length, [s] sample step, parts
const domeRow = l2Row(l2Kite, "pos", (() => {
  let g = `<path class="rim" d="M${DOME_CX - DOME_R},${DOME_CY} A${DOME_R},${DOME_R} 0 0 1 ${DOME_CX + DOME_R},${DOME_CY} Z"/>`;
  for (let el = 15; el < 90; el += 15) g += `<polyline class="grid" points="${ptsText([domeXY(el, -90), domeXY(el, 90)])}"/>`;
  for (let az = -75; az <= 75; az += 15) {
    const pts = []; for (let el = 0; el <= 90; el += 5) pts.push(domeXY(el, az));
    g += `<polyline class="grid" points="${ptsText(pts)}"/>`;
  }
  for (let i = 0; i < DOME_TRAIL_PARTS; i++) g += `<polyline class="trail" style="opacity:${((i + 1) / DOME_TRAIL_PARTS).toFixed(2)}"/>`;
  g += `<circle class="dot" r="3.5" fill="var(--b-ink)"/>`;
  return `<svg class="dome" width="${DOME_W}" height="${DOME_H}" viewBox="0 0 ${DOME_W} ${DOME_H}">${g}</svg>`;
})());
// its other view (issue 14): the KCU's camera, looking up at the wing; soft kite only
const KCU_FRAME = 3;                                   // [CSS px] the white frame round the picture (.l2r.pos.kcu)
const KCU_ASPECT = 226 / 90;
const kcuCam = PLANE ? null : buildKcuCam(kiteModel, KCU_ASPECT);
let kcuOn = false, kcuMini = true;                     // the KCU's picture in the position window; and in Minimal, under the kite's head as the drum view under its bar
// big: enlarged in the middle of the view, as the drum view (one of the two at a time); the window shows the half dome meanwhile
function setKcu(on, big = false) {
  kcuOn = on && !!kcuCam; kcuBig = kcuOn && big;
  if (kcuBig) { insetBig = false; kcuBigRows = true; }
  domeRow.el.classList.toggle("kcu", kcuOn && !kcuBig);
  posTabs.forEach((b, i) => b.classList.toggle("on", kcuOn === (i === 1)));
}
const posTabs = PLANE ? [] : [["Position", "p"], ["KCU", "k"]].map(([text, cls], i) => {
  const b = document.createElement("button");
  b.className = `ptab ${cls}`; b.textContent = text; b.title = i ? "camera on the KCU, looking up at the kite (U)" : "where the kite is (U)"; b.tabIndex = -1;
  b.addEventListener("mousedown", (e) => e.preventDefault());   // no focus, or Space would press it
  b.addEventListener("click", () => setKcu(i === 1));
  domeRow.el.append(b); return b;
});
const kcuFrame = document.createElement("div"), kcuBar = document.createElement("div");   // the enlarged picture's frame, as the drum view's
kcuFrame.className = "inset-frame kcuf"; kcuBar.className = "inset-bts"; kcuFrame.style.display = "none";
const kcuBigBtn = insetButton("⤡", "smaller", () => { if (kcuBig) kcuSmaller(); else { kcuBig = true; kcuBigRows = false; insetBig = false; } });
kcuBar.append(kcuBigBtn);                              // (no ✕: the Position tab, and in Minimal the kite's head, hides it)
kcuFrame.append(kcuBar); document.body.insertBefore(kcuFrame, insetFrame);
if (kcuCam) { const b = insetButton("⤢", "enlarge", () => setKcu(true, true)); b.classList.add("kcu-big"); domeRow.el.append(b); }
setKcu(false);
const kcuSmaller = () => setKcu(kcuOn);
function toggleKcu() {                                 // in Minimal, a click on the kite's head
  if (!kcuCam) return;
  kcuMini = !kcuMini; if (!kcuMini && kcuBig) kcuSmaller();
}
kiteHead.addEventListener("mousedown", (e) => e.preventDefault());
kiteHead.addEventListener("click", () => { if (!rowsOn()) toggleKcu(); });
let kcuBigRows = true, kcuK = 0, kcuT = 0, rowsT = 0;  // enlarged with the rows on?; the slide in Minimal, as insetK; its clock, when the rows were last on [ms]
function renderKcu() {                                 // drawn in the canvas, where the window's frame is now
  if (!kcuCam) return;
  const rows = rowsOn(), now = performance.now(), dt = Math.min(now - kcuT, 50); kcuT = now;
  if (rows) { rowsT = now; kcuK = 0; }
  if (kcuBig && kcuBigRows !== rows) kcuSmaller();     // the layer changed: small again
  kiteHead.classList.toggle("pick", !rows); kiteHead.classList.toggle("on", kcuMini);
  if (!rows) {
    if (flying()) kcuK = 0;
    else kcuK = motionOff || kcuBig ? +kcuMini : Math.min(1, Math.max(0, kcuK + (kcuMini && now - rowsT > rowsOutMs ? 1 : -1) * dt / INSET_SLIDE));   // (once the rows have gone)
  }
  const seen = (rows ? kcuOn : kcuK > 0) && !inMenu && !flying();
  kcuFrame.style.display = seen && (kcuBig || !rows) ? "" : "none";
  if (!seen) return;
  if (!rows && !kcuBig) { kcuUnderHead(); return; }
  if (kcuBig) {
    kcuFrame.style.clipPath = ""; kcuBigBtn.textContent = "⤡"; kcuBigBtn.title = "smaller";
    const r = bigRect(KCU_ASPECT);
    Object.assign(kcuFrame.style, { left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.w}px`, height: `${r.h}px`,
                                    boxShadow: "0 0 0 1px var(--b-field-line), 0 4px 30px rgba(0,0,0,0.5)" });
    drawKcu(r.left, Math.round(pageH()) - r.top - r.h, r.w, r.h); return;
  }
  const r = domeRow.el.getBoundingClientRect(), c = canvas3d.getBoundingClientRect(), k = pageW() / c.width;   // screen px to page px
  const f = KCU_FRAME * r.width / domeRow.el.offsetWidth - 1;   // (one px in under the frame: no seam)
  const w = Math.round((r.width - 2 * f) * k), h = Math.round((r.height - 2 * f) * k), H = Math.round(pageH());
  const x = Math.round((r.left + f - c.left) * k), y = H - Math.round((r.top + f - c.top) * k) - h;
  if (w >= 1 && h >= 1) drawKcu(x, y, w, h);
}
// Minimal: the drum view's mirror image, as wide, sliding down from under the kite's head
function kcuUnderHead() {
  const s = insetScale(), w = Math.round(INSET_W * s), h = Math.round(w / KCU_ASPECT), left = INSET_M + INSET_FRAME;
  const more = replay ? WHO_TOP + WHO_H - INSET_M - Math.round(GS_H * s) : 0, under = gsBarBottom() + more;   // a replay: under the flight's description, higher than the head
  const top = INSET_M + insetTabH() + more + INSET_FRAME - Math.round((1 - kcuK) * (1 - kcuK) * (h + INSET_FRAME + 4));
  const clip = Math.max(0, under + 1 - (top - 3)), cut = Math.max(0, under + INSET_FRAME - top);   // [px] of the frame, of the picture still under the head
  Object.assign(kcuFrame.style, { left: `${left - 3}px`, top: `${top - 3}px`, width: `${w}px`, height: `${h}px`, boxShadow: "0 0 0 1px var(--b-field-line)",
                                  clipPath: clip ? `inset(${clip}px -40px -40px -40px)` : "" });
  kcuBigBtn.textContent = "⤢"; kcuBigBtn.title = "enlarge";
  if (cut < h) drawKcu(left, Math.round(pageH()) - top - h, w, h, h - cut);
}
function drawKcu(x, y, w, h, seen = h) {                         // [px] from the page's bottom left
  kcuCam.update();
  renderer.setScissorTest(true); renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, seen);
  renderer.render(scene, kcuCam.camera);
  renderer.setScissorTest(false); renderer.setViewport(0, 0, Math.round(pageW()), Math.round(pageH()));
}
const domeTrail = [...domeRow.el.querySelectorAll(".trail")], domeDot = domeRow.el.querySelector(".dot");
let domePts = [], domePtsT = -1;
function updateDome(o) {
  // the trail: a sample every DOME_TRAIL_DT of flight time, the last DOME_TRAIL_T seconds
  if (o.t < domePtsT) domePts = [];                    // a new flight
  if (!domePts.length || o.t - domePtsT >= DOME_TRAIL_DT) {
    domePts.push(domeXY(o.elevation, o.azimuth)); domePtsT = o.t;
    if (domePts.length > DOME_TRAIL_T / DOME_TRAIL_DT + 1) domePts.shift();
    const n = Math.ceil((domePts.length - 1) / DOME_TRAIL_PARTS);
    domeTrail.forEach((pl, i) => {                     // oldest part first (faintest); parts share their end points
      const part = domePts.slice(i * n, (i + 1) * n + 1);
      pl.setAttribute("points", part.length > 1 ? ptsText(part) : "");
    });
  }
  const [x, y] = domeXY(o.elevation, o.azimuth);
  domeDot.setAttribute("cx", x.toFixed(1)); domeDot.setAttribute("cy", y.toFixed(1));
}
const [STEER_LO, STEER_HI] = DATA.controls.steering_range;
const l2El = l2Num(l2Kite, "Elevation", "°"), l2Az = l2Num(l2Kite, "Azimuth", "°"), l2Height = l2Num(l2Kite, "Altitude", "m");
const l2Depower = l2Bar(l2Kite, "Depower", "m", { lo: DEPOWER_LO, hi: DEPOWER_HI });
const l2Steer = l2Bar(l2Kite, "Steering", "", { lo: STEER_LO, hi: STEER_HI, zero: 0, marks: false });
// The aircraft (06 menus step 11, option B1), instead of Depower and Steering: Controls (aileron, elevator, rudder), Angle of
// attack. Rudder is a field in Controls and Sideslip is in the Kite tab, so the column fits 720 px (06 consistency B3).
// Controls: a round plot, the ring = full travel of aileron (across) and elevator (up), two faint inner rings and a
// crosshair; the dot is drawn as the input's effect, right = rolls right, up = nose up (PLANE_SIGN, the aircraft differ),
// with a fading trail of the last 2 s. Aileron and Elevator as fields beside it. No target: the aircraft have no
// optimum or autopilot to aim at (the "fly within" cue is α's stall mark); one comes back with a rigid-wing autopilot.
const CTL_R = 56, CTL_W = 2 * CTL_R + 8, CTL_C = CTL_W / 2, CTL_TRAIL_T = 2;   // 120 px: as tall as the three fields
const l2Ctl = l2Row(l2Kite, "ctl", (() => {
  let g = `<circle class="rim" cx="${CTL_C}" cy="${CTL_C}" r="${CTL_R}"/>`;
  for (const f of [1 / 3, 2 / 3]) g += `<circle class="grid" cx="${CTL_C}" cy="${CTL_C}" r="${(f * CTL_R).toFixed(1)}"/>`;
  g += `<line class="grid" x1="${CTL_C - CTL_R}" x2="${CTL_C + CTL_R}" y1="${CTL_C}" y2="${CTL_C}"/>` +
       `<line class="grid" x1="${CTL_C}" x2="${CTL_C}" y1="${CTL_C - CTL_R}" y2="${CTL_C + CTL_R}"/>`;
  for (let i = 0; i < TRAIL_PARTS; i++) g += `<polyline class="trail" style="opacity:${((i + 1) / TRAIL_PARTS * 0.8).toFixed(2)}"/>`;
  g += `<circle class="dot" r="4"/>`;
  const fld = (lab, k) => `<div><span class="lab">${lab}</span><span class="bx n" data-c="${k}"><span class="in"><b></b><span class="u"></span></span></span></div>`;
  return `<span class="lab">Controls</span><div class="cc"><svg class="ctlp" width="${CTL_W}" height="${CTL_W}" viewBox="0 0 ${CTL_W} ${CTL_W}">${g}</svg>` +
         `<div class="cf">${fld("Aileron", "a")}${fld("Elevator", "e")}${fld("Rudder", "r")}</div></div>`;
})());
const ctlTrail = [...l2Ctl.el.querySelectorAll(".trail")], ctlDot = l2Ctl.el.querySelector(".dot");
const ctlNum = (k) => { const f = l2Ctl.el.querySelector(`[data-c="${k}"]`); return [f.querySelector("b"), f.querySelector(".u")]; };
const [ctlAil, ctlAilU] = ctlNum("a"), [ctlElev, ctlElevU] = ctlNum("e"), [ctlRud, ctlRudU] = ctlNum("r");
let ctlPts = [], ctlPtsT = -1;
// a surface setting to the plot: fractions of full travel, kept inside the ring
function ctlXY(surf) {
  const m = PLANE.surfaces.max, [sa, se] = PLANE_SIGN;
  let x = sa * surf[0] / m[0], y = se * surf[1] / m[1];
  const r = Math.hypot(x, y); if (r > 1) { x /= r; y /= r; }
  return [CTL_C + CTL_R * x, CTL_C - CTL_R * y];
}
function updateControls(o) {
  if (o.t < ctlPtsT) ctlPts = [];                      // a new flight
  if (!ctlPts.length || o.t - ctlPtsT >= TRAIL_DT) {
    ctlPts.push(ctlXY(o.surf)); ctlPtsT = o.t;
    if (ctlPts.length > CTL_TRAIL_T / TRAIL_DT + 1) ctlPts.shift();
    const n = Math.ceil((ctlPts.length - 1) / TRAIL_PARTS);
    ctlTrail.forEach((pl, i) => { const part = ctlPts.slice(i * n, (i + 1) * n + 1); pl.setAttribute("points", part.length > 1 ? ptsText(part) : ""); });
  }
  const [x, y] = ctlXY(o.surf);
  ctlDot.setAttribute("cx", x.toFixed(1)); ctlDot.setAttribute("cy", y.toFixed(1));
  const norm = PLANE.surfaces.aileronUnit === "normalised";
  const a = norm ? signedFix(o.surf[0], 2) : signedFix(o.surf[0] / DEG, 1), e = signedFix(o.surf[1] / DEG, 1);
  if (ctlAil.textContent !== a) ctlAil.textContent = a;
  if (ctlElev.textContent !== e) ctlElev.textContent = e;
  const au = norm ? "" : "°";
  if (ctlAilU.textContent !== au) ctlAilU.textContent = au;
  if (ctlElevU.textContent !== "°") ctlElevU.textContent = "°";
  const r = signedFix(o.surf[2] / DEG, 1);
  if (ctlRud.textContent !== r) ctlRud.textContent = r;
  if (ctlRudU.textContent !== "°") ctlRudU.textContent = "°";
}
// angle of attack: the stall marked (a red line, pale red past it, "stall 15°" on the heading line); MegAWES has no stall angle
const L2_STALL = PLANE && sim.coeffs6.stallAlpha ? sim.coeffs6.stallAlpha / DEG : null, L2_A = [-10, 20];   // [deg]
// the heading's right end: the model's note when there is one (amber, the aircraft have no note row), else the stall angle
const l2Alpha = l2Bar(l2Kite, "Angle of attack α", "°", { lo: L2_A[0], hi: L2_A[1], red: L2_STALL, marks: false }, `<span class="stall"></span>`);
const l2AlphaNote = l2Alpha.el.querySelector(".stall"), L2_STALL_TEXT = L2_STALL !== null ? `stall ${L2_STALL.toFixed(0)}°` : "";
if (L2_STALL !== null) {                               // under the fill: the pale zone and the line
  const svg = l2Alpha.bar.svg, w = +svg.getAttribute("width"), x = Math.round(w * (L2_STALL - L2_A[0]) / (L2_A[1] - L2_A[0]));
  svg.querySelector(".trk").insertAdjacentHTML("afterend", `<rect class="stall-z" x="${x}" width="${w - x}" height="${BAR_H}"/>`);
  svg.insertAdjacentHTML("beforeend", `<rect class="stall-l" x="${x - 0.75}" y="-2" width="1.5" height="${BAR_H + 4}"/>`);
}
const l2Wind = l2Num(l2Kite, "Wind at kite", "m/s");
const l2Note = l2Text(l2Kite);                         // the V3's model notes (turn limited, outside ROM validity)
// ground station: reel speed centred on zero, red past the top reel-out speed;
// tether force as the strip's meter (ink, red past the rating; the optimum's band on
// its scale), Hard's strikes on its heading line (06 step 56);
// tether length from 0 to the end of the drum (06 step 57): ink, red in the zone where "Tether nearly out"
// warns (06 step 90), and a magenta triangle at the optimum's next switch length (step 93)
const l2Reel = l2Bar(l2Gs, "Reel speed", "m/s", { lo: -WINCH_BAR_TOP, hi: WINCH_BAR_TOP, zero: 0, red: DATA.winch.speed_max, marks: !PLANE });
const l2Force = l2Bar(l2Gs, "Tether force", "kN", { lo: 0, hi: TENSION_TOP, amber: 0.8, red: 1, zones: true, marks: !PLANE },
  `<span class="pips sm">${"<i></i>".repeat(STRIKES_MAX)}</span>`);
const l2ForcePips = l2Force.el.querySelector(".pips"), l2ForcePipEls = [...l2ForcePips.querySelectorAll("i")], l2ForceU = l2Force.el.querySelector(".u");
const l2Tether = l2Bar(l2Gs, "Tether length", "m", { lo: 0, hi: DATA.tether.length_max, amber: DATA.tether.length_max - MAX_LENGTH_WARN, zones: true, marks: !PLANE });
// a force in a 72 px box: "6.9" kN, "128" kN, "1.25" MN (MegAWES)
const forceIn = (T) => Math.abs(T) >= 1e6 ? [(T / 1e6).toFixed(2), "MN"] : [(T / 1000).toFixed(Math.abs(T) >= 99950 ? 0 : 1), "kN"];
let l2PipsShown = -1;
const signedFix = (x, d) => (x > 0 && +x.toFixed(d) !== 0 ? "+" : "") + signed(x, d);   // "+2.6", "−13", "0.00"
function updateLayer2(o) {
  const more = rowsOn() && !inMenu, hard = mode === "hard", chase = runLength > 0, pump = sim.cmd.pump;
  // the strip: Hard's depower (this cycle's mean power is on the Cycle tab)
  const stripDepower = hard && !PLANE && !inMenu && !rowsOn();   // with the rows: the kite column's Depower row
  roDepower.show(stripDepower);
  const dOut = o.launching || o.phase === "out";       // the depower's triangle: this phase's setting only (06 step 99)
  if (stripDepower) { depowerStripBar.set(o.up); depowerStripBar.out(dOut ? pump.upOut : null); depowerStripBar.in(dOut ? null : pump.upIn); }
  // the rows (layers 1 and 2): filled only while shown; they slide in and out with
  // the body class rows-on (layoutView), keeping their last values on the way out
  if (!more) return;
  // kite column
  domeRow.show(more); l2El.show(more); l2Az.show(more); l2Height.show(more); l2Wind.show(more);
  if (more) {
    updateDome(o);
    l2El.set(o.elevation.toFixed(0)); l2Az.set(signedFix(o.azimuth, 0)); l2Height.set(o.height.toFixed(0));
    l2Wind.set(o.vw.toFixed(1));
  }
  const depower = more && !PLANE && mode !== "easy";   // Hard and the autopilot (in Easy it only jumps between two settings)
  l2Depower.show(depower);
  if (depower) {
    l2Depower.bar.set(o.up); l2Depower.bar.out(dOut ? pump.upOut : null); l2Depower.bar.in(dOut ? null : pump.upIn);
    l2Depower.set(o.up.toFixed(2));
  }
  l2Steer.show(more && !PLANE);
  if (more && !PLANE) { l2Steer.bar.set(o.us); l2Steer.set(signedFix(o.us, 2)); }
  const plane = more && !!PLANE && !!o.surf;
  l2Ctl.show(plane); l2Alpha.show(plane);
  if (plane) {
    updateControls(o);
    const a = o.alphaWingDeg ?? o.alphaDeg; l2Alpha.bar.set(a); l2Alpha.set(signed(a, 1));
  }
  const note = o.saturated ? "Turn limited by lift"
    : o.pastData ? `α ${o.alphaWingDeg.toFixed(0)}° past the ${PLANE_TEXT.short} data`
    : !o.alphaValid ? "Outside the model's data" : "";
  l2Note.show(more && !PLANE && !!note);
  if (more && !PLANE && note) l2Note.set(note);
  if (plane) {                                          // the aircraft: short, on the α heading line, so the column fits 720 px
    const short = o.saturated ? "turn limited" : o.pastData ? "past the data" : !o.alphaValid ? "outside the data" : "";
    const t = short || L2_STALL_TEXT, warn = !!short;
    if (l2AlphaNote.textContent !== t) l2AlphaNote.textContent = t;
    l2AlphaNote.classList.toggle("warn", warn);
  }
  // ground station, under the drum inset (or at the top when it is hidden)
  {
    const top = Math.round(gsBarBottom() + 4 + (insetBottom() + 6 - gsBarBottom() - 4) * (1 - (1 - insetK) * (1 - insetK)));   // under the bar, or the view (sliding)
    if (l2Gs.dataset.top !== String(top)) { l2Gs.style.top = top + "px"; l2Gs.dataset.top = top; }
    l2Reel.bar.set(o.vWinch); l2Reel.bar.out(optReelSpeed(o)); l2Reel.set(signedFix(o.vWinch, Math.abs(o.vWinch) >= 9.95 ? 0 : 1));   // "+12" from 10 m/s (MegAWES), so it fits the 72 px box
    const Tmax = DATA.tether.force_max, [tf, tu] = forceIn(Math.max(o.T, 0));
    l2Force.bar.set(Math.max(o.T, 0) / Tmax); l2Force.set(tf);
    if (l2ForceU.textContent !== tu) l2ForceU.textContent = tu;
    const k = sim.optimum && !o.launching && o.broken === null   // the optimum marks in free flight too (06 step 94)
      ? sim.optimum.at(o.phase === "out" ? "reel_out_tension" : "reel_in_tension", sim.cmd.windRef) / Tmax : null;
    l2Force.bar.band(k === null ? null : k - OPT_BAND, k + OPT_BAND);
    const pips = chase && (hard || run.strikes > 0);   // as the strip's Strikes
    l2ForcePips.style.display = pips ? "" : "none";
    if (pips && run.strikes !== l2PipsShown) { l2ForcePipEls.forEach((p, i) => p.classList.toggle("used", i < run.strikes)); l2PipsShown = run.strikes; }
    const [lIn, lOut] = switchLengths();
    // magenta = the optimum's span: not for the aircraft, which have no optimum
    l2Tether.bar.set(o.L); l2Tether.set(o.L.toFixed(0));
    const ticks = !!sim.optimum;                // the optimum's reel-in end (switch to reel-out) and reel-out end (switch to reel-in)
    const outPh = o.launching || o.phase === "out";   // only the next switch (06 step 93): reeling out, where to start reeling in (lOut);
    l2Tether.bar.in(ticks && outPh ? lOut : null); l2Tether.bar.out(ticks && !outPh ? lIn : null);   // reeling in, where to start reeling out (lIn)
  }
}
// The message slots (06 step 101): each column's last row, with the rows on. Two fixed blocks, as an aircraft's master
// warning and caution: warnings (red), then cautions (amber), each one bar, quiet ("No warnings") or lit with its newest
// message (+1 when there are more); the side's info cards (Wind) under them in its stack, moved in. They ladder in and
// out with the rows and move with the column; minimal: everything in the top corners, only while there are messages.
const msgSlot = {}, msgBlock = {}, stackDocked = { L: false, R: false }, stackHome = {}, sideMax = { L: MAX_BARS, R: MAX_BARS };   // sideMax: bars a side holds
const blocksIn = { L: false, R: false };               // a column shows its two blocks (its info cards may sit beside it)
for (const [k, col] of [["L", l2Kite], ["R", l2Gs]]) {
  const el = document.createElement("div");           // not an .l2r: the rows' styles (.in, .hd, b) would reach the bars
  el.className = "l2m";
  el.innerHTML = `<div class="wb in quiet mblk" data-q="No warnings"><div><div class="bar">No warnings</div></div></div>` +
                 `<div class="wb in quiet mblk" data-q="No cautions"><div><div class="bar">No cautions</div></div></div>`;
  const [w, c] = el.querySelectorAll(".mblk");
  msgBlock[k] = { w, c };
  el.style.setProperty("--i", col.children.length); col.appendChild(el);   // the ladder's last rung
  msgSlot[k] = el;
  stackHome[k] = [stackEl[k].parentNode, stackEl[k].nextSibling];
}
// a block: quiet, or lit with the newest of its messages (+N more); it flashes once when it lights or a new one arrives
function setBlock(el, items) {
  const m = items[items.length - 1], key = m ? m.key : "", more = items.length - 1;
  const html = m ? (more > 0 ? m.html.replace(/(<span class="hd">[^<]*)/, `$1 <span class="mcount">+${more}</span>`) : m.html) : el.dataset.q;
  if (el.dataset.html === html) return;
  el.dataset.html = html;
  el.querySelector(".bar").innerHTML = html;
  el.classList.toggle("quiet", !m); el.classList.toggle("warning", !!m && m.kind === "warning"); el.classList.toggle("caution", !!m && m.kind === "caution");
  if (key && key !== el.dataset.key && !motionOff) { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }
  el.dataset.key = key;
}
function dockStack(k, on) {
  if (stackDocked[k] === on) return;
  stackDocked[k] = on;
  const el = stackEl[k];
  if (on) { el.style.top = el.style.transform = ""; msgSlot[k].appendChild(el); el.classList.add("docked"); el.classList.remove("arrive"); }
  else {
    const [home, next] = stackHome[k];                  // (its old neighbour may be docked itself)
    home.insertBefore(el, next && next.parentNode === home ? next : null); el.classList.remove("docked");
    el.classList.remove("arrive"); void el.offsetWidth; el.classList.add("arrive");   // fades in at the top corner
  }
}
// ---------------- layer 2: the sidebar's tabs (06 steps 20 to 24) ----------------
// Built once; only the visible tab redraws, about ten times a second: its plots
// as fresh SVG, its numbers and settings in place (so a click never lands on a
// node that is being replaced).
// (their shared frame, colours and small parts: plots.js)
// The recorder: every frame, at any layer. The current cycle's samples every 0.1 s
// (time in the cycle, reel speed, tension at the ground, tether length, power) and
// the previous cycle's; at a cycle's end its numbers, and a bar if it counted.
const REC_DT = 0.1, REC_MAX = 3000;                    // [s], samples (free flight with no cycles: the last 5 min)
const rec = { ref: null, cur: [], prev: [], curIsCycle: false, tStart: null, t0: 0, sampleT: -Infinity, lastT: -Infinity, closed: 0, last: null, bars: [], axes: {} };
function recordCycle(o) {
  const cy = o.cycle;
  if (!cy) return;
  if (cy !== rec.ref || o.t < rec.lastT)               // a new flight
    Object.assign(rec, { ref: cy, cur: [], prev: [], curIsCycle: false, tStart: null, t0: o.t, sampleT: -Infinity, closed: cy.closed, last: null, bars: [], axes: replay ? rec.axes : {} });   // (a jump in a replay keeps the axes)
  rec.lastT = o.t;
  if (cy.closed > rec.closed) {                        // a cycle ended
    rec.closed = cy.closed;
    const c = cy.last, gen = c.energy / Math.max(1 - c.reelInCost, 1e-9);   // E = E_out (1 - reel-in cost)
    rec.last = { gen, con: c.energy - gen, net: c.energy, eff: gen > 0 ? c.energy / gen : null, time: c.time };
    if (c.valid) rec.bars.push(c.power);
  }
  const t0 = cy.open ? cy.tStart : null;
  if (t0 !== rec.tStart) {                             // a cycle opened: the trace starts over (the climb before the first is dropped)
    if (rec.curIsCycle) rec.prev = rec.cur;
    rec.cur = []; rec.curIsCycle = t0 !== null; rec.tStart = t0; rec.t0 = o.t; rec.sampleT = -Infinity;
  }
  if (o.broken === null && o.t - rec.sampleT >= REC_DT) {
    rec.cur.push([o.t - (t0 ?? rec.t0), o.vWinch, o.Tground, o.L, o.power]); rec.sampleT = o.t;
    if (rec.cur.length > REC_MAX) rec.cur.shift();
  }
}

// markup helpers
const numBox = (k, unit) => `<span class="nb"><span class="in"><b data-k="${k}"></b>${unit ? `<span class="u">${unit}</span>` : ""}</span></span>`;
const pair = (l1, k1, u1, l2, k2, u2, cls = "") => `<div class="pair${cls ? ` ${cls}` : ""}"><span class="lab">${l1}</span>${numBox(k1, u1)}${l2 ? `<span class="lab">${l2}</span>${numBox(k2, u2)}` : ""}</div>`;
const segs = (key, opts) => `<span class="sg" data-seg="${key}">${opts.map(([v, t]) => `<button class="so" data-act="${key}" data-v="${v}">${boldRoom(t)}</button>`).join("")}</span>`;
// a stepper: − and + for a number, triangles left and right for a choice of words (words = true)
const TRI = (d) => `<svg width="8" height="10" viewBox="0 0 8 10" aria-hidden="true"><polygon points="${d < 0 ? "7,0 7,10 0,5" : "1,0 1,10 8,5"}" fill="currentColor"/></svg>`;
const stepper = (key, words = false) => `<span class="stp${words ? " words" : ""}" data-stp="${key}"><button data-act="${key}" data-v="-1">${words ? TRI(-1) : "−"}</button>` +
  `<span data-k="${key}"></span><button data-act="${key}" data-v="1">${words ? TRI(1) : "+"}</button></span>`;
const srow = (label, keysList, ctrl) => `<div class="srow"><span>${label}</span>${keysList.map(keycap).join("")}${ctrl}</div>`;
const swatch = (c) => `<span class="sw" style="background:${c}"></span>`;
const toggles = (key) => `<span class="sg"><button class="so on" data-act="${key}" data-v="last">${swatch(C3.grey)}${boldRoom("Last")}</button><button class="so on" data-act="${key}" data-v="cur">${swatch(C3.ink)}${boldRoom("Current")}</button></span>`;
const plotBox = (k, style = "") => `<div class="plot" data-p="${k}"${style ? ` style="${style}"` : ""}></div>`;
const secOf = (t) => sideEl.querySelector(`section[data-tab="${t}"]`);
// the optimum's key at the right of a plot's header (not clickable; hidden with no optimum, showOptKeys)
const OPT_KEY = `<span class="okey"><i></i>Optimum</span>`;
secOf("winch").innerHTML = `<h3>Winch curve</h3>
  <div class="sub">${toggles("tw")}</div>${plotBox("winch")}
  ${pair("Tether length", "tetherL", "m", "Phase", "phaseW", "", "l1")}
  <div class="sh">Settings</div><div class="sbox">
    ${srow("Reel-out curve", [], stepper("out"))}
    ${PLANE ? "" : srow("Reel-in", [], segs("inmode", [["force", "Force"], ["speed", "Speed"]]))}
    ${srow("Reel-in level", [], stepper("in"))}
    ${PLANE ? "" : srow("Break tether", ["X"], segs("break", [["kcu", "At kite"], ["line", "Along it"]]))}</div>`;   // (for training: the weak link at the KCU, or a rupture)
secOf("kite").innerHTML = `<div class="ttl"><h3>Polar</h3>${PLANE ? "" : `<span class="sg" data-seg="phase"><span class="so" data-v="out">${boldRoom("Reel-out")}</span><span class="so" data-v="in">${boldRoom("Reel-in")}</span></span>`}</div>${plotBox("polar")}
  ${pair("α", "alpha", "°", "L/D", "ld", "")}${pair("C<sub>L</sub>", "cl", "", "C<sub>D</sub>", "cd", "")}
  <h3>Attitude</h3>
  <div class="bpair"><span class="lab">Sideslip β</span><span class="bx" data-bar="beta"></span>${numBox("beta", "°")}</div>
  ${pair("Roll", "roll", "°", "Turn", "turn", "°/s")}
  <h3>Speeds and tether</h3>
  ${pair("Kite", "vkite", "m/s", "Apparent", "va", "m/s")}${pair("Force at ground", "tground", "kN", "Sag", "sag", "m")}
  ${PLANE ? "" : `<div class="sh">Settings</div><div class="sbox">${srow("KCU speed", [], stepper("kcu"))}</div>`}`;
secOf("cycle").innerHTML = `<h3>Power</h3>
  <div class="sub">${toggles("tp")}${OPT_KEY}</div>${plotBox("power")}
  <div class="tbl"><span></span><span class="hd">Current</span><span class="hd">Last</span>
    ${[["Generated", "gen", "Wh"], ["Consumed", "con", "Wh"], ["Net", "net", "Wh"], ["Pumping efficiency", "eff", "%"], ["Time", "time", "s"]]
      .map(([l, k, u]) => `<span class="lab">${l}</span>${numBox(k + "C", u)}${numBox(k + "L", u)}`).join("")}</div>
  <div class="ttl"><h3>Mean power per cycle</h3>${OPT_KEY}</div>${plotBox("bars")}`;
secOf("wind").innerHTML = `<h3>Wind profile</h3>${plotBox("wind")}
  ${pair("Wind at kite", "vw", "m/s", "Altitude", "zk", "m")}
  <div class="sh">Settings</div><div class="sbox">${srow("Wind speed", [], stepper("wind"))}</div>`;
secOf("view").innerHTML = `<div class="sh" style="margin-top:14px">View</div><div class="sbox">
    ${srow("Camera", ["C"], stepper("cam", true))}
    ${srow("Ground station", ["B"], stepper("drum", true))}
    ${srow("Info layer", ["I"], stepper("layer", true))}
    ${GHOSTS.length ? srow("Optimum path", ["O"], stepper("path", true)) + srow("Ghost", ["G"], segs("ghost", [["true", "On"], ["false", "Off"]])) : ""}
    ${srow("UI scale", [], stepper("ui"))}
    ${srow("Quality", [], segs("quality", [["normal", "Normal"], ["high", "High"]]))}</div>`;
// the View tab's choices step through their lists, round and round (as their keys);
// the KCU speed and the UI scale stop at their ends
const CAM_TEXT = ["Pilot", "Chase", "Side", "Top", "Orbit"];
const drumText = (i) => i < 0 ? "Off" : insetViews.length > 1 ? `View ${i + 1}` : "On";   // values capitalised (06 consistency W8)
const wrapStep = (i, d, n) => (i + d + n) % n;
const sideVals = new Map([...sideEl.querySelectorAll("[data-k]")].map((e) => [e.dataset.k, e]));
const sidePlots = new Map([...sideEl.querySelectorAll("[data-p]")].map((e) => [e.dataset.p, e]));
function put(k, text) { const e = sideVals.get(k); if (e && e.textContent !== text) e.textContent = text; }
// a value and its unit ([text, unit], as energyIn gives); "–" keeps the unit shown
function putU(k, [text, unit]) {
  put(k, text);
  const u = sideVals.get(k)?.nextElementSibling;
  if (u && text !== "–" && u.textContent !== unit) u.textContent = unit;
}
function setSeg(key, v) { const g = sideEl.querySelector(`[data-seg="${key}"]`); if (g) g.querySelectorAll(".so").forEach((b) => b.classList.toggle("on", b.dataset.v === String(v))); }
// a viewBox lets a plot scale down to the column (a sidebar scrollbar takes ~15 px of it, e.g. at 125 % zoom)
function plot(k, svg) {
  const e = sidePlots.get(k);
  if (e) e.innerHTML = svg.replace(/^<svg width="(\d+)" height="(\d+)"/, '<svg viewBox="0 0 $1 $2" width="$1" height="$2"');
}
const show3 = { tw: { last: true, cur: true }, tp: { last: true, cur: true } };   // the plots' Last / Current toggles

// the settings: the same actions as the keys
function scaleWinch(phase, dir) {
  const pump = sim.cmd.pump, k = dir > 0 ? 1.1 : 1 / 1.1;
  if (phase === "out") pump.scaleOut = Math.min(Math.max(pump.scaleOut * k, 0.5), 2);   // more tension at a given reel speed
  else pump.scaleIn = Math.min(Math.max(pump.scaleIn * k, 0.5), 2);
}
function changeWind(dir) {
  if (runLength > 0) { keyNote("", "Wind fixed in a timed run"); return; }
  sim.cmd.windRef = Math.min(Math.max(sim.cmd.windRef + dir, 2), 20);
}
function setCam(i) { startGlide(); camMode = i; freeLook = false; firstFrame = true; }
// The tether breaks: the camera goes to the kite, which is all there is left to fly (C still changes the view). With the
// tether whole again (a relaunch, a replay turned back) it returns to the view before, unless another was chosen since.
const CHASE = CAM_MODES.indexOf("chase");
let lineCut = false, viewBefore = null;
function followBreak() {
  const cut = !inMenu && sim.broken !== null;
  if (cut === lineCut) return;
  lineCut = cut;
  if (cut && (camMode !== CHASE || freeLook)) { viewBefore = camMode; setCam(CHASE); }
  else if (!cut) {
    if (viewBefore !== null && camMode === CHASE && !freeLook && !inMenu) { setCam(viewBefore); if (!replay) glide.t = glide.T; }
    viewBefore = null;
  }
}
sideEl.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });   // no focus, or Space would press it
sideEl.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const v = b.dataset.v, pump = sim.cmd.pump, act = b.dataset.act;
  if (replay && ["out", "in", "inmode", "break", "kcu", "wind"].includes(act)) return;   // a recorded flight's settings are as they were
  switch (act) {
    case "tw": case "tp": show3[act][v] = !show3[act][v]; b.classList.toggle("on", show3[act][v]); break;
    case "out": scaleWinch("out", +v); break;
    case "in": scaleWinch("in", +v); break;
    case "inmode": pump.inMode = v; break;
    case "break": breakLine(v === "kcu"); break;
    case "kcu": sim.cmd.rateScale = +v > 0 ? 3 : 1; break;
    case "wind": changeWind(+v); break;
    case "cam": setCam(wrapStep(camMode, +v, CAM_MODES.length)); break;
    case "drum": insetView = wrapStep(insetView + 1, +v, insetViews.length + 1) - 1; if (insetView < 0) insetBig = false; break;   // off, then the views
    case "layer": setLayer(wrapStep(infoLayer - 1, +v, 3) + 1); break;
    case "path": pathShow = nextPath(+v); break;
    case "ghost": ghostOn = v === "true"; break;
    case "ui": setUI(UI + UI_STEP * +v); break;
    case "quality": setQuality(v); break;
  }
  sideDrawn = 0;                                       // show the change now
});

// Winch curve (06 visual identity step 36): tension at the ground over reel speed, the auto winch's laws at the
// set wind (physics.js winchLaw): your reel-out curve (ink), the optimum's (dashed magenta) with its two operating
// points, the reel-in set level (grey, solid), the limits grey dotted (max force, max speed); the last cycle as
// a grey loop, this one as a trail to the dot. No "reel-in" / "reel-out" on the curve: the Phase field says it.
function drawWinch(o) {
  const law = sim.winchLaw(), Fmax = DATA.tether.force_max, vmax = DATA.winch.speed_max;
  const Fcap = Math.min(Fmax, sim.cmd.pump.forceMaxOut ?? Infinity), Fmin = law.forceMin;
  const vLo = DATA.winch.speed_min, vHi = WINCH_BAR_TOP;
  const tStep = niceStep(1.1 * Fmax, 3), Thi = Math.ceil(1.1 * Fmax / tStep) * tStep;   // a little over max tension: 0, 5, 10 kN for the V3
  const vStep = vHi - vLo > 30 ? 10 : 4;
  const f = plotFrame({ H: 300 + growH(), L: 40, R: 12, T: 22, B: 36, x: [vLo, vHi], y: [0, Thi], xTicks: ticksOf(vLo, vHi, vStep), yTicks: ticksOf(0, Thi, tStep),
                        yFmt: (t) => String(+(t / 1000).toFixed(1)), xTitle: "Reel speed (m/s)", yTitle: "Tether force (kN)" });
  const { X, Y } = f;
  let g = f.g;
  const curve = (fn) => { const a = [[vLo, Fmin]]; for (let i = 0; i <= 40; i++) { const t = Fmin + (Fcap - Fmin) * i / 40; a.push([fn(t), t]); } a.push([vHi, Fcap]); return a; };
  // the limits, dotted grey
  g += hl(f.L, f.R, Y(Fmax), C3.limit, DOTTED) + vl(X(vmax), f.T, f.B, C3.limit, DOTTED);
  const vt = (s) => s.map((p) => [p[1], p[2]]);
  if (show3.tw.last && rec.prev.length > 1) g += `<polyline points="${ptsOf(vt(rec.prev), X, Y)}" fill="none" stroke="${C3.grey}" stroke-width="1.4"/>`;
  // the reel-in set level: a force (across, left of 0) or a speed (up)
  g += law.inMode === "speed" ? vl(X(-law.speedIn), f.T, f.B, C3.limit, ` stroke-width="1.3"`)
                              : hl(X(vLo), X(0), Y(law.forceIn), C3.limit, ` stroke-width="1.3"`);
  g += `<polyline points="${ptsOf(curve(law.out), X, Y)}" fill="none" stroke="${C3.ink}" stroke-width="2"/>`;
  if (sim.optimum) {                                    // dashed over yours (at x1.00 they coincide)
    g += `<polyline points="${ptsOf(curve(law.outOpt), X, Y)}" fill="none" stroke="${C3.mag}"${DASHED}/>`;
    for (const p of [law.optOut, law.optIn]) if (p) g += `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="4" fill="#fff" stroke="${C3.mag}" stroke-width="1.4"/>`;
  }
  if (show3.tw.cur && rec.cur.length > 1) g += `<polyline points="${ptsOf(vt(rec.cur), X, Y)}" fill="none" stroke="${C3.ink}" stroke-width="1" opacity="0.6"/>`;
  if (show3.tw.cur) g += dotAt(X(o.vWinch), Y(o.Tground));
  // labels: max force at its left end, max speed above the plot area, reel-in level by its line
  const edge = X(vmax) > f.R - 32;                      // its line near the right edge (the AP2): the label ends at the line instead
  g += lineLab(f.L + 6, Y(Fmax) - 5, "max force", "start", C3.tick) + lineLab(edge ? Math.min(X(vmax), f.R) : X(vmax), f.T - 10, "max speed", edge ? "end" : "middle", C3.tick);
  g += law.inMode === "speed" ? lineLab(X(-law.speedIn) + 5, f.B - 6, "reel-in level", "start", C3.tick)
                              : lineLab(f.L + 6, Y(law.forceIn) - 5, "reel-in level", "start", C3.tick);
  plot("winch", `<svg width="${f.W}" height="${f.H}">${g}</svg>`);
}

// Kite: the C_L–C_D polar from the kite's reduced-order model (physics.js makeRom),
// at no steering. The phase you are in is the ink curve, at the depower now, with
// α marks; the other phase's setting is grey. Past the stall the curve is dashed
// red. The dot: the model at the α and depower now (the fields show the live
// values, which in the 6-DOF model sit a little off the curve), with a fading
// magenta trail of the last 2 s. The aircraft: one curve (no phases), from their
// body-axis coefficients at the elevator now and no aileron or rudder; axes to fit.
const POLAR_KITE = { cd: [0.08, 0.24], cl: [-0.2, 1.2], cdTicks: [0.10, 0.15, 0.20], clTicks: [0, 0.5, 1], a: [-6, 16] };
const ALPHA_STALL = PLANE ? (sim.coeffs6.stallAlpha ? sim.coeffs6.stallAlpha / DEG : null)
                          : DATA.rom ? DATA.rom.params.angle_of_attack_stall / DEG : 10;   // [deg], or none
// [C_L, C_D] at alpha [deg]: the kite at a depower, the aircraft at an elevator
function polarAt(aDeg, set) {
  const r = aDeg * DEG;
  if (!PLANE) return runSim.rom.coefficients(r, set, 0);
  const [CX, , CZ] = runSim.coeffs6.evaluate(r, 0, 0, 0, 30, 0, 0, 0, [0, set, 0]).CF;   // body axes to lift and drag
  return [CX * Math.sin(r) - CZ * Math.cos(r), -CX * Math.cos(r) - CZ * Math.sin(r)];
}
let polarTrail = [], polarT = -Infinity, polarAxes = PLANE ? null : POLAR_KITE;
function polarCurve(set) {
  const pts = [], [a0, a1] = PLANE ? [-10, 20] : POLAR_KITE.a;
  for (let a = a0; a <= a1; a += 0.5) {
    const [cl, cd] = polarAt(a, set);
    if (!PLANE && cd > POLAR_KITE.cd[1]) break;
    pts.push([a, cd, cl]);
  }
  return pts;
}
// the aircraft's axes, once: the curves at the start's elevator and ±0.2 rad around it
function planeAxes(set) {
  const pts = [set - 0.2, set, set + 0.2].flatMap(polarCurve), cds = pts.map((p) => p[1]), cls = pts.map((p) => p[2]);
  const sd = niceStep(Math.max(...cds), 3), sl = niceStep(Math.max(...cls) - Math.min(0, ...cls), 4);
  const cd = [0, Math.ceil(Math.max(...cds) / sd) * sd], cl = [Math.floor(Math.min(0, ...cls) / sl) * sl, Math.ceil(Math.max(...cls) / sl) * sl];
  const ticks = (lo, hi, st) => { const t = []; for (let v = lo; v <= hi + 1e-9; v += st) t.push(+v.toFixed(3)); return t; };
  return { cd, cl, cdTicks: ticks(cd[0] + sd, cd[1], sd), clTicks: ticks(cl[0], cl[1], sl) };
}
// Sag (06 step 30): the tether's largest distance from the straight drum-kite line.
// (physics' o.sag = L - |r| also counts the elastic stretch, so it went negative under tension)
function tetherSag() {
  const n = sim.nodes;
  if (!n || n.length < 3) return 0;
  const a = n[0], b = n[n.length - 1], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  if (dd < 1e-6) return 0;
  let m = 0;
  for (const p of n) {
    const q = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], t = (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / dd;
    m = Math.max(m, Math.hypot(q[0] - t * d[0], q[1] - t * d[1], q[2] - t * d[2]));   // distance from the line
  }
  return m;
}
function drawPolar(o) {
  const set = PLANE ? (o.surf ? o.surf[1] : 0) : o.up;   // the kite's depower, the aircraft's elevator
  if (!polarAxes) polarAxes = planeAxes(set);
  const A = polarAxes;
  const f = plotFrame({ H: 210 + growH(), L: 46, R: 14, T: 14, B: 38, x: A.cd, y: A.cl, xTicks: A.cdTicks, yTicks: A.clTicks, xFmt: (d) => d.toFixed(2),
                        xTitle: `Drag coefficient ${subscr("C", "D")}`, yTitle: `Lift coefficient ${subscr("C", "L")}` });
  const { X, Y } = f, W = f.W, R = PW - f.R;
  const out = o.launching || o.phase !== "in", pump = sim.cmd.pump;
  if (!PLANE) setSeg("phase", out ? "out" : "in");
  let g = f.g;
  const line = (pts, col, w, dash) => pts.length > 1 ? `<polyline points="${ptsOf(pts.map((p) => [p[1], p[2]]), X, Y)}" fill="none" stroke="${col}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>` : "";
  const draw = (sv, act) => {
    const pts = polarCurve(sv);
    if (ALPHA_STALL === null) return line(pts, act ? C3.ink : C3.grey, act ? 2 : 1.5);
    const k = pts.findIndex((p) => p[0] > ALPHA_STALL), cut = k < 0 ? pts.length : k;
    const [cl, cd] = polarAt(ALPHA_STALL, sv), sp = [ALPHA_STALL, cd, cl];
    return line(pts.slice(0, cut).concat([sp]), act ? C3.ink : C3.grey, act ? 2 : 1.5) +
           line([sp].concat(pts.slice(cut)), act ? C3.red : "#e6a9a5", act ? 2 : 1.5, "4 3");
  };
  if (!PLANE) g += draw(out ? pump.upIn : pump.upOut, false);   // the other phase's setting
  g += draw(set, true);
  let marks = "";                                       // α marks on the ink curve: small dots, grey labels with halos (drawn last)
  for (const a of PLANE ? [-5, 0, 5, 10, 15] : [-5, 0, 5, 10]) {
    const [cl, cd] = polarAt(a, set), last = a === (PLANE ? 15 : 10);
    g += `<circle cx="${X(cd).toFixed(1)}" cy="${Y(cl).toFixed(1)}" r="2" fill="${C3.ink}"/>`;
    marks += `<text class="am" x="${(X(cd) + (last ? 0 : 7)).toFixed(1)}" y="${(Y(cl) + (last ? -7 : 4)).toFixed(1)}" text-anchor="${last ? "middle" : "start"}">${minus(a)}°</text>`;
  }
  if (ALPHA_STALL !== null) {
    const [cls, cds] = polarAt(ALPHA_STALL + 2, set);
    marks += lineLab(Math.min(X(cds), W - R - 14), Y(cls) + 16, "stall", "middle", C3.red);
  }
  // the dot and its trail (sampled while the sim runs)
  const [a0, a1] = PLANE ? [-10, 20] : POLAR_KITE.a;
  const a = Math.min(Math.max(o.alphaWingDeg ?? o.alphaDeg, a0), a1), [cl, cd] = polarAt(a, set);
  if (o.t < polarT) polarTrail = [];
  if (o.t - polarT >= 0.1) { polarTrail.push([cd, cl]); polarT = o.t; if (polarTrail.length > 20) polarTrail.shift(); }
  for (let i = 1; i < polarTrail.length; i++)
    g += `<line x1="${X(polarTrail[i - 1][0]).toFixed(1)}" y1="${Y(polarTrail[i - 1][1]).toFixed(1)}" x2="${X(polarTrail[i][0]).toFixed(1)}" y2="${Y(polarTrail[i][1]).toFixed(1)}" stroke="${C3.trail}" stroke-width="5" stroke-linecap="round" opacity="${(0.6 * i / polarTrail.length).toFixed(2)}"/>`;
  g += dotAt(X(cd), Y(cl)) + marks;
  plot("polar", `<svg width="${f.W}" height="${f.H}">${g}</svg>`);
}
// Sideslip β: a centred bar (as every other bar), ±40°, amber past ±30°
const betaBar = makeBar(150, {   // 150: the box's inside at the sidebar's width, so it is never scaled
  lo: -40, hi: 40, zero: 0, amber: 30, amberLo: -30, marks: false });
sideEl.querySelector('[data-bar="beta"]').appendChild(betaBar.svg);
// the sidebar's ✕: back to the standard layer, as the 1 key
const sideClose = sideEl.querySelector(".tabs .sx");
sideClose.addEventListener("mousedown", (e) => e.preventDefault());   // no focus, or Space would press it
sideClose.addEventListener("click", () => { setLayer(1); keyNote("I", `Info: ${LAYER_TEXT[infoLayer]}`); });

// (Power 190 px, the bars 155, the polar 210: the Cycle and Kite tabs fit 720 px at the default 90 % UI scale;
// at 100 % they scroll a little. The Winch curve is as tall as the Wind profile, 300 px.)
// Cycle tab, Power (06 visual identity step 37): power over the cycle's time (last grey, this one ink with a
// dot), the optimum's mean power dashed magenta, its number at the line's end in the right margin; the
// "- - Optimum" key sits at the right of the toggle row
// A plot's axis holds still through the phases and cycles of a flight: it starts wide enough for a whole cycle where there is
// something to tell that (from), and after that it only grows, when a value would leave it. Another wind starts it again
function heldAxis(k, lo, hi, from) {
  const w = sim.cmd.windRef, a = rec.axes[k]?.w === w ? rec.axes[k] : (rec.axes[k] = { w, lo: from?.[0] ?? lo, hi: from?.[1] ?? hi });
  a.lo = Math.min(a.lo, lo); a.hi = Math.max(a.hi, hi);
  return [a.lo, a.hi];
}
// what a cycle at the optimum spans at this wind: [reel-in's power, reel-out's, with their peaks] [W], and its time [s].
// The aircraft have none: a sixth of the winch's most, either way (what they reach in a normal flight)
function optSpan() {
  const at = (k) => sim.optimum.at(k, sim.cmd.windRef), most = DATA.tether.force_max * DATA.winch.speed_max / 6;
  return !sim.optimum ? { P: [-most, most], t: 0 } : { P: [2 * at("reel_in_tension") * at("reel_in_speed"), PEAK * at("reel_out_tension") * at("reel_out_speed")], t: at("cycle_time") };
}
const PEAK = 1.5;                                      // [-] a figure eight's highest power over the reel-out's mean
function drawPower(o) {
  const Popt = optPower(), opt = optSpan();
  const tEnd = (s) => s.length ? s[s.length - 1][0] : 0;
  const tHi = Math.ceil(heldAxis("time", 0, Math.max(60, tEnd(rec.cur), tEnd(rec.prev)), opt && [0, Math.max(60, 1.1 * opt.t)])[1] / 20) * 20;
  const ps = rec.cur.concat(rec.prev).map((p) => p[4]);
  let [lo, hi] = heldAxis("power", Math.min(0, ...ps), Math.max(Popt ? 1.3 * Popt : 0, 1000, ...ps), opt?.P);
  const step = niceStep(hi - lo, 4); hi = Math.ceil(hi / step) * step; lo = Math.floor(lo / step) * step;
  const [pd, pu] = plotPower(hi, lo);
  const f = plotFrame({ H: 182 + growH(0.55), L: 46, R: 48, T: 12, B: 36, x: [0, tHi], y: [lo, hi], xTicks: ticksOf(0, tHi, tHi > 120 ? 40 : 20), yTicks: ticksOf(lo, hi, step),
                        yFmt: (p) => minus(+(p / pd).toFixed(1)), xTitle: "Time (s)", yTitle: `Power (${pu})` });
  const { X, Y } = f;
  let g = f.g;
  const tp = (s) => s.map((p) => [p[0], p[4]]);
  if (show3.tp.last && rec.prev.length > 1) g += `<polyline points="${ptsOf(tp(rec.prev), X, Y)}" fill="none" stroke="${C3.grey}" stroke-width="1.4"/>`;
  if (show3.tp.cur && rec.cur.length > 1) g += `<polyline points="${ptsOf(tp(rec.cur), X, Y)}" fill="none" stroke="${C3.ink}" stroke-width="2"/>`;
  if (Popt) g += hl(f.L, f.R, Y(Popt), C3.mag, DASHED) + optNum(f.R + 4, Y(Popt) + 4, Popt / pd);
  if (show3.tp.cur && rec.cur.length > 1) { const p = rec.cur[rec.cur.length - 1]; g += dotAt(X(p[0]), Y(p[4])); }
  showOptKeys(!!Popt);
  plot("power", `<svg width="${f.W}" height="${f.H}">${g}</svg>`);
}
// the optimum's number at its line's end, in the right margin
function showOptKeys(on) { sideEl.querySelectorAll(".okey").forEach((e) => { const d = on ? "" : "none"; if (e.style.display !== d) e.style.display = d; }); }
// Cycle tab, Mean power per cycle (06 visual identity step 38): each counted cycle's mean power as a light
// grey bar (the best in ink), the cycle in progress as a dashed "now" bar that grows (its net energy so far
// over the last cycle's time, so it starts low, not high), the optimum's line in front of the bars with its
// number in the right margin, then the values above the bars. No vertical grid.
const BARS_MAX = 8;
function drawBars(o) {
  const Popt = optPower(), cy = o.cycle;
  const bars = rec.bars.slice(-BARS_MAX), first = rec.bars.length - bars.length + 1;
  const tRef = rec.last ? rec.last.time : sim.optimum ? sim.optimum.at("cycle_time", sim.cmd.windRef) : null;
  const now = cy && cy.open && tRef ? (o.energy - cy.eStart) / tRef : null;
  const best = Math.max(...rec.bars, -Infinity);
  if (!bars.length && now === null) {                  // nothing to draw yet: say so, not an empty 0–1 kW axis (06 step 66)
    showOptKeys(!!Popt);
    plot("bars", `<svg width="${PW}" height="${148 + growH(0.45)}">${axText(PW / 2, 74, "No full cycle yet")}</svg>`);
    return;
  }
  let [lo, hi] = heldAxis("bars", Math.min(0, now ?? 0), Math.max(Popt ? 1.2 * Popt : 0, 1000, ...bars, now ?? 0));
  const step = niceStep(hi - lo, 2); hi = Math.ceil(hi / step) * step; lo = Math.floor(lo / step) * step;   // 0, 10, 20 kW
  const [pd, pu] = plotPower(hi, lo);
  const n = BARS_MAX + 1;                              // room for them all and "now", so a bar stays where it was drawn
  const f = plotFrame({ H: 148 + growH(0.45), L: 46, R: 48, T: 20, B: 36, x: [0, n], y: [lo, hi], xTicks: [], yTicks: ticksOf(lo, hi, step), xGrid: false,
                        yFmt: (p) => minus(+(p / pd).toFixed(1)), xTitle: "Cycle", yTitle: `Power (${pu})` });
  const { Y } = f, slot = (f.R - f.L) / n, bw = slot * 0.62, Xc = (i) => f.L + slot * (i + 0.5);
  let g = f.g, vals = "";
  const bar = (i, p, fill, dashed, label) => {
    const y0 = Y(Math.max(p, 0)), y1 = Y(Math.min(p, 0)), x = Xc(i) - bw / 2;
    vals += `<text class="bv" x="${Xc(i).toFixed(1)}" y="${(p >= 0 ? y0 - 4 : y1 + 13).toFixed(1)}" text-anchor="middle">${minus((p / pd).toFixed(1))}</text>`;
    return `<rect x="${x.toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(y1 - y0, 0.5).toFixed(1)}" fill="${fill}"${dashed ? ` stroke="${C3.ink}" stroke-width="1" stroke-dasharray="3 2"` : ""}/>` +
           axText(Xc(i), f.B + 15, label);
  };
  bars.forEach((p, i) => { g += bar(i, p, p === best ? C3.ink : C3.bar, false, first + i); });
  if (now !== null) g += bar(bars.length, now, "#fff", true, "now");
  if (Popt) g += hl(f.L, f.R, Y(Popt), C3.mag, ` stroke-width="1.6" stroke-dasharray="4 3"`) + optNum(f.R + 4, Y(Popt) + 4, Popt / pd);
  g += vals;
  showOptKeys(!!Popt);
  plot("bars", `<svg width="${f.W}" height="${f.H}">${g}</svg>`);
}
function putCycleTable(o) {
  // the efficiency only while the cycle gains: with a net loss it says nothing, and early in a cycle it runs to −1000 % and beyond (06 step 66)
  const cy = o.cycle, wh = (e) => energyIn(e / 3600, signedFix), pct = (x) => x === null || !(x >= 0) ? "–" : (100 * x).toFixed(0);
  const open = cy && cy.open;
  putU("genC", open ? wh(cy.eOut) : ["–"]); putU("conC", open && cy.eIn < 0 ? wh(cy.eIn) : ["–"]);
  putU("netC", open ? wh(cy.eOut + cy.eIn) : ["–"]);
  put("effC", open && cy.eIn < 0 && cy.eOut > 0 ? pct((cy.eOut + cy.eIn) / cy.eOut) : "–");   // once the reel-in has cost something
  put("timeC", open ? (o.t - cy.tStart).toFixed(0) : "–");
  const l = rec.last;
  putU("genL", l ? wh(l.gen) : ["–"]); putU("conL", l ? wh(l.con) : ["–"]); putU("netL", l ? wh(l.net) : ["–"]);
  put("effL", l ? pct(l.eff) : "–"); put("timeL", l ? l.time.toFixed(0) : "–");
}

// Wind profile (06 visual identity step 40): speed over altitude (the profile at the set wind), the set
// point (white dot at the reference height, "set 8 m/s at 6 m" to its left), the kite (ink dot, a dotted
// line from the axis, "kite"), the optimum's heights (the magenta band, "optimum zone")
const WIND_TOP = 420;                                  // [m] the profile drawn up to here, the axis to 400
function drawWind(o) {
  const w = sim.cmd.windRef, ws = (z) => globalThis.KitePhysics.windSpeed(w, z);
  const vMax = Math.max(Math.ceil(ws(WIND_TOP) / 2) * 2 + 2, Math.ceil(o.vw / 2) * 2 + 2);
  const vStep = vMax > 20 ? niceStep(vMax, 4) : 4;
  const f = plotFrame({ H: 300 + growH(), L: 46, R: 14, T: 12, B: 38, x: [0, vMax], y: [0, 400], xTicks: ticksOf(0, vMax, vStep), yTicks: ticksOf(0, 400, 100),
                        xTitle: "Wind speed (m/s)", yTitle: "Altitude (m)" });
  const { X, Y } = f;
  let g = f.g, labs = "";
  const gh = PLANE ? null : ghostHeights(w);
  if (gh) {
    g += `<rect x="${f.L}" y="${Y(gh.max).toFixed(1)}" width="${f.R - f.L}" height="${(Y(gh.min) - Y(gh.max)).toFixed(1)}" fill="${C3.mag}" fill-opacity="0.08"/>`;
    labs += lineLab(f.L + 12, Y(gh.max) + 16, "optimum zone", "start", C3.mag);
  }
  const pts = []; for (let z = 1; z <= WIND_TOP; z += 4) pts.push([ws(z), z]);
  g += `<polyline points="${ptsOf(pts, X, Y)}" fill="none" stroke="${C3.ink}" stroke-width="2"/>`;
  g += hl(f.L, X(o.vw), Y(o.height), C3.ink, ` stroke-dasharray="1.5 2.5"`) + dotAt(X(o.vw), Y(o.height));
  labs += lineLab(X(o.vw) + 9, Y(o.height) + 4, "kite");
  g += `<circle cx="${X(w).toFixed(1)}" cy="${Y(WIND_HREF).toFixed(1)}" r="4.5" fill="#fff" stroke="${C3.ink}" stroke-width="1.5"/>`;
  labs += lineLab(X(w) - 9, Y(WIND_HREF) - 7, `set ${w} m/s at ${WIND_HREF} m`, "end");
  plot("wind", `<svg width="${f.W}" height="${f.H}">${g}${labs}</svg>`);
}

let sideDrawn = 0, sideDrawnTab = null;                // [ms] when the visible tab last redrew, and which
// The tabs fill the sidebar's height (06 step 71): the room left under a tab goes to its gaps (a few px
// each, --sg) and its plots (growH: the rest, split between a tab's plots by share). Measured after each
// redraw and corrected step by step, so it follows the window's height; at most SIDE_FILL_MAX px (room left over stays under the tab).
const SIDE_FILL_MAX = 60, sideFill = {};               // [px] per tab: the plots' extra height (a little: 320 made them far too tall, Dario)
const growH = (share = 1) => Math.round((sideFill[sideTab] || 0) * share);
function fitSide() {
  const sec = secOf(sideTab), kids = [...sec.children].filter((e) => e.offsetHeight);
  if (!kids.length || sideTab === "view") return;      // (View has no plot)
  const pad = parseFloat(getComputedStyle(sideEl).paddingBottom) + 1;
  const spare = (sideEl.getBoundingClientRect().bottom - kids[kids.length - 1].getBoundingClientRect().bottom) / UI - pad;
  if (Math.abs(spare) < 2) return;
  const f = Math.min(Math.max((sideFill[sideTab] || 0) + 0.8 * spare, 0), SIDE_FILL_MAX);
  if (Math.round(f) === Math.round(sideFill[sideTab] || 0)) return;
  sideFill[sideTab] = f;
  sec.style.setProperty("--sg", `${Math.min(4, f / 15).toFixed(1)}px`);
  sideDrawn = 0;                                       // redraw now with the new heights
}
function updateSide(o) {
  recordCycle(o);
  if (!sideOn()) return;
  const now = performance.now();
  if (now - sideDrawn < 100 && sideTab === sideDrawnTab) return;   // ten times a second is enough for the eye
  sideDrawn = now; sideDrawnTab = sideTab;
  const pump = sim.cmd.pump;
  if (sideTab === "winch") {
    drawWinch(o);
    put("tetherL", o.L.toFixed(0)); put("phaseW", o.broken !== null ? "–" : o.launching ? "Launch" : o.phase === "out" ? "Reel-out" : "Reel-in");
    put("out", "×" + pump.scaleOut.toFixed(2)); put("in", "×" + pump.scaleIn.toFixed(2)); setSeg("inmode", pump.inMode);
  } else if (sideTab === "kite") {
    drawPolar(o);
    betaBar.set(o.betaDeg);
    const cl = o.CL, cd = o.CD;
    put("alpha", signed(o.alphaWingDeg ?? o.alphaDeg, 1)); put("ld", cd > 0 ? (cl / cd).toFixed(1) : "–");
    put("cl", signed(cl, 2)); put("cd", cd.toFixed(3));
    put("beta", signedFix(o.betaDeg, 0)); put("roll", signedFix(o.rollDeg, 0)); put("turn", signedFix(o.turnRate / DEG, 0));
    put("vkite", o.vTau.toFixed(1)); put("va", o.va.toFixed(1)); putU("tground", forceIn(o.Tground));   // as the row (06 consistency W11)
    put("sag", tetherSag().toFixed(1));
    put("kcu", `×${sim.cmd.rateScale.toFixed(2)}`);
  } else if (sideTab === "cycle") {
    drawPower(o); putCycleTable(o); drawBars(o);
  } else if (sideTab === "wind") {
    drawWind(o);
    put("vw", o.vw.toFixed(1)); put("zk", o.height.toFixed(0)); put("wind", `${sim.cmd.windRef} m/s`);
    sideEl.querySelector('[data-stp="wind"]').classList.toggle("lock", runLength > 0);
  } else if (sideTab === "view") {
    put("cam", freeLook ? "Free" : CAM_TEXT[camMode]); put("drum", drumText(insetView)); put("layer", LAYER_TEXT[infoLayer]); put("path", PATH_TEXT[pathShow]); setSeg("ghost", ghostOn); put("ui", `${Math.round(UI * 100)} %`); setSeg("quality", quality);
  }
  fitSide();
}
function updateHud(o) {
  updateStrip(o);
  updateLayer2(o);
  updateSide(o);
  // paused: the pause card (the crash and the end of a run have their stop cards)
  const showPause = paused && !inMenu && !run.over && !counting() && flyT0 === null && !tour?.held && !review.open;   // (the countdown holds the run without the card)
  const wait = ovBusy(countEl) ? OV_OUT + OV_GAP : 0;  // Esc in the resume countdown: the card once the count has faded
  if (showPause) drawSave();
  setShown(pauseEl, showPause && !leaveAsk, wait); setShown(leaveEl, showPause && leaveAsk, wait);   // Esc: "Leave this run?" instead
}

// ---------------- the flight review (issue 16) ----------------
// The plots of a whole flight (review.js), from its recording: over the stop card or the Paused card it came from, and back to it.
const reviewEl = document.getElementById("review");
let reviewFrom = null;                                 // "card", "pause" or "log"
// the auto winch's laws under the settings of then: as sim.step() sets them for the wind
function settingsOf(s) {                               // [t, wind, scaleOut, scaleIn, inMode, ...] (recorder.js changes), as cmd.pump's fields
  const w = s[1], opt = runSim.optimum;                // (runSim: behind the log, sim is the menu's V3)
  return { scaleOut: s[2], scaleIn: s[3], inMode: s[4], ...(opt && { upOut: opt.at("reel_out_depower", w), upIn: opt.at("reel_in_depower", w), curveK: opt.curveK(w), forceIn: opt.forceIn(w), speedIn: -opt.at("reel_in_speed", w),
    forceMin: DATA.optimum.reel_in_tension_min ? opt.at("reel_in_tension_min", w) : opt.forceIn(w) }) };
}
function lawOf(s) {
  const cmd = runSim.cmd, was = { ...cmd.pump }, wind = cmd.windRef;
  Object.assign(cmd.pump, settingsOf(s)); cmd.windRef = s[1];
  const law = runSim.winchLaw();
  Object.assign(cmd.pump, was); cmd.windRef = wind;
  return law;
}
const review = buildReview(reviewEl, {
  keycap, fmtTime, powerIn, energyIn, forceIn, signed, signedFix, fvBox, strikeBlocks, causeWords, whyWords, on: reviewDo,
  forceMax: DATA.tether.force_max, speedMax: DATA.winch.speed_max, stall: ALPHA_STALL,
  optimum: (w) => !PLANE && sim.optimum ? sim.optimum.power(w) : null,   // [W] the optimum's cycle power at this wind
  speedMin: DATA.winch.speed_min, speedTop: WINCH_BAR_TOP, law: lawOf, plane: !!PLANE, polarCurve, polarAt,
  zone: (w) => PLANE ? null : ghostHeights(w), windAt: (w, z) => globalThis.KitePhysics.windSpeed(w, z), windRef: WIND_HREF,
  // the optimum's path from the station: [azimuth, elevation] [deg]
  path(w) { const x = GHOSTS.length ? GHOSTS[ghostWindIndex(w)].xyz : [], a = []; for (let i = 0; i < x.length; i += 3) a.push([Math.atan2(x[i + 1], x[i]) / DEG, Math.atan2(x[i + 2], Math.hypot(x[i], x[i + 1])) / DEG]); return a; },
});
function openReview(rec, from) {
  if (!rec) return;
  reviewFrom = from;
  if (from === "card") hideResults(); else if (from === "log") setShown(menu, false);
  review.show(openRecording(rec), { back: { card: "Back to results", log: "Back to the log", pause: "Back" }[from], next: from === "log" ? ["t", "Watch replay"] : ["r", "Restart run", "R"], kite: KITE_CARD[rec.kite][0], pilot: PILOT_TEXT[rec.pilot] });
  fillLogos(); setShown(reviewEl, true, OV_OUT); review.draw();
}
const reviewFlight = () => run.over ? openReview(flown, "card") : openReview(recordingNow("In flight"), "pause");
function closeReview(back = true) {
  review.open = false; setShown(reviewEl, false);
  if (back && reviewFrom !== "pause") setShown(reviewFrom === "card" ? results : menu, true, OV_OUT);
}                                                      // (the Paused card comes back by itself: updateHud)
function reviewDo(act) {
  if (act === "esc") closeReview();
  else if (act === "r") { closeReview(false); relaunch(); }
  else if (act === "t") { closeReview(false); openLogged("replay"); }
}
function reviewKey(e) {
  const k = e.key.toLowerCase();
  if (k === "escape") { if (!review.closeList()) closeReview(); }
  else if (k === "r" && reviewFrom !== "log") { if (!e.repeat) reviewDo(k); }
  else if (k === "arrowup" || k === "arrowdown") review.step(k === "arrowup" ? -1 : 1);
  else if (k === "arrowleft" || k === "arrowright") review.range(k === "arrowleft" ? -1 : 1);
  else if (k === "enter" || k === " ") review.closeList();
}

if (menuParam === "replay" || menuParam === "review") {   // a flight of another kite, picked in the log (after everything above is set up)
  openPage("log", true); selectFlight(logged.findIndex((f) => f.at === +params.get("replay")));
  openLogged(menuParam);
}
requestAnimationFrame(frame);
prepare().then(warmTimes);
