// The scenery (issue 12): a Dutch polder round the station, on a soft, hazy day. Rendering only, no physics.
// World frame as in game.js: x downwind, y left, z up, the station at the origin.
//
//   const scenery = buildScenery({ scene, renderer, camera });
//   scenery.ready                   resolves when the images are in (until then plain colours)
//   scenery.beforeRender()          once a frame, before the main view: the sun's shadow map, the grass only from close by
//
// The land is one image, 4 km wide, with the trees' and buildings' shadows painted in, so the sun may not move
// without a new image. Where things stand is in scenery/layout.js.
import * as THREE from "three";
import { LAYOUT } from "awesim/layout";

export const SCENERY_LAYER = 1;                        // everything but the ground and the sky: the drum view's camera doesn't draw it
const LAND = 4096;                                     // [m] the land image's side
const HAZE = new THREE.Color().setRGB(198 / 255, 205 / 255, 216 / 255, THREE.SRGBColorSpace);   // the sky photo's horizon has this colour, so there is no band
const HAZE_DENSITY = 3.6e-4;                           // [1/m]
const SKY_SUN_U = 0.59;                                // where the sun is in the sky photo, across (0 to 1); its height is LAYOUT.sun.el
const TREE_NEAR = 700, TREE_MID = 1500, TREE_FAR = 3500;    // [m] from the station: full trees, simpler ones, one shape each, none (in the haze)
const GRASS_AT = [-17, -6], GRASS_R = 35;              // [m] 3D grass round the pilot's spot
const GRASS_N = 30000;                                 // tufts
const SHADOW_HALF = 11, SHADOW_PX = 2048;              // [m] half the side of the sun's shadow map (station and windsock); its pixels

// an image's address: a file beside the page, or its data URL in the single-file build (build_single.py)
const asset = (name) => globalThis.AWESIM_ASSETS?.[name] ?? `scenery/${name}`;

// the same "random" polder on every visit
function randomFrom(a) {
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// Several geometries in one, so they draw in one call: position, normal and a colour per vertex. parts: [geometry, [r, g, b] or null (it has colours)]
function merged(parts) {
  const gs = parts.map(([g, c]) => {
    const f = g.index ? g.toNonIndexed() : g;
    if (c) { const a = new Float32Array(f.attributes.position.count * 3); for (let i = 0; i < a.length; i++) a[i] = c[i % 3]; f.setAttribute("color", new THREE.BufferAttribute(a, 3)); }
    return f;
  });
  const out = new THREE.BufferGeometry(), n = gs.reduce((s, g) => s + g.attributes.position.count, 0);
  for (const name of ["position", "normal", "color"]) {
    const a = new Float32Array(3 * n); let o = 0;
    for (const g of gs) { a.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(a, 3));
  }
  return shared(out);
}

// the same corners used once, with an index: the graphics card then works each one out once, not per triangle (most of a tree's cost)
function shared(g) {
  const names = ["position", "normal", "color"], arr = names.map((k) => g.attributes[k].array), n = g.attributes.position.count;
  const seen = new Map(), index = new Uint32Array(n), from = [];
  for (let i = 0; i < n; i++) {
    const key = arr.map((a) => [0, 1, 2].map((c) => Math.round(a[3 * i + c] * 1e4)).join()).join();
    if (!seen.has(key)) { seen.set(key, from.length); from.push(i); }
    index[i] = seen.get(key);
  }
  const out = new THREE.BufferGeometry();
  names.forEach((k, m) => out.setAttribute(k, new THREE.BufferAttribute(Float32Array.from({ length: 3 * from.length }, (_, j) => arr[m][3 * from[Math.floor(j / 3)] + j % 3]), 3)));
  return out.setIndex(new THREE.BufferAttribute(index, 1));
}

export function buildScenery({ scene, renderer, camera }) {
  const rnd = randomFrom(5), aniso = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
  const world = new THREE.Group(); scene.add(world);
  const loader = new THREE.TextureLoader(), waiting = [];
  // a texture that is still loading; use(texture) puts it in place
  const load = (name, use) => waiting.push(loader.loadAsync(asset(name)).then((t) => { use(t); renderer.initTexture(t); }));
  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
  // things on their own layer, so the drum view leaves them out
  const add = (o) => { o.traverse((c) => c.layers.set(SCENERY_LAYER)); world.add(o); return o; };
  camera.layers.enable(SCENERY_LAYER);

  // ---- sky, haze and sun ----
  const a = LAYOUT.sun.az, e = LAYOUT.sun.el * Math.PI / 180;
  const sunDir = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e));
  scene.background = HAZE.clone();
  scene.fog = new THREE.FogExp2(HAZE, HAZE_DENSITY);
  load("sky_day.jpg", (t) => {
    t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
    // turned so the photo's sun stands where the painted shadows want it (the photo's up is y, ours z)
    const pa = (SKY_SUN_U - 0.5) * 2 * Math.PI;
    const p = new THREE.Vector3(Math.cos(e) * Math.cos(pa), Math.sin(e), Math.cos(e) * Math.sin(pa)).applyEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    scene.background = scene.environment = t;           // also the light from the sky, on every MeshStandardMaterial
    scene.backgroundRotation.set(Math.PI / 2, Math.atan2(sunDir.y, sunDir.x) - Math.atan2(p.y, p.x), 0, "YXZ");
    scene.environmentRotation.copy(scene.backgroundRotation);
  });
  scene.add(new THREE.HemisphereLight(0xeaf4ff, 0xb8c8a8, 0.3));
  // the sun, with soft shadows only round the station: the land's own are in its image
  const sun = new THREE.DirectionalLight(0xfff3e0, 3);
  sun.target.position.set(1, 1, 1); sun.position.copy(sun.target.position).addScaledVector(sunDir, 60);
  scene.add(sun, sun.target);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;                // once a frame (beforeRender), not again for the drum view
  sun.castShadow = true; sun.shadow.mapSize.set(SHADOW_PX, SHADOW_PX); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.01;
  Object.assign(sun.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, bottom: -SHADOW_HALF, top: SHADOW_HALF, near: 20, far: 100 });

  // ---- the land: one image, mirrored outwards to the horizon; two noise scales near the eye hide its 1 m pixels ----
  const detail = { value: null };
  const landMat = mat(0x5d7a3f, { roughness: 1 });
  landMat.onBeforeCompile = (s) => {
    s.uniforms.uDetail = detail;
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uDetail;")
      .replace("#include <map_fragment>", `#include <map_fragment>
      #ifdef USE_MAP
        vec2 m = vMapUv * ${LAND}.0; float dist = length(vViewPosition);
        float n1 = texture2D(uDetail, m / 5.3).r * 2.0, n2 = texture2D(uDetail, m.yx / 37.0).r * 2.0, n3 = texture2D(uDetail, m / 0.9).r * 2.0;
        diffuseColor.rgb *= mix(1.0, n1, 0.6 * clamp(1.0 - dist / 300.0, 0.0, 1.0)) * mix(1.0, n2, 0.45) * mix(1.0, n3, 0.7 * clamp(1.0 - dist / 40.0, 0.0, 1.0));
      #endif`);
  };
  const landTex = (t) => { t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.anisotropy = aniso; };
  const noiseTex = (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; };
  let landMap = null, landOrm = null;
  const landReady = () => { if (landMap && landOrm && detail.value) { Object.assign(landMat, { map: landMap, roughnessMap: landOrm }); landMat.color.set(0xffffff); landMat.needsUpdate = true; } };
  load("ground_4096.jpg", (t) => { landTex(t); t.colorSpace = THREE.SRGBColorSpace; landMap = t; landReady(); });
  load("orm_4096.png", (t) => { landTex(t); landOrm = t; landReady(); });          // roughness: the water is smooth
  load("detail.png", (t) => { noiseTex(t); detail.value = t; landReady(); });
  const land = new THREE.Mesh(new THREE.PlaneGeometry(6 * LAND, 6 * LAND, 48, 48), landMat);
  { const p = land.geometry.attributes.position, uv = land.geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / LAND + 0.5, p.getY(i) / LAND + 0.5); }
  land.receiveShadow = true; world.add(land);           // on the default layer: the drum view shows it too

  // ---- trees: a few shapes per kind and distance, drawn as instances ----
  // leaves: the noise image breaks the crown's colour up and nibbles its edge
  const treeMat = mat(0xffffff, { vertexColors: true, roughness: 1, envMapIntensity: 0.8 });
  treeMat.onBeforeCompile = (s) => {
    s.uniforms.uDetail = detail;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLeaf;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLeaf = (instanceMatrix * vec4(position, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uDetail; varying vec3 vLeaf;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec2 lp = vec2(vLeaf.x + 0.7 * vLeaf.y, vLeaf.z + 0.3 * vLeaf.x);     // twigs of about 0.5 m and branches of about 2 m
        float leaf = (texture2D(uDetail, lp / 80.0).r - 0.5) * 4.0 + (texture2D(uDetail, lp.yx / 260.0).r - 0.5) * 3.0;
        if (abs(dot(normalize(vNormal), normalize(vViewPosition))) < 0.36 + 0.5 * leaf) discard;
        diffuseColor.rgb *= clamp(1.0 + 0.6 * leaf, 0.35, 1.8);`);
  };
  const BARK = [0.16, 0.13, 0.10];
  // per kind: leaf colour, trunk [radius, height], and the crown's lobes [x, y, z, radius, how much taller than wide]; unit height
  const KINDS = [
    { leaf: [0.060, 0.098, 0.034], trunk: [0.025, 0.36], lobes: (r) => Array.from({ length: 10 }, () => { const z = 0.36 + 0.46 * r(), w = 0.5 * (1 - 1.5 * Math.abs(z - 0.54)); return [(r() - 0.5) * w, (r() - 0.5) * w, z, 0.13 + 0.09 * r(), 0.95]; }) },
    { leaf: [0.062, 0.102, 0.038], trunk: [0.02, 0.3], lobes: (r) => [0, 1, 2, 3].map((i) => [(r() - 0.5) * 0.05, (r() - 0.5) * 0.05, 0.32 + 0.15 * i, 0.105 - 0.012 * i + 0.02 * r(), 2]) },
    { leaf: [0.110, 0.140, 0.075], trunk: [0.05, 0.5], lobes: (r) => Array.from({ length: 6 }, () => [(r() - 0.5) * 0.36, (r() - 0.5) * 0.36, 0.58 + 0.2 * r(), 0.16 + 0.07 * r(), 1.1]) },
    { leaf: [0.066, 0.104, 0.038], trunk: [0.03, 0.3], lobes: (r) => Array.from({ length: 4 }, () => [(r() - 0.5) * 0.4, (r() - 0.5) * 0.4, 0.4 + 0.25 * r(), 0.24 + 0.08 * r(), 0.9]) },
    { leaf: [0.052, 0.086, 0.031], trunk: [0.025, 0.42], lobes: (r) => Array.from({ length: 7 }, (_, i) => [(r() - 0.5) * 0.24, (r() - 0.5) * 0.24, 0.4 + 0.07 * i + 0.04 * r(), 0.13 + 0.06 * r(), 1.2]) },
  ];
  // from far off: the whole crown as one lobe [z, radius, how much taller]
  const FAR = [[0.6, 0.31, 1.1], [0.55, 0.13, 3.3], [0.68, 0.27, 1.05], [0.5, 0.36, 1.15], [0.63, 0.24, 1.5]];
  function lobe([x, y, z, r, tall], color, steps, seed) {
    const g = new THREE.IcosahedronGeometry(r, steps), p = g.attributes.position, n = g.attributes.normal, c = new Float32Array(3 * p.count), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).divideScalar(r);
      n.setXYZ(i, v.x, v.y, v.z / tall);
      const bump = 1 + 0.16 * Math.sin(2.1 * v.x + seed) * Math.cos(2.7 * v.y + 2 * seed) + 0.1 * Math.sin(4.3 * v.z + 3 * seed) + 0.08 * Math.sin(6 * (v.x + v.y) + seed);
      const light = 0.35 + 0.75 * (v.z * 0.5 + 0.5);     // darker below, where the sky doesn't reach
      c.set(color.map((k) => k * light), 3 * i);
      p.setXYZ(i, x + v.x * r * bump, y + v.y * r * bump, z + v.z * r * tall * bump);
    }
    g.setAttribute("color", new THREE.BufferAttribute(c, 3)); g.deleteAttribute("uv"); g.normalizeNormals();
    return [g, null];
  }
  function treeShape(kind, seed, level) {               // level 0 near, 1 middle, 2 far
    const K = KINDS[kind], r = randomFrom(seed), F = FAR[kind];
    const trunk = new THREE.CylinderGeometry(K.trunk[0] * 0.7, K.trunk[0], K.trunk[1], level ? 3 : 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, K.trunk[1] / 2);
    if (level === 2) return merged([lobe([0, 0, ...F], K.leaf, 0, 9 * r())]);   // 20 triangles: 10 pixels tall from the station
    const lobes = K.lobes(r).slice(0, level ? 5 : 99);
    return merged([[trunk, BARK], ...lobes.map((l) => lobe(level ? [l[0], l[1], l[2], l[3] * 1.25, l[4]] : l, K.leaf, level ? 0 : 1, 9 * r()))]);
  }
  const UP = new THREE.Vector3(0, 0, 1), Q = new THREE.Quaternion(), M4 = new THREE.Matrix4(), tint = new THREE.Color();
  const place = (im, i, x, y, z, turn, sx, sy, sz) => im.setMatrixAt(i, M4.compose(new THREE.Vector3(x, y, z), Q.setFromAxisAngle(UP, turn), new THREE.Vector3(sx, sy, sz)));
  // the layout and its mirror images, as the land's image carries on
  const TILES = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [i, j]));
  const mirror = (x, y, [i, j]) => [i * LAND + (i ? -x : x), j * LAND + (j ? -y : y)];
  const SHAPES = [3, 1, 1];                             // different trees of a kind, per level
  const SECTORS = 6;                                    // the trees in slices round the station, so the ones behind the camera are skipped
  {
    const lists = {}, shapes = {};
    for (const t of TILES) for (const [x0, y0, h, kind] of LAYOUT.trees) {
      const [x, y] = mirror(x0, y0, t), d = Math.hypot(x, y), pick = rnd();
      if (d > TREE_FAR) continue;
      const level = d < TREE_NEAR ? 0 : d < TREE_MID ? 1 : 2;
      (lists[[kind, level, Math.floor(pick * SHAPES[level]), Math.floor((Math.atan2(y, x) / (2 * Math.PI) + 0.5) * SECTORS) % SECTORS]] ||= []).push([x, y, kind === 2 ? Math.min(h, 7.5) : h]);
    }
    for (const [key, list] of Object.entries(lists)) {
      const [kind, level, shape] = key.split(",").map(Number);
      const geom = shapes[`${kind},${level},${shape}`] ||= treeShape(kind, 7 + 131 * kind + 17 * shape, level);
      const im = new THREE.InstancedMesh(geom, treeMat, list.length);
      list.forEach(([x, y, h], i) => {
        const w = 0.8 + 0.5 * rnd(), b = 0.85 + 0.3 * rnd();
        place(im, i, x, y, 0, 2 * Math.PI * rnd(), h * w, h * w * (0.8 + 0.4 * rnd()), h);
        im.setColorAt(i, tint.setRGB(b * (0.95 + 0.14 * rnd()), b, b * (0.9 + 0.15 * rnd())));
      });
      add(im);
    }
  }

  // ---- grass near the pilot: tufts of thin blades, mown short; flowers ----
  // the field's own axes: u across, v along
  const ct = Math.cos(LAYOUT.field.theta), st = Math.sin(LAYOUT.field.theta);
  const toField = (x, y) => [-st * x + ct * y, ct * x + st * y];
  const onGravel = (u, v) => (u > -8 && u < 9 && v > -10 && v < 8) || (u > -20 && u < -5 && v > -32 && v < -2) || (u > -39 && u < -15 && v > -31 && v < -13)
    || (Math.abs(u + 41) < 2.2 && v < -4) || (Math.abs(v + 6) < 2.2 && u > -42 && u < -6);   // the pad, the hangar's apron and the track, as in the land's image
  const patchy = (x, y) => Math.sin(x * 0.21 + 1.3) * Math.cos(y * 0.17) + 0.6 * Math.sin(x * 0.07 - y * 0.09 + 2);   // where the grass is thicker
  const grass = new THREE.Group();
  {
    const blades = [];
    for (let i = 0; i < 8; i++) {
      const h = 0.07 * (0.6 + 0.5 * rnd()), lean = (rnd() - 0.5) * 0.06, w = 0.007;
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, lean, 0, h], 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));   // lit as the ground it stands on
      g.setAttribute("color", new THREE.Float32BufferAttribute([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.25, 1.25, 1.25], 3));   // darker at the root
      const p = g.attributes.position, c = Math.cos(Math.PI * i / 8), s = Math.sin(Math.PI * i / 8), ox = (rnd() - 0.5) * 0.2, oy = (rnd() - 0.5) * 0.2;
      for (let k = 0; k < 3; k++) { const x = p.getX(k); p.setXY(k, ox + c * x, oy + s * x); }
      blades.push([g, null]);
    }
    const bladeMat = mat(0xffffff, { vertexColors: true, roughness: 1, side: THREE.DoubleSide });
    bladeMat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);"); };   // the same light on both sides
    const tufts = new THREE.InstancedMesh(merged(blades), bladeMat, GRASS_N);
    let k = 0;
    for (let i = 0; i < 4 * GRASS_N && k < GRASS_N; i++) {
      const r = GRASS_R * Math.pow(rnd(), 0.75), t = 2 * Math.PI * rnd(), x = GRASS_AT[0] + r * Math.cos(t), y = GRASS_AT[1] + r * Math.sin(t), edge = Math.min(1, (GRASS_R - r) / 14);
      if (onGravel(...toField(x, y)) || patchy(x, y) + 2.2 * rnd() < -0.4 || rnd() > 0.3 + edge) continue;
      const s = (0.7 + 0.9 * rnd()) * (0.25 + 0.75 * edge), b = 0.62 + 0.75 * rnd();   // shorter towards the edge, so it has none
      place(tufts, k, x, y, 0, 2 * Math.PI * rnd(), s, s, s);
      tufts.setColorAt(k++, rnd() < 0.12 ? tint.setRGB(0.30 * b, 0.31 * b, 0.13 * b) : tint.setRGB(0.15 * b, 0.25 * b, 0.075 * b));
    }
    tufts.count = k; tufts.receiveShadow = true;
    const flowers = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.014), mat(0xffffff, { roughness: 1 }), 3000);
    k = 0;
    for (let i = 0; i < 20000 && k < 3000; i++) {
      const r = GRASS_R * Math.pow(rnd(), 0.7), t = 2 * Math.PI * rnd(), x = GRASS_AT[0] + r * Math.cos(t), y = GRASS_AT[1] + r * Math.sin(t);
      if (onGravel(...toField(x, y)) || patchy(2.1 * x + 9, 2.3 * y) + 0.8 * rnd() < 0.75) continue;   // in patches
      place(flowers, k, x, y, 0.05 + 0.05 * rnd(), 0, 1, 1, 0.5);
      flowers.setColorAt(k++, rnd() < 0.55 ? tint.setRGB(0.9, 0.9, 0.85) : tint.setRGB(0.92, 0.75, 0.08));
    }
    flowers.count = k;
    for (const m of [tufts, flowers]) { m.frustumCulled = false; grass.add(m); }
    add(grass);
  }

  const grassAt = new THREE.Vector3(...GRASS_AT, 0);
  let frame = 0;
  return {
    ready: Promise.all(waiting),
    sunDir,
    beforeRender() {
      renderer.shadowMap.needsUpdate = frame++ % 2 === 0;   // every other frame is enough for the drum and the windsock
      grass.visible = camera.position.distanceTo(grassAt) < 80;   // from afar it would be a patch of specks
    },
  };
}
