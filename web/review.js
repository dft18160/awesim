// The flight review (issue 16): a window with plots of a whole flight, drawn from its recording (recorder.js). A drop-down picks
// the plot, the buttons beside it the whole flight or one cycle; the mouse on the plot reads the values. The look is in
// index.html (.rvw); game.js opens and closes it, and gives what it needs of the kite and the optimum (kit).
//
//   const review = buildReview(el, kit)
//   review.show(rec, { back, kite, pilot })   rec: as openRecording gives it; back: the button's words
//   review.draw()                     (again, when the window's size changed)
//   review.step(d), .range(d)         the next plot; the next cycle
//   review.closeList()                true if the drop-down was open
//   review.open                       set by show(); game.js clears it
import { C3, plotFrame, niceStep, ticksOf, hl, vl, lineLab, dotAt, axText, optNum, ptsOf, minus, plotPower, DASHED, DOTTED } from "awesim/plots";

const EDGE = { L: 62, R: 66, T: 20, B: 44 };           // [px] round the plot area (the right one holds the lines' names and the optimum's number)
const RED = ` stroke-width="1.6" stroke-dasharray="4 3"`, SHADE = "#f1f3f5";
const TEXT = 1.15;                                     // the plots' text and lines this much larger than in the sidebar
const MANY = 6;                                        // more cycles than this: only their numbers on the buttons

export function buildReview(el, kit) {
  const { keycap, fmtTime, powerIn, energyIn, forceIn, signed, signedFix, fvBox } = kit;
  let rec = null, flown = [], plot = "power", cycle = null, cursor = 0, zoom = null, last = null, info = {};   // cycle: its index, or null for the whole flight; last: the frame drawn

  // ---- what the recording says ----
  const settings = (t) => { let s = rec.changes[0]; for (const c of rec.changes) if (c[0] <= t) s = c; return s; };
  const cycleAt = (t) => { let n = -1; rec.cycles.forEach((c, i) => { if (c.t0 <= t) n = i; }); return n; };
  const span = () => { const c = rec.cycles[cycle]; return c ? [Math.max(c.t0, rec.t0), c.t1 ?? rec.t1] : [rec.t0, rec.t1]; };
  const samples = (a, b) => { const i = []; for (let k = rec.find(a); k < rec.count && (rec.times[k] <= b || !i.length); k++) i.push(k); return i; };
  const phase = (i) => rec.flag(i, "broken") ? "–" : rec.flag(i, "launching") ? "Launch" : rec.flag(i, "in") ? "Reel-in" : "Reel-out";
  // the run's score up to t, as everywhere in the game: the counted cycles' mean power against the optimum's
  function score(t) {
    const cs = flown.filter((c) => c.valid && c.t1 <= t), Po = kit.optimum(settings(t)[1]), time = cs.reduce((a, c) => a + c.time, 0);
    return Po && time > 0 ? `${signed(100 * cs.reduce((a, c) => a + c.energy, 0) / time / Po, 0)}` : "–";
  }
  // the moments to mark on every time plot: a break, a collapse, the crash
  function ends() {
    const m = [];
    if (rec.broken) m.push([rec.broken.t, rec.broken.cause === "max length" ? "tether ran out" : "tether broke"]);
    for (const [t, why] of rec.collapses) m.push([t, kit.causeWords(why).toLowerCase()]);
    if (/^Crash/.test(rec.result ?? "") && !rec.flag(rec.times.length - 1, "collapsed")) m.push([rec.t1, "hit the ground"]);
    return m;
  }

  // ---- the plots over time ----
  // v(i): sample i's value; scale(values): [divisor, unit]; from, to: values the axis always shows; field: its value in words
  const force = (...v) => Math.max(...v) >= 1e6 ? [1e6, "MN"] : [1e3, "kN"];
  const f = {                                          // the fields under a plot, of sample i
    time: (i) => ["Time", fmtTime(rec.times[i])], phase: (i) => ["Phase", phase(i)], cycle: (i) => ["Cycle", rec.cycles[cycleAt(rec.times[i])]?.n ?? "–"],
    power: (i) => ["Power", ...powerIn(rec.value(i, "power"))], force: (i) => ["Tether force", ...forceIn(Math.max(rec.value(i, "T"), 0))],
    reel: (i) => ["Reel speed", signedFix(rec.value(i, "vWinch"), 1), "m/s"], length: (i) => ["Tether length", rec.value(i, "L").toFixed(0), "m"],
    height: (i) => ["Altitude", rec.value(i, "height").toFixed(0), "m"], wind: (i) => ["Wind at kite", rec.value(i, "vw").toFixed(1), "m/s"],
    alpha: (i) => ["Angle of attack", signed(rec.value(i, "alpha"), 1), "°"], beta: (i) => ["Sideslip", signedFix(rec.value(i, "beta"), 1), "°"],
    energy: (i) => ["Energy", ...energyIn(rec.value(i, "energy") / 3600)], score: (i) => ["Optimum", score(rec.times[i]), "%"],
    counted: (i) => ["Cycles counted", flown.filter((c) => c.valid && c.t1 <= rec.times[i]).length],
  };
  const val = (name) => (i) => rec.value(i, name), fixed = (unit) => () => [1, unit];
  const TIME = {
    power: { v: val("power"), scale: plotPower, zero: true, fields: [f.time, f.phase, f.power, f.force, f.cycle],
      optimum: (a, b) => steps(a, b).map(([t0, t1, w]) => { const P = kit.optimum(w); return P && [[t0, P], [t1, P]]; }).filter(Boolean) },
    energy: { v: (i) => rec.value(i, "energy") / 3600, scale: (...v) => Math.max(...v.map(Math.abs)) >= 999.5 ? [1000, "kWh"] : [1, "Wh"], zero: true, fields: [f.time, f.energy, f.score, f.counted],
      // the optimum's: its mean power, from the start of the first cycle in view
      optimum: (a, b) => {
        const c = rec.cycles[cycle ?? 0]; if (!c) return [];
        let E = c.e0 / 3600; const line = [];
        for (const [t0, t1, w] of steps(Math.max(c.t0, rec.t0), rec.t1)) { const P = kit.optimum(w); if (!P) return []; line.push([t0, E]); E += P * (t1 - t0) / 3600; line.push([t1, E]); }
        return line.length ? [line] : [];
      },
      more: ({ X, Y, d }, a, b) => rec.cycles.map((c) => {
        if (c.t1 === undefined || c.t1 < a + 0.5 || c.t1 > b + 0.01) return "";
        const x = X(c.t1), y = Y(rec.value(rec.find(c.t1), "energy") / 3600 / d);
        return (c.valid ? dotAt(x, y) : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="#fff" stroke="${C3.ink}" stroke-width="1.5"/>`) + lineLab(x, y + 22, c.valid ? `cycle ${c.n}` : `cycle ${c.n}, not counted`, "middle");
      }).join("") },
    force: { v: val("T"), scale: force, zero: true, to: () => 1.05 * kit.forceMax, limit: [() => kit.forceMax, "max force"], strikes: "Overload", fields: [f.time, f.phase, f.force, f.reel, f.cycle] },
    reel: { v: val("vWinch"), scale: fixed("m/s"), zero: true, to: () => 1.05 * kit.speedMax, limit: [() => kit.speedMax, "max speed"], strikes: "Overspeed", fields: [f.time, f.phase, f.reel, f.force, f.cycle] },
    length: { v: val("L"), scale: fixed("m"), fields: [f.time, f.phase, f.length, f.reel, f.cycle] },
    height: { v: val("height"), scale: fixed("m"), zero: true, fields: [f.time, f.phase, f.height, f.wind, f.cycle] },
    alpha: { v: val("alpha"), scale: fixed("°"), zero: true, to: () => kit.stall === null ? 10 : kit.stall + 2, stall: true, fields: [f.time, f.phase, f.alpha, f.force, f.height] },
    beta: { v: val("beta"), scale: fixed("°"), zero: true, fields: [f.time, f.phase, f.beta, f.alpha, f.height] },
  };
  const PLOTS = [["Flight", ["power", "Power"], ["energy", "Energy"], ["force", "Tether force"], ["reel", "Reel speed"], ["length", "Tether length"], ["height", "Altitude"], ["alpha", "Angle of attack"], ["beta", "Sideslip"]]];
  const NAMES = Object.fromEntries(PLOTS.flatMap(([, ...ps]) => ps)), ORDER = Object.keys(NAMES);
  // the stretches of [a, b] with one set wind: [from, to, wind]
  function steps(a, b) {
    const cut = [a, ...rec.changes.map((c) => c[0]).filter((t) => t > a && t < b), b];
    return cut.slice(1).map((t, i) => [cut[i], t, settings(cut[i])[1]]);
  }
  function timeTicks(a, b) {
    const s = [1, 2, 5, 10, 15, 30, 60, 120, 300].find((k) => (b - a) / k <= 8) ?? 600;
    return ticksOf(a - 0.15, b, s);
  }
  const clock = (t) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`;
  function drawTime(p, W, H) {
    const [a, b] = zoom ?? span(), is = samples(a, b), raw = is.map(p.v), lines = p.optimum?.(a, b) ?? [];
    const see = [...raw, ...lines.flat().filter(([t]) => t >= a && t <= b + 0.01).map(([, y]) => y), ...(p.zero ? [0] : []), ...(p.to ? [p.to()] : [])];
    const [d, unit] = p.scale(...see); let lo = Math.min(...see) / d, hi = Math.max(...see) / d;
    if (hi - lo < 1e-6) hi = lo + 1;
    const st = niceStep(hi - lo, 6); lo = Math.floor(lo / st + 1e-6) * st; hi = Math.ceil(hi / st - 1e-6) * st;
    const fr = plotFrame({ W, H, ...EDGE, x: [a, b], y: [lo, hi], xTicks: timeTicks(a, b), yTicks: ticksOf(lo, hi, st), xFmt: clock, xTitle: "Time (min:s)", yTitle: `${NAMES[plot]} (${unit})`, clamp: false });
    const { X, Y } = fr;
    let back = "", g = "", labs = "", from = null;     // back: the reel-ins, shaded
    for (const i of [...is, null]) {
      const reelIn = i !== null && rec.flag(i, "in") && !rec.flag(i, "broken");
      if (reelIn && from === null) from = rec.times[i];
      if (!reelIn && from !== null) { const to = i === null ? b : rec.times[i], x0 = Math.max(X(from), fr.L); back += `<rect x="${x0.toFixed(1)}" y="${fr.T}" width="${Math.max(Math.min(X(to), fr.R) - x0, 0).toFixed(1)}" height="${fr.B - fr.T}" fill="${SHADE}"/>`; from = null; }
    }
    if (p.limit) { const y = Y(p.limit[0]() / d); g += hl(fr.L, fr.R, y, C3.limit, DOTTED); labs += lineLab(fr.R + 6, y + 4, p.limit[1], "start", C3.tick); }
    if (p.stall && kit.stall !== null) { const y = Y(kit.stall); g += hl(fr.L, fr.R, y, C3.red, RED); labs += lineLab(fr.R + 6, y + 4, `stall ${kit.stall.toFixed(1)}°`, "start", C3.red); }
    g += `<polyline points="${ptsOf(is.map((i, k) => [rec.times[i], raw[k] / d]), X, Y)}" fill="none" stroke="${C3.ink}" stroke-width="2" stroke-linejoin="round"/>`;
    for (const l of lines) g += `<polyline points="${ptsOf(l.map(([t, y]) => [t, y / d]), X, Y)}" fill="none" stroke="${C3.mag}"${DASHED}/>`;
    const end = lines.at(-1);                          // the optimum's value at the right edge
    if (end) { const [[t0, y0], [t1, y1]] = end.slice(-2), y = (y0 + (y1 - y0) * (Math.min(b, t1) - t0) / Math.max(t1 - t0, 1e-6)) / d; if (y >= lo && y <= hi) labs += optNum(fr.R + 6, Y(y) + 4, y, unit === "Wh" ? 0 : unit === "kWh" ? 2 : 1); }
    if (p.more) labs += p.more({ X, Y, d }, a, b);
    // the marks, from the left: a word that would run into the one before goes a line lower
    let row = 0, used = -Infinity;
    const mark = (t, badge, word) => {
      if (t < a - 0.01 || t > b + 0.01) return;
      const x = X(t), wide = 6.8 * word.length + 14, left = x + wide > fr.R + 40;
      row = (left ? x - wide : x) < used ? row + 1 : 0; used = Math.max(used, left ? x + 10 : x + wide);
      const y = fr.T + 15 + 22 * row;
      g += vl(x, fr.T, fr.B, C3.red, RED);
      if (badge) labs += `<rect x="${(x - 9).toFixed(1)}" y="${y - 13}" width="18" height="18" fill="${C3.red}"/><text class="rvb" x="${x.toFixed(1)}" y="${y}" text-anchor="middle">${badge}</text>`;
      labs += lineLab(x + (left ? -1 : 1) * (badge ? 14 : 6), y, word, left ? "end" : "start", badge ? C3.ink : C3.red);
    };
    const all = ends().map(([t, w]) => [t, "", w]);
    (rec.strikes ?? []).forEach((s, i) => { if (s.cause === p.strikes) all.push([s.t, i + 1, `strike ${i + 1}, ${s.cause.toLowerCase()} ${s.cause === "Overload" ? forceIn(s.peak).join(" ") : `${s.peak.toFixed(1)} m/s`}`]); });
    all.sort((m, n) => m[0] - n[0]).forEach((m) => mark(...m));
    last = { fr, W, H, a, b, time: true, y: (i) => Y(p.v(i) / d) };
    return svgOf(fr, back, g, labs);
  }
  // back under the grid, g cut off at the plot area's edge, the words over it
  const svgOf = (fr, back, g, labs) => `<svg viewBox="0 0 ${fr.W} ${fr.H}"><defs><clipPath id="rvclip"><rect x="${fr.L}" y="${fr.T - 1}" width="${fr.R - fr.L + 1}" height="${fr.B - fr.T + 2}"/></clipPath></defs>${back}${fr.g}<g clip-path="url(#rvclip)">${g}</g>${labs}<g class="rvcur"></g></svg>`;

  // ---- the window ----
  const $ = (s) => el.querySelector(s);
  const boxes = (rows) => rows.map(([lab, v, u = ""]) => `<span><span class="lab">${lab}</span>${fvBox(v, u, lab === "Optimum" ? " opt" : "")}</span>`).join("");
  function show(r, i) {
    // the cycles in the recording (the very start of one at the end isn't worth a button), each with its number
    flown = r.cycles.map((c, k) => ({ ...c, n: k + 1 }));
    rec = { ...r, cycles: flown.filter((c) => (c.t1 ?? r.t1) - Math.max(c.t0, r.t0) > 1) };
    info = i; api.open = true; zoom = null; cycle = null; cursor = rec.t1;
    const n = rec.cycles.length, w = rec.changes.at(-1)[1];
    el.innerHTML = `<div class="win rvw"><div class="shead"><h2>Flight review</h2><span data-logo></span></div>
<div class="rvtop"><button class="rvsel"><span></span><svg width="13" height="9"><polygon points="0,0 13,0 6.5,9" fill="currentColor"/></svg></button>
<div class="rvlist">${PLOTS.map(([head, ...ps]) => `<div>${head}</div>${ps.map(([k, name]) => `<button data-plot="${k}">${name}</button>`).join("")}`).join("")}</div>
<div class="rvrng"><button data-cycle="">Whole flight</button>${n > MANY ? "<span>Cycle</span>" : ""}${rec.cycles.map((c, k) => `<button data-cycle="${k}">${n > MANY ? "" : "Cycle "}${c.n}</button>`).join("")}</div><div class="rvkey"></div></div>
<div class="rvplot"></div><div class="rvnum"></div>
<div class="rvfoot"><button class="mb" data-rv="esc">${info.back} ${keycap("Esc")}</button><button class="mb on" data-rv="r">Restart run ${keycap("R")}</button>
<div class="rvfacts">${boxes([["Result", rec.result === "Crash report" ? "Crashed" : rec.result], ["Kite", info.kite], ["Pilot", info.pilot], ["Wind", `${w} m/s`], ["Run", rec.run > 0 ? fmtTime(rec.run) : "Free flight"]])}${rec.strikes?.length ? `<span><span class="lab">Strikes</span>${kit.strikeBlocks(rec.strikes.length)}</span>` : ""}</div></div></div>`;
  }
  function draw() {
    if (!api.open) return;
    const box = $(".rvplot"), W = Math.max(box.clientWidth, 400) / TEXT, H = Math.max(box.clientHeight, 200) / TEXT;
    $(".rvsel span").textContent = NAMES[plot];
    el.querySelectorAll("[data-plot]").forEach((b) => b.classList.toggle("on", b.dataset.plot === plot));
    el.querySelectorAll("[data-cycle]").forEach((b) => b.classList.toggle("on", b.dataset.cycle === String(cycle ?? "")));
    const p = TIME[plot];
    box.innerHTML = drawTime(p, W, H);
    $(".rvkey").innerHTML = p.optimum?.(...span()).length ? '<span class="opt"><i class="d"></i>Optimum</span>' : "";
    read(cursor);
  }
  function read(t) {                                   // the values at t: the line and the dot, and the fields
    if (!last?.time) return;
    cursor = t;
    const { fr, a, b } = last, i = nearest(Math.max(a, Math.min(b, t))), x = fr.X(rec.times[i]);
    $(".rvcur").innerHTML = x < fr.L - 0.5 || x > fr.R + 0.5 ? "" : vl(x, fr.T, fr.B, C3.ink, ` stroke-width="1"`) + dotAt(x, last.y(i));
    $(".rvnum").innerHTML = boxes(TIME[plot].fields.map((g) => g(i)));
  }
  const nearest = (t) => { const i = rec.find(t); return i + 1 < rec.count && rec.times[i + 1] - t < t - rec.times[i] ? i + 1 : i; };
  function pick(k) { plot = k; draw(); }
  function pickCycle(k) { cycle = k; zoom = null; cursor = span()[1]; draw(); }

  el.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });   // no focus, or Space would press it
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"), top = $(".rvtop");
    if (b?.classList.contains("rvsel")) { top.classList.toggle("pick"); return; }
    top.classList.remove("pick");
    if (!b) return;
    if (b.dataset.plot) pick(b.dataset.plot);
    else if (b.dataset.cycle !== undefined) pickCycle(b.dataset.cycle === "" ? null : +b.dataset.cycle);
    else if (b.dataset.rv) kit.on(b.dataset.rv);
  });
  const at = (e) => { const r = $(".rvplot svg").getBoundingClientRect(); return [(e.clientX - r.left) * last.W / r.width, (e.clientY - r.top) * last.H / r.height]; };   // the mouse, in the drawing's own pixels
  el.addEventListener("pointermove", (e) => {
    if (!last?.time || !e.target.closest(".rvplot")) return;
    const { fr, a, b } = last;
    read(a + (b - a) * Math.max(0, Math.min(1, (at(e)[0] - fr.L) / (fr.R - fr.L))));
  });

  const api = {
    open: false, show, draw,
    step(d) { pick(ORDER[(ORDER.indexOf(plot) + d + ORDER.length) % ORDER.length]); },
    range(d) { const n = rec.cycles.length + 1; pickCycle([null, ...rec.cycles.keys()][((cycle === null ? 0 : cycle + 1) + d + n) % n]); },
    closeList() { const c = $(".rvtop").classList, was = c.contains("pick"); c.remove("pick"); return was; },
  };
  return api;
}
