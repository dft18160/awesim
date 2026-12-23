// The lines in the sky (issue 17): the tether, the path the kite flew, and the optimum cycle with its zone and its ghost.
// Rendering only, no physics.
//
// three.js's own lines are always one pixel wide, and its thick ones can't thin out or fade along their length. So a
// line here is a chain of flat quads that the graphics card turns toward the screen. Each quad is one instance that reads
// four neighbouring points from one list, and the list moves up by a single point per quad: a new shape only means
// writing the points once.
import * as THREE from "three";

const VERTEX = `
  attribute vec3 p0, p1, p2, p3;                       // the quad runs from p1 to p2; p0 and p3 are the points around it
  uniform vec2 res;                                    // [px] the picture's size
  uniform float count, width, tail, diameter;
  varying float vSide, vAlpha, vHalf;
  const float NEAR = -0.05;
  void main() {
    vec4 a = modelViewMatrix * vec4(p1, 1.0), b = modelViewMatrix * vec4(p2, 1.0), before = modelViewMatrix * vec4(p0, 1.0), after = modelViewMatrix * vec4(p3, 1.0);
    if (a.z > NEAR && b.z > NEAR) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }                      // behind the camera
    if (a.z > NEAR) { a = mix(b, a, (NEAR - b.z) / (a.z - b.z)); before = a; }                            // half behind it: cut off there
    if (b.z > NEAR) { b = mix(a, b, (NEAR - a.z) / (b.z - a.z)); after = b; }
    if (before.z > NEAR) before = a;
    if (after.z > NEAR) after = b;
    bool end = position.x > 0.5;
    vec4 c = projectionMatrix * (end ? b : a), from = projectionMatrix * (end ? a : before), to = projectionMatrix * (end ? after : b);
    vec2 d = (to.xy / to.w - from.xy / from.w) * res; d = length(d) > 1e-5 ? normalize(d) : vec2(1.0, 0.0);
    float along = (float(gl_InstanceID) + position.x) / count, px;
    if (diameter > 0.0) {                              // a real thickness: never under one pixel, fainter instead
      float seen = diameter * projectionMatrix[1][1] * res.y * 0.5 / c.w;
      px = max(seen, 1.0); vAlpha = clamp(seen, 0.55, 1.0);
    } else { px = width * mix(tail, 1.0, along); vAlpha = tail < 1.0 ? along : 1.0; }                       // a width on the screen, thinner and fainter with age
    vHalf = 0.5 * px + 0.5;                            // half a pixel wider on each side, for the soft edge
    c.xy += vec2(-d.y, d.x) * position.y * 2.0 * vHalf / res * c.w; gl_Position = c; vSide = position.y;
  }`;
const FRAGMENT = `
  uniform vec3 color; uniform float opacity;
  varying float vSide, vAlpha, vHalf;
  void main() {
    float a = opacity * vAlpha * min(vHalf * (1.0 - abs(vSide)), 1.0);                                    // the edge fades over one pixel: a thin line stays whole between pixels
    if (a < 0.004) discard;
    gl_FragColor = vec4(color, a);
    #include <colorspace_fragment>
  }`;

// a list of up to max points as quads; set(points, n, before, after): flat x, y, z; before and after (optional): the points beyond the ends
function path(max) {
  const list = new Float32Array(3 * (max + 2)), g = new THREE.InstancedBufferGeometry();
  const buffer = new THREE.InstancedInterleavedBuffer(list, 3, 1); buffer.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]);   // x: which end, y: which side
  for (let k = 0; k < 4; k++) g.setAttribute("p" + k, new THREE.InterleavedBufferAttribute(buffer, 3, 3 * k));
  g.instanceCount = 0;
  return { g, set(points, n, before, after) {
    g.instanceCount = Math.max(n - 1, 0);
    if (n < 2) return;
    list.set(points.length === 3 * n ? points : points.subarray(0, 3 * n), 3);
    for (let c = 0; c < 3; c++) { list[c] = before ? before[c] : list[3 + c]; list[3 * n + 3 + c] = after ? after[c] : list[3 * n + c]; }
    buffer.needsUpdate = true;
  } };
}
// how a path is drawn. width [px on the screen], or diameter [m]; tail: the old end's width, as a share (it also fades to nothing)
function stroke(p, { color, width = 0, tail = 1, diameter = 0, opacity = 1, order = 3 }) {
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: diameter > 0, side: THREE.DoubleSide, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    uniforms: { res: { value: new THREE.Vector2(1, 1) }, count: { value: 1 }, width: { value: width }, tail: { value: tail }, diameter: { value: diameter }, color: { value: new THREE.Color(color) }, opacity: { value: opacity } } });
  const mesh = new THREE.Mesh(p.g, m), view = new THREE.Vector4();
  mesh.frustumCulled = false; mesh.renderOrder = order;
  mesh.onBeforeRender = (renderer) => {                // the drum view draws the tether in a smaller picture
    renderer.getViewport(view); m.uniforms.res.value.set(view.z, view.w); m.uniforms.count.value = p.g.instanceCount; m.uniformsNeedUpdate = true;
  };
  return mesh;
}

// the tether, at its drawn thickness [m]
export function buildTether({ max, color, diameter }) {
  const p = path(max), mesh = stroke(p, { color, diameter });
  return { mesh, set: p.set };
}

const DARK = 0x12141a, YELLOW = 0xffed40;
export const MAGENTA = 0xf23dbd, VIOLET = 0xa87aff;    // the optimum: reel-out and its ghost, reel-in
const EVERY = 0.05, KEEP = 800;                        // [s] a point of the flown path every so often; so many are kept (40 s)

// the path flown: yellow with a dark edge, widest at the kite
export function buildTrail() {
  const p = path(KEEP), group = new THREE.Group(), list = new Float32Array(3 * KEEP);
  group.add(stroke(p, { color: DARK, width: 6.3, tail: 0.3, opacity: 0.5 }), stroke(p, { color: YELLOW, width: 4.8, tail: 0.3, opacity: 0.97, order: 3.5 }));
  const at = new THREE.Vector3();
  let n = 0, last = 0;
  return {
    group,
    bounds(box) { for (let i = 0; i < n; i += 4) box.expandByPoint(at.fromArray(list, 3 * i)); },   // makes the box hold the path
    clear() { n = 0; p.set(list, 0); },
    add(q, t) {                                        // the kite's place at time t [s]: the newest point goes along with the kite
      if (n < 2 || t - last >= EVERY || t < last) { if (n < KEEP) n++; else list.copyWithin(0, 3); last = t; }
      list.set([q.x, q.y, q.z], 3 * (n - 1)); p.set(list, n);
    },
  };
}

// The optimum cycle: a line, magenta on the reel-out and violet on the reel-in, in a see-through tube, with a ghost
// of the kite flying it. set(cycle): { xyz, out } from the kite's data, a closed loop; at(f): the ghost at point f of it;
// fade(k): how much of it shows, 0 to 1
const ZONE_R = 3;                                      // [m] the tube's radius
export function buildOptimum({ ghost }) {
  const FINE = 4, group = new THREE.Group(), paths = [[MAGENTA, 1], [VIOLET, 0]].map(([color, side]) => {
    const p = path(4000);
    group.add(stroke(p, { color: DARK, width: 4.4, opacity: 0.45 }), stroke(p, { color, width: 3, opacity: 0.92, order: 3.5 }));
    return { p, side };
  });
  const zone = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: MAGENTA, transparent: true, opacity: 0.13, depthWrite: false }));
  zone.renderOrder = 2; group.add(zone, ghost);
  const full = new Map();                              // every material's own opacity
  group.traverse((o) => { if (o.material?.colorWrite) full.set(o.material, o.material.uniforms?.opacity.value ?? o.material.opacity); });
  let loop = null;
  const box = new THREE.Box3();
  const m = new THREE.Matrix4(), x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), a = new THREE.Vector3();
  return {
    group,
    box,                                               // around the whole loop
    set({ xyz, out }) {
      const n = out.length;
      loop = new THREE.CatmullRomCurve3(Array.from({ length: n }, (_, i) => new THREE.Vector3().fromArray(xyz, 3 * i)), true);
      box.setFromPoints(loop.points);
      const point = (i) => loop.getPoint((((i / FINE) % n + n) % n) / n).toArray();
      for (const { p, side } of paths) {                 // each half as its own line, from where it starts (out: 1 on the reel-out, 0 on the reel-in)
        let i0 = 0;
        while (i0 < n && !(out[i0] === side && out[(i0 - 1 + n) % n] !== side)) i0++;
        let len = 0;
        while (len < n && out[(i0 + len) % n] === side) len++;
        const pts = [];
        for (let i = 0; i <= len * FINE; i++) pts.push(...point(i0 * FINE + i));
        p.set(new Float32Array(pts), pts.length / 3, point(i0 * FINE - 1), point((i0 + len) * FINE + 1));
      }
      zone.geometry.dispose(); zone.geometry = new THREE.TubeGeometry(loop, 900, ZONE_R, 14, true);
    },
    at(f) {                                            // the ghost flies nose first along the line, its bridle toward the station
      const u = f / loop.points.length;
      loop.getPoint(u, ghost.position); loop.getTangent(u, a);
      z.copy(ghost.position).normalize(); x.copy(a).negate().addScaledVector(z, a.dot(z)).normalize(); y.crossVectors(z, x);
      ghost.quaternion.setFromRotationMatrix(m.makeBasis(x, y, z));
    },
    fade(k) { for (const [m, a] of full) if (m.uniforms) m.uniforms.opacity.value = a * k; else m.opacity = a * k; },   // 0 not there .. 1 as always
  };
}
