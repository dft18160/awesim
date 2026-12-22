// The tutorial (issue 18): its five lessons, for the page (with a moving picture each) and for the guided flight. The
// pictures are ink lines on white; the kite is the V3's own shape, in the game's pink (Dario, 22 Dec).
//
//   LESSONS     [{ title, text, picture, flight, step }]; [Key] in a text is a key cap
//     text, picture   on the page; picture: { back, move, rest, time }, the insides of a 540 x 196 svg: what stands still, what
//                     moves at a time move(t) [s] (it repeats by itself), the time to show where nothing may move, and how long once through takes
//     flight          on the card in the guided flight
//     step(s, m)      how far the lesson is, called while flying: { k: 0 to 1, say: a few words, done }
//                     s: the flight now (game.js tourState), m: the lesson's own memory, empty when it starts
const INK = "#1a1d21", GREY = "#9aa1aa", FAINT = "#e3e6e9", PINK = "#c0399a", CLOTH = "#efcfe5";
const f = (v) => v.toFixed(1), rad = Math.PI / 180;
const line = (x1, y1, x2, y2, more = `stroke="${INK}"`) => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ${more}/>`;
const text = (x, y, t, at = "start") => `<text x="${x}" y="${y}" text-anchor="${at}">${t}</text>`;
const head = (x, y, deg, color = INK) => `<path d="M-5,-4.5 L5,0 L-5,4.5Z" transform="translate(${f(x)},${f(y)}) rotate(${f(deg)})" fill="${color}"/>`;
const arrow = (x1, y1, x2, y2) => line(x1, y1, x2, y2, `stroke="${INK}" stroke-width="2"`) + head(x2, y2, Math.atan2(y2 - y1, x2 - x1) / rad);
const list = (points) => points.map((p) => p.map(f).join()).join(" ");
const smooth = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };
// a picture that repeats every `time` seconds: draw(k) for k 0 to 1 over the first `go` of it, then it holds, fades out and starts again
const repeating = (time, go, draw) => (t) => { const s = t % time; return `<g opacity="${f(Math.min(1, s / 0.3, (time - s) / 0.3))}">${draw(Math.min(1, s / go), t)}</g>`; };

// The V3, from its own ribs (powered, flying straight): leading and trailing edge in the kite's frame [m], half of the wing;
// x from the leading to the trailing edge, y to the left, z up the bridle from the KCU
const LE = [[-0.48, 4.26, 8.67], [-0.94, 3.95, 9.28], [-1.11, 3.14, 10.31], [-1.26, 1.97, 10.94], [-1.34, 0.67, 11.17]];
const TE = [[0.48, 4.4, 8.43], [0.56, 3.7, 9.3], [0.87, 2.93, 10.24], [0.96, 1.85, 10.88], [0.99, 0.63, 11.17]];
const whole = (half) => [...half, ...[...half].reverse().map(([x, y, z]) => [x, -y, z])];
function drawing(see, bridled) {                       // see(x, y, z): a point of the kite to the picture [px]
  const le = whole(LE).map((p) => see(...p)), te = whole(TE).map((p) => see(...p)), ink = `fill="none" stroke="${PINK}" stroke-linecap="round" stroke-linejoin="round"`;
  return (bridled ? [0, 2, 4, 5, 7, 9].map((i) => line(0, 0, ...le[i], `stroke="${GREY}" stroke-width="0.7"`)).join("") : "")
    + `<polygon points="${list([...le, ...[...te].reverse()])}" fill="${CLOTH}" stroke="${PINK}" stroke-width="0.8" stroke-linejoin="round"/>`
    + le.slice(1, -1).map((p, i) => line(...p, ...te[i + 1], `stroke="${PINK}"`)).join("") + `<polyline points="${list([te[0], ...le, te[9]])}" ${ink} stroke-width="2.6"/>`
    + (bridled ? `<rect x="-2.5" y="-3" width="5" height="6" fill="${INK}"/>` : "");
}
// from the ground, a little from below: the bridle and the KCU at (0, 0), where the tether ends; and up along the tether, flying up the picture
const KITE = drawing((x, y, z) => [5.4 * y, -4.6 * z + 2.6 * x], true), WING = drawing((x, y) => [6 * y, 6 * x], false);
const put = (what, x, y, deg) => `<g transform="translate(${f(x)},${f(y)}) rotate(${f(deg)})">${what}</g>`;

// seen from the side: the station on the left, the wind blowing to the right
const GROUND = 166, X0 = 150, HUB = GROUND - 9;
const at = (r, elevation) => [X0 + r * Math.cos(elevation * rad), HUB - r * Math.sin(elevation * rad)];
const side = line(60, GROUND, 480, GROUND, `stroke="${GREY}"`) + text(X0, GROUND + 18, "ground station", "middle") + arrow(62, 34, 106, 34) + text(62, 24, "wind");
// the kite on its tether of r [px], and the drum turned as far as the tether has run
const flown = (r, elevation, roll = 0) => {
  const [x, y] = at(r, elevation), a = r / 9;
  return line(X0, HUB, x, y) + put(KITE, x, y, 90 - elevation + roll) + `<circle cx="${X0}" cy="${HUB}" r="9" fill="#fff" stroke="${INK}" stroke-width="2"/>`
    + [0, 60, 120].map((d) => { const c = 8 * Math.cos(a + d * rad), s = 8 * Math.sin(a + d * rad); return line(X0 - c, HUB - s, X0 + c, HUB + s); }).join("");
};
const arc = (r, from, to) => { const [a, b] = at(r, from), [c, d] = at(r, to); return `<path d="M${f(a)},${f(b)} A${r},${r} 0 0 0 ${f(c)},${f(d)}" fill="none" stroke="${INK}" stroke-width="2"/>` + head(c, d, -90 - to); };
const along = (elevation, from, to, off) => {          // an arrow beside the tether
  const n = [Math.sin(elevation * rad) * off, Math.cos(elevation * rad) * off], [a, b] = at(from, elevation), [c, d] = at(to, elevation);
  return arrow(a + n[0], b + n[1], c + n[0], d + n[1]);
};

const takeOff = { back: side + arc(232, 8, 30) + text(396, 118, "the winch pulls,") + text(396, 134, "the kite climbs"), rest: 2.6,
  time: 5, move: repeating(5, 3.6, (k) => flown(150 - 28 * smooth(k), 4 + 38 * smooth(k))) };

// the figure eight, as seen from behind the station: up through the middle, down at the sides
const EIGHT = 7;                                       // [s]
const on8 = (s) => [270 + 92 * Math.sin(s), 104 - 24 * Math.sin(2 * s)];
const eight = Array.from({ length: 121 }, (_, i) => on8(2 * Math.PI * i / 120));
const heading = (s) => Math.atan2(92 * Math.cos(s), 48 * Math.cos(2 * s)) / rad;   // clockwise from up
const key = (x, y, t, on) => `<rect x="${x - 11}" y="${y - 11}" width="22" height="22" rx="3" fill="${on ? INK : "#fff"}" stroke="${on ? INK : GREY}"/>`
  + `<path d="M4,0 H-4 M-0.5,-3.5 L-4,0 L-0.5,3.5" transform="translate(${x},${y})${t}" fill="none" stroke="${on ? "#fff" : INK}" stroke-width="1.5"/>`;
const steer = {
  back: `<path d="M110,172 A160,150 0 0 1 430,172" fill="none" stroke="${GREY}"/>` + line(70, 172, 470, 172, `stroke="${GREY}"`)
    + `<path d="M190,172 A80,150 0 0 1 350,172 M270,22 V172 M131,97 H409" fill="none" stroke="${FAINT}"/>` + `<polyline points="${list(eight)}" fill="none" stroke="${GREY}" stroke-dasharray="4 4"/>`
    + `<rect x="265" y="167" width="10" height="7" fill="${INK}"/>` + text(280, 187, "ground station") + text(270, 16, "straight up", "middle") + text(404, 72, "edge of the") + text(404, 87, "wind window"),
  rest: 0.8, time: EIGHT,
  move(t) {
    const s = 2 * Math.PI * (t % EIGHT) / EIGHT, [x, y] = on8(s), turn = ((heading(s + 0.05) - heading(s - 0.05) + 540) % 360) - 180;
    const trail = Array.from({ length: 5 }, (_, i) => `<polyline points="${list([0, 1, 2, 3, 4].map((j) => on8(s - 0.09 * (4 * i + j))))}" fill="none" stroke="${INK}" stroke-width="2" opacity="${f(1 - 0.2 * i)}"/>`).join("");
    return trail + line(270, 170, x, y) + put(WING, x, y, heading(s)) + key(74, 120, "", turn < -3) + key(466, 120, " scale(-1,1)", turn > 3);
  } };

const reelOut = { back: side + text(366, 138, "the tether reels out,") + text(366, 154, "the drum makes power"), rest: 3,
  time: 5.6, move: repeating(5.6, 4.6, (k, t) => { const w = Math.sin(2 * Math.PI * k * 2); const r = 75 + 145 * k, el = 27 + 2.5 * w; return flown(r, el, 9 * w) + along(el, 0.5 * r - 20, 0.5 * r + 24, 13); }) };
const reelIn = { back: side + text(330, 138, "the winch pulls the kite back") + text(330, 154, "with less force"), rest: 2.6,
  time: 5.6, move: repeating(5.6, 4.4, (k) => { const r = 205 - 120 * k, el = 27 + 31 * k ** 1.3; return flown(r, el) + along(el, 0.5 * r + 24, 0.5 * r - 18, 13); }) };

// power over two cycles, as it is flown: a lot generated reeling out, a little consumed reeling in
const Y0 = 128, cycle = (x) => [[x, Y0], [x + 10, 52], [x + 112, 44], [x + 122, Y0], [x + 128, 154], [x + 162, 154], [x + 168, Y0]];
const area = (points, fill) => `<polygon points="${list(points)}" fill="${fill}"/>`;
const power = [...cycle(96), ...cycle(264).slice(1)];
const powerTo = (x) => {                               // the curve up to a time x
  const n = power.findIndex((p) => p[0] >= x); if (n <= 0) return n ? power : [power[0]];
  const [a, b] = [power[n - 1], power[n]]; return [...power.slice(0, n), [x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])]];
};
const repeat = {
  back: line(96, 24, 96, 170, `stroke="${GREY}"`) + line(96, Y0, 462, Y0, `stroke="${GREY}"`) + text(88, 34, "power", "end") + text(466, Y0 + 4, "time"), rest: 7,
  time: 8, move: repeating(8, 6.6, (k) => {
    const x = 96 + 336 * k, done = powerTo(x), [px, py] = done[done.length - 1], said = (from, at, y, t) => x < from ? "" : text(at, y, t, "middle");   // each word once its area is whole: where the curve crosses the axis
    const above = [...done.map(([a, b]) => [a, Math.min(b, Y0)]), [x, Y0]], below = [...done.map(([a, b]) => [a, Math.max(b, Y0)]), [x, Y0]];
    return area(above, CLOTH) + area(below, GREY) + `<polyline points="${list(done)}" fill="none" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`
      + said(218, 157, 92, "generated") + said(264, 241, 172, "consumed") + said(386, 325, 92, "generated") + said(432, 409, 172, "consumed") + `<circle cx="${f(px)}" cy="${f(py)}" r="5" fill="${PINK}"/>`;
  }) };

// ---- when a lesson is done (guesses, tuned by flying it) ----
const UP = 65;                                         // [deg] elevation: high enough to start steering
const WIDE = 12, SIDES = 4;                            // [deg] how far to one side a figure eight goes; so many sides, in turn: two eights
const part = (x, from, to) => Math.max(0, Math.min(1, (x - from) / (to - from)));

const climb = (s) => ({ k: part(s.elevation, 0, UP), say: "Taking off", done: !s.launching && s.elevation >= UP });
function eights(s, m) {
  m.n ??= 0;
  // the angle off the middle, not the azimuth: high up a small move sideways already turns the azimuth a lot
  const off = Math.asin(Math.cos(s.elevation * rad) * Math.sin(s.azimuth * rad)) / rad, now = Math.abs(off) > WIDE ? Math.sign(off) : 0;
  if (!s.launching && now && now !== m.last) { m.last = now; m.n++; }
  return { k: m.n / SIDES, say: `${Math.floor(m.n / 2)} of ${SIDES / 2} figure eights`, done: m.n >= SIDES };
}
function out(s, m) {
  if (!s.launching) m.from ??= Math.min(s.length, s.longest - 1);
  return { k: m.from === undefined ? 0 : part(s.length, m.from, s.longest), say: `Tether ${s.length.toFixed(0)} of ${s.longest.toFixed(0)} m`, done: !s.launching && s.length >= s.longest };
}
// after a crash (or a skipped lesson) the tether is short: reel out first
function back(s, m) {
  m.long ||= !s.launching && s.length >= s.longest - 1;
  if (!m.long) return { k: 0, say: `First reel out to ${s.longest.toFixed(0)} m` };
  return { k: part(s.length, s.longest, s.shortest), say: `Tether ${s.length.toFixed(0)} m, back to ${s.shortest.toFixed(0)} m`, done: s.phase === "in" && s.length <= s.shortest };
}
// a whole cycle that opened in this lesson: the one of lessons 3 and 4 closes just after it starts
function again(s, m) {
  m.t ??= s.t; m.closed ??= s.closed;
  if (s.closed > m.closed) {
    m.closed = s.closed;
    if (s.last.valid && s.t - s.last.time >= m.t - 0.1) return { k: 1, say: "", done: true };
    m.long = false;
  }
  m.long ||= !s.launching && s.length >= s.longest - 1;
  if (!m.long) return { k: 0.5 * part(s.length, s.shortest, s.longest), say: s.phase === "in" ? "Release [Space] to reel out" : `Reel out to ${s.longest.toFixed(0)} m` };
  return { k: 0.5 + 0.5 * part(s.length, s.longest, s.shortest), say: s.length > s.shortest ? `Hold [Space], back to ${s.shortest.toFixed(0)} m` : "Release [Space] to finish the cycle" };
}

export const LESSONS = [
  { title: "Take off", text: "The winch pulls the kite up. No keys needed yet.", picture: takeOff, step: climb,
    flight: "The winch pulls the kite up. No keys needed yet. Watch Elevation on the left." },
  { title: "Steer", text: "[←] [→] Fly figure eights across the wind. The faster the kite flies, the harder it pulls.", picture: steer, step: eights,
    flight: "Press [←] and [→] to fly figure eights across the wind. Watch Tether force on the right: it rises as the kite speeds up." },
  { title: "Reel out", text: "The kite pulls the tether off the drum, and the drum drives the generator.", picture: reelOut, step: out,
    flight: "Keep flying figure eights. The kite pulls the tether off the drum, and the drum drives the generator." },
  { title: "Reel in", text: "Hold [Space] to pull the kite back. This uses part of the generated energy.", picture: reelIn, step: back,
    flight: "Hold [Space] to pull the kite back, and keep steering. This uses part of the generated energy." },
  { title: "Repeat", text: "One reel-out and one reel-in make a cycle. Aim to generate more energy than is consumed.", picture: repeat, step: again,
    flight: "Release [Space] to reel out, then hold it to reel in again. That is one full cycle. Aim to generate more energy than is consumed." },
];
