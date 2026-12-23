// What is lit at dusk and at night (issue 05): the kite, the station and its floodlights, the windsock, the warehouse, the
// rover, the farms, the village and the turbines, and the stars at night. Rendering only. By day all of it is
// there but hidden, and the kite's cloth unlit; only the station's beacon flashes by day too.
//
//   const night = buildNight({ scene, renderer, crafts, rover, sock, beacon });
//      crafts: what can fly, [{ group, kite }]: the soft kite, with its model (kite.js), and an aircraft, without; only the one that is visible has its lights on
//      rover: rover.js, or null; sock: [x, y, z] of the windsock's red light; beacon: the station's (station.js)
//   night.update(dt, active)   once a frame, after what flies is placed; dt [s] real time (the flashing lights' clock);
//      active: is something flying (a run, a replay playing, the flight behind the menus)? Only then do the lights on the kite, the station and the rover flash
//
// Every lamp you see is a soft dot, all in one draw call; the stars are another. Only the lamps at the station and the warehouse
// throw light on things (LIGHTS below): each of those costs time in every pixel, so keep them few. They throw no shadows.
//
// What follows a rule: the green flashing light on the kite (EU 2020/639, unmanned aircraft at night), and the turbines' red
// lights, on the nacelle and half way up the tower (Dutch information sheet, Staatscourant 2023, 31172). Red left, green right
// and white behind are as on aircraft. The rest is ours.
import * as THREE from "three";
import { LAYOUT } from "awesim/layout";
import { LOOK, LOOKS, onLook } from "awesim/timeofday";
import { SCENERY_LAYER, TURBINES, VILLAGE } from "awesim/scenery";
import { bake, hoopAt } from "awesim/station";

const WARM = 0xffc27a, WHITE = 0xfff2dc, RED = 0xff2a18, GREEN = 0x20ff70, FLASH = 0x30ff60, AMBER = 0xffa21a;
const WINDOWS = [0xffb765, 0xffc987, 0xffa04a, 0xffe0b0];
const FLOOD = 0xffe9cc, INSIDE = 0xe8f2ff;             // the floodlights' light, the strip's in the station
const BEACON = [1.4, 0.16, 0], BEACON_ON = 2.6;        // the station's beacon: its blink (lampDots), and how brightly the lens shines when it is on
const HIDDEN = -99;                                    // [m] the height a lamp that is away is kept at

// ---------------- lamps as dots ----------------
// A lamp: at [x, y, z], colour, size [m] (with its glow), px: never drawn smaller than about so many pixels,
// blink: [period [s], share of it on, phase 0 to 1]; without one it is steady. flash(on): those that blink, or none of them
const STEADY = [1, 2, 0];
function lampDots() {
  const list = [];
  let place = null, blinks = null, flashing = true;    // their positions and blinks, once built
  return {
    add(at, color, size = 1, px = 2, blink = STEADY) { list.push({ at, color: new THREE.Color(color), size, px, blink }); return list.length - 1; },
    move(i, v) { place.setXYZ(i, v.x, v.y, v.z); place.needsUpdate = true; },
    flash(on) {
      if (on === flashing) return;
      flashing = on; list.forEach((l, i) => { if (l.blink !== STEADY) blinks.setY(i, on ? l.blink[1] : -1); }); blinks.needsUpdate = true;
    },
    build() {
      const g = new THREE.BufferGeometry(), put = (name, n, of) => { const a = new THREE.Float32BufferAttribute(list.flatMap(of), n); g.setAttribute(name, a); return a; };
      place = put("position", 3, (l) => l.at); put("color", 3, (l) => l.color.toArray()); put("size", 2, (l) => [l.size, l.px]); blinks = put("blink", 3, (l) => l.blink);
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { height: { value: 1 }, time: { value: 0 }, haze: { value: 0 } },
        vertexShader: `
          attribute vec3 color, blink; attribute vec2 size; uniform float height, time, haze; varying vec3 vColor;
          void main() {
            vec4 at = modelViewMatrix * vec4(position, 1.0); float far = length(at.xyz), on = step(mod(time / blink.x + blink.z, 1.0), blink.y);
            gl_Position = projectionMatrix * at;
            gl_Position.z -= 0.0006 * gl_Position.w;     // a little toward the eye: the lamp's own housing doesn't cover it
            gl_PointSize = on * clamp(size.x * projectionMatrix[1][1] * height * 0.5 / max(far, 0.1), 3.4 * size.y, 150.0);
            vColor = on * color * exp(-0.55 * haze * haze * far * far);     // lamps reach further through haze than what they light
          }`,
        fragmentShader: `
          varying vec3 vColor;
          void main() {
            float r = 2.0 * length(gl_PointCoord - 0.5); if (r > 1.0) discard;
            float core = smoothstep(0.30, 0.16, r), glow = 0.75 * pow(1.0 - r, 2.6), full = max(vColor.r, max(vColor.g, vColor.b));
            gl_FragColor = vec4(vColor * glow + mix(vColor, vec3(full), 0.55) * core, 1.0);
            #include <colorspace_fragment>
          }` });
      const dots = new THREE.Points(g, m); dots.frustumCulled = false; dots.renderOrder = 7;
      return { dots, uniforms: m.uniforms };
    },
  };
}

// ---------------- the stars ----------------
// Few bright and many faint, fading out toward the haze at the horizon. Made up, not the real sky; few and faint enough to keep the wind window's grid clear
function buildStars(count, rnd) {
  const at = [], color = [];
  for (let i = 0; i < count; i++) {
    const z = Math.pow(rnd(), 0.9), a = 2 * Math.PI * rnd(), r = Math.sqrt(1 - z * z), warm = rnd();
    const b = (0.22 + 0.9 * Math.pow(rnd(), 7)) * THREE.MathUtils.clamp((z - 0.06) / 0.35, 0, 1);
    at.push(r * Math.cos(a), r * Math.sin(a), z); color.push(b * (0.8 + 0.2 * warm), b * 0.92, b * (1.05 - 0.25 * warm));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 color; varying vec3 vColor;
      void main() {                                      // always round the camera, behind everything
        gl_Position = projectionMatrix * modelViewMatrix * vec4(1000.0 * position + cameraPosition, 1.0); gl_Position.z = 0.99999 * gl_Position.w;
        gl_PointSize = 2.0 + 2.2 * color.g; vColor = 0.8 * color;
      }`,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor * smoothstep(1.0, 0.2, 2.0 * length(gl_PointCoord - 0.5)), 1.0);
        #include <colorspace_fragment>
      }` });
  const stars = new THREE.Points(g, m); stars.frustumCulled = false; stars.renderOrder = 0.5;
  return stars;
}

// ---------------- an industrial LED floodlight ----------------
// A cast body with cooling fins, a frame round the field of LEDs, held in a U-shaped bracket. at: its centre; target: what
// it shines at; back: from the head to what carries it, reach [m] away. It never rolls to a side. Returns the middle of its face
const HEAD_W = 0.3, HEAD_H = 0.22, HEAD_D = 0.05;      // [m]
function floodlight({ add, box, rod }, mats, at, target, back, reach) {
  const dir = target.clone().sub(at).normalize(), right = new THREE.Vector3(0, 0, 1).cross(dir).normalize(), up = dir.clone().cross(right);
  const head = new THREE.Group(); head.position.copy(at); head.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, dir));
  const part = (w, h, d, x, y, z) => head.add(box(w, h, d, mats.cast, x, y, z));
  part(HEAD_W, HEAD_H, HEAD_D, 0, 0, 0);
  for (let i = -5; i <= 5; i++) part(0.008, 0.88 * HEAD_H, 0.05, i * HEAD_W / 12.5, 0, -HEAD_D / 2 - 0.025);     // fins
  for (const s of [-1, 1]) { part(HEAD_W, 0.022, 0.02, 0, s * (HEAD_H / 2 - 0.011), HEAD_D / 2 + 0.01); part(0.022, HEAD_H, 0.02, s * (HEAD_W / 2 - 0.011), 0, HEAD_D / 2 + 0.01); }
  const face = new THREE.Mesh(new THREE.PlaneGeometry(HEAD_W - 0.044, HEAD_H - 0.044), mats.leds); face.position.z = HEAD_D / 2 + 0.002; head.add(face);
  add(head);
  // the bracket: two flat arms from the head's sides, a piece across behind it, a stub to the hoop
  const arm = 0.72 * HEAD_H, side = (s, k) => at.clone().addScaledVector(right, s * (HEAD_W / 2 + 0.018)).addScaledVector(back, k);
  const strip = (a, b, thin) => {
    const z = b.clone().sub(a), m = box(0.008, 0.035, z.length(), mats.zinc); z.normalize();
    m.position.copy(a).lerp(b, 0.5); m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(thin, z.clone().cross(thin), z)); add(m);
  };
  for (const s of [-1, 1]) { strip(side(s, 0), side(s, arm), right); rod(side(s, 0).addScaledVector(right, -0.01), side(s, 0).addScaledVector(right, 0.01), 0.018, mats.zinc); }
  strip(side(-1, arm), side(1, arm), back.clone().normalize());
  rod(at.clone().addScaledVector(back, arm), at.clone().addScaledVector(back, reach), 0.016, mats.zinc);
  return at.clone().addScaledVector(dir, 0.06);
}
function ledField() {
  const c = document.createElement("canvas"); c.width = 128; c.height = 96;
  const g = c.getContext("2d"); g.fillStyle = "#b9a98c"; g.fillRect(0, 0, 128, 96); g.fillStyle = "#fffaf0";
  for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) g.fillRect(16 * i + 3, 16 * j + 3, 10, 10);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// the ends of a craft in its own frame, the points furthest along each axis (an aircraft's wing tips and tail)
function endsOf(craft) {
  craft.updateMatrixWorld(true);
  const into = craft.matrixWorld.clone().invert(), v = new THREE.Vector3(), out = {};
  craft.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position, m = into.clone().multiply(o.matrixWorld);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      for (const [name, axis, s] of [["left", "y", -1], ["right", "y", 1], ["tail", "x", -1]]) if (!out[name] || s * v[axis] > s * out[name][axis]) out[name] = v.clone();
    }
  });
  out.tail.y = 0;                                      // in the middle, also between two tail fins
  return out;
}

export function buildNight({ scene, renderer, crafts, rover, sock, beacon }) {
  const dots = lampDots(), group = new THREE.Group();
  let seed = 9; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;     // the same windows lit on every visit

  // ---- far away: the turbines, the village, the farms, the bridge ----
  for (const [x, y] of TURBINES) { dots.add([x + 3, y, 109], RED, 14, 5); dots.add([x - 2.4, y, 53], RED, 6, 2.6); }
  const windows = [], pick = () => WINDOWS[Math.floor(4 * rnd())];                    // [x, y, z, turn, width, height, colour]
  for (let i = 0; i < 150; i++) { const a = 2 * Math.PI * rnd(), r = 25 + 235 * Math.sqrt(rnd()); windows.push([VILLAGE.x + 1.6 * r * Math.cos(a) - 6, VILLAGE.y + r * Math.sin(a), 1.8 + 3.2 * (rnd() < 0.3), 0, 2.4, 1.5, pick()]); }
  for (let i = 0; i < 46; i++) { const a = 2 * Math.PI * rnd(), r = 15 + 245 * Math.sqrt(rnd()); dots.add([VILLAGE.x + 1.65 * r * Math.cos(a) - 8, VILLAGE.y + r * Math.sin(a), 6.5], rnd() < 0.7 ? WARM : WHITE, 7, 2.4); }
  for (const z of [10, 22]) dots.add([VILLAGE.x - 9, VILLAGE.y, z], 0x7a5c34, 24, 3);   // the church, floodlit
  for (const [x, y, turn, l, w, eave, , , kind] of LAYOUT.buildings) {                 // kind 0: a house, 1: a barn, 2: neither
    const c = Math.cos(turn), s = Math.sin(turn);
    if (kind === 0) for (const e of [-1, 1]) for (let i = -1; i <= 1; i++) if (rnd() < 0.62) { const u = 0.3 * i * l, v = e * (w / 2 + 0.06); windows.push([x + c * u - s * v, y + s * u + c * v, 1.6, turn + Math.PI / 2, 1.5, 1.2, pick()]); }
    if (kind === 1 && rnd() < 0.7) dots.add([x - c * l / 2, y - s * l / 2, eave + 0.4], WHITE, 4, 2.6);
  }
  for (let i = -5; i <= 5; i++) dots.add([LAYOUT.bridge.x + 21 * i, LAYOUT.bridge.y - 5, 13], WARM, 6, 2.2);
  {
    const lit = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), windows.length), Z = new THREE.Vector3(0, 0, 1), color = new THREE.Color();
    windows.forEach(([x, y, z, turn, w, h, c], i) => {
      lit.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(Z, turn), new THREE.Vector3(1, w, h)));
      lit.setColorAt(i, color.set(c)); if (i % 2) dots.add([x, y, z], c, 5, 1.2);
    });
    lit.frustumCulled = false; group.add(lit);
  }

  // ---- LIGHTS: the station's floodlights and the strip inside it, the lamp over the warehouse's door ----
  const lights = [], hidden = [];                      // hidden: what by day isn't there
  const spot = (at, target, color, power, angle, reach) => { const l = new THREE.SpotLight(color, power, reach, angle, 1, 1.6); l.position.copy(at); l.target.position.copy(target); lights.push(l, l.target); };
  {
    const mats = { cast: new THREE.MeshStandardMaterial({ color: 0x5a6067, roughness: 0.55, metalness: 0.35 }), zinc: new THREE.MeshStandardMaterial({ color: 0xa4abb1, roughness: 0.5, metalness: 0.5 }), leds: new THREE.MeshBasicMaterial({ map: ledField() }) };
    const lamps = new THREE.Group(), add = (o) => lamps.add(o), box = (w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; };
    const rod = (a, b, r, m) => { const d = b.clone().sub(a), o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 14), m); o.position.copy(a).lerp(b, 0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); add(o); };
    // one on each hoop toward the pilot and on the two end hoops toward the kite, clear of the tether's opening; all at one height and tilt
    const OFF = 0.24, TURN = 0.3 * Math.PI;             // [m] from the hoop; the angle round the vault
    // the light itself: one spot for every two heads side by side (they stand 1.45 m apart), from between them
    for (const [side, ...sets] of [[-1, [0, 1], [2, 3]], [1, [0], [3]]]) for (const hoops of sets) {
      const from = new THREE.Vector3(), to = new THREE.Vector3();
      for (const n of hoops) {
        const { at, out } = hoopAt(n, side < 0 ? Math.PI - TURN : TURN); at.addScaledVector(out, OFF);
        const target = new THREE.Vector3(at.x + 1.5 * side, at.y, 0), face = floodlight({ add, box, rod }, mats, at, target, out.clone().negate(), OFF - 0.02);
        from.addScaledVector(face, 1 / hoops.length); to.addScaledVector(target, 1 / hoops.length); dots.add(face.toArray(), 0x2e271c, 1, 2);
      }
      spot(from, to, FLOOD, 20 * hoops.length, 1.1, 90);
    }
    // all their parts as one mesh per material
    const flat = new THREE.Group(); lamps.updateMatrixWorld(true);
    lamps.traverse((o) => { if (o.isMesh) { const m = new THREE.Mesh(o.geometry, o.material); o.matrixWorld.decompose(m.position, m.quaternion, m.scale); flat.add(m); } });
    bake(flat); group.add(flat);
    // inside: a strip under the ridge, and its light (the drum view shows it too)
    const strip = box(0.05, 5.2, 0.03, new THREE.MeshBasicMaterial({ color: 0xf2f8ff }), -0.25, 0, 2.62), inside = new THREE.PointLight(INSIDE, 30, 9, 1.8);
    inside.position.set(0, 0, 2.15); lights.push(inside); strip.layers.enableAll(); scene.add(strip); hidden.push(strip);
  }
  // the warehouse, on its own axes: u along it, v across, from its middle
  {
    const { x, y, ang, l, w } = LAYOUT.hangar, c = Math.cos(ang), s = Math.sin(ang), at = (u, v, z) => new THREE.Vector3(x + c * u - s * v, y + s * u + c * v, z);
    spot(at(l / 2 + 3.2, 0, 4.75), at(l / 2 + 1.2, 0, 0), 0xffdca8, 75, 1, 30);
    for (const p of [at(l / 2 + 0.45, -3.4, 4.6), at(l / 2 + 0.45, 3.4, 4.6), at(6.5, w / 2 + 0.3, 3.3), at(-5.9, w / 2 + 0.3, 4.2)]) dots.add(p.toArray(), WARM, 1.2, 3);
  }
  for (const l of lights) { l.layers.enableAll(); scene.add(l); }
  dots.add(sock, RED, 1.2, 4);
  dots.add(beacon.at.toArray(), AMBER, 1.5, 4, BEACON);

  // ---- the kite's or the aircraft's own lights, placed every frame; and a lamp that lights the kite's cloth from inside ----
  const away = [0, 0, HIDDEN], cloths = [];
  const flyers = crafts.map(({ group: craft, kite }) => {
    const big = kite ? 1 : 1.6, ends = kite ? null : endsOf(craft);
    const nav = { left: dots.add(away, RED, 1.5 * big, 6), right: dots.add(away, GREEN, 1.5 * big, 6), tail: dots.add(away, 0xffffff, big, 4), flash: dots.add(away, FLASH, 2.4 * big, 6, [1.2, 0.12, 0.3]) };
    // where they are in the craft's own frame: the soft kite's nose is toward -x with z up, so its left is -y; its shape changes in flight
    const lightsOf = () => {
      if (ends) return { ...ends, flash: new THREE.Vector3(0, 0, 0.3) };                 // aircraft: x forward, y right, z down
      const { le, te } = kite, n = le.length - 1, [a, b] = le[0].y < le[n].y ? [0, n] : [n, 0];
      return { left: le[a], right: le[b], tail: te[Math.floor(te.length / 2)], flash: new THREE.Vector3(0, 0, -0.15) };   // on the KCU
    };
    if (kite) for (const { material: m } of [kite.top, kite.under]) { cloths.push({ m, day: [m.emissiveMap ? m.emissive.getHex() : 0, m.emissiveIntensity] }); m.emissiveMap = m.map; m.needsUpdate = true; }
    return { craft, nav, lightsOf };
  });
  // ---- the launch rover: two headlamps and an amber beacon, from the KCU's place on the ground ----
  const roverLamps = rover ? [[9, -0.55, 0.66, WHITE], [9, 0.55, 0.66, WHITE], [12.15, -0.75, 1.05, AMBER]].map(([x, y, z, c], i) => ({ x, y, z, i: dots.add(away, c, 1.5, 3, i === 2 ? [1, 0.2, 0.5] : undefined) })) : [];

  const { dots: points, uniforms } = dots.build();
  const stars = buildStars(Math.round(2600 * LOOKS.night.stars), rnd);
  group.add(points, stars);
  group.traverse((o) => o.layers.set(SCENERY_LAYER)); scene.add(group);

  const power = lights.map((l) => l.intensity);
  onLook((look) => {
    const dark = look.lamps > 0;
    for (const o of [group, ...lights, ...hidden]) o.visible = dark;
    lights.forEach((l, i) => { if (l.isLight) l.intensity = power[i] * look.lamps; });
    stars.visible = look.stars > 0; uniforms.haze.value = look.hazeDensity;
    for (const { m, day } of cloths) { m.emissive.setHex(dark ? 0xfff4e0 : day[0]); m.emissiveIntensity = dark ? look.canopy : day[1]; }
  });
  const v = new THREE.Vector3(), size = new THREE.Vector2();
  return {
    update(dt, active) {
      const time = uniforms.time.value += dt;
      beacon.lens.emissiveIntensity = active && (time / BEACON[0] + BEACON[2]) % 1 <= BEACON[1] ? BEACON_ON : 0;
      if (!group.visible) return;
      dots.flash(active); uniforms.height.value = renderer.getDrawingBufferSize(size).y;
      for (const { craft, nav, lightsOf } of flyers) {
        craft.updateMatrixWorld();
        const at = lightsOf(); for (const name in nav) dots.move(nav[name], craft.visible ? v.copy(at[name]).applyMatrix4(craft.matrixWorld) : v.set(0, 0, HIDDEN));
      }
      const there = rover?.group.visible, p = rover?.group.position;
      for (const l of roverLamps) dots.move(l.i, there ? v.set(p.x + l.x, p.y + l.y, l.z) : v.set(0, 0, HIDDEN));
    },
  };
}
