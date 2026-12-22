// The KCU camera (issue 14): on top of the KCU, looking up the bridle at the wing, so its shape can be seen changing.
// Rendering only, no physics.
import * as THREE from "three";
import { lineMesh } from "awesim/wind";

const EYE = new THREE.Vector3(0, 0, 0.45);             // [m] in the kite's frame: just above the KCU
const NEAR = 1.2;                                      // [m] nearer than this is not drawn: the lines would be thick bars across the picture
const ROOM = 1.04;                                     // the picture's half width over the furthest the wing's tips get

// The outline: the wing's normal shape and place (powered, flying straight). It stands still in the picture and the wing
// is drawn as it is, so what lies between them is what depower and steering really do: the wing swings on its lines and
// changes its shape.
const NORMAL = [1.5, 0];                               // [m, -] the power and steering settings of the normal shape
const EXTREMES = [[1.5, 0.36], [1.5, -0.36], [2.4, 0], [2.4, 0.36], [2.4, -0.36]];   // the wing stays in the picture at all of these
const AMBER = [1, 0.69, 0.13], WIDTH = 1.8;            // the screen's own colour, [px]
const OUTLINE_LAYER = 2;                               // only this camera draws it
const SMOOTH = 6;                                      // line pieces from one rib to the next

function buildOutline(le, te) {                        // round the wing as it is now: along the leading edge, back along the trailing edge
  const N = SMOOTH * (le.length - 1) + 1, points = [];
  for (const edge of [le, [...te].reverse()]) { const c = new THREE.CatmullRomCurve3(edge.map((p) => p.clone())); for (let i = 0; i < N; i++) points.push(c.getPoint(i / (N - 1))); }
  points.push(points[0]);
  const at = { position: [], before: [], after: [], side: [] }, index = [], last = points.length - 1;
  points.forEach((p, i) => {
    for (const s of [-1, 1]) { at.position.push(...p); at.before.push(...points[Math.max(0, i - 1)]); at.after.push(...points[Math.min(last, i + 1)]); at.side.push(s); }
    if (i < last) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  });
  const g = new THREE.BufferGeometry(); g.setIndex(index);
  for (const [name, list] of Object.entries(at)) g.setAttribute(name, new THREE.Float32BufferAttribute(list, name === "side" ? 1 : 3));
  const mesh = lineMesh(g, `attribute vec3 before, after; void main() { corner(position, before, after, ${WIDTH.toFixed(1)}, 1.0); }`, { edge: { value: 0.45 } }, 7, AMBER);
  mesh.material.depthTest = false; mesh.layers.set(OUTLINE_LAYER);
  return mesh;
}

// buildKcuCam(kiteModel, aspect): camera; update() once a frame, after the kite has its place
export function buildKcuCam({ group: kite, le, te, setShape }, aspect) {
  const camera = new THREE.PerspectiveCamera(20, aspect, NEAR, 6000), edges = [...le, ...te];
  const middle = new THREE.Vector3(), at = new THREE.Vector3(), up = new THREE.Vector3();
  setShape(...NORMAL);                                 // (the game sets the real one every frame)
  kite.add(buildOutline(le, te));
  for (const p of edges) middle.add(p);
  middle.divideScalar(edges.length);                   // it looks at the middle of the normal wing, fixed to the KCU
  const ahead = middle.clone().sub(EYE).normalize(); let half = 0;   // tangent of the furthest tip's angle to the side
  for (const setting of EXTREMES) { setShape(...setting); for (const p of edges) half = Math.max(half, Math.abs(p.y) / at.subVectors(p, EYE).dot(ahead)); }
  camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(ROOM * half / aspect)); camera.updateProjectionMatrix();
  camera.layers.enable(OUTLINE_LAYER);
  return {
    camera,
    update() {
      kite.updateMatrixWorld();
      camera.position.copy(EYE).applyMatrix4(kite.matrixWorld);
      camera.up.copy(up.set(-1, 0, 0).transformDirection(kite.matrixWorld));   // the leading edge at the top
      camera.lookAt(at.copy(middle).applyMatrix4(kite.matrixWorld));
    },
  };
}
