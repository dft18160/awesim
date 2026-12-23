// Flight recordings (issues 23 and 16): how a flight moved, ten times a second, to replay it and to plot it. The newest
// KEEP are stored in this browser (localStorage), beside the flight log. No rendering, no DOM.
//
//   buildRecorder({ kite, lengthMax, forceMax })   records the flight being flown
//     .start()                a new flight
//     .step(sim)              after every physics step: samples when it is time, notes cycles, breaks and changed settings
//     .finish(sim, more)      the recording so far, or null; more: what the game adds (pilot, result, strikes, ...)
//   saveRecording(at, rec)    stored under the flight's time in the log; false: not stored, kept until the page closes
//   recording(at)             a stored one, or null
//   recorded(kept)            the times that have one, newest first; kept: true leaves out the ones only this page has
//   removeRecording(at)
//   dropOldest()              makes room: true if one went
//   clearRecordings()
//   openRecording(rec, windSpeed)   to play it: { t0, t1, state(t), pos(t), ... }, see there
const VERSION = 1, KEY = "awesim-rec-", KEEP = 10;
const EVERY = 0.1, LONGEST = 600;                      // [s] between samples; a longer flight keeps its last ten minutes
const ROOM = 4.2e6;                                    // [characters] for all of them: a browser gives a page about 5 million, the log and the best runs need some

// A sample: whole numbers of 16 bits, each a step times its value. The kite's place and the energy take two, for the range
const DT = 0, POS = 1, TETHER = 7, TURN = 19, UP = 23, US = 24, LEN = 25, T = 26, TG = 27, ENERGY = 28, REEL = 30, VW = 31, ALPHA = 32, BETA = 33, CL = 34, CD = 35, FLAGS = 36, SURF = 37;
const MM = 0.001, ENERGY_STEP = 10, SURF_STEP = 1e-4;  // [m], [J], [rad]
const STEP = { [UP]: 1e-3, [US]: 1e-3, [REEL]: 1e-3, [VW]: 2e-3, [ALPHA]: 0.01, [BETA]: 0.01, [CL]: 1e-3, [CD]: 1e-3 };
const FLAG = ["launching", "in", "collapsed", "crashed", "tripped", "stalled", "deepStall", "sideslip", "overload", "overspeed", "taut", "saturated", "pastData", "alphaValid", "broken"];
const steps = (lengthMax, forceMax) => ({ len: lengthMax > 600 ? 0.05 : 0.02, tether: lengthMax > 600 ? 0.1 : 0.05, force: 4 * forceMax / 32767, cd: 1e-4 });   // (a kite that lost its tether drifts far: 1.6 km in 5 cm steps)
const N = 20;                                          // the tether's segments (physics.js N_SEG)
// the four points of the tether that are kept: evenly along it; after a break along its two pieces (nodes 0 to j, j + 1 to N)
const picks = (j) => j === null ? [4, 8, 12, 16] : j === N - 1 ? [5, 10, 15, 19] : j === 0 ? [1, 6, 11, 16] : [Math.ceil(j / 2), j, j + 1, Math.floor((j + 1 + N) / 2)];
const SETTINGS = (cmd) => [cmd.windRef, cmd.pump.scaleOut, cmd.pump.scaleIn, cmd.pump.inMode, cmd.rateScale];
const short = (x, d) => +x.toFixed(d);

export function buildRecorder({ kite, lengthMax, forceMax }) {
  const unit = steps(lengthMax, forceMax), plane = kite !== "v3", W = plane ? SURF + 3 : SURF, MAX = LONGEST / EVERY + 1000;
  let data = new Int16Array(W * 1200), n = 0, ms0 = 0, msLast = 0, was = "", down = false, cycles = [], closed = 0, changes = [], collapses = [], broken = null;
  function sample(sim) {
    const o = sim.out, ms = Math.round(1000 * sim.t);
    if (n && ms <= msLast) return;
    if (n === 2 * MAX) {                               // very long: only the end is kept
      for (let i = 0; i < MAX; i++) ms0 += data[i * W + DT];
      data.copyWithin(0, W * MAX, W * n); n = MAX; ms0 += data[DT]; data[DT] = 0;
    }
    if ((n + 1) * W > data.length) { const more = new Int16Array(2 * data.length); more.set(data); data = more; }
    const a = n * W, set = (k, x) => { data[a + k] = Math.max(-32768, Math.min(32767, Math.round(x))); };
    const two = (k, x) => { x = Math.round(x); data[a + k] = x >> 16; data[a + k + 1] = x & 0xffff; };   // the high half, the low half
    if (!n) ms0 = ms;
    set(DT, n ? ms - msLast : 0); msLast = ms;
    for (let k = 0; k < 3; k++) two(POS + 2 * k, sim.pos[k] / MM);
    picks(sim.broken).forEach((j, i) => { for (let k = 0; k < 3; k++) set(TETHER + 3 * i + k, sim.nodes[j][k] / unit.tether); });
    for (let k = 0; k < 4; k++) set(TURN + k, 32767 * o.q[k]);
    set(LEN, sim.L / unit.len); set(T, o.T / unit.force); set(TG, o.Tground / unit.force); two(ENERGY, o.energy / ENERGY_STEP);
    const v = { [UP]: sim.up, [US]: sim.us, [REEL]: o.vWinch, [VW]: o.vw, [ALPHA]: o.alphaWingDeg ?? o.alphaDeg, [BETA]: o.betaDeg, [CL]: o.CL, [CD]: o.CD };
    for (const k in v) set(+k, v[k] / (+k === CD ? unit.cd : STEP[k]));
    const on = { ...o, in: o.phase === "in", broken: sim.broken !== null };
    data[a + FLAGS] = FLAG.reduce((s, name, i) => s | (on[name] ? 1 << i : 0), 0);
    if (plane) for (let k = 0; k < 3; k++) set(SURF + k, o.surf[k] / SURF_STEP);
    n++;
  }
  return {
    start() { n = 0; msLast = 0; was = ""; down = false; cycles = []; closed = 0; changes = []; collapses = []; broken = null; },
    step(sim) {
      const o = sim.out, cy = sim.cycle, t = short(sim.t, 3);
      if (!o.q) return;                                // (the simple model, ?model=rom, has no attitude)
      if (cy.closed > closed && cycles.length) {       // a cycle ended, before the next one starts in the same step
        closed = cy.closed; const c = cy.last;
        Object.assign(cycles[cycles.length - 1], { t1: t, energy: short(c.energy, 1), time: short(c.time, 3), power: short(c.power, 2), stroke: short(c.stroke, 1), cost: short(c.reelInCost, 5), valid: c.valid, why: c.why });
      }
      if (cy.open && (!cycles.length || cycles[cycles.length - 1].t1 !== undefined)) cycles.push({ t0: t, e0: short(cy.eStart, 1), L0: short(cy.Lstart, 1) });
      const s = SETTINGS(sim.cmd), last = changes[changes.length - 1];
      if (!last || s.some((x, i) => x !== last[i + 1])) changes.push([t, ...s]);
      if (o.collapsed && !down) collapses.push([t, o.collapseReason]);   // each time (a kite can fill again and collapse once more)
      down = o.collapsed;
      if (sim.broken !== null && !broken) broken = { t, j: sim.broken, cause: sim.breakCause };
      // a sample when it is time, and one where something switches
      const now = `${o.phase}${o.launching}${sim.broken}${o.collapsed}`;
      if (now !== was || Math.round(1000 * sim.t) >= msLast + 1000 * EVERY - 1) { was = now; sample(sim); }
    },
    finish(sim, more = {}) {
      if (!n) return null;
      sample(sim);                                     // the very end
      let first = 0, ms = ms0;
      while (msLast - ms > 1000 * LONGEST) ms += data[++first * W + DT];
      const kept = data.slice(first * W, n * W); kept[DT] = 0;
      return { v: VERSION, kite, t0: ms / 1000, w: W, unit, cycles: cycles.map((c) => ({ ...c })), changes: [...changes], collapses: [...collapses], broken: broken && { ...broken }, ...more, data: kept };
    },
  };
}

// ---- stored ----
const toText = (data) => { const b = new Uint8Array(data.buffer, data.byteOffset, data.byteLength); let s = ""; for (let i = 0; i < b.length; i += 8190) s += btoa(String.fromCharCode(...b.subarray(i, i + 8190))); return s; };   // (8190: whole groups of three, so the pieces join)
const fromText = (s) => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Int16Array(a.buffer); };
const unsaved = new Map();                             // the ones the browser won't store
function stored() {                                    // their times, newest first
  const list = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(KEY)) list.push(+k.slice(KEY.length)); } } catch (e) { /* storage off */ }
  return list.sort((a, b) => b - a);
}
export const recorded = (kept = false) => [...new Set([...stored(), ...(kept ? [] : unsaved.keys())])].sort((a, b) => b - a).slice(0, KEEP);
export function dropOldest() {
  const at = stored().pop();
  if (at !== undefined) localStorage.removeItem(KEY + at);
  return at !== undefined;
}
export function removeRecording(at) { unsaved.delete(at); try { localStorage.removeItem(KEY + at); } catch (e) { /* storage off */ } }
export function saveRecording(at, rec) {
  let text, size = 0;
  try {
    text = JSON.stringify({ ...rec, data: toText(rec.data) });
    const old = stored();
    for (const [i, t] of old.entries()) if (i >= KEEP - 1 || (size += localStorage.getItem(KEY + t).length) + text.length > ROOM) localStorage.removeItem(KEY + t);
  } catch (e) { /* storage off */ }
  do { try { localStorage.setItem(KEY + at, text); return true; } catch (e) { /* full, or off */ } } while (dropOldest());
  unsaved.set(at, rec);
  while (unsaved.size > KEEP) unsaved.delete(unsaved.keys().next().value);
  return false;
}
export function recording(at) {
  if (unsaved.has(at)) return unsaved.get(at);
  try {
    const r = JSON.parse(localStorage.getItem(KEY + at));
    return r?.v === VERSION ? { ...r, data: fromText(r.data) } : null;
  } catch (e) { return null; }                         // storage off, or not ours
}
export function clearRecordings() { unsaved.clear(); while (dropOldest()); }

// ---- played ----
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => a.map((x, k) => x - b[k]), DEG = Math.PI / 180;
// between the knots at x1 and x2, a smooth curve through p0 to p3 (at x0 to x3; the outer two may be missing), as far as x
function between(x, [x0, x1, x2, x3], [p0, p1, p2, p3]) {
  const h = x2 - x1, u = (x - x1) / h, u2 = u * u, u3 = u2 * u;
  return p1.map((a, k) => {
    const b = p2[k], d = (b - a) / h;                  // the slopes at both ends: the neighbours' mean, the nearer one counting more
    const da = p0 ? (((a - p0[k]) / (x1 - x0)) * h + d * (x1 - x0)) / (h + x1 - x0) : d, db = p3 ? (((p3[k] - b) / (x3 - x2)) * h + d * (x3 - x2)) / (h + x3 - x2) : d;
    return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * h * da + (3 * u2 - 2 * u3) * b + (u3 - u2) * h * db;
  });
}
// openRecording(rec, windSpeed): what was recorded, by time [s]
//   t0, t1, times, count           its span; every sample's time, how many
//   value(i, name)                 a sample's number: "height", "L", "T", ..., as in state
//   pos(t)                         the kite's place
//   state(t)                       { nodes, L, up, us, broken, cycle, settings, strikes, out }: as the simulation had it; out: physics.js sim.out
//   reelOut(t)                     when the reel-out before t began (the ghost's start)
//   airborne, launched             [s] the KCU 4 m up, the launch over; null if not recorded
export function openRecording(rec, windSpeed) {
  const { data, w, unit, cycles } = rec, count = data.length / w, times = new Float64Array(count), out = new Float64Array(count), back = new Float64Array(count);
  const STEPS = { ...STEP, [LEN]: unit.len, [T]: unit.force, [TG]: unit.force, [CD]: unit.cd ?? STEP[CD] };
  const raw = (i, k) => data[i * w + k] * (STEPS[k] ?? 1), two = (i, k, step) => (data[i * w + k] * 65536 + (data[i * w + k + 1] & 0xffff)) * step;
  const flag = (i, name) => (data[i * w + FLAGS] >> FLAG.indexOf(name) & 1) === 1;
  const placed = (i) => [0, 1, 2].map((k) => two(i, POS + 2 * k, MM)), energy = (i) => two(i, ENERGY, ENERGY_STEP);
  const starts = [];                                   // when each reel-out began
  let airborne = null, launched = null;
  for (let i = 0, ms = Math.round(1000 * rec.t0); i < count; i++) {
    times[i] = (ms += data[i * w + DT]) / 1000;
    if (i) { const d = energy(i) - energy(i - 1); out[i] = out[i - 1] + Math.max(d, 0); back[i] = back[i - 1] + Math.min(d, 0); }   // generated and consumed so far
    const reelsOut = (j) => !flag(j, "launching") && !flag(j, "in");
    if (reelsOut(i) && !(i && reelsOut(i - 1))) starts.push(times[i]);
    if (airborne === null && two(i, POS + 4, MM) > 4) airborne = times[i];
    if (launched === null && !flag(i, "launching")) launched = times[i];
  }
  const t0 = times[0], t1 = times[count - 1];
  const find = (t) => { let a = 0, b = count - 1; while (b - a > 1) { const m = (a + b) >> 1; if (times[m] <= t) a = m; else b = m; } return a; };
  const around = (i, same) => [i - 1, i, i + 1, i + 2].map((j) => j >= 0 && j < count && same(j) ? j : null);
  function pos(t, i = find(t)) {
    if (count < 2) return placed(0);
    const js = around(i, () => true);
    return between(Math.max(t0, Math.min(t1, t)), js.map((j) => j === null ? 0 : times[j]), js.map((j) => j === null ? null : placed(j)));
  }
  const knots = (i, p) => { const v = []; for (let k = 0; k < 3; k++) v.push(data[i * w + TETHER + 3 * p + k] * unit.tether); return v; };
  function nodes(t, i, kite) {                         // all of the tether's points, from the four that were kept
    const whole = !flag(i, "broken"), j = whole ? null : rec.broken.j, js = around(i, (m) => !flag(m, "broken") === whole);
    const at = picks(j), pts = at.map((_, p) => js[2] === null ? knots(i, p) : between(t, js.map((m) => m === null ? 0 : times[m]), js.map((m) => m === null ? null : knots(m, p))));
    const piece = (x, p) => Array.from({ length: x[x.length - 1] - x[0] + 1 }, (_, n) => {
      n += x[0]; let k = 0; while (k < x.length - 2 && x[k + 1] <= n) k++;
      const q = x.length < 2 ? p[0] : between(n, [x[k - 1], x[k], x[k + 1], x[k + 2]], [p[k - 1], p[k], p[k + 1], p[k + 2]]);
      return [q[0], q[1], n && n < N ? Math.max(q[2], 0.02) : q[2]];
    });
    const x = [0, ...at, N], p = [[0, 0, 0], ...pts, kite], cut = whole ? x.length : x.findIndex((n) => n > j);
    return whole ? piece(x, p) : [...piece(x.slice(0, cut), p.slice(0, cut)), ...piece(x.slice(cut), p.slice(cut))];
  }
  const cycle = { phase: null, open: false, tStart: 0, eStart: 0, Lstart: 0, eOut: 0, eIn: 0, last: null, count: 0, closed: 0, energyValid: 0, validTime: 0, bestPower: 0 };   // one object, as the simulation's
  const lastOf = (c) => ({ energy: c.energy, time: c.time, power: c.power, stroke: c.stroke, valid: c.valid, why: c.why, reelInCost: c.cost });
  function cycleAt(t, i, u) {
    Object.assign(cycle, { open: false, tStart: 0, eStart: 0, last: null, count: 0, closed: 0, energyValid: 0, validTime: 0, bestPower: 0, eOut: 0, eIn: 0 });
    for (const c of cycles) {
      if (c.t0 > t) break;
      if (c.t1 !== undefined && c.t1 <= t) {
        cycle.closed++; cycle.last = lastOf(c); cycle.open = false;
        if (c.valid) { cycle.count++; cycle.energyValid += c.energy; cycle.validTime += c.time; cycle.bestPower = Math.max(cycle.bestPower, c.power); }
      } else {
        const a = find(c.t0), upTo = (s) => s[i] + (s[Math.min(i + 1, count - 1)] - s[i]) * u - s[a];
        Object.assign(cycle, { open: true, tStart: c.t0, eStart: c.e0, Lstart: c.L0, eOut: upTo(out), eIn: upTo(back) });
      }
    }
    return cycle;
  }
  function turn(i, j, u) {                             // the attitude between two samples (the short way round)
    const a = [], b = []; for (let k = 0; k < 4; k++) { a.push(data[i * w + TURN + k]); b.push(data[j * w + TURN + k]); }
    const s = a.reduce((m, x, k) => m + x * b[k], 0) < 0 ? -1 : 1, q = a.map((x, k) => x + (s * b[k] - x) * u), l = Math.hypot(...q);
    return { q: q.map((x) => x / l), a: a.map((x) => x / 32767), b: b.map((x) => s * x / 32767) };
  }
  function state(t) {
    t = Math.max(t0, Math.min(t1, t));
    const i = find(t), j = Math.min(i + 1, count - 1), h = times[j] - times[i], u = h > 0 ? (t - times[i]) / h : 0, now = u >= 1 ? j : i;
    const mix = (k) => raw(i, k) + (raw(j, k) - raw(i, k)) * u, p = pos(t, i), { q, a, b } = turn(i, j, u), [q0, q1, q2, q3] = q;
    const f = {}; for (const name of FLAG) f[name] = flag(now, name);
    const step = Math.min(0.02, (t1 - t0) / 2), v = step > 0 ? sub(pos(Math.min(t + step, t1)), pos(Math.max(t - step, t0))).map((x) => x / (Math.min(t + step, t1) - Math.max(t - step, t0))) : [0, 0, 0];
    // the kite's axes from its attitude (forward, starboard, down), and what follows from them
    const ahead = [1 - 2 * (q2 * q2 + q3 * q3), 2 * (q1 * q2 + q0 * q3), 2 * (q1 * q3 - q0 * q2)], side = [2 * (q1 * q2 - q0 * q3), 1 - 2 * (q1 * q1 + q3 * q3), 2 * (q2 * q3 + q0 * q1)];
    const er = [-2 * (q1 * q3 + q0 * q2), -2 * (q2 * q3 - q0 * q1), 2 * (q1 * q1 + q2 * q2) - 1];
    const r = Math.hypot(...p) || 1, ray = p.map((x) => x / r), vr = dot(v, ray), vw = mix(VW), air = [vw - v[0], -v[1], -v[2]];
    const w2 = h > 0 ? [1, 2, 3].map((k) => { const [m, n] = [[2, 3], [3, 1], [1, 2]][k - 1]; return 2 * (a[0] * b[k] - b[0] * a[k] + a[n] * b[m] - a[m] * b[n]) / h; }) : [0, 0, 0];   // [rad/s] from one attitude to the next
    let settings = rec.changes[0]; for (const c of rec.changes) if (c[0] <= t) settings = c;
    let why = ""; for (const c of rec.collapses) if (c[0] <= t) why = c[1];
    const cy = cycleAt(t, i, u), T0 = mix(T), Tg = mix(TG), reel = mix(REEL), alpha = mix(ALPHA), phase = f.in ? "in" : "out", L = mix(LEN), up = mix(UP), us = mix(US);
    return {
      nodes: nodes(t, i, p), L, up, us, broken: f.broken ? rec.broken.j : null, cycle: cy, strikes: (rec.strikes ?? []).filter((s) => s.t <= t).length,
      settings: { wind: settings[1], scaleOut: settings[2], scaleIn: settings[3], inMode: settings[4], rateScale: settings[5] },
      out: {
        ...f, t, height: p[2], r, L, elevation: Math.asin(Math.max(-1, Math.min(1, ray[2]))) / DEG, azimuth: Math.atan2(ray[1], ray[0]) / DEG,
        vTau: Math.hypot(...v.map((x, k) => x - vr * ray[k])), vr, va: Math.hypot(...air), vw, T: T0, Tground: Tg, power: Tg * reel, energy: energy(i) + (energy(j) - energy(i)) * u,
        alphaDeg: alpha, alphaWingDeg: alpha, betaDeg: mix(BETA), CL: mix(CL), CD: mix(CD), rollDeg: Math.asin(Math.max(-1, Math.min(1, dot(side, ray)))) / DEG, turnRate: -dot(w2, er),
        us, up, vWinch: reel, phase, cycle: cy, collapseReason: f.collapsed ? why : "", broken: f.broken ? rec.broken.j : null, breakCause: f.broken ? rec.broken.cause : null,
        winchMode: "auto", model: "6dof", q, er, heading: ahead, va_vec: air, surf: w > SURF ? [0, 1, 2].map((k) => (data[i * w + SURF + k] + (data[j * w + SURF + k] - data[i * w + SURF + k]) * u) * SURF_STEP) : null,
      },
    };
  }
  const NUMBER = { L: LEN, T, Tground: TG, vWinch: REEL, vw: VW, alpha: ALPHA, beta: BETA, CL, CD, up: UP, us: US };
  const value = (i, name) => name === "power" ? raw(i, TG) * raw(i, REEL) : name === "energy" ? energy(i) : name === "height" ? two(i, POS + 4, MM) : raw(i, NUMBER[name]);
  return { ...rec, t0, t1, times, count, value, flag, placed, find, pos, state, airborne, launched, reelOut: (t) => { let s = starts[0] ?? t0; for (const x of starts) if (x <= t) s = x; return s; } };
}
