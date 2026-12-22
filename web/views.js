// The camera's views in flight (issue 15). Rendering only, no physics.
// A view is a function view(s, dt, fresh) that gives where the camera stands and what it sees: { pos, at, fov [deg], up }.
//   s: { t [s] the simulation's time, wing (Vector3) the wing's centre, free: how far the picture is free of panels to
//        the side of its centre, as a share of half its height }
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
// the kite moves across it and the horizon stays in; the camera only turns part of the way with the kite.
const STAND = new THREE.Vector3(-19, -6, 2.3);         // [m]
const LOOPS = 9;                                       // [s] about one figure-eight
const FOV_MIN = 44, FOV_MAX = 66;                      // [deg]
const HEADROOM = 16, HORIZON = 9, EDGE = 7;            // [deg] over the highest point; the ground under the horizon; the kite to the picture's top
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
    fov = follow(fov, clamp(Math.max(...seen.map((q) => q[1])) + HEADROOM, FOV_MIN, FOV_MAX), dt, 1.2, fresh);
    raised = follow(raised, Math.max(fov / 2 - HORIZON, el + EDGE - fov / 2), dt, 0.25, fresh);
    const half = Math.atan(Math.tan(fov / 2 * D) * s.free), side = turn(az - TO_STATION * D) * SIDE + TO_STATION * D, off = turn(az - side);
    turned += turn(follow(0, turn(az - clamp(off, -WIDEST * half, WIDEST * half) - turned), dt, 0.25, fresh));
    const e = raised * D;
    return { pos: STAND.clone(), at: new THREE.Vector3(Math.cos(e) * Math.cos(turned), Math.cos(e) * Math.sin(turned), Math.sin(e)).multiplyScalar(100).add(STAND), fov };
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
