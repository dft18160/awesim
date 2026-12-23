// The time of day (issue 05): day, dusk or a clear moonlit night. One place for everything that differs between them;
// the lamps themselves are in night.js. Only a look: the wind and the physics stay the same.
//
//   TIME         "day", "dusk" or "night": at first from the address (&tod=), day without it
//   LOOK         its colours and lights, used by scenery.js, station.js, workshop.js, wind.js, trails.js, night.js and game.js
//   setTime(t)   changes both, at once
//   onLook(f)    f(LOOK) now and after every change: whoever draws something that differs puts its colours in there
//   LOOKS        all three
//
// The land's image has the sun's shadows painted in. At night the moon stands where the sun stands by day, so the same image
// fits; dusk has no sun left and uses a second image without shadows (ground_dusk_4096.jpg, otherwise the same).
// The skies: day and dusk are Poly Haven photos (CC0; kloofendal_48d_partly_cloudy_puresky, belfast_sunset_puresky, graded
// darker), the night's is worked out in code. A sky's colour at its horizon must be the haze's, or a band shows there.
const DAY = {
  sky: "sky_day.jpg", land: "ground_4096.jpg",
  painted: true,                                       // the land's image has shadows, so the ground round the station gets them too
  haze: [198, 205, 216], hazeDensity: 3.6e-4,          // sRGB; [1/m]
  skySun: 0.59, skyTurn: null,                         // where the sun (or moon) is in the sky image, across (0 to 1); [rad] the direction it is turned to, null: the sun's
  sun: [0xfff3e0, 3], hemisphere: [0xeaf4ff, 0xb8c8a8, 0.3], skyLight: 1,   // colours and strengths
  clouds: 1, grey: 0,                                  // the clouds' shadows on the land; how far the land turns to moonlit blue-grey, 0 to 1
  kiteShadow: 0.45,                                    // opacity
  lines: [1, 1, 1], streamers: 1,                      // the wind window's grid; the wind streamers' strength
  pathEdge: { width: 4.4, metres: 0, opacity: 0.45 },  // the optimum path's dark edge: width [px], and [m] on top of that, so it gets thinner from further away
  tether: 0x33383d, tetherNear: 0x33383d, glass: 0x41699a, glassOpacity: 0.4, print: 0.25, cloth: 0.22,   // the tether; the station's glass and the logos on it; the windsock
  greenhouse: 0, windows: 0, sign: 0,                  // how much they glow
  lamps: 0, stars: 0, canopy: 0,
};
const DARK = { print: 0.75, cloth: 0.05, glassOpacity: 0.34 };
export const LOOKS = {
  day: DAY,
  dusk: { ...DAY, ...DARK,
    sky: "sky_dusk.jpg", land: "ground_dusk_4096.jpg", painted: false, haze: [92, 78, 92], skySun: 0.62, skyTurn: 0.62,
    sun: [0xff9a70, 0], hemisphere: [0x9a90c8, 0x4a3a48, 0.45], clouds: 0, grey: 0.25, kiteShadow: 0,
    lines: [0.62, 0.68, 0.78], streamers: 0.6, pathEdge: { width: 3, metres: 0.7, opacity: 0.8 }, tether: 0x15171c, tetherNear: 0x24232a, glass: 0x34527c,
    greenhouse: 0.38, windows: 0.64, sign: 0.41, lamps: 0.75, stars: 0, canopy: 0.16 },
  night: { ...DAY, ...DARK,
    sky: "sky_night.jpg", haze: [43, 58, 84], hazeDensity: 3e-4,
    sun: [0xa9c4ff, 1], hemisphere: [0x7f9fd8, 0x20283a, 0.12], skyLight: 1.25, clouds: 0, grey: 0.55, kiteShadow: 0.4,
    lines: [0.62, 0.68, 0.78], streamers: 0.42, tether: 0x8b95a3, tetherNear: 0x2e353e, glass: 0x1f3654,
    greenhouse: 0.5, windows: 0.85, sign: 0.55, lamps: 1, stars: 0.45, canopy: 0.26 },
};
const asked = new URLSearchParams(location.search).get("tod");
export let TIME = Object.hasOwn(LOOKS, asked ?? "") ? asked : "day";
export let LOOK = LOOKS[TIME];
const users = [];
export function onLook(f) { users.push(f); f(LOOK); }
export function setTime(t) {
  if (t === TIME) return;
  TIME = t; LOOK = LOOKS[t];
  for (const f of users) f(LOOK);
}
