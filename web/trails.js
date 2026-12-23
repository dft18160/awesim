// The lines in the sky (issue 17): the tether, the path the kite flew, and the optimum cycle with its zone and its ghost.
// Rendering only, no physics.
//
// three.js's own lines are always one pixel wide, and its thick ones can't thin out or fade along their length. So a
// line here is a chain of flat quads that the graphics card turns toward the screen. Each quad is one instance that reads
// four neighbouring points from one list, and the list moves up by a single point per quad: a new shape only means
// writing the points once.
import * as THREE from "three";
import { onLook } from "awesim/timeofday";

// How much of a closed loop shows at its point f: all of it (span 0), or a piece around the point `now`: it starts `behind` points
// before it and runs span points past it, faded over the outer half at both ends. around: the loop's number of points
const PIECE = `
  uniform float now, span, behind, around;
  float piece(float f) {
    if (span <= 0.0) return 1.0;
    float d = mod(f - now + behind, around) - behind;   // points past now, below 0 behind it
    return clamp(2.0 + 2.0 * d / max(behind, 1e-3), 0.0, 1.0) * (1.0 - smoothstep(0.5, 1.0, d / span));
  }`;
const VERTEX = `
  attribute vec3 p0, p1, p2, p3;                       // the quad runs from p1 to p2; p0 and p3 are the points around it
  uniform vec2 res;                                    // [px] the picture's size
  uniform float count, width, tail, diameter, edge;
  uniform float first, fine;                           // the loop point the list starts at, and quads per loop point (PIECE)
  uniform vec2 fade;                                   // [m] from the station: where the near colour starts to go, and where it is gone
  varying float vSide, vAlpha, vHalf, vFar;
  ${PIECE}
  const float NEAR = -0.05, EDGE_MOST = 3.0;           // [px]
  float seen(float metres, float w) { return metres * projectionMatrix[1][1] * res.y * 0.5 / w; }          // [px] at the distance w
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
      float d = seen(diameter, c.w);
      px = max(d, 1.0); vAlpha = clamp(d, 0.55, 1.0);
    } else { px = (width + (edge > 0.0 ? min(seen(edge, c.w), EDGE_MOST) : 0.0)) * mix(tail, 1.0, along); vAlpha = tail < 1.0 ? along : 1.0; }                       // a width on the screen, thinner and fainter with age
    vAlpha *= piece(first + (float(gl_InstanceID) + position.x) / fine);
    vHalf = 0.5 * px + 0.5;                            // half a pixel wider on each side, for the soft edge
    c.xy += vec2(-d.y, d.x) * position.y * 2.0 * vHalf / res * c.w; gl_Position = c; vSide = position.y;
    vFar = smoothstep(fade.x, fade.y, length(end ? p2 : p1));
  }`;
const FRAGMENT = `
  uniform vec3 color, near; uniform float opacity;
  varying float vSide, vAlpha, vHalf, vFar;
  void main() {
    float a = opacity * vAlpha * min(vHalf * (1.0 - abs(vSide)), 1.0);                                    // the edge fades over one pixel: a thin line stays whole between pixels
    if (a < 0.004) discard;
    gl_FragColor = vec4(mix(near, color, vFar), a);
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
const WHOLE = { now: { value: 0 }, span: { value: 0 }, behind: { value: 0 }, around: { value: 1 } };   // PIECE: no piece, the whole line
// how a path is drawn. width [px on the screen], or diameter [m]; edge [m]: this much wider, so less on the screen from further away; tail: the old end's width, as a share (it also fades to nothing)
function stroke(p, { color, width = 0, edge = 0, tail = 1, diameter = 0, opacity = 1, order = 3, loop = WHOLE }) {
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: diameter > 0, side: THREE.DoubleSide, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    uniforms: { res: { value: new THREE.Vector2(1, 1) }, count: { value: 1 }, width: { value: width }, edge: { value: edge }, tail: { value: tail }, diameter: { value: diameter }, color: { value: new THREE.Color(color) }, opacity: { value: opacity },
      near: { value: new THREE.Color(color) }, fade: { value: new THREE.Vector2(-2, -1) }, first: { value: 0 }, fine: { value: 1 }, ...loop } });
  const mesh = new THREE.Mesh(p.g, m), view = new THREE.Vector4();
  mesh.frustumCulled = false; mesh.renderOrder = order;
  mesh.onBeforeRender = (renderer) => {                // the drum view draws the tether in a smaller picture
    renderer.getViewport(view); m.uniforms.res.value.set(view.z, view.w); m.uniforms.count.value = p.g.instanceCount; m.uniformsNeedUpdate = true;
  };
  return mesh;
}

// the tether, at its drawn thickness [m]
const TETHER_FADE = [3, 12];                           // [m] from the station
export function buildTether({ max, diameter }) {
  const p = path(max), mesh = stroke(p, { color: 0xffffff, diameter });
  // at the station it has the colour of the tether on the drum under the lamps, further out the one that shows against the sky
  const u = mesh.material.uniforms; u.fade.value.set(...TETHER_FADE);
  onLook((look) => { u.color.value.setHex(look.tether); u.near.value.setHex(look.tetherNear); });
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
// show({ path, ghost }): which of the two are there; piece(f, span, behind): only the path from behind points before point f to span points after it (span 0: all);
// near(p, heading, out): the point of the path beside a kite at p that flies along heading; fade(k): how much of it shows, 0 to 1
const TURN_MISS = 60, JUMP = 25;                       // [m] near(): what flying the opposite way counts for (twice this), and how much closer a jump must bring it
const ZONE_R = 3;                                      // [m] the tube's radius
export function buildOptimum({ ghost }) {
  const FINE = 4, group = new THREE.Group(), line = new THREE.Group(), loopNow = { now: { value: 0 }, span: { value: 0 }, behind: { value: 0 }, around: { value: 1 } };
  const paths = [[MAGENTA, 1], [VIOLET, 0]].map(([color, side]) => {
    const p = path(4000);
    const strokes = [stroke(p, { color: DARK, loop: loopNow }), stroke(p, { color, width: 3, opacity: 0.92, order: 3.5, loop: loopNow })];
    line.add(...strokes);
    return { p, side, strokes };
  });
  const zone = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: MAGENTA, transparent: true, opacity: 0.13, depthWrite: false }));
  zone.material.onBeforeCompile = (s) => {             // the tube shows the same piece as the line (its uv.x runs along the loop)
    Object.assign(s.uniforms, loopNow);
    s.vertexShader = s.vertexShader.replace("void main() {", `varying float vPiece; ${PIECE}\nvoid main() { vPiece = piece(uv.x * around);`);
    s.fragmentShader = s.fragmentShader.replace("void main() {", "varying float vPiece;\nvoid main() {").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vPiece;");
  };
  zone.renderOrder = 2; line.add(zone); group.add(line, ghost);
  const full = new Map();                              // every material's own opacity
  group.traverse((o) => { if (o.material?.colorWrite) full.set(o.material, o.material.uniforms?.opacity.value ?? o.material.opacity); });
  let shown = 1;                                       // fade()'s last
  const fade = (k) => { shown = k; for (const [m, a] of full) if (m.uniforms) m.uniforms.opacity.value = a * k; else m.opacity = a * k; };
  onLook(({ pathEdge: { width, metres, opacity } }) => {
    for (const { strokes: [{ material: m }] } of paths) { m.uniforms.width.value = width; m.uniforms.edge.value = metres; full.set(m, opacity); }
    fade(shown);
  });
  let loop = null, side = [], beside = null;            // beside: near()'s last answer
  const box = new THREE.Box3();
  const m = new THREE.Matrix4(), x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), a = new THREE.Vector3();
  return {
    group,
    box,                                               // around the whole loop
    set({ xyz, out }) {
      const n = out.length;
      loop = new THREE.CatmullRomCurve3(Array.from({ length: n }, (_, i) => new THREE.Vector3().fromArray(xyz, 3 * i)), true);
      box.setFromPoints(loop.points); loopNow.around.value = n; side = out; beside = null;
      const point = (i) => loop.getPoint((((i / FINE) % n + n) % n) / n).toArray();
      for (const { p, side, strokes } of paths) {                 // each half as its own line, from where it starts (out: 1 on the reel-out, 0 on the reel-in)
        let i0 = 0;
        while (i0 < n && !(out[i0] === side && out[(i0 - 1 + n) % n] !== side)) i0++;
        let len = 0;
        while (len < n && out[(i0 + len) % n] === side) len++;
        for (const { material: { uniforms: u } } of strokes) { u.first.value = i0; u.fine.value = FINE; }
        const pts = [];
        for (let i = 0; i <= len * FINE; i++) pts.push(...point(i0 * FINE + i));
        p.set(new Float32Array(pts), pts.length / 3, point(i0 * FINE - 1), point((i0 + len) * FINE + 1));
      }
      zone.geometry.dispose(); zone.geometry = new THREE.TubeGeometry(loop, 900, ZONE_R, 14, true);
      const uv = zone.geometry.attributes.uv;          // the tube is cut in equal lengths, the loop's points are equal times: uv.x becomes the time
      for (let i = 0; i < uv.count; i++) uv.setX(i, loop.getUtoTmapping(uv.getX(i)));
    },
    at(f) {                                            // the ghost flies nose first along the line, its bridle toward the station
      const u = f / loop.points.length;
      loop.getPoint(u, ghost.position); loop.getTangent(u, a);
      z.copy(ghost.position).normalize(); x.copy(a).negate().addScaledVector(z, a.dot(z)).normalize(); y.crossVectors(z, x);
      ghost.quaternion.setFromRotationMatrix(m.makeBasis(x, y, z));
    },
    show({ path, ghost: g }) { line.visible = path; ghost.visible = g; },
    piece(f, span, behind = 0) { loopNow.now.value = f; loopNow.span.value = span; loopNow.behind.value = behind; },
    near(p, heading, out) {                            // the closest point flown the same way, in the same phase
      const P = loop.points, n = P.length, miss = (i) => {
        if (side[i] !== (out ? 1 : 0)) return Infinity;
        a.subVectors(P[(i + 1) % n], P[(i - 1 + n) % n]).normalize();
        return P[i].distanceTo(p) + TURN_MISS * (1 - a.dot(heading));
      };
      let best = 0, least = Infinity;
      for (let i = 0; i < n; i++) { const d = miss(i); if (d < least) { least = d; best = i; } }
      if (beside !== null) {                           // it goes along the path, and jumps only to a clearly closer part
        let along = Math.round(beside) % n, d = Infinity;
        for (let k = -4, i0 = along; k <= 8; k++) { const i = (i0 + k + n) % n, m = miss(i); if (m < d) { d = m; along = i; } }
        if (d < least + JUMP) best = along;
        const step = ((best - beside) % n + 1.5 * n) % n - n / 2;
        if (Math.abs(step) <= 8) best = beside + 0.15 * step;   // smoothly from point to point
      }
      return beside = (best + n) % n;
    },
    fade,                                              // 0 not there .. 1 as always
  };
}
