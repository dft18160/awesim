// What plays behind the menus: nine views of the V3 on autopilot, at random times of day. A view of the kite and one of the
// ground take turns, each kind in random order. Nothing here comes from the last flight or from Flight setup, and no guides
// are drawn (no path, no wind lines). Rendering only, no physics.
//
//   SHOTS       of: what it shows, "kite" or "ground" (the station or the warehouse); times: the times of day it may play at
//               (timeofday.js); seconds;
//               view(u, s): the camera at u = 0 (its start) .. 1 (its end), as in views.js: { pos, at, fov [deg], up }
//        s: { wing (Vector3) the wing's centre, out and heading: away from the station and the way it flies (unit vectors),
//             slow: the same three, following smoothly, for a camera that must not swing with every figure-eight,
//             wide: how many times wider the free picture is than SHAPE (never above 1): a narrow window stands further back }
//   pickShot(last, ready)   the next { shot, time }: never of the same kind as the last one, nor at the same time of day while
//               another is ready, nor one of the latest half of its kind; ready(time): can that time of day be shown yet?
//   SHOW_WIND   [m/s]
//
// To change what plays, edit SHOTS: one entry is one view, and any number of each kind works. The menu's window covers the
// left of the picture; game.js moves the scene into the part right of it.
import * as THREE from "three";

export const SHOW_WIND = 8;
export const SHAPE = 1.05;                             // the free picture's width over its height the views are framed for
const D = Math.PI / 180, UP = new THREE.Vector3(0, 0, 1), ALL = ["day", "dusk", "night"];
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const round = (c, r, a, z) => v(c.x + r * Math.cos(a), c.y + r * Math.sin(a), z);   // on a circle round c, at height z

export const SHOTS = [
  // the kite over the polder, from 60 m off, a slow arc; its tether runs down to the station behind it
  { of: "kite", times: ALL, seconds: 11, view: (u, { wing, slow, wide }) =>
    ({ pos: round(slow.wing, 56 / wide, (-48 + 40 * u) * D, slow.wing.z + 15), at: slow.wing.clone().lerp(wing, 0.85).addScaledVector(slow.out, -14), fov: 46 }) },
  // behind the kite, leaning with it into its turns
  { of: "kite", times: ["day", "dusk"], seconds: 9, view: (u, { wing, slow }) => {
    const back = slow.heading.clone(); back.z *= 0.3; back.normalize();
    const pos = wing.clone().addScaledVector(back, -25).addScaledVector(slow.out, 4); pos.z = Math.max(pos.z, 5);
    return { pos, at: wing.clone().addScaledVector(back, 8), fov: 50, up: slow.out.clone().multiplyScalar(0.35).addScaledVector(UP, 0.65).normalize() };
  } },
  // round the station, with the tether running up to the kite
  { of: "ground", times: ALL, seconds: 10, view: (u, { wide }) => ({ pos: round(v(0, 0, 0), 10 / wide, (212 - 40 * u) * D, 2.2 + 0.8 * u), at: v(0.5, 0, 2), fov: 46 }) },
  // the station from the front, where the tether leaves it over the camera
  { of: "ground", times: ALL, seconds: 10, view: (u, { wide }) => ({ pos: round(v(0, 0, 0), 9.5 / wide, (-32 + 44 * u) * D, 1.3 + 0.9 * u), at: v(0, 0, 2.1), fov: 46 }) },
  // close beside the wing, going round it
  { of: "kite", times: ["day", "dusk"], seconds: 9, view: (u, { wing, slow, wide }) => {
    const side = slow.out.clone().cross(UP).normalize(), a = (-50 + 75 * u) * D;
    return { pos: wing.clone().addScaledVector(slow.out, -17 * Math.cos(a) / wide).addScaledVector(side, 17 * Math.sin(a) / wide).addScaledVector(UP, -3), at: wing.clone().addScaledVector(slow.out, -3), fov: 48 };
  } },
  // low over the grass behind the station, looking up at the flight
  { of: "ground", times: ALL, seconds: 10, view: (u, { slow, wide }) => {
    const top = Math.max(Math.atan2(slow.wing.z, Math.hypot(slow.wing.x, slow.wing.y) + 26) / D, 20), fov = Math.min((top + 20) / wide, 74);
    const pos = v(-26, 2 - 5 * u, 1.7), e = (fov / 2 - 7) * D, az = 0.4 * Math.atan2(slow.wing.y, slow.wing.x);
    return { pos, at: pos.clone().add(v(Math.cos(e) * Math.cos(az), Math.cos(e) * Math.sin(az), Math.sin(e)).multiplyScalar(100)), fov };
  } },
  // from above the kite, down its tether to the station
  { of: "kite", times: ALL, seconds: 9, view: (u, { wing, slow }) => {
    const side = slow.out.clone().cross(UP).normalize();
    return { pos: wing.clone().addScaledVector(slow.out, 24 - 4 * u).addScaledVector(UP, 6).addScaledVector(side, -9 + 18 * u), at: wing.clone().addScaledVector(slow.out, -30), fov: 50 };
  } },
  // a rising orbit: from low in front of the warehouse, round it and the station, up until the whole flight is in the picture
  { of: "ground", times: ALL, seconds: 14, view: (u, { slow, wide }) => {
    const k = THREE.MathUtils.smoothstep(u, 0, 1), c = v(-9, -10, 4);
    return { pos: round(c, (32 + 53 * k) / wide, (125 + 100 * u) * D, 3 + 45 * k * k), at: c.clone().lerp(slow.wing, 0.2 * k * k), fov: 50 };
  } },
  // the warehouse from beside its track, with the station and the kite beyond
  { of: "ground", times: ALL, seconds: 10, view: (u, { wide }) => {
    const at = v(-11, -15.5, 6);
    return { pos: v(-58 + 6 * u, -4 + 2 * u, 2.5 + 2 * u).sub(at).divideScalar(wide).add(at), at, fov: 48 };
  } },
];

const any = (list) => list[Math.floor(Math.random() * list.length)];
const seen = { kite: [], ground: [] };                 // the latest views of each kind, the newest first
export function pickShot(last, ready) {
  const of = last?.shot.of === "kite" ? "ground" : "kite", all = SHOTS.filter((s) => s.of === of && s.times.some(ready));
  const lately = seen[of].slice(0, Math.floor(all.length / 2)), shot = any(all.filter((s) => !lately.includes(s)));
  seen[of] = [shot, ...lately];
  const times = shot.times.filter(ready), other = times.filter((t) => t !== last?.time);
  return { shot, time: any(other.length ? other : times) };
}
