// The wind window and the wind (issue 22): a grid on the sphere the kite flies on, drawn only near the kite, and
// streamers that the wind carries along. Rendering only, no physics.
import * as THREE from "three";
import { onLook } from "awesim/timeofday";

const D = Math.PI / 180;
const direction = (el, az) => new THREE.Vector3(Math.cos(el * D) * Math.cos(az * D), Math.cos(el * D) * Math.sin(az * D), Math.sin(el * D));

// Both are lines with a white core (the KCU camera's outline, kcucam.js, uses them too, in its own colour) and a soft dark edge, so they read on clouds and on grass. Their width is in pixels: the
// shader puts two corners at every point, one on each side of the line. (Colours are the screen's own, not converted.)
const LINE_VERTEX = `
  uniform vec2 res;
  attribute float side;
  varying float vSide, vAlpha, vCore, vHalf;
  vec4 clip(vec3 p) { return projectionMatrix * modelViewMatrix * vec4(p, 1.0); }
  void corner(vec3 p, vec3 before, vec3 after, float width, float alpha) {   // width [px]
    vec4 c = clip(p), a = clip(before), b = clip(after);
    if (a.w < 0.05) a = c;                             // a neighbour behind the camera has no place on the screen
    if (b.w < 0.05) b = c;
    vec2 d = (b.xy / max(b.w, 0.05) - a.xy / max(a.w, 0.05)) * res; d = length(d) > 1e-5 ? normalize(d) : vec2(1.0, 0.0);
    vCore = 0.5 * width; vHalf = vCore + 2.0; vSide = side; vAlpha = alpha;
    c.xy += vec2(-d.y, d.x) * side * 2.0 * vHalf / res * c.w; gl_Position = c;
  }`;
const LINE_FRAGMENT = `
  uniform float edge; uniform vec3 core;
  varying float vSide, vAlpha, vCore, vHalf;
  void main() {
    float s = abs(vSide) * vHalf, line = clamp(vCore + 0.5 - s, 0.0, 1.0) * min(1.0, 2.0 * vCore), rim = (1.0 - smoothstep(0.6 * vCore, vHalf, s)) * edge;
    float a = max(line, rim) * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(mix(vec3(0.05, 0.09, 0.16), core, line / max(max(line, rim), 1e-3)), a);
  }`;
export function lineMesh(geometry, vertexShader, uniforms, order, color = [1, 1, 1]) {
  const res = new THREE.Vector2(1, 1), view = new THREE.Vector4();
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: LINE_VERTEX + vertexShader, fragmentShader: LINE_FRAGMENT, uniforms: { res: { value: res }, core: { value: new THREE.Vector3(...color) }, ...uniforms } });
  const mesh = new THREE.Mesh(geometry, m);
  mesh.frustumCulled = false; mesh.renderOrder = order;
  mesh.onBeforeRender = (renderer) => { renderer.getViewport(view); res.set(view.z, view.w); m.uniformsNeedUpdate = true; };
  return mesh;
}

// ---------------- the wind window ----------------
const GRID_FULL = 15, GRID_GONE = 65;                  // [deg] from the kite: the grid is whole up to the first and gone at the second
const RISE = 10;                                       // [deg] the lines fade in from the ground up to here
const LABEL_FULL = 30, LABEL_GONE = 60;                // [deg] the elevations' labels fade with the kite too
// every line: { points on the unit sphere, width [px], alpha, near: it fades with the angle from the kite }
function windowLines() {
  const lines = [], STEP = 1;                          // [deg] a point every degree, for smooth fades
  const add = (from, to, at, width, alpha, near) => { const p = []; const n = Math.round((to - from) / STEP); for (let i = 0; i <= n; i++) p.push(at(from + (to - from) * i / n)); lines.push({ p, width, alpha, near }); };
  const grid = (a) => a % 30 ? [1.2, 0.675, 1] : [1.7, 0.9, 1];
  for (let el = 10; el <= 80; el += 10) add(-90, 90, (az) => direction(el, az), ...grid(el));
  for (let az = -90; az <= 90; az += 10) add(0, 80, (el) => direction(el, az), ...grid(az));
  for (const az of [-90, 90]) add(0, 90, (el) => direction(el, az), 1.4, 0.4, 0);
  const at = { position: [], before: [], after: [], side: [], look: [] }, index = [];
  for (const { p, width, alpha, near } of lines) p.forEach((q, i) => {
    const v = at.side.length, b = p[Math.max(i - 1, 0)], a = p[Math.min(i + 1, p.length - 1)];
    for (const s of [-1, 1]) { at.position.push(q.x, q.y, q.z); at.before.push(b.x, b.y, b.z); at.after.push(a.x, a.y, a.z); at.side.push(s); at.look.push(width, alpha, near); }
    if (i < p.length - 1) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  });
  const g = new THREE.BufferGeometry(); g.setIndex(index);
  for (const [name, list] of Object.entries(at)) g.setAttribute(name, new THREE.Float32BufferAttribute(list, name === "side" ? 1 : 3));
  return g;
}
// a label of a set size on the screen: white with a soft dark shadow; dx, dy [px]: how far it stands from its point, right and up
function label(str, px, dx, dy) {
  const S = 4, c = document.createElement("canvas"), g = c.getContext("2d"), font = `500 ${px * S}px "Barlow Semi Condensed"`;
  g.font = font;
  const w = g.measureText(str).width + 10 * S, h = 1.55 * px * S;
  c.width = w; c.height = h;
  g.font = font; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#ffffff"; g.shadowColor = "rgba(10,22,44,0.75)";
  for (const blur of [5, 2]) { g.shadowBlur = blur * S; g.fillText(str, w / 2, h / 2 + S); }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false, sizeAttenuation: false, fog: false }));
  s.renderOrder = 6; s.center.set(0.5 - dx / (w / S), 0.5 - dy / (h / S));
  return { s, w: w / S, h: h / S, dx, dy };
}
// await buildWindow(): group; setLength(L [m]) the sphere's radius; fade(k) how much of it shows, 0 to 1; update(kite, camera, width, height [px]) once a frame
export async function buildWindow() {
  await document.fonts.load('500 40px "Barlow Semi Condensed"');
  const group = new THREE.Group(), toKite = new THREE.Vector3(1, 0, 0);
  const lines = lineMesh(windowLines(), `
    uniform vec3 toKite; uniform float full, gone, rise, shown;
    attribute vec3 before, after, look;
    void main() {
      float elevation = degrees(asin(clamp(position.z, -1.0, 1.0)));
      corner(position, before, after, look.x, shown * look.y * smoothstep(0.0, rise, elevation) * mix(1.0, smoothstep(gone, full, dot(position, toKite)), look.z));
    }`,
    { core: { value: new THREE.Vector3() }, edge: { value: 0.35 }, toKite: { value: toKite }, full: { value: Math.cos(GRID_FULL * D) }, gone: { value: Math.cos(GRID_GONE * D) }, rise: { value: RISE }, shown: { value: 1 } }, 2.5);
  onLook((look) => lines.material.uniforms.core.value.set(...look.lines));
  group.add(lines);
  // the order: which label stays when two would overlap
  const labels = [[0, "Downwind", 42], ...[30, -30, 60, -60].map((az) => [az, `${az > 0 ? "+" : "−"}${Math.abs(az)}°`, 0])].map(([az, str, dx]) => ({ ...label(str, 19, dx, -24), at: direction(0, az), near: false }));
  for (let el = 10; el <= 70; el += 10) labels.push({ ...label(`${el}°`, 18, 20, 13), at: direction(el, 0), near: true });
  for (const l of labels) group.add(l.s);
  let L = 1, shown = 1;
  const p = new THREE.Vector3();
  return {
    group,
    fade(k) { shown = lines.material.uniforms.shown.value = k; },   // 0 not there .. 1 as always
    setLength(length) { L = length; lines.scale.setScalar(L); },
    update(kite, camera, width, height) {
      toKite.copy(kite).normalize();
      camera.updateMatrixWorld();
      const k = 2 * Math.tan(camera.fov * D / 2) / height, placed = [];
      for (const l of labels) {
        l.s.position.copy(l.at).multiplyScalar(L); l.s.scale.set(l.w * k, l.h * k, 1);
        const alpha = shown * (l.near ? THREE.MathUtils.smoothstep(l.at.dot(toKite), Math.cos(LABEL_GONE * D), Math.cos(LABEL_FULL * D)) : 1);
        l.s.material.opacity = alpha;
        p.copy(l.s.position).project(camera);
        const x = p.x * width / 2 + l.dx, y = p.y * height / 2 + l.dy;
        l.s.visible = alpha > 0.02 && p.z < 1 && !placed.some((o) => Math.abs(o.x - x) < (o.w + l.w) / 2 && Math.abs(o.y - y) < (o.h + l.h) / 2);
        if (l.s.visible) placed.push({ x, y, w: l.w, h: l.h });
      }
    },
  };
}

// ---------------- the streamers ----------------
// Each is a stretch of a slightly wavy path through the air, moving along it at the wind's speed where it is: longer means
// faster. Only its front moves on the processor; the shader lays the points behind it.
const POINTS = 14;                                     // along one streamer
const AIR = { n: 240, lo: [-60, -260, 4], size: [620, 520, 300], seconds: 2.6, width: 2.8, alpha: 0.70, close: 12 };   // through the whole window: x downwind, y across, z up [m]
const ROUND = { n: 400, reach: 72, seconds: 1.5, width: 2.4, alpha: 0.80, close: 6 };   // round the kite, gone at reach [m] (about 170 in sight)
const SWAP = 0.9;                                      // [s] from one set to the other
const wrap = (v, lo, size) => lo + ((v - lo) % size + size) % size;
function streamerSet({ n, seconds, width, alpha, close, reach = 0 }, scale) {
  const g = new THREE.InstancedBufferGeometry(), along = [], index = [];
  for (let i = 0; i < POINTS; i++) for (const s of [-1, 1]) along.push(i / (POINTS - 1), s, 0);
  for (let v = 0; v < 2 * (POINTS - 1); v += 2) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  g.setAttribute("position", new THREE.Float32BufferAttribute(along, 3)); g.setIndex(index); g.instanceCount = n;
  g.setAttribute("side", new THREE.Float32BufferAttribute(along.filter((_, i) => i % 3 === 1), 1));
  const front = new THREE.InstancedBufferAttribute(new Float32Array(4 * n), 4).setUsage(THREE.DynamicDrawUsage);   // x, y, z, length
  const kind = new THREE.InstancedBufferAttribute(new Float32Array(4 * n), 4), end = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < n; i++) kind.setXYZW(i, 2 * Math.PI * Math.random(), 2 * Math.PI * Math.random(), 0.8 + 0.5 * Math.random(), 0.6 + 0.4 * Math.random());   // two waves, length, brightness
  g.setAttribute("front", front); g.setAttribute("kind", kind); g.setAttribute("end", end);
  const u = { core: { value: new THREE.Vector3() }, edge: { value: 0.22 }, kite: { value: new THREE.Vector3() }, set: { value: new THREE.Vector4(width, alpha, close * scale, reach * scale) }, shown: { value: 0 } };
  onLook((look) => { u.core.value.set(...look.lines); u.set.value.y = alpha * look.streamers; });
  const mesh = lineMesh(g, `
    uniform vec3 kite; uniform vec4 set; uniform float shown;
    attribute vec4 front, kind; attribute float end;
    vec3 at(float s) {
      float x = front.x - front.w * (1.0 - s);
      return vec3(x, front.y + 1.1 * sin(x / 19.0 + kind.x) + 0.5 * sin(x / 7.7 + kind.y), max(0.4, front.z + 0.8 * sin(x / 23.0 + kind.y)));
    }
    void main() {
      float s = position.x, d = 1.0 / ${(POINTS - 1).toFixed(1)}; vec3 p = at(s);
      float a = shown * set.y * kind.w * end * pow(s, 1.4) * smoothstep(set.z, 2.5 * set.z, distance(p, cameraPosition));
      if (set.w > 0.0) a *= 1.0 - smoothstep(0.35 * set.w, set.w, distance(p, kite));
      corner(p, at(max(s - d, 0.0)), at(min(s + d, 1.0)), set.x * (0.35 + 0.65 * s), a);
    }`, u, 2.6);
  mesh.visible = false;
  return { mesh, u, front, kind, end, n, seconds };
}
// speed(z) [m/s]; airScale, kiteScale: how much larger than for the V3 the window and the kite are
export function buildStreamers({ airScale = 1, kiteScale = 1 } = {}) {
  const group = new THREE.Group(), air = streamerSet(AIR, airScale), round = streamerSet(ROUND, kiteScale);
  group.add(air.mesh, round.mesh);
  const lo = AIR.lo.map((v) => v * airScale), size = AIR.size.map((v) => v * airScale), reach = ROUND.reach * kiteScale;
  for (let i = 0; i < air.n; i++) air.front.setXYZ(i, ...lo.map((v, c) => v + Math.random() * size[c]));
  for (let i = 0; i < round.n; i++) round.front.setXYZ(i, ...[0, 1, 2].map(() => Math.random() * 1000 * kiteScale));   // wrapped round the kite below
  let near = null, sky = 1;                            // near: 0 all through the air, 1 round the kite
  return {
    group,
    fade(k) { sky = k; },                               // 0 not there .. 1 as always
    // dt [s] the air moves on, real [s] since the last frame, atKite: which set
    update(dt, real, speed, kite, atKite) {
      near = near === null ? +atKite : THREE.MathUtils.clamp(near + (atKite ? 1 : -1) * real / SWAP, 0, 1);
      for (const [s, shown] of [[air, sky * (1 - near)], [round, sky * near]]) {
        s.mesh.visible = shown > 0; s.u.shown.value = shown; s.u.kite.value.copy(kite);
        if (!s.mesh.visible) continue;
        const f = s.front.array;
        // the box the round ones live in: a little longer downwind, for a front past the reach whose tail is still in it
        const spare = s === round ? speed(kite.z + reach) * s.seconds * 1.3 * kiteScale : 0;
        for (let i = 0; i < s.n; i++) {
          const j = 4 * i;
          if (s === round) { f[j + 1] = wrap(f[j + 1], kite.y - reach, 2 * reach); f[j + 2] = wrap(f[j + 2], kite.z - reach, 2 * reach); }
          const u = speed(f[j + 2]);
          f[j] += u * dt; f[j + 3] = u * s.seconds * s.kind.array[j + 2] * (s === round ? kiteScale : airScale);
          if (s === round) { f[j] = wrap(f[j], kite.x - reach, 2 * reach + spare); s.end.array[i] = f[j + 2] > 2 ? 1 : 0; }
          else { f[j] = wrap(f[j], lo[0], size[0]); const k = (f[j] - lo[0]) / size[0]; s.end.array[i] = Math.min(1, 8 * k, 8 * (1 - k)); }   // in and out over the first and last eighth
        }
        s.front.needsUpdate = s.end.needsUpdate = true;
      }
    },
  };
}
