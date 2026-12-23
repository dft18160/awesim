// The flight review (issue 16): a window with plots of a whole flight, drawn from its recording (recorder.js). A drop-down picks
// the plot, the buttons beside it the whole flight or one cycle; the mouse on the plot reads the values. The look is in
// index.html (.rvw); game.js opens and closes it, and gives what it needs of the kite and the optimum (kit).
//
//   const review = buildReview(el, kit)
//   review.show(rec, { back, next, kite, pilot })   rec: as openRecording gives it; back, next: the two buttons (words; [act, words, key])
//   review.draw()                     (again, when the window's size changed)
//   review.step(d), .range(d)         the next plot; the next cycle
//   review.closeList()                true if the drop-down was open
//   review.open                       set by show(); game.js clears it
import { C3, plotFrame, niceStep, ticksOf, subscr, hl, vl, lineLab, dotAt, axText, optNum, ptsOf, minus, plotPower, boldRoom, DASHED, DOTTED } from "awesim/plots";
import { statusWord } from "awesim/flightlog";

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
    energy: { v: (i) => rec.value(i, "energy") / 3600, scale: (...v) => Math.max(...v.map(Math.abs)) >= 999.5 ? [1000, "kWh"] : [1, "Wh"], zero: true, fields: [f.time, f.phase, f.energy, f.score, f.counted],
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

  // ---- the plots of cycles, of the kite and of the wind: each draws itself (W, H) and gives its fields ----
  const mean = (is, v) => is.length ? is.reduce((a, i) => a + v(i), 0) / is.length : null, num = (x, d) => x === null ? "–" : signed(x, d);
  const flying = (i) => !rec.flag(i, "broken") && !rec.flag(i, "collapsed") && !rec.flag(i, "launching") && !rec.flag(i, "crashed");
  const outIn = (is) => [is.filter((i) => !rec.flag(i, "in")), is.filter((i) => rec.flag(i, "in"))];
  const poly = (pts, X, Y, col, w, more = "") => pts.length > 1 ? `<polyline points="${ptsOf(pts, X, Y)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round"${more}/>` : "";
  const cloud = (pts, X, Y, col) => pts.length ? `<path d="${pts.map(([x, y]) => `M${X(x).toFixed(1)} ${Y(y).toFixed(1)}h0`).join("")}" fill="none" stroke="${col}" stroke-width="4.4" stroke-linecap="round"/>` : "";   // dots: strokes without a length
  const ring = (x, y, col) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="#fff" stroke="${col}" stroke-width="1.5"/>`;
  const some = (is, n) => { const k = Math.ceil(is.length / n); return k > 1 ? is.filter((_, j) => j % k === 0) : is; };   // at most n of them, evenly
  // the frame of a plot of one value over another, on the zoomed part if there is one
  function frame2(W, H, x, y, titles, more = {}) {
    if (zoom) [x, y] = [zoom.x, zoom.y];
    const tick = ([a, b], n) => ticksOf(Math.min(a, b), Math.max(a, b), niceStep(Math.abs(b - a), n));
    const fr = plotFrame({ W, H, ...EDGE, x, y, xTicks: tick(x, 8), yTicks: tick(y, 5), xTitle: titles[0], yTitle: titles[1], clamp: false, ...(zoom ? { ...more, xTicks: tick(x, 8), yTicks: tick(y, 5) } : more) });
    last = { fr, W, H, x, y };
    return fr;
  }
  const chosen = () => cycle === null ? null : rec.cycles[cycle];
  const which = () => ["Cycle", chosen()?.n ?? "All"];   // the first field of each: always there, so the next ones stay put
  const range = (c) => samples(Math.max(c.t0, rec.t0), c.t1 ?? rec.t1), parts = () => rec.cycles.length ? rec.cycles.map(range) : [samples(rec.t0, rec.t1)];
  const law = () => kit.law(settings(span()[1]));
  const OTHER = {
    bars: { optimum: true, noZoom: true, draw(W, H) {
      const cs = rec.cycles.filter((c) => c.t1 !== undefined), Po = kit.optimum(settings(rec.t1)[1]), [d, unit] = plotPower(...cs.map((c) => c.power), Po ?? 0);
      const v = [...cs.map((c) => c.power / d), 0, ...(Po ? [Po / d] : [])]; let lo = Math.min(...v), hi = Math.max(...v, 0.1); const st = niceStep(hi - lo, 5); lo = Math.floor(lo / st + 1e-6) * st; hi = Math.ceil(hi / st - 1e-6) * st;
      const n = Math.max(cs.length, 1), fr = plotFrame({ W, H, ...EDGE, x: [0, n], y: [lo, hi], xTicks: [], yTicks: ticksOf(lo, hi, st), xGrid: false, xTitle: "Cycle", yTitle: `Mean power (${unit})` }), { X, Y } = fr;
      const best = cs.filter((c) => c.valid).sort((a, b) => b.power - a.power)[0], pick = chosen() ?? best, slot = (fr.R - fr.L) / n, wide = Math.min(90, 0.62 * slot);
      let g = "", labs = cs.length ? "" : `<text class="ax" x="${(fr.L + fr.R) / 2}" y="${(fr.T + fr.B) / 2}" text-anchor="middle">No full cycle flown</text>`;
      cs.forEach((c, k) => {
        const x = X(k + 0.5), P = c.power / d, y = Math.min(Y(P), Y(0)), h = Math.max(Math.abs(Y(P) - Y(0)), 1);
        g += `<rect x="${(x - wide / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${wide.toFixed(1)}" height="${h.toFixed(1)}" ${c.valid ? `fill="${c.n === pick?.n ? C3.ink : C3.bar}"` : `fill="#fff" stroke="${c.n === pick?.n ? C3.ink : C3.limit}" stroke-dasharray="3 2"`}/>`;
        labs += axText(x, fr.B + 15, c.n) + `<text class="bv" x="${x.toFixed(1)}" y="${(P < 0 ? y + h + 15 : y - 6).toFixed(1)}" text-anchor="middle">${minus(P.toFixed(1))}${c.valid ? "" : ", not counted"}</text>`;
      });
      if (Po) g += hl(fr.L, fr.R, Y(Po / d), C3.mag, DASHED);
      last = { fr, W, H };
      return svgOf(fr, "", g, labs + (Po ? optNum(fr.R + 6, Y(Po / d) + 4, Po / d) : ""));
    }, fields() {
      const c = chosen(), Po = kit.optimum(settings(rec.t1)[1]), best = flown.filter((k) => k.valid).sort((a, b) => b.power - a.power)[0], dash = ["–", ""];
      if (c) return c.t1 === undefined ? [which(), ["Mean power", ...dash], ["Optimum", "–", "%"], ["Counted", "not finished"]]
        : [which(), ["Mean power", ...powerIn(c.power)], ["Optimum", Po ? signed(100 * c.power / Po, 0) : "–", "%"], ["Energy", ...energyIn(c.energy / 3600)], ["Time", c.time.toFixed(0), "s"], ["Counted", c.valid ? "yes" : `no: ${kit.whyWords(c.why)}`]];
      const cs = flown.filter((k) => k.valid), time = cs.reduce((a, k) => a + k.time, 0);
      return [which(), ["Mean power", ...(time ? powerIn(cs.reduce((a, k) => a + k.energy, 0) / time) : dash)], ["Optimum", score(rec.t1), "%"], ["Best cycle", ...(best ? powerIn(best.power) : dash)], ["Cycles counted", cs.length]];
    } },
    winch: { optimum: true, draw(W, H) {
      const l = law(), Fmax = kit.forceMax, [d, unit] = force(Fmax), lo = kit.speedMin, hi = kit.speedTop, st = niceStep(1.1 * Fmax / d, 5), top = Math.ceil(1.1 * Fmax / d / st) * st;
      const fr = frame2(W, H, [lo, hi], [0, top], ["Reel speed (m/s)", `Tether force (${unit})`]), { X, Y } = fr, cap = Math.min(Fmax, l.forceMax), c = chosen();
      const curve = (fn) => { const a = [[lo, l.forceMin / d]]; for (let i = 0; i <= 60; i++) { const T = l.forceMin + (cap - l.forceMin) * i / 60; a.push([fn(T), T / d]); } a.push([hi, cap / d]); return a; };
      const loop = (is) => is.filter((i) => !rec.flag(i, "broken")).map((i) => [rec.value(i, "vWinch"), rec.value(i, "Tground") / d]);
      let g = hl(fr.L, fr.R, Y(Fmax / d), C3.limit, DOTTED) + vl(X(kit.speedMax), fr.T, fr.B, C3.limit, DOTTED);
      g += l.inMode === "speed" ? vl(X(-l.speedIn), fr.T, fr.B, C3.limit, ` stroke-width="1.3"`) : hl(fr.L, X(0), Y(l.forceIn / d), C3.limit, ` stroke-width="1.3"`);
      for (const [k, is] of parts().entries()) if (!c || k !== cycle) g += poly(loop(is), X, Y, c ? C3.grey : C3.ink, c ? 1.2 : 1.1);
      if (c) g += poly(loop(range(c)), X, Y, C3.ink, 2);
      g += poly(curve(l.out), X, Y, C3.limit, 2) + (kit.optimum(8) ? poly(curve(l.outOpt), X, Y, C3.mag, 1.6, ` stroke-dasharray="4 3"`) : "");
      const see = (x, y) => x >= fr.L && x <= fr.R && y >= fr.T && y <= fr.B, xm = X(kit.speedMax), ym = Y(Fmax / d);
      const labs = (see(fr.L, ym) ? lineLab(fr.L + 6, ym - 5, "max force", "start", C3.tick) : "") + (see(xm, fr.T) ? lineLab(xm, fr.T - 6, "max speed", "middle", C3.tick) : "") +
        (l.inMode !== "speed" && see(fr.L, Y(l.forceIn / d)) ? lineLab(fr.L + 6, Y(l.forceIn / d) + 15, "reel-in level", "start", C3.tick) : "");
      return svgOf(fr, "", g, labs);
    }, key: () => [["reel-out curve", C3.limit], ...cycleKey()], fields() {
      const [o, n] = outIn(samples(...span()).filter(flying)), kN = (is) => { const m = mean(is, (i) => rec.value(i, "Tground")); return m === null ? ["–", ""] : forceIn(m); };
      return [which(), ["Mean reel-out speed", num(mean(o, val("vWinch")), 1), "m/s"], ["Mean reel-out force", ...kN(o)], ["Mean reel-in speed", num(mean(n, val("vWinch")), 1), "m/s"], ["Mean reel-in force", ...kN(n)]];
    } },
    path: { optimum: true, draw(W, H) {
      const c = chosen(), best = kit.path(settings(span()[1])[1]), at = (is) => is.map(where), line = (is) => at(some(is, 3000));
      const all = [...parts().flatMap((is) => at(some(is, 400))), ...best], top = Math.min(90, Math.ceil((Math.max(...all.map((p) => p[1])) + 3) / 10) * 10);
      // a degree as wide as it is high, and +30° at the left, as from the station
      const half = Math.max(top * (W - EDGE.L - EDGE.R) / (H - EDGE.T - EDGE.B) / 2, 10);
      const fr = frame2(W, H, [half, -half], [0, top], ["Azimuth (°), seen from the station, looking downwind", "Elevation (°)"], { xTicks: ticksOf(-half, half, 20) }), { X, Y } = fr;
      let g = "";
      const draw = (is, col, w) => {                   // the reel-ins dashed
        let k = 0; while (k < is.length) { const reelIn = rec.flag(is[k], "in"); let j = k; while (j < is.length && rec.flag(is[j], "in") === reelIn) j++; const pts = line(is.slice(k, Math.min(j + 1, is.length))); let from = 0;
          pts.forEach((p, m) => { if (m === pts.length - 1 || Math.abs(pts[m + 1][0] - p[0]) > 90) { g += poly(pts.slice(from, m + 1), X, Y, col, w, reelIn ? ` stroke-dasharray="5 4"` : ""); from = m + 1; } });   // (right over the station the azimuth jumps to the other side)
          k = j; }
      };
      for (const [k, is] of parts().entries()) if (!c || k !== cycle) draw(is, c ? C3.grey : C3.ink, c ? 1.2 : 1.4);
      if (c) draw(range(c), C3.ink, 2);
      if (best.length) g += poly([...best, best[0]], X, Y, C3.mag, 1.6, ` stroke-dasharray="4 3"`);
      let labs = "";
      if (c) { const p = where(range(c)[0]), x = X(p[0]), y = Y(p[1]); if (x > fr.L && x < fr.R && y > fr.T && y < fr.B) labs += ring(x, y, C3.ink) + lineLab(x + 9, y + 4, "start"); }
      return svgOf(fr, "", g, labs);
    }, key: () => [...cycleKey(), ["reel-in", C3.ink, "d"]], fields() {
      const [a, b] = span(), [o] = outIn(samples(a, b).filter(flying)), ps = o.map(where), az = ps.map((p) => p[0]);
      return [which(), ["Figure eights", eights(o).toFixed(1)], ["Mean elevation, reel-out", ps.length ? (ps.reduce((s, p) => s + p[1], 0) / ps.length).toFixed(0) : "–", "°"],
        ["Azimuth, reel-out", az.length ? `${signed(Math.min(...az), 0)} to ${signed(Math.max(...az), 0)}` : "–", "°"], ["Time", (b - a).toFixed(0), "s"]];
    } },
    polar: { draw(W, H) {
      const [a, b] = span(), is = samples(a, b).filter((i) => flying(i) && rec.flag(i, "alphaValid")), [o, n] = outIn(is), xy = (i) => [rec.value(i, "CD"), rec.value(i, "CL")], past = (i) => kit.stall !== null && rec.value(i, "alpha") > kit.stall;
      const sets = kit.plane ? [[rec.state((a + b) / 2).out.surf?.[1] ?? 0, C3.limit]] : [[mean(o, val("up")), C3.limit], [mean(n, val("up")), C3.grey]].filter(([s]) => s !== null);
      const curves = sets.map(([s, col]) => [kit.polarCurve(s), col, s]), pts = [...some(is, 1500).map(xy), ...curves.flatMap(([c]) => c.map((p) => [p[1], p[2]]))];
      const fit = (v, n) => { const lo = Math.min(...v), hi = Math.max(...v), s = niceStep(hi - lo || 1, n); return [Math.floor(lo / s) * s, Math.ceil(hi / s) * s]; };
      const fr = frame2(W, H, pts.length ? fit(pts.map((p) => p[0]), 8) : [0, 1], pts.length ? fit(pts.map((p) => p[1]), 5) : [0, 1], [`Drag coefficient ${subscr("C", "D")}`, `Lift coefficient ${subscr("C", "L")}`]), { X, Y } = fr;
      let g = "", labs = "";
      for (const [c, col, s] of curves) {
        g += poly(c.map((p) => [p[1], p[2]]), X, Y, col, 1.6);
        if (kit.stall !== null) { const [cl, cd] = kit.polarAt(kit.stall, s), x = X(cd), y = Y(cl); if (x > fr.L && x < fr.R && y > fr.T && y < fr.B) labs += ring(x, y, C3.red) + (s === sets[0][0] ? lineLab(x, y - 11, `stall, ${kit.stall.toFixed(1)}°`, "middle", C3.red) : ""); }
      }
      g += cloud(some(n, 1500).map(xy), X, Y, C3.grey) + cloud(some(o, 1500).map(xy), X, Y, C3.ink) + cloud(is.filter(past).map(xy), X, Y, C3.red);
      return svgOf(fr, "", g, labs);
    }, key: () => [["reel-out", C3.ink, "o"], ["reel-in", C3.grey, "o"], ...(kit.stall === null ? [] : [["past the stall", C3.red, "o"]]), ["kite model", C3.limit]], fields() {
      const is = samples(...span()).filter((i) => flying(i) && rec.flag(i, "alphaValid")), [o, n] = outIn(is), near = is.filter((i) => kit.stall !== null && rec.value(i, "alpha") > kit.stall - 1), cl = mean(o, val("CL")), cd = mean(o, val("CD"));
      const CL = `C<sub>L</sub>`, time = near.reduce((s, i) => s + (i ? rec.times[i] - rec.times[i - 1] : 0), 0);
      return [which(), [`Mean ${CL}, reel-out`, num(cl, 2)], ["Mean L/D, reel-out", cd > 0 ? (cl / cd).toFixed(1) : "–"], [`Mean ${CL}, reel-in`, num(mean(n, val("CL")), 2)], ["Mean angle of attack, reel-out", num(mean(o, val("alpha")), 1), "°"], ...(kit.stall === null ? [] : [["Time within 1° of the stall or past it", time.toFixed(0), "s"]])];
    } },
    wind: { optimum: false, draw(W, H) {
      const w = settings(span()[1])[1], is = samples(...span()).filter((i) => !rec.flag(i, "launching") && !rec.flag(i, "crashed")), [o, n] = outIn(is), xy = (i) => [rec.value(i, "vw"), rec.value(i, "height")], z = kit.zone(w);
      const top = Math.max(200, Math.ceil(Math.max(0, z?.max ?? 0, ...is.map(val("height"))) / 100 + 0.1) * 100), vTop = Math.ceil(Math.max(kit.windAt(w, top), ...is.map(val("vw"))) / 2) * 2;
      const fr = frame2(W, H, [0, vTop], [0, top], ["Wind speed (m/s)", "Altitude (m)"]), { X, Y } = fr, line = []; for (let k = 1; k <= top; k += top / 100) line.push([kit.windAt(w, k), k]);
      let g = "", labs = "";
      if (z) { const y0 = Math.max(Y(z.max), fr.T); g += `<rect x="${fr.L}" y="${Y(z.max).toFixed(1)}" width="${fr.R - fr.L}" height="${Math.max(Y(z.min) - Y(z.max), 0).toFixed(1)}" fill="${C3.mag}" fill-opacity="0.08"/>`; if (y0 < fr.B - 20 && Y(z.min) > fr.T + 20) labs += lineLab(fr.L + 12, y0 + 17, "optimum zone", "start", C3.mag); }
      g += cloud(some(n, 1500).map(xy), X, Y, C3.grey) + cloud(some(o, 1500).map(xy), X, Y, C3.ink) + poly(line, X, Y, C3.limit, 2);
      const x = X(w), y = Y(kit.windRef); if (x > fr.L && x < fr.R && y > fr.T && y < fr.B) labs += ring(x, y, C3.ink) + lineLab(x - 9, y - 7, `set ${w} m/s at ${kit.windRef} m`, "end");
      return svgOf(fr, "", g, labs);
    }, key: () => [["reel-out", C3.ink, "o"], ["reel-in", C3.grey, "o"], ["wind profile", C3.limit]], fields() {
      const is = samples(...span()).filter((i) => !rec.flag(i, "launching") && !rec.flag(i, "crashed")), z = kit.zone(settings(span()[1])[1]), h = val("height"), m = mean(is, val("vw")), a = mean(is, h);
      return [which(), ["Mean wind at kite", num(m, 1), "m/s"], ["Mean altitude", num(a, 0), "m"], ["Highest altitude", is.length ? is.reduce((s, i) => Math.max(s, h(i)), 0).toFixed(0) : "–", "m"], ...(z && is.length ? [["Time in the optimum zone", (100 * is.filter((i) => h(i) >= z.min && h(i) <= z.max).length / is.length).toFixed(0), "%"]] : [])];
    } },
  };
  const cycleKey = () => { const c = chosen(); return c && rec.cycles.length > 1 ? [[`cycle ${c.n}`, C3.ink], ["other cycles", C3.grey]] : [[c ? `cycle ${c.n}` : rec.cycles.length > 1 ? "all cycles" : "flown", C3.ink]]; };
  const where = (i) => { const [x, y, z] = rec.placed(i); return [Math.atan2(y, x) * 180 / Math.PI, Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI]; };   // [azimuth, elevation] of the kite [deg]
  // figure eights in the samples: half of how often the kite swings from one side of the middle to the other
  function eights(is) {
    let n = 0, side = 0;
    for (const i of is) { const az = where(i)[0], s = az > 4 ? 1 : az < -4 ? -1 : side; if (side && s !== side) n++; side = s; }
    return n / 2;
  }
  const PLOTS = [["Flight", ["power", "Power"], ["energy", "Energy"], ["force", "Tether force"], ["reel", "Reel speed"], ["length", "Tether length"], ["height", "Altitude"], ["alpha", "Angle of attack"], ["beta", "Sideslip"]],
    ["Cycles", ["bars", "Mean power per cycle"], ["winch", "Winch curve, all cycles"]], ["Kite", ["path", "Flight path"], ["polar", "Polar, all points"]], ["Wind", ["wind", "Wind at the kite"]]];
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

  // what a flight opens on: [plot, time]. A run that ended badly at the moment and the plot that explain it
  function opening() {
    const how = rec.result ?? "", [t, why] = (rec.flag(rec.times.length - 1, "collapsed") && rec.collapses.at(-1)) || [rec.t1, ""], strike = rec.strikes?.at(-1);
    if (/^Crash/.test(how)) return [why.includes("sideslip") ? "beta" : why ? "alpha" : "height", t];
    if (how === "Strikeout" && strike) return [strike.cause === "Overspeed" ? "reel" : "force", strike.t];
    if (rec.broken) return [rec.broken.cause === "max length" ? "length" : "force", rec.broken.t];
    return ["power", rec.t1];
  }

  // ---- the window ----
  const $ = (s) => el.querySelector(s);
  const WORDS = ["Phase", "Counted"];                  // words start at the left of their box, numbers end at its right
  const boxes = (rows, wide = null) => rows.map(([lab, v, u = ""]) => `<span><span class="lab">${lab}</span>${fvBox(v, u, (lab === "Optimum" ? " opt" : "") + (WORDS.includes(lab) ? " wd" : ""))
    .replace("<span", wide ? `<span style="width:${wide[lab]}px"` : "$&")}</span>`).join("");
  // Each box under a plot is as wide as the longest text it gets in this flight (at any time, for any cycle), so nothing moves
  // or resizes while the mouse goes along the plot or another cycle is picked. { label: px }, once per plot and flight
  let widths = {};
  function widthsOf(k) {
    if (widths[k]) return widths[k];
    const texts = {}, add = ([lab, v, u = ""]) => { (texts[lab] ??= new Map()).set(`${v}|${u}`.replace(/\d/g, "0"), [lab, v, u]); };   // (the digits are all as wide)
    if (TIME[k]) for (const g of TIME[k].fields) for (let i = 0; i < rec.count; i++) add(g(i));
    else { const was = cycle; for (cycle of [null, ...rec.cycles.keys()]) OTHER[k].fields().forEach(add); cycle = was; }
    if (texts.Phase) for (const w of ["Launch", "Reel-out", "Reel-in"]) add(["Phase", w]);   // (as wide in every flight)
    const box = document.createElement("div"); box.className = "rvnum"; box.style.cssText = "position:absolute;visibility:hidden"; $(".rvw").append(box);
    const out = {};
    for (const [lab, m] of Object.entries(texts)) { box.innerHTML = boxes([...m.values()]); out[lab] = Math.max(64, ...[...box.querySelectorAll(".fv")].map((e) => Math.ceil(parseFloat(getComputedStyle(e).width)))); }
    box.remove();
    return widths[k] = out;
  }
  function show(r, i) {
    // the cycles in the recording (the very start of one at the end isn't worth a button), each with its number
    flown = r.cycles.map((c, k) => ({ ...c, n: k + 1 }));
    rec = { ...r, cycles: flown.filter((c) => (c.t1 ?? r.t1) - Math.max(c.t0, r.t0) > 1) };
    info = i; api.open = true; zoom = null; widths = {};
    [plot, cursor] = opening();
    const c = cycleAt(cursor); cycle = plot === "power" || c < 0 ? null : c;   // after a crash, a break or the last strike: its own cycle
    const n = rec.cycles.length, w = rec.changes.at(-1)[1];
    el.innerHTML = `<div class="win rvw"><div class="shead"><h2>Flight review</h2><span data-logo></span></div>
<div class="rvtop"><button class="rvsel"><span></span><svg width="13" height="9"><polygon points="0,0 13,0 6.5,9" fill="currentColor"/></svg></button>
<div class="rvlist">${PLOTS.map(([head, ...ps]) => `<div>${head}</div>${ps.map(([k, name]) => `<button data-plot="${k}">${name}</button>`).join("")}`).join("")}</div>
<div class="rvrng"><button data-cycle="">${boldRoom("Whole flight")}</button>${n > MANY ? "<span>Cycle</span>" : ""}${rec.cycles.map((c, k) => `<button data-cycle="${k}">${boldRoom(`${n > MANY ? "" : "Cycle "}${c.n}`)}</button>`).join("")}<button class="rvall">Zoom out</button></div><div class="rvkey"></div></div>
<div class="rvplot"></div><div class="rvnum"></div>
<div class="rvfoot"><button class="mb" data-rv="esc">${info.back} ${keycap("Esc")}</button><button class="mb on" data-rv="${info.next[0]}">${info.next[1]}${info.next[2] ? ` ${keycap(info.next[2])}` : ""}</button>
<div class="rvfacts">${boxes([["Status", statusWord(rec.result)], ["Kite", info.kite], ["Pilot", info.pilot], ["Wind", `${w} m/s`], ["Run", rec.run > 0 ? fmtTime(rec.run) : "Free flight"]])}${rec.strikes?.length ? `<span><span class="lab">Strikes</span>${kit.strikeBlocks(rec.strikes.length)}</span>` : ""}</div></div></div>`;
  }
  function draw() {
    if (!api.open) return;
    const box = $(".rvplot"), W = Math.max(box.clientWidth, 400) / TEXT, H = Math.max(box.clientHeight, 200) / TEXT;
    $(".rvsel span").textContent = NAMES[plot];
    el.querySelectorAll("[data-plot]").forEach((b) => b.classList.toggle("on", b.dataset.plot === plot));
    el.querySelectorAll("[data-cycle]").forEach((b) => b.classList.toggle("on", b.dataset.cycle === String(cycle ?? "")));
    $(".rvall").style.display = zoom ? "" : "none";
    const p = TIME[plot], o = OTHER[plot], best = p ? p.optimum?.(...span()).length : o.optimum && kit.optimum(settings(rec.t1)[1]);
    box.innerHTML = p ? drawTime(p, W, H) : o.draw(W, H);
    $(".rvkey").innerHTML = (o?.key?.() ?? []).map(([t, col, how = ""]) => `<span><i class="${how}" style="color:${col}"></i>${t}</span>`).join("") + (best ? '<span class="opt"><i class="d"></i>Optimum</span>' : "");
    if (p) read(cursor); else $(".rvnum").innerHTML = boxes(o.fields(), widthsOf(plot));
  }
  function read(t) {                                   // the values at t: the line and the dot, and the fields
    if (!last?.time) return;
    cursor = t;
    const { fr, a, b } = last, i = nearest(Math.max(a, Math.min(b, t))), x = fr.X(rec.times[i]);
    $(".rvcur").innerHTML = x < fr.L - 0.5 || x > fr.R + 0.5 ? "" : vl(x, fr.T, fr.B, C3.ink, ` stroke-width="1"`) + dotAt(x, last.y(i));
    $(".rvnum").innerHTML = boxes(TIME[plot].fields.map((g) => g(i)), widthsOf(plot));
  }
  const nearest = (t) => { const i = rec.find(t); return i + 1 < rec.count && rec.times[i + 1] - t < t - rec.times[i] ? i + 1 : i; };
  function pick(k) { if (!TIME[k] || !TIME[plot]) zoom = null; plot = k; draw(); }   // (the same stretch of time in the next plot over time)
  function pickCycle(k) { cycle = k; zoom = null; cursor = span()[1]; draw(); }

  el.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });   // no focus, or Space would press it
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"), top = $(".rvtop");
    if (b?.classList.contains("rvsel")) { top.classList.toggle("pick"); return; }
    top.classList.remove("pick");
    if (!b) return;
    if (b.dataset.plot) pick(b.dataset.plot);
    else if (b.dataset.cycle !== undefined) pickCycle(b.dataset.cycle === "" ? null : +b.dataset.cycle);
    else if (b.classList.contains("rvall")) whole();
    else if (b.dataset.rv) kit.on(b.dataset.rv);
  });
  const at = (e) => { const r = $(".rvplot svg").getBoundingClientRect(); return [(e.clientX - r.left) * last.W / r.width, (e.clientY - r.top) * last.H / r.height]; };   // the mouse, in the drawing's own pixels
  el.addEventListener("pointermove", (e) => {
    if (drag) { pull(e); return; }
    if (!last?.time || !e.target.closest(".rvplot")) return;
    const { fr, a, b } = last;
    read(a + (b - a) * Math.max(0, Math.min(1, (at(e)[0] - fr.L) / (fr.R - fr.L))));
  });

  // drag to zoom: over time a stretch of it, in the others a box; a double click (or the button) shows all again
  let drag = null;
  const held = (e) => { const { fr } = last, [x, y] = at(e); return [Math.max(fr.L, Math.min(fr.R, x)), last.time ? fr.T : Math.max(fr.T, Math.min(fr.B, y))]; };
  function corners(e) { const [x, y] = held(e), { fr } = last; return { x0: Math.min(drag[0], x), x1: Math.max(drag[0], x), y0: Math.min(drag[1], y), y1: last.time ? fr.B : Math.max(drag[1], y) }; }
  const wideEnough = (c) => c.x1 - c.x0 > 8 && c.y1 - c.y0 > 8;
  function pull(e) {
    const c = corners(e);
    if (wideEnough(c)) $(".rvcur").innerHTML = `<rect x="${c.x0.toFixed(1)}" y="${c.y0.toFixed(1)}" width="${(c.x1 - c.x0).toFixed(1)}" height="${(c.y1 - c.y0).toFixed(1)}" fill="${C3.ink}" fill-opacity="0.08" stroke="${C3.ink}"/>`;
  }
  el.addEventListener("pointerdown", (e) => {
    const p = e.target.closest?.(".rvplot"); if (!p || e.button || !last || OTHER[plot]?.noZoom) return;
    drag = held(e); p.setPointerCapture(e.pointerId);
  });
  el.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const c = corners(e), { fr } = last; drag = null;
    if (!wideEnough(c)) return;
    const part = (v, a, b, [p, q]) => p + (q - p) * (v - a) / (b - a);
    if (last.time) { const r = [last.a, last.b], z = [part(c.x0, fr.L, fr.R, r), part(c.x1, fr.L, fr.R, r)]; if (z[1] - z[0] > 0.5) { zoom = z; cursor = Math.max(z[0], Math.min(z[1], cursor)); } }
    else zoom = { x: [part(c.x0, fr.L, fr.R, last.x), part(c.x1, fr.L, fr.R, last.x)], y: [part(c.y1, fr.B, fr.T, last.y), part(c.y0, fr.B, fr.T, last.y)] };
    draw();
  });
  el.addEventListener("pointercancel", () => { drag = null; });
  const whole = () => { if (zoom) { zoom = null; draw(); } };
  el.addEventListener("dblclick", (e) => { if (e.target.closest(".rvplot")) whole(); });

  const api = {
    open: false, show, draw,
    step(d) { pick(ORDER[(ORDER.indexOf(plot) + d + ORDER.length) % ORDER.length]); },
    range(d) { const n = rec.cycles.length + 1; pickCycle([null, ...rec.cycles.keys()][((cycle === null ? 0 : cycle + 1) + d + n) % n]); },
    closeList() { const c = $(".rvtop").classList, was = c.contains("pick"); c.remove("pick"); return was; },
  };
  return api;
}
