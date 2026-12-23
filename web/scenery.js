// The scenery (issue 12): a Dutch polder round the station, on a soft, hazy day. Rendering only, no physics.
// World frame as in game.js: x downwind, y left, z up, the station at the origin.
//
//   const scenery = buildScenery({ scene, renderer, camera, logo, logoDark });   logo, logoDark: canvases with the word mark, white and dark
//   scenery.fetch("night")          brings in that time of day's images, if they aren't in yet: a promise. The first time of day's are among scenery.images
//   scenery.ready                   resolves when the images are in (until then plain colours)
//   scenery.beforeRender(dt, wind)  once a frame, before the main view: what moves (dt = 0 stands still, wind in m/s),
//                                   the sun's shadow map, the grass only from close by
//   scenery.shadowOf(object)        throws the object's shadow on the grass (the kite: too far off for the sun's shadow map)
//   scenery.setQuality("high")      3D grass and flowers near the pilot, shadows every frame; "normal" goes without
//   scenery.birds                   the flock: { flying, position, radius [m] }. Only to look at; for a later game of avoiding it
//
// The land is one image, 4 km wide, with the trees' and buildings' shadows painted in, so the sun may not move
// without a new image. Dusk and night: timeofday.js. Where things stand is in scenery/layout.js.
import * as THREE from "three";
import { LAYOUT } from "awesim/layout";
import { LOOK, LOOKS, onLook } from "awesim/timeofday";
import { SKID_HALF } from "awesim/station";
import { buildBattery, buildCable } from "awesim/battery";
import { buildWorkshop } from "awesim/workshop";

export const SCENERY_LAYER = 1;                        // everything but the ground and the sky: the drum view's camera doesn't draw it
const LAND = 4096;                                     // [m] the land image's side
export const VILLAGE = { x: 2350, y: 620 };             // [m] its church
export const TURBINES = [[2250, -1050, 0.3], [2480, -760, 1.4], [2710, -480, 2.2], [2950, -190, 0.9], [3180, 110, 1.9]];   // [m] where they stand; [rad] how far each rotor starts turned
const TREE_NEAR = 700, TREE_MID = 1500, TREE_FAR = 3500;    // [m] from the station: full trees, simpler ones, one shape each, none (in the haze)
const GRASS_AT = [-17, -6], GRASS_R = 35;              // [m] 3D grass round the pilot's spot
const GRASS_N = 60000;                                 // tufts (High only)
const CLOUD_TILE = 3200, CLOUD_AT = [120, 0];    // [m] the cloud shadows' repeat; where it starts: a cloud soon crosses the field, the station mostly in the sun
const ROTOR_FULL = 9;                                  // [m/s] the wind from which the turbines and mills turn at full speed
const BIRDS = 13, BIRDS_EVERY = 95, BIRDS_FIRST = 25;  // a flock: how many, a pass every so many seconds, the first one
const SITE = { u: -45, v: -46, size: 56, px: 1280 };   // the crisp ground round the station: its corner on the field's axes [m], its side [m] and pixels
const BATTERY = { x: -5.5, y: 4.8, turn: -86 * Math.PI / 180, half: [0.99, 0.99] };   // [m] behind the station, on the left; its front upwind; half its slab
const SHADOW_HALF = 11, SHADOW_PX = 2048;              // [m] half the side of the sun's shadow map (station and windsock); its pixels

// an image's address: a file beside the page, or its data URL in the single-file build (build_single.py)
// &land=8192: the land at twice the sharpness, for recording. Its two images are too big for the repo: put ground_8192.jpg and orm_8192.png in web/scenery/ first (not for dusk, which has its own land image)
const bigLand = new URLSearchParams(location.search).get("land") === "8192";
const asset = (name) => { const n = bigLand && !name.includes("dusk") ? name.replace("4096", "8192") : name; return globalThis.AWESIM_ASSETS?.[n] ?? `scenery/${n}`; };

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
  return out;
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

// The gravel pad, the hangar's concrete and the worn track, sharper than the land's image (1 m per pixel), with the
// contact shadows of what stands there. Places as in that image, on the field's axes; made in code, no photo.
// Two of them: with the hangar's shadow, as painted in the land's image, and without (dusk)
function siteTexture(toField, sunDir, aniso) {
  const N = SITE.px, k = N / SITE.size, rnd = randomFrom(11), G = 128, grid = Float32Array.from({ length: G * G }, rnd);
  const noise = (x, y) => {                              // soft noise, 0 to 1, one bump per unit
    const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, at = (p, q) => grid[(p & G - 1) + G * (q & G - 1)];
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  const mask = (draw) => {                               // a drawn shape as numbers
    const c = document.createElement("canvas"); c.width = c.height = N;
    const x = c.getContext("2d", { willReadFrequently: true }); x.setTransform(k, 0, 0, k, -SITE.u * k, -SITE.v * k); draw(x);
    return x.getImageData(0, 0, N, N).data;
  };
  const gravel = mask((x) => {
    const track = () => { x.beginPath(); for (let v = SITE.v - 1; v <= -6; v += 1) x.lineTo(-41 + 2 * Math.sin(v / 60), v); x.lineTo(-6, -6); x.stroke(); };
    x.lineJoin = "round"; x.lineWidth = 2.8; track();
    x.globalCompositeOperation = "destination-out"; x.lineWidth = 0.9; track();     // grass between the wheel ruts
    x.globalCompositeOperation = "source-over"; x.fillRect(-7, -9, 15, 16);
  });
  const concrete = mask((x) => { x.fillRect(-19, -31, 13, 28); x.fillRect(-38, -30, 22, 16); });
  // what stands there: [centre, half sides] on its own axes; the station stands square to the wind, the hangar to the field
  const H = LAYOUT.hangar, [hu, hv] = toField(H.x, H.y), [su, sv] = toField(sunDir.x, sunDir.y), top = (H.eave + 0.55 * (H.ridge - H.eave)) / sunDir.z;
  const gap = (a, b, ha, hb) => Math.hypot(Math.max(Math.abs(a) - ha, 0), Math.max(Math.abs(b) - hb, 0));       // [m] to a rectangle
  const c = toField(1, 0)[1], s = -toField(1, 0)[0];                // the wind's direction on the field's axes
  const cb = Math.cos(BATTERY.turn), sb = Math.sin(BATTERY.turn);
  const inHangarShade = (u, v) => {                      // is the hangar between this point and the sun?
    let t0 = 0, t1 = top;
    for (const [p, d, h] of [[u - hu, su, H.l / 2], [v - hv, sv, H.w / 2]]) { const a = (-h - p) / d, b = (h - p) / d; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
    return t0 < t1;
  };
  const out = new Uint8Array(4 * N * N), plain = new Uint8Array(4 * N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = SITE.u + (i + 0.5) / k, v = SITE.v + (j + 0.5) / k, o = 4 * (j * N + i);
    // the gravel's edge wanders and is worn thin; the concrete's is straight
    const di = Math.round((noise(1.1 * u, 1.1 * v) + 0.6 * noise(4 * u + 40, 4 * v) - 0.8) * 0.9 * k), dj = Math.round((noise(1.1 * u + 70, 1.1 * v) + 0.6 * noise(4 * u, 4 * v + 40) - 0.8) * 0.9 * k);
    const e = 4 * (Math.min(N - 1, Math.max(0, j + dj)) * N + Math.min(N - 1, Math.max(0, i + di))) + 3;
    const hard = concrete[o + 3] / 255, loose = gravel[e] / 255 * (noise(7 * u, 7 * v + 9) < 0.16 ? 0.35 : 1), a = Math.max(hard, 0.94 * loose);
    const patch = noise(0.35 * u + 5, 0.35 * v) - 0.5, grain = rnd() - 0.5;
    let col;
    if (hard > 0.5) {                                    // slabs of 5 m with a joint between them, stains
      const joint = Math.min(Math.abs(((u + 6) % 5 + 5) % 5 - 2.5), Math.abs(((v + 3) % 5 + 5) % 5 - 2.5)) < 0.03 ? 0.72 : 1, m = joint * (1 + 0.1 * patch + 0.05 * (noise(2.3 * u, 2.3 * v) - 0.5) + 0.06 * grain);
      col = [156 * m, 154 * m, 147 * m];
    } else { const m = 1 + 0.16 * patch + 0.10 * (noise(9 * u, 9 * v) - 0.5) + 0.26 * grain; col = [139 * m, 131 * m, 115 * m]; }
    const shade = inHangarShade(u, v) ? [0.64, 0.69, 0.76] : [1, 1, 1];     // as the land's image paints it
    // contact shadows: close to the foot of things the sky's light doesn't reach
    const x = c * v - s * u, y = s * v + c * u, d = Math.min(gap(x, y, ...SKID_HALF), gap(u - hu, v - hv, H.l / 2, H.w / 2), gap(cb * (x - BATTERY.x) + sb * (y - BATTERY.y), cb * (y - BATTERY.y) - sb * (x - BATTERY.x), ...BATTERY.half)), dark = 0.55 * Math.exp(-d / 0.22);
    const full = a + (1 - a) * dark;
    for (let q = 0; q < 3; q++) { const w = full > 0 ? col[q] * (a / full) * (1 - dark) : col[q]; plain[o + q] = Math.min(255, w); out[o + q] = Math.min(255, w * shade[q]); }
    out[o + 3] = plain[o + 3] = 255 * full;
  }
  return [out, plain].map((data) => {
    const t = new THREE.DataTexture(data, N, N); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 2 * aniso; t.needsUpdate = true;
    return t;
  });
}

// logo: a canvas with the dark word mark
export function buildScenery({ scene, renderer, camera, logo, logoDark }) {
  const rnd = randomFrom(5), aniso = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
  const world = new THREE.Group(); scene.add(world);
  const waiting = [];
  // a picture unpacked outside the page's own thread, so the page doesn't freeze on it (an old browser: the plain way).
  // It comes upside down, as the graphics card wants it: turning a bitmap over while handing it to the card isn't possible
  const picture = (url) => new THREE.ImageBitmapLoader().setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none" }).loadAsync(url)
    .then((b) => { const t = new THREE.Texture(b); t.flipY = false; t.needsUpdate = true; return t; }).catch(() => new THREE.TextureLoader().loadAsync(url));
  // a texture that is still loading; use(texture) puts it in place
  const get = (name, use) => picture(asset(name)).then((t) => { use(t); renderer.initTexture(t); }), load = (name, use) => waiting.push(get(name, use));
  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
  // things on their own layer, so the drum view leaves them out
  const add = (o) => { o.traverse((c) => c.layers.set(SCENERY_LAYER)); world.add(o); return o; };
  camera.layers.enable(SCENERY_LAYER);

  // ---- sky, haze and sun ----
  const a = LAYOUT.sun.az, e = LAYOUT.sun.el * Math.PI / 180;
  const sunDir = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e));
  scene.background = new THREE.Color(); scene.fog = new THREE.FogExp2();
  const hemisphere = new THREE.HemisphereLight(); scene.add(hemisphere);
  // the sun (at night the moon), with soft shadows only round the station: the land's own are in its image
  const sun = new THREE.DirectionalLight();
  sun.target.position.set(1, 1, 1); sun.position.copy(sun.target.position).addScaledVector(sunDir, 60);
  scene.add(sun, sun.target);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;                // once a frame (beforeRender), not again for the drum view
  sun.castShadow = true; sun.shadow.mapSize.set(SHADOW_PX, SHADOW_PX); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.01;
  // the images of each time of day, by name: day and night share the land's
  const images = {};                                   // name: { t: the texture once it is in, got: a promise }
  const bring = (name, setUp) => (images[name] ??= (() => { const i = {}; i.got = get(name, (t) => { setUp(t); i.t = t; dress(LOOK); }); return i; })()).got;
  const fetchLook = ({ sky, land }) => Promise.all([
    bring(sky, (t) => { t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; }),
    bring(land, (t) => { landTex(t); t.colorSpace = THREE.SRGBColorSpace; })]);
  function dress(look) {                               // puts a time of day's colours and images in place
    scene.fog.color.setRGB(...look.haze.map((c) => c / 255), THREE.SRGBColorSpace); scene.fog.density = look.hazeDensity;   // the sky image's horizon has this colour, so there is no band
    const sky = images[look.sky]?.t;
    if (sky) {                                         // turned so the photo's sun stands where the painted shadows want it (the photo's up is y, ours z)
      const pa = (look.skySun - 0.5) * 2 * Math.PI;
      const p = new THREE.Vector3(Math.cos(e) * Math.cos(pa), Math.sin(e), Math.cos(e) * Math.sin(pa)).applyEuler(new THREE.Euler(Math.PI / 2, 0, 0));
      scene.background = scene.environment = sky;       // also the light from the sky, on every MeshStandardMaterial
      scene.backgroundRotation.set(Math.PI / 2, (look.skyTurn ?? Math.atan2(sunDir.y, sunDir.x)) - Math.atan2(p.y, p.x), 0, "YXZ");
      scene.environmentRotation.copy(scene.backgroundRotation);
    } else if (scene.background.isColor) scene.background.copy(scene.fog.color);
    scene.environmentIntensity = look.skyLight;
    const [above, below, strength] = look.hemisphere; hemisphere.color.set(above); hemisphere.groundColor.set(below); hemisphere.intensity = strength;
    sun.color.set(look.sun[0]); sun.intensity = look.sun[1];
    clouds.value = look.clouds; grey.value = look.grey; siteMap.value = sites[look.painted ? 0 : 1];
    greenhouse.emissiveIntensity = look.greenhouse; shadeMats.forEach((m) => { m.opacity = look.kiteShadow; });
    landReady();
  }
  Object.assign(sun.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, bottom: -SHADOW_HALF, top: SHADOW_HALF, near: 20, far: 100 });

  // ---- the land: one image, mirrored outwards to the horizon; two noise scales near the eye hide its 1 m pixels ----
  const detail = { value: null };
  // the clouds' shadows drift over it with the wind: one repeating image (white is shadow) that slides downwind
  const cloudMap = { value: null }, cloudShift = { value: 0 }, clouds = { value: 1 }, grey = { value: 0 };   // clouds, grey: the time of day's (timeofday.js)
  load("cloud.png", (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; cloudMap.value = t; });
  const CLOUD_GLSL = `uniform sampler2D uCloud; uniform float uShift, uClouds;
    vec3 underCloud(vec2 at) { return mix(vec3(1.0), vec3(0.60, 0.64, 0.72), uClouds * texture2D(uCloud, (at - vec2(uShift, 0.0) + vec2(${LAND / 2 + CLOUD_AT[0]}.0, ${LAND / 2 + CLOUD_AT[1]}.0)) / ${CLOUD_TILE}.0).r); }`;
  // the same shadows on what stands on the land, worked out per corner (cheap); own: the material's own changes, if any
  const clouded = (m, key, own) => {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uCloud: cloudMap, uShift: cloudShift, uClouds: clouds });
      s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\nvarying vec3 vCloud; ${CLOUD_GLSL}`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vCloud = underCloud((modelMatrix * instanceMatrix * vec4(position, 1.0)).xy);
          #else
            vCloud = underCloud((modelMatrix * vec4(position, 1.0)).xy);
          #endif`);
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vCloud;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= vCloud;");
      own?.(s);
    };
    m.customProgramCacheKey = () => key;                // three.js tells changed shaders apart by the function's text, the same for all of these
    return m;
  };
  // the field's own axes: u across, v along
  const ct = Math.cos(LAYOUT.field.theta), st = Math.sin(LAYOUT.field.theta);
  const toField = (x, y) => [-st * x + ct * y, ct * x + st * y], fromField = (u, v) => [ct * v - st * u, st * v + ct * u];
  const sites = siteTexture(toField, sunDir, aniso), siteMap = { value: sites[0] };
  const landMat = mat(0x5d7a3f, { roughness: 1 });
  landMat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uDetail: detail, uCloud: cloudMap, uShift: cloudShift, uClouds: clouds, uGrey: grey, uSite: siteMap });
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nuniform sampler2D uDetail, uSite; uniform float uGrey; ${CLOUD_GLSL}`)
      .replace("#include <map_fragment>", `#include <map_fragment>
      #ifdef USE_MAP
        vec2 m = vMapUv * ${LAND}.0; float dist = length(vViewPosition);
        float n1 = texture2D(uDetail, m / 5.3).r * 2.0, n2 = texture2D(uDetail, m.yx / 37.0).r * 2.0, n3 = texture2D(uDetail, m / 0.9).r * 2.0;
        diffuseColor.rgb *= mix(1.0, n1, 0.6 * clamp(1.0 - dist / 300.0, 0.0, 1.0)) * mix(1.0, n2, 0.45) * mix(1.0, n3, 0.7 * clamp(1.0 - dist / 40.0, 0.0, 1.0));
        vec2 at = m - ${LAND / 2}.0, sp = (vec2(${ct} * at.y - ${st} * at.x, ${ct} * at.x + ${st} * at.y) - vec2(${SITE.u}.0, ${SITE.v}.0)) / ${SITE.size}.0;
        vec4 site = texture2D(uSite, sp);
        site.a *= step(0.0, sp.x) * step(sp.x, 1.0) * step(0.0, sp.y) * step(sp.y, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, site.rgb * mix(1.0, n3, 0.3 * clamp(1.0 - dist / 40.0, 0.0, 1.0)), site.a);
        diffuseColor.rgb *= underCloud(at);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 1.0, 1.22) * dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)), uGrey);     // in moonlight the eye sees little colour
      #endif`);
  };
  const landTex = (t) => { t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.anisotropy = aniso; };
  const noiseTex = (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; };
  let landOrm = null;
  const landReady = () => {
    const map = images[LOOK.land]?.t;                  // (until it is in, the land keeps the one it has)
    if (!map || !landOrm || !detail.value) return;
    if (!landMat.map) { landMat.roughnessMap = landOrm; landMat.color.set(0xffffff); landMat.needsUpdate = true; }
    landMat.map = map;
  };
  load("orm_4096.png", (t) => { landTex(t); landOrm = t; landReady(); });          // roughness: the water is smooth
  load("detail.png", (t) => { noiseTex(t); detail.value = t; landReady(); });
  const land = new THREE.Mesh(new THREE.PlaneGeometry(6 * LAND, 6 * LAND, 48, 48), landMat);
  { const p = land.geometry.attributes.position, uv = land.geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / LAND + 0.5, p.getY(i) / LAND + 0.5); }
  land.receiveShadow = true; world.add(land);           // on the default layer: the drum view shows it too

  // ---- trees: a few shapes per kind and distance, drawn as instances ----
  // leaves: the noise image breaks the crown's colour up and nibbles its edge
  const treeMat = clouded(mat(0xffffff, { vertexColors: true, roughness: 1, envMapIntensity: 0.8 }), "tree", (s) => {
    s.uniforms.uDetail = detail;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLeaf;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLeaf = (instanceMatrix * vec4(position, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uDetail; varying vec3 vLeaf;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec2 lp = vec2(vLeaf.x + 0.7 * vLeaf.y, vLeaf.z + 0.3 * vLeaf.x);     // twigs of about 0.5 m and branches of about 2 m
        float leaf = (texture2D(uDetail, lp / 80.0).r - 0.5) * 4.0 + (texture2D(uDetail, lp.yx / 260.0).r - 0.5) * 3.0;
        if (abs(dot(normalize(vNormal), normalize(vViewPosition))) < 0.36 + 0.5 * leaf) discard;
        diffuseColor.rgb *= clamp(1.0 + 0.6 * leaf, 0.35, 1.8);`);
  });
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
    if (level === 2) return shared(merged([lobe([0, 0, ...F], K.leaf, 0, 9 * r())]));   // 20 triangles: 10 pixels tall from the station
    const lobes = K.lobes(r).slice(0, level ? 5 : 99);
    return shared(merged([[trunk, BARK], ...lobes.map((l) => lobe(level ? [l[0], l[1], l[2], l[3] * 1.25, l[4]] : l, K.leaf, level ? 0 : 1, 9 * r()))]));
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
  const onGravel = (u, v) => (u > -8 && u < 9 && v > -10 && v < 8) || (u > -20 && u < -5 && v > -32 && v < -2) || (u > -39 && u < -15 && v > -31 && v < -13)
    || (Math.abs(u + 41) < 2.2 && v < -4) || (Math.abs(v + 6) < 2.2 && u > -42 && u < -6);   // the pad, the hangar's apron and the track, as in the land's image
  const patchy = (x, y) => Math.sin(x * 0.21 + 1.3) * Math.cos(y * 0.17) + 0.6 * Math.sin(x * 0.07 - y * 0.09 + 2);   // where the grass is thicker
  // a tuft: n thin triangles of about height h, half as wide as w, over a patch, leaning a little
  const tuft = (n, h, w, patch, lean, rnd) => merged(Array.from({ length: n }, (_, i) => {
    const c = Math.cos(Math.PI * i / n), s = Math.sin(Math.PI * i / n), ox = (rnd() - 0.5) * patch, oy = (rnd() - 0.5) * patch, l = (rnd() - 0.5) * lean;
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([ox - c * w, oy - s * w, 0, ox + c * w, oy + s * w, 0, ox + c * l, oy + s * l, h * (0.6 + 0.5 * rnd())], 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));   // lit as the ground it stands on
    g.setAttribute("color", new THREE.Float32BufferAttribute([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.25, 1.25, 1.25], 3));   // darker at the root
    return [g, null];
  }));
  const bladeMat = clouded(mat(0xffffff, { vertexColors: true, roughness: 1, side: THREE.DoubleSide }), "blade",
    (s) => { s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);"); });   // the same light on both sides
  const grass = new THREE.Group();
  function plantGrass() {                               // the first time High is chosen
    const rnd = randomFrom(23);
    const tufts = new THREE.InstancedMesh(tuft(8, 0.07, 0.007, 0.2, 0.06, rnd), bladeMat, GRASS_N);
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

  // ---- what stands on the land. Everything of one matt colour goes into one mesh (solid) ----
  const moving = [];                                    // (dt, wind) => what moves, each keeps its own clock
  const lin = (hex) => new THREE.Color(hex).toArray();
  const solid = [];
  const put = (g, c, x = 0, y = 0, z = 0, list = solid) => list.push([g.translate(x, y, z), typeof c === "number" ? lin(c) : c]);
  const box = (l, w, h) => new THREE.BoxGeometry(l, w, h);
  const post = (r1, r0, h, n) => new THREE.CylinderGeometry(r1, r0, h, n).rotateX(Math.PI / 2);        // upright, r1 at the top
  // a flat outline [[across, up], ...] pulled along x over a length, centred
  const pulled = (pts, length) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v))), { depth: length, bevelEnabled: false })
    .rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(-length / 2, 0, 0);
  const moved = (parts, x, y, turn) => parts.forEach(([g, c]) => solid.push([g.rotateZ(turn).translate(x, y, 0), c]));
  const solidMat = clouded(mat(0xffffff, { vertexColors: true, roughness: 0.9 }), "solid");

  // farms, barns, silos: walls and a pitched roof
  const WALL = [[0.20, 0.095, 0.065], [0.07, 0.07, 0.065], [0.075, 0.105, 0.08], [0.45, 0.43, 0.38]];
  const ROOF = [[0.27, 0.095, 0.055], [0.085, 0.085, 0.095], [0.27, 0.28, 0.275], [0.50, 0.52, 0.53]];
  function house(x, y, turn, l, w, eave, ridge, wall, roof) {
    const parts = [];
    put(box(l, w, eave), wall, 0, 0, eave / 2, parts);
    put(pulled([[-w / 2 - 0.4, eave], [w / 2 + 0.4, eave], [0, ridge]], l + 0.6), roof, 0, 0, 0, parts);
    moved(parts, x, y, turn);
  }
  for (const t of TILES) for (const [x0, y0, turn0, l, w, eave, ridge, roof, kind] of LAYOUT.buildings) {
    const [x, y] = mirror(x0, y0, t), turn = (t[0] ? Math.PI - turn0 : turn0) * (t[1] ? -1 : 1), wall = kind === 0 ? WALL[0] : WALL[1 + Math.floor(3 * rnd())];
    if (Math.hypot(x, y) > TREE_FAR) continue;
    if (kind === 2) put(post(l / 2, l / 2, eave, 14), ROOF[3], x, y, eave / 2);
    else house(x, y, turn, l, w, eave, ridge, wall, ROOF[roof]);
  }

  // a village on the horizon: a church with a spire, houses, trees
  {
    const { x: X, y: Y } = VILLAGE, brick = 0x7a4a38, slate = 0x3c4046;
    put(box(8, 8, 30), brick, X, Y, 15); put(new THREE.ConeGeometry(5.8, 24, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4), slate, X, Y, 42);
    put(box(26, 11, 10), brick, X + 17, Y, 5); put(pulled([[-6, 10], [6, 10], [0, 17]], 27), slate, X + 17, Y);
    const homes = [[X, Y], [X + 17, Y]];                 // none on top of another
    for (let i = 0; i < 400 && homes.length < 70; i++) {
      const a = 2 * Math.PI * rnd(), r = 30 + 230 * Math.sqrt(rnd()), hx = X + 1.6 * r * Math.cos(a), hy = Y + r * Math.sin(a), eave = 3 + 2.5 * rnd();
      if (homes.some(([ox, oy]) => Math.hypot(hx - ox, hy - oy) < 20)) continue;
      homes.push([hx, hy]);
      house(hx, hy, Math.floor(2 * rnd()) * Math.PI / 2 + 0.3 * (rnd() - 0.5), 9 + 6 * rnd(), 7 + 2 * rnd(), eave, eave + 3 + 1.5 * rnd(), WALL[rnd() < 0.7 ? 0 : 3], ROOF[rnd() < 0.65 ? 0 : 1]);
    }
    const trees = new THREE.InstancedMesh(treeShape(0, 99, 1), treeMat, 130);
    for (let i = 0; i < 130; i++) {
      const a = 2 * Math.PI * rnd(), r = 20 + 280 * Math.sqrt(rnd()), h = 9 + 12 * rnd(), b = 0.85 + 0.3 * rnd();
      place(trees, i, X + 1.7 * r * Math.cos(a), Y + r * Math.sin(a), 0, 2 * Math.PI * rnd(), h, h, h); trees.setColorAt(i, tint.setRGB(b, b, b));
    }
    add(trees);
  }

  // greenhouses: long glass ridges, light bars on top
  const greenhouse = clouded(mat(0xffffff, { vertexColors: true, roughness: 0.25, metalness: 0.3, emissive: 0xff8a3c }), "solid");
  {
    const glass = [];
    for (const [x, y, n, length, turn] of [[1480, -420, 14, 120, 0.12], [1650, -330, 9, 90, 0.12], [-1750, 250, 12, 110, 1.5]]) for (let i = 0; i < n; i++) {
      const c = Math.cos(turn), s = Math.sin(turn), gx = x + 8 * i * c, gy = y + 8 * i * s;
      glass.push([pulled([[-4, 0], [4, 0], [4, 4.2], [0, 5.6], [-4, 4.2]], length).rotateZ(turn + Math.PI / 2).translate(gx, gy, 0), lin(0xb9cfd4)]);
      moved([[box(length, 0.25, 0.25).translate(0, 0, 5.65), lin(0xe8ecec)]], gx, gy, turn + Math.PI / 2);
    }
    add(new THREE.Mesh(merged(glass), greenhouse));
  }

  // the bridge over the river: a white bowstring arch with ramps
  {
    const X = LAYOUT.bridge.x, Y = LAYOUT.bridge.y, SPAN = 80, H = 7, RAMP = 70, W = 9, deck = 0xb8b4aa, white = 0xe8e8e4;
    const arch = (t) => 16 * 4 * t * (1 - t), along = (t) => X - SPAN / 2 + 3 + t * (SPAN - 6);
    put(box(SPAN, W, 1.2), deck, X, Y, H); put(box(SPAN, W - 1.2, 0.05), 0x4a4b4d, X, Y, H + 0.62);
    for (const s of [-1, 1]) {
      put(box(Math.hypot(RAMP, H), W, 1.2).rotateY(s * Math.atan2(H, RAMP)), deck, X + s * (SPAN + RAMP) / 2, Y, H / 2);
      put(box(Math.hypot(RAMP, H), W - 1.2, 0.05).translate(0, 0, 0.62).rotateY(s * Math.atan2(H, RAMP)), 0x4a4b4d, X + s * (SPAN + RAMP) / 2, Y, H / 2);
      const bank = new THREE.Shape([[0, 0], [s * RAMP, 0], [0, H - 0.6]].map(([u, v]) => new THREE.Vector2(u, v)));
      put(new THREE.ExtrudeGeometry(bank, { depth: W + 6, bevelEnabled: false }).rotateX(Math.PI / 2), 0x6f8c48, X + s * SPAN / 2, Y + (W + 6) / 2);
      put(box(3, W + 1, H - 0.6), deck, X + s * (SPAN / 2 - 2), Y, (H - 0.6) / 2);
      const side = Y + s * (W / 2 + 0.3), pts = Array.from({ length: 21 }, (_, i) => new THREE.Vector3(along(i / 20), side, H + 0.6 + arch(i / 20)));
      put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.55, 6), white);
      for (let k = 1; k < 12; k++) put(post(0.06, 0.06, arch(k / 12), 4), white, along(k / 12), side, H + 0.6 + arch(k / 12) / 2);
      put(box(SPAN, 0.12, 1.1), white, X, Y + s * (W / 2 - 0.1), H + 1.2);
    }
    for (let k = 1; k < 6; k++) put(box(0.4, W + 0.6, 0.4), white, along(k / 6), Y, H + 0.6 + arch(k / 6));
  }

  // wind turbines on the horizon, facing the wind
  const turned = (dt, wind) => dt * Math.min(1, wind / ROTOR_FULL);
  {
    const white = lin(0xdfe2e4), blades = [];
    for (let b = 0; b < 3; b++) blades.push([new THREE.CylinderGeometry(0.35, 1.5, 62, 6).scale(0.35, 1, 1).rotateX(Math.PI / 2).translate(0, 0, 31).rotateX(b * 2 * Math.PI / 3), white]);
    const rotor = merged(blades);
    for (const [x, y, start] of TURBINES) {
      put(post(1.5, 2.4, 105, 10), white, x, y, 52.5); put(box(9, 3.4, 3.6), white, x + 1, y, 106);
      const hub = new THREE.Mesh(rotor, solidMat); hub.position.set(x - 4, y, 106); hub.rotation.x = start; add(hub);
      moving.push((dt, wind) => { hub.rotation.x += 1.15 * turned(dt, wind); });          // 11 turns a minute
    }
  }

  // polder windmills: brick base, thatched body, white band, cap; four lattice sails, two with their cloth set
  const sailMat = clouded(mat(0xffffff, { vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), "solid");
  function windmill(x, y, face, start) {
    const thatch = 0x4a3f33, wood = lin(0x2c2a28), parts = [], sails = [];
    put(post(4.6, 4.9, 3, 8), 0x7c5240, 0, 0, 1.5, parts); put(post(2.7, 4.6, 9.5, 8), thatch, 0, 0, 7.75, parts);
    put(new THREE.SphereGeometry(3.1, 10, 6, 0, 2 * Math.PI, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1.25, 1, 0.9), thatch, 0, 0, 12.4, parts);
    put(post(3.15, 3.15, 0.35, 10), 0xe6e4dc, 0, 0, 12.45, parts); put(box(0.2, 1.3, 2.1), 0x2f5d3a, 4.75, 0, 1.2, parts);
    put(box(9, 0.25, 0.25).rotateY(-0.75), wood, -5.5, 0, 9, parts);
    moved(parts, x, y, face);
    for (let b = 0; b < 4; b++) {
      const arm = [];
      put(box(0.28, 0.28, 12.5), wood, 0, 0, 6.25, arm); put(box(0.07, 0.07, 10), wood, 0, 2.1, 7.2, arm);
      for (let k = 0; k < 9; k++) put(box(0.07, 2.1, 0.07), wood, 0, 1.05, 2.3 + 1.2 * k, arm);
      if (b % 2 === 0) put(new THREE.PlaneGeometry(9.6, 1.9).rotateY(Math.PI / 2), 0xd8d2c2, -0.05, 1.1, 7.2, arm);
      for (const [g, c] of arm) sails.push([g.rotateX(b * Math.PI / 2), c]);
    }
    const head = new THREE.Group(), hub = new THREE.Mesh(merged(sails), sailMat);
    head.position.set(x + 4 * Math.cos(face), y + 4 * Math.sin(face), 13); head.rotation.set(0, -0.2, face, "ZYX"); hub.rotation.x = start; head.add(hub); add(head);
    moving.push((dt, wind) => { hub.rotation.x += 0.8 * turned(dt, wind); });
  }
  windmill(LAYOUT.river.find((p) => p[1] > 255)[0] + 75, 255, 0.9 * Math.PI, 0.5);      // both face the wind, about
  windmill(-1300, 900, 1.06 * Math.PI, 1.1);

  // cows: herds in the meadows round the field
  {
    const parts = [], cow = [1, 1, 1], HERDS = [[820, 170, 22], [-180, -250, 14], [620, -200, 26], [900, 250, 30], [-300, 330, 18], [560, 330, 16], [-900, 100, 25], [1100, -500, 20]];
    put(box(2.1, 0.72, 0.85), cow, 0, 0, 1.08, parts); put(box(0.55, 0.3, 0.4).rotateY(0.5), cow, 1.35, 0, 1.05, parts); put(box(0.5, 0.26, 0.45), cow, 1.02, 0, 1.2, parts);
    for (const x of [-0.85, 0.75]) for (const y of [-0.24, 0.24]) put(box(0.16, 0.16, 0.7), cow, x, y, 0.35, parts);
    const cows = new THREE.InstancedMesh(merged(parts), solidMat, HERDS.reduce((n, h) => n + h[2], 0));
    let k = 0;
    for (const [hx, hy, n] of HERDS) for (let i = 0; i < n; i++) {
      const a = 2 * Math.PI * rnd(), r = 45 * Math.sqrt(rnd()), c = rnd(), s = 0.9 + 0.2 * rnd();
      place(cows, k, hx + 1.6 * r * Math.cos(a), hy + r * Math.sin(a), 0, 2 * Math.PI * rnd(), s, s, s);
      cows.setColorAt(k++, c < 0.5 ? tint.setRGB(0.06, 0.06, 0.06) : c < 0.8 ? tint.setRGB(0.55, 0.53, 0.49) : tint.setRGB(0.15, 0.06, 0.03));
    }
    cows.frustumCulled = false; add(cows);
  }

  // reeds along the ditches round the field, and the gate where the track leaves it
  {
    const [u0, u1] = LAYOUT.zone.u, [v0, v1] = LAYOUT.zone.v, spots = [];
    for (const [ua, va, ub, vb] of [[u0, v0, u0, v1], [u1, v0, u1, v1], [u0, v0, u1, v0], [u0, v1, u1, v1]]) {
      const len = Math.hypot(ub - ua, vb - va);
      for (let d = 0; d < len; d += 0.6 + 0.8 * rnd()) {
        const u = ua + (ub - ua) * d / len, v = va + (vb - va) * d / len;
        if (Math.sin(0.11 * d) + Math.sin(0.037 * d + ua) < -0.9 || (Math.abs(u + 41) < 3 && Math.abs(v + 140) < 3)) continue;   // gaps, and the gate
        spots.push(fromField(u + 1.4 * (rnd() - 0.5), v + 1.4 * (rnd() - 0.5)));
      }
    }
    const reeds = new THREE.InstancedMesh(tuft(10, 1.3, 0.03, 0.7, 0.5, rnd), bladeMat, spots.length);
    spots.forEach(([x, y], i) => {
      const s = 0.5 + 0.8 * rnd(), b = 0.8 + 0.4 * rnd();
      place(reeds, i, x, y, -0.1, 2 * Math.PI * rnd(), s, s, s); reeds.setColorAt(i, rnd() < 0.5 ? tint.setRGB(0.45 * b, 0.42 * b, 0.22 * b) : tint.setRGB(0.24 * b, 0.33 * b, 0.12 * b));
    });
    reeds.frustumCulled = false; add(reeds);
    const gate = [];
    for (const z of [0.35, 0.6, 0.85, 1.1]) put(box(4, 0.04, 0.05), 0x9aa0a2, 0, 0, z, gate);
    for (const x of [-2.1, 2.1]) put(box(0.16, 0.16, 1.4), 0x6b5a48, x, 0, 0.7, gate);
    moved(gate, ...fromField(-41, -140), LAYOUT.field.theta + Math.PI / 2);
  }

  // ---- the workshop beside the station, with the AWESim sign, and the TU Delft flag ----
  // a picture drawn in code; draw(ctx, w, h)
  const drawn = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; };
  // the page's own logo (a <template> in index.html) on white, filling at most fw by fh of it
  function logoSign(id, color, w, h, fw, fh) {
    const svg = document.getElementById(id).content.querySelector("svg").cloneNode(true), [, , vw, vh] = svg.getAttribute("viewBox").split(/\s+/).map(Number);
    for (const [k, v] of Object.entries({ xmlns: "http://www.w3.org/2000/svg", width: 2 * vw, height: 2 * vh, color })) svg.setAttribute(k, v);
    const t = drawn(w, h, (c) => { c.fillStyle = "#ffffff"; c.fillRect(0, 0, w, h); }), img = new Image();
    waiting.push(new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error(`logo ${id}`)); }).then(() => {
      const k = Math.min(w * fw / vw, h * fh / vh); t.image.getContext("2d").drawImage(img, (w - vw * k) / 2, (h - vh * k) / 2, vw * k, vh * k); t.needsUpdate = true;
    }));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML)}`;
    return t;
  }
  {
    const { x: hx, y: hy, ang } = LAYOUT.hangar;
    const hall = buildWorkshop({ size: LAYOUT.hangar, sign: logoSign("logo-src", "#1a1d21", 1024, 300, 0.8, 0.72), roofSign: logo, aniso }).group;
    hall.position.set(hx, hy, 0); hall.rotation.z = ang; add(hall);

    // the battery, and the cable from the station's plug (station.js) to it, with a loop of spare length
    const { group, socket } = buildBattery({ logo: logoDark, aniso }), { x: bx, y: by, turn } = BATTERY;
    group.position.set(bx, by, 0); group.rotation.z = turn; add(group); group.updateMatrixWorld(true);
    const p = group.localToWorld(socket), ahead = (d, z) => [p.x + d * Math.sin(turn), p.y - d * Math.cos(turn), z], g = 0.022;    // d [m] out of its front
    const way = [[-1.73, -2.25, 0.38], [-1.86, -2.25, 0.3], [-1.98, -2.2, 0.05], [-2.5, -1.75, g], [-3.1, -0.6, g], [-3.5, 0.9, g], [-4.6, 2.2, g], [-6.2, 2.6, g]];
    for (let i = 0; i <= 14; i++) { const a = -1.7 + i / 14 * 7.4, r = 0.42 + 0.04 * Math.sin(2.1 * a); way.push([p.x - 1.3 + r * Math.cos(a), p.y - 1.1 + 1.05 * r * Math.sin(a), g + (i > 9 ? 0.042 : 0.0013 * i)]); }
    way.push(ahead(0.85, g), ahead(0.55, 0.03), ahead(0.3, 0.12), ahead(0.1, p.z - 0.18), p.toArray());
    add(buildCable(way, mat(0x1c1c1d, { roughness: 0.7 })));

    // the flag: a strip of small panels; a wave runs along it, larger towards the free end. It shows mirrored on the back, as a printed flag does
    const pole = new THREE.Group(), cloth = new THREE.PlaneGeometry(1.8, 1.2, 24, 8).rotateX(Math.PI / 2).translate(0.95, 0, 6.35), rest = cloth.attributes.position.array.slice();
    pole.position.set(hx + 11.5 * Math.cos(ang) - 8 * ct, hy + 11.5 * Math.sin(ang) - 8 * st, 0);
    pole.add(new THREE.Mesh(post(0.05, 0.06, 7, 8).translate(0, 0, 3.5), mat(0xe6e6e6)));
    const flagMap = logoSign("tud-src", "#00a6d6", 600, 400, 0.86, 0.8);
    pole.add(new THREE.Mesh(cloth, mat(0xffffff, { map: flagMap, side: THREE.DoubleSide, roughness: 0.9 }))); add(pole);
    let t = 0;
    const wave = (dt, wind) => {
      t += dt * Math.min(1.3, 0.3 + wind / 12);
      const p = cloth.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = rest[3 * i] - 0.05, z = rest[3 * i + 2], a = 0.11 * Math.min(1, x / 0.5) + 0.05 * x;
        p.setY(i, a * Math.sin(5.2 * x - 11 * t + 1.3 * (z - 6.35)) + 0.4 * a * Math.sin(9.1 * x - 17 * t + 2)); p.setZ(i, z - 0.05 * x * x + 0.025 * x * Math.sin(3 * x - 7 * t));
      }
      p.needsUpdate = true; cloth.computeVertexNormals();
    };
    wave(0, 8); moving.push(wave);
  }
  add(new THREE.Mesh(merged(solid), solidMat));

  // ---- a flock of birds now and then, low across the field, well under the kite ----
  const birds = { flying: false, position: new THREE.Vector3(), radius: 14 };
  {
    // two wings, their tips 1 up; the beat scales that height
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([0.22, 0, 0, -0.2, 0, 0, -0.12, 0.62, 1, 0.22, 0, 0, -0.12, -0.62, 1, -0.2, 0, 0], 3)); g.computeVertexNormals();
    const flock = new THREE.InstancedMesh(g, mat(0x4a4d50, { side: THREE.DoubleSide, roughness: 1 }), BIRDS); flock.frustumCulled = false; flock.visible = false; add(flock);
    const each = Array.from({ length: BIRDS }, () => ({ x: -9 + 18 * rnd(), y: -8 + 16 * rnd(), z: -3 + 6 * rnd(), beat: 6.28 * rnd(), rate: 17 + 5 * rnd() }));
    let clock = BIRDS_EVERY - BIRDS_FIRST, t = 0, pass = 0, from = [0, 0], turn = 0;
    moving.push((dt) => {
      clock += dt; t += dt;
      if (clock >= BIRDS_EVERY) { clock = 0; pass++; const left = pass % 2 ? 1 : -1; from = [130 + 60 * rnd(), 420 * left]; turn = -left * Math.PI / 2 + 0.5 * (rnd() - 0.5); }
      const d = 13 * clock;                              // [m] at 13 m/s
      birds.flying = flock.visible = pass > 0 && d < 850;
      if (!birds.flying) return;
      birds.position.set(from[0] + d * Math.cos(turn), from[1] + d * Math.sin(turn), 26 + 5 * Math.sin(0.02 * d));
      each.forEach((b, i) => {
        const x = b.x + Math.sin(0.4 * t + b.beat), y = b.y + Math.sin(0.33 * t + 2 * b.beat);
        place(flock, i, birds.position.x + x * Math.cos(turn) - y * Math.sin(turn), birds.position.y + x * Math.sin(turn) + y * Math.cos(turn), birds.position.z + b.z, turn, 1, 1, 0.1 + 0.32 * Math.sin(b.rate * t + b.beat));
      });
      flock.instanceMatrix.needsUpdate = true;
    });
  }
  moving.push((dt, wind) => { cloudShift.value = (cloudShift.value + wind * dt) % CLOUD_TILE; });

  // ---- the kite's shadow: its own surfaces pressed flat onto the grass along the sunlight ----
  // stencil: where two surfaces overlap, the second one doesn't darken the grass again
  const shadeMat = new THREE.MeshBasicMaterial({ color: 0x0c1408, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
  const flat = new THREE.Matrix4().set(1, 0, -sunDir.x / sunDir.z, 0, 0, 1, -sunDir.y / sunDir.z, 0, 0, 0, 0, 0.04, 0, 0, 0, 1), shades = [], shadeMats = [];
  function shadowOf(object) {                            // returns the shadow's material
    const shade = shadeMat.clone(); shade.opacity = LOOK.kiteShadow; shadeMats.push(shade);
    const seen = new Set();                              // two meshes on one geometry (the canopy's sides) throw one shadow; thin lines, knots and stickers (userData.flat) none
    object.traverse((of) => {
      if (!of.isMesh || of.isInstancedMesh || of.userData.flat || seen.has(of.geometry)) return;
      seen.add(of.geometry);
      const m = new THREE.Mesh(of.geometry, shade); m.matrixAutoUpdate = false; m.frustumCulled = false; add(m); shades.push({ m, of, object });
    });
    return shade;
  }

  waiting.push(fetchLook(LOOK)); onLook(dress);
  const grassAt = new THREE.Vector3(...GRASS_AT, 0);
  let frame = 0, high = false;
  return {
    birds,
    shadowOf,
    setQuality(q) { high = q === "high"; if (high && !grass.children.length) plantGrass(); },
    fetch: (time) => fetchLook(LOOKS[time]),
    images: waiting, ready: Promise.all(waiting),
    sunDir,
    beforeRender(dt, wind) {
      if (dt > 0) for (const m of moving) m(dt, wind);
      renderer.shadowMap.needsUpdate = sun.intensity > 0 && (high || frame++ % 2 === 0);   // every other frame is enough for the drum and the windsock
      for (const { m, of, object } of shades) {
        m.visible = object.visible && object.position.z > 0;
        if (m.visible) { of.updateWorldMatrix(true, false); m.matrix.multiplyMatrices(flat, of.matrixWorld); m.matrixWorldNeedsUpdate = true; }
      }
      grass.visible = high && camera.position.distanceTo(grassAt) < 80;   // from afar it would be a patch of specks
    },
  };
}
