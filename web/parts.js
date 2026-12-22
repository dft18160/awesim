// Small building kit for the things that stand in the yard (battery.js, workshop.js): simple shapes gathered per material,
// so a detailed object is only a few draw calls. Rendering only, no physics.
//   const kit = makeKit(); kit.box("paint", 0xffffff, [w, d, h], [x, y, z]); group.add(...kit.meshes(materials));
import * as THREE from "three";

const Y = new THREE.Vector3(0, 1, 0);

// a box with its edges broken by r [m], as folded sheet or cast metal has: the light catches them
export function softBox(w, d, h, r) {
  const g = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3), p = g.attributes.position, n = g.attributes.normal, half = [w / 2, d / 2, h / 2], q = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const inner = [p.getX(i), p.getY(i), p.getZ(i)].map((c, k) => Math.sign(c) * (half[k] - r)), out = [p.getX(i), p.getY(i), p.getZ(i)].map((c) => Math.abs(c) > 0.4 ? Math.sign(c) : 0);
    q.set(...out).normalize(); n.setXYZ(i, q.x, q.y, q.z); p.setXYZ(i, inner[0] + r * q.x, inner[1] + r * q.y, inner[2] + r * q.z);
  }
  return g;
}

export function makeKit() {
  const by = new Map(), at = new THREE.Matrix4(), c = new THREE.Color(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const place = (pos, rot = [0, 0, 0]) => at.compose(new THREE.Vector3(...pos), q.setFromEuler(e.set(...rot)), new THREE.Vector3(1, 1, 1));
  const kit = {
    frame: null,                                       // a Matrix4: everything added from now on goes through it
    add(mat, hex, geometry, pos = [0, 0, 0], rot) {
      const g = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(place(pos, rot));
      if (kit.frame) g.applyMatrix4(kit.frame);
      if (!by.has(mat)) by.set(mat, { position: [], normal: [], uv: [], color: [] });
      const to = by.get(mat); c.setHex(hex);
      for (const k of ["position", "normal", "uv"]) for (const v of g.attributes[k].array) to[k].push(v);
      for (let i = 0; i < g.attributes.position.count; i++) to.color.push(c.r, c.g, c.b);
      geometry.dispose(); return kit;
    },
    box(mat, hex, [w, d, h], pos, rot) { return kit.add(mat, hex, new THREE.BoxGeometry(w, d, h), pos, rot); },
    soft(mat, hex, [w, d, h], pos, r = 0.012, rot) { return kit.add(mat, hex, r > 0.008 ? softBox(w, d, h, r) : new THREE.BoxGeometry(w, d, h), pos, rot); },   // a finer edge than 8 mm never shows
    rod(mat, hex, a, b, r, seg = 12, r2 = r) {         // a round bar from a to b
      const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), l = D.length();
      const g = new THREE.CylinderGeometry(r2, r, l, seg).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, D.clone().divideScalar(l)));
      return kit.add(mat, hex, g, A.addScaledVector(D, 0.5).toArray());
    },
    ring(mat, hex, pos, R, r, rot, seg = 20, tube = 6) { return kit.add(mat, hex, new THREE.TorusGeometry(R, r, tube, seg), pos, rot); },
    pipe(mat, hex, pts, r, per = 6, seg = 8) { return kit.add(mat, hex, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, "centripetal"), per * pts.length, r, seg)); },
    // a flat picture from a sheet of labels: cell [x, y, w, h] in 0..1 from the top-left. It faces -y; rot turns it
    label(mat, [x, y, w, h], [sw, sh], pos, rot = [0, 0, 0]) {
      const g = new THREE.PlaneGeometry(sw, sh), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, x + w * uv.getX(i), 1 - y - h + h * uv.getY(i));
      return kit.add(mat, 0xffffff, g.rotateX(Math.PI / 2), pos, rot);
    },
    // slanted slats in a w x h opening facing -y, over a dark back
    louvre(mat, hex, w, h, [x, y, z], step = 0.05, frame = 0.025) {
      kit.box("matte", 0x14171a, [w, 0.004, h], [x, y - 0.004, z]);
      const n = Math.floor(h / step); for (let i = 0; i < n; i++) kit.box(mat, hex, [w, 0.004, step * 0.95], [x, y - 0.022, z - h / 2 + (i + 0.5) * h / n], [-0.75, 0, 0]);
      if (frame) { for (const s of [-1, 1]) { kit.box(mat, hex, [w + 2 * frame, 0.03, frame], [x, y - 0.016, z + s * (h + frame) / 2]); kit.box(mat, hex, [frame, 0.03, h], [x + s * (w + frame) / 2, y - 0.016, z]); } }
      return kit;
    },
    meshes(materials) {
      return [...by].map(([name, a]) => {
        const g = new THREE.BufferGeometry();
        for (const [k, s] of [["position", 3], ["normal", 3], ["uv", 2], ["color", 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a[k], s));
        const m = new THREE.Mesh(g, materials[name]); m.name = name; m.castShadow = m.receiveShadow = !materials[name].transparent; return m;
      });
    },
  };
  return kit;
}

// the paints and metals, the same on everything in the yard: one set, so they share their shaders
export function yardMaterials() {
  const m = (roughness, metalness, o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness, ...o });
  return { paint: m(0.48, 0.1), matte: m(0.9, 0), steel: m(0.42, 0.75), glass: m(0.08, 0.35), lamp: m(0.4, 0, { emissive: 0x3fae62, emissiveIntensity: 0.9 }) };
}
