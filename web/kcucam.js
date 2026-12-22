// The KCU camera (issue 14): on top of the KCU, looking up the bridle at the wing, so its shape can be seen changing.
// Rendering only, no physics.
import * as THREE from "three";

const EYE = new THREE.Vector3(0, 0, 0.45);             // [m] in the kite's frame: just above the KCU
const NEAR = 1.2;                                      // [m] nearer than this is not drawn: the lines would be thick bars across the picture
const ROOM = 1.12;                                     // the picture's half width over the wing's

// buildKcuCam(kiteModel, aspect): camera; update() once a frame, after the kite has its place and shape
export function buildKcuCam({ group: kite, le, te }, aspect) {
  const camera = new THREE.PerspectiveCamera(20, aspect, NEAR, 6000), middle = new THREE.Vector3(), up = new THREE.Vector3();
  const edges = [...le, ...te], ray = new THREE.Vector3(), out = new THREE.Vector3();
  let half = 0;                                        // tangent of the wing's half width, as seen from the KCU
  return {
    camera,
    update() {
      // it follows the wing, which swings up to 2 m on its lines: always in the middle, so only its shape changes in the picture
      middle.set(0, 0, 0); for (const p of edges) middle.add(p);
      middle.divideScalar(edges.length);
      if (!half) {                                     // the zoom is set once, or a change of width would not show
        out.subVectors(middle, EYE).normalize();
        for (const p of edges) { ray.subVectors(p, EYE); half = Math.max(half, Math.abs(p.y) / ray.dot(out)); }
        camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(ROOM * half / aspect)); camera.updateProjectionMatrix();
      }
      kite.updateMatrixWorld();
      camera.position.copy(EYE).applyMatrix4(kite.matrixWorld);
      camera.up.copy(up.set(-1, 0, 0).transformDirection(kite.matrixWorld));   // the leading edge at the top
      camera.lookAt(middle.applyMatrix4(kite.matrixWorld));
    },
  };
}
