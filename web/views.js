// The camera's views in flight (issue 15). Rendering only, no physics.
// A view is a function view(s, dt, fresh) that gives where the camera stands and what it sees: { pos, at, fov [deg], up }.
//   s: { t [s] the simulation's time, wing (Vector3) the wing's centre, out and heading: the directions away from the station
//        and of flight (unit vectors), box (Box3) all there is to see: the station, the flown path, the optimum's loop,
//        free: { l, r, b, t } the picture's edges free of panels, from its centre, as shares of half its height }
//   dt [s]: real time since the last frame, for the smoothing (the same at 30 and 60 fps); fresh: no smoothing, start here
import * as THREE from "three";

const D = Math.PI / 180, UP = new THREE.Vector3(0, 0, 1);
const clamp = THREE.MathUtils.clamp;
const follow = (from, to, dt, tau, fresh) => fresh ? to : to + (from - to) * Math.exp(-dt / tau);   // goes 63 % of the way in tau [s]
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));                                             // an angle to -pi .. pi

// put the camera in a view
export function applyView(camera, { pos, at, fov, up = UP }) {
  camera.up.copy(up); camera.position.copy(pos); camera.lookAt(at);
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
}

// Pilot: stands still behind the station. The picture reaches from the ground up to the highest point of the last loops, so
// the kite moves across it and the horizon stays in; the camera only turns part of the way with the kite. When the kite goes
// higher than fits (the reel-in), the camera looks up after it and the station leaves the picture.
const STAND = new THREE.Vector3(-19, -6, 2.3);         // [m]
const LOOPS = 9;                                       // [s] about one figure-eight
const FOV_MIN = 44, FOV_MAX = 66;                      // [deg]
const HORIZON = 9;                                     // [deg] the ground under the horizon
const HIGHEST = 0.26;                                  // the kite gets no higher over the picture's middle than this share of the field of view:
                                                       // about halfway to the top, clear of the tags there, also high up in the reel-in
const SIDE = 0.45, TO_STATION = 2.5;                   // the share of the kite's azimuth it turns; [deg] and a little toward the station
const WIDEST = 0.85;                                   // the kite gets no further out than this share of the free picture
export function pilotView() {
  const seen = [];                                     // [time, elevation] over the last loops
  let fov = 60, turned = 0, raised = 0;
  return (s, dt, fresh) => {
    const c = s.wing.clone().sub(STAND), az = Math.atan2(c.y, c.x), el = Math.asin(c.z / c.length()) / D;
    if (fresh || (seen.length && s.t < seen[seen.length - 1][0])) seen.length = 0;
    if (!seen.length || s.t > seen[seen.length - 1][0]) seen.push([s.t, el]);
    while (s.t - seen[0][0] > LOOPS) seen.shift();
    fov = follow(fov, clamp((Math.max(...seen.map((q) => q[1])) + HORIZON) / (0.5 + HIGHEST), FOV_MIN, FOV_MAX), dt, 1.2, fresh);
    raised = follow(raised, Math.max(fov / 2 - HORIZON, el - HIGHEST * fov), dt, 0.25, fresh);
    const half = Math.atan(Math.tan(fov / 2 * D) * Math.min(-s.free.l, s.free.r)), side = turn(az - TO_STATION * D) * SIDE + TO_STATION * D, off = turn(az - side);
    turned += turn(follow(0, turn(az - clamp(off, -WIDEST * half, WIDEST * half) - turned), dt, 0.25, fresh));
    const e = raised * D;
    return { pos: STAND.clone(), at: new THREE.Vector3(Math.cos(e) * Math.cos(turned), Math.cos(e) * Math.sin(turned), Math.sin(e)).multiplyScalar(100).add(STAND), fov };
  };
}

// Chase: behind the kite and further out than it, banking with it, so the wing stays upright and the ground tilts
export function chaseView(scale) {
  const out = new THREE.Vector3(), heading = new THREE.Vector3();
  return (s, dt, fresh) => {
    const k = fresh ? 1 : 1 - Math.exp(-dt / 0.35);
    out.lerp(s.out, k).normalize(); heading.lerp(s.heading, k).normalize();
    const pos = s.wing.clone().addScaledVector(heading, -26 * scale).addScaledVector(out, 9 * scale); pos.z = Math.max(pos.z, 5);
    return { pos, at: s.wing.clone().addScaledVector(heading, 10 * scale), fov: 55, up: out.clone().multiplyScalar(0.8).addScaledVector(UP, 0.35).normalize() };
  };
}

// Side and Top show the whole box, with a margin, in the free part of the picture. The box follows slowly, so the picture
// doesn't pump; it grows faster than it shrinks, so the kite stays in.
const MARGIN = 14;                                     // [m]
function slowBox() {
  const b = new THREE.Box3();
  return (to, dt, fresh) => {
    for (const c of ["x", "y", "z"]) {
      b.min[c] = follow(b.min[c], to.min[c] - MARGIN, dt, to.min[c] - MARGIN < b.min[c] ? 0.6 : 2, fresh);
      b.max[c] = follow(b.max[c], to.max[c] + MARGIN, dt, to.max[c] + MARGIN > b.max[c] ? 0.6 : 2, fresh);
    }
    return { x0: b.min.x, x1: b.max.x, y: Math.max(-b.min.y, b.max.y), z0: -4, z1: b.max.z };
  };
}
// Side: from the right of the wind, 14 m up, looking up at the station, the tether and the kite
export function sideView() {
  const slow = slowBox();
  return (s, dt, fresh) => {
    const b = slow(s.box, dt, fresh), f = s.free, half = Math.tan(24 * D);
    const d = Math.max((b.z1 - b.z0) / (f.t - f.b), (b.x1 - b.x0) / (f.r - f.l)) / half + b.y;   // the nearest part of the loop is b.y closer
    const x = (b.x0 + b.x1) / 2 - (f.l + f.r) / 2 * d * half;
    return { pos: new THREE.Vector3(x, -1.06 * d, 14), at: new THREE.Vector3(x, 0, (b.z0 + b.z1) / 2 - (f.t + f.b) / 2 * d * half), fov: 48 };   // 6 % further back: it looks up
  };
}
// Top: straight down, downwind up in the picture, so left and right are as in the Pilot view
export function topView() {
  const slow = slowBox();
  return (s, dt, fresh) => {
    const b = slow(s.box, dt, fresh), f = s.free, half = Math.tan(20 * D);
    const d = Math.max((b.x1 - b.x0) / (f.t - f.b), 2 * b.y / (f.r - f.l)) / half, h = d + b.z1;   // the highest part of the loop is b.z1 closer
    const x = (b.x0 + b.x1) / 2 - (f.t + f.b) / 2 * h * half, y = (f.l + f.r) / 2 * h * half;
    return { pos: new THREE.Vector3(x, y, h), at: new THREE.Vector3(x, y, 0), fov: 40, up: new THREE.Vector3(1, 0, 0) };
  };
}
// Orbit: a slow lap round the whole system, high enough to see the land. The ball around the tether's two ends just fits in
// the free picture, so both stay in it from every side
const LAP = 60, AROUND = 32;                           // [s]; [m] round the two ends: the kite swings while the centre follows slowly
export function orbitView() {
  const c = new THREE.Vector3();
  let a = 205 * D;
  return (s, dt, fresh) => {
    c.lerp(s.wing, fresh ? 1 : 1 - Math.exp(-dt / 6)); a += dt * 2 * Math.PI / LAP;
    const f = s.free, half = Math.tan(25 * D), ball = 0.5 * c.length() + AROUND, mid = c.clone().multiplyScalar(0.5);
    const d = ball / Math.sin(Math.atan(Math.min(f.r - f.l, f.t - f.b) / 2 * half)), low = clamp(0.35 * d, 95, 250) - mid.z, flat = Math.sqrt(d * d - low * low);
    const pos = new THREE.Vector3(flat * Math.cos(a), flat * Math.sin(a), low), right = pos.clone().cross(UP).normalize().negate(), up = pos.clone().cross(right).normalize();
    mid.addScaledVector(right, -(f.l + f.r) / 2 * d * half).addScaledVector(up, -(f.t + f.b) / 2 * d * half);   // the free picture's centre, not the window's
    return { pos: pos.add(mid), at: mid, fov: 50 };
  };
}

// The fly-in before a run: from high behind the station down into the view the run is flown in, facing downwind all the way.
// flyIn(u, end): u = 0 at the start .. 1 at the landing, where it is exactly end, the view to land in
const FLY_FROM = [[-350, -70, 250], [-200, -25, 118], [-80, 6, 34]].map((p) => new THREE.Vector3(...p));   // [m]
const FLY_AT = new THREE.Vector3(150, 10, 0), FLY_FOV = 52;   // looking at the field under the kite first
export function flyIn(u, end) {
  const k = 1 - Math.pow(1 - clamp(u, 0, 1), 2.6);     // the share of the way: fast at first, slowing down to land
  const path = new THREE.CatmullRomCurve3([...FLY_FROM, end.pos], false, "centripetal");
  const at = FLY_AT.clone().lerp(end.at, THREE.MathUtils.smootherstep(k, 0.35, 1));
  return { pos: path.getPointAt(k), at, fov: FLY_FOV + (end.fov - FLY_FOV) * k };
}
