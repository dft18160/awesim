// The replay's time bar (issue 23): play and pause, the time, the flight's cycles with a marker to drag, the speeds, View, Info
// and Close. The look is in index.html (#rbar); the flight itself is played in game.js.
//
//   const bar = buildReplayBar(el, { keycap, fmtTime, on })   on(act, value): "play", "seek" [s], "speed", "view", "info", "close"
//   bar.open(rec)                     a recording as recorder.js openRecording gives it
//   bar.set({ t, playing, speed, view, info })   every frame: only what changed is touched
export const SPEEDS = [[0.25, "¼"], [0.5, "½"], [1, "1"], [2, "2"], [4, "4"]];
const PLAY = '<svg width="14" height="16" viewBox="0 0 14 16"><polygon points="1,0 14,8 1,16" fill="currentColor"/></svg>',
      PAUSE = '<svg width="14" height="16" viewBox="0 0 14 16"><path d="M1 0h4v16H1zM9 0h4v16H9z" fill="currentColor"/></svg>';
const TOP = 24, H = 12, SHORT = 46;                    // [px] the track's top and height in its drawing; a cycle narrower than this has no name

// what happened, on the bar: [time, word]
export function marksOf(rec) {
  const m = (rec.strikes ?? []).map((s) => [s.t, "Strike"]);
  if (rec.broken) m.push([rec.broken.t, rec.broken.cause === "max length" ? "Tether ran out" : "Tether broke"]);
  else if (/^Crash/.test(rec.result ?? "")) m.push([rec.t1, "Crashed"]);
  return m.filter(([t]) => t >= rec.t0);
}

export function buildReplayBar(el, { keycap, fmtTime, on }) {
  el.innerHTML = `<div><button class="pp" data-r="play"></button>${keycap("Space")}</div><div class="tm"><span></span><small></small></div>
    <div class="tl"><svg><g></g><rect class="done" x="0" y="${TOP + H - 4}" height="4"/><rect class="at" y="${TOP - 5}" width="5" height="${H + 10}"/></svg></div>
    <div class="sp">${SPEEDS.map(([v, t]) => `<button data-r="speed" data-v="${v}">${t}×</button>`).join("")}</div>
    <div><button data-r="view"><span>View: <span class="vw"></span></span>${keycap("C")}</button></div><div><button data-r="info">Info ${keycap("I")}</button></div><div><button data-r="close">Close ${keycap("Esc")}</button></div>`;
  const $ = (s) => el.querySelector(s), pp = $(".pp"), now = $(".tm span"), end = $(".tm small"), track = $(".tl"), svg = $(".tl svg"), still = $(".tl g"), done = $(".done"), at = $(".at"), view = $(".vw");
  let rec = null, W = 0, shown = {};
  const x = (t) => W * (t - rec.t0) / Math.max(rec.t1 - rec.t0, 1e-3);
  function draw() {                                    // all that stands still: the reel-ins in grey, the cycles, the marks
    const seg = [], { times, count } = rec; let a = null;
    for (let i = 0; i < count; i++) { const reelIn = rec.flag(i, "in"); if (reelIn && a === null) a = times[i]; if (a !== null && (!reelIn || i === count - 1)) { seg.push([a, times[i]]); a = null; } }
    const word = (px, anchor, t, cls = "") => `<text x="${px.toFixed(1)}" y="${TOP - 7}" text-anchor="${anchor}"${cls}>${t}</text>`;
    let red = "", from = Infinity, to = -Infinity;     // the marks' words, from the right: one that would run into the next is left out; from, to: the room they take
    for (const [t, w] of marksOf(rec).reverse()) {
      const px = Math.min(x(t), W - 5), wide = 7.5 * w.length, right = px + wide / 2 > W;
      red += `<rect x="${(px - 5).toFixed(1)}" y="${TOP + 1}" width="10" height="10" fill="#d6332b"/>`;
      if ((right ? px + 5 : px + wide / 2) < from - 8) { red += word(right ? px + 5 : px, right ? "end" : "middle", w, ' class="red"'); from = right ? px + 5 - wide : px - wide / 2; to = Math.max(to, right ? px + 5 : px + wide / 2); }
    }
    const cycles = rec.cycles.map((c, i) => [Math.max(c.t0, rec.t0), i + 1, c.t1 ?? rec.t1]).filter(([a, , b]) => b > a);
    still.innerHTML = `<rect y="${TOP}" width="${W}" height="${H}" fill="#fff"/>` +
      seg.map(([a, b]) => `<rect x="${x(a).toFixed(1)}" y="${TOP}" width="${(x(b) - x(a)).toFixed(1)}" height="${H}" fill="#c3c9d0"/>`).join("") +
      `<rect x=".5" y="${TOP + 0.5}" width="${Math.max(W - 1, 0)}" height="${H - 1}" fill="none" stroke="#9aa1aa"/>` +
      cycles.map(([a, n, b]) => { const p = x(a), l = p > 2 ? p + 6 : 0; return (p > 2 ? `<line x1="${p.toFixed(1)}" x2="${p.toFixed(1)}" y1="${TOP - 6}" y2="${TOP + H}" stroke="#9aa1aa"/>` : "") + (x(b) - p > SHORT && (l + SHORT < from || l > to) ? word(l, "start", `Cycle ${n}`) : ""); }).join("") + red;
  }
  el.addEventListener("mousedown", (e) => e.preventDefault());   // no focus, or Space would press the button
  el.addEventListener("click", (e) => { const b = e.target.closest("[data-r]"); if (b) on(b.dataset.r, +b.dataset.v); });
  // a click on the track jumps there; held, it follows the mouse
  const seek = (e) => { const r = svg.getBoundingClientRect(); on("seek", rec.t0 + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (rec.t1 - rec.t0)); };
  track.addEventListener("pointerdown", (e) => { if (e.button) return; track.setPointerCapture(e.pointerId); track.classList.add("held"); seek(e); });
  track.addEventListener("pointermove", (e) => { if (track.classList.contains("held")) seek(e); });
  for (const up of ["pointerup", "pointercancel"]) track.addEventListener(up, () => track.classList.remove("held"));
  return {
    open(r) { rec = r; W = 0; shown = {}; end.textContent = ` / ${fmtTime(r.t1)}`; },
    get held() { return track.classList.contains("held"); },
    set(s) {
      if (svg.clientWidth !== W) { W = svg.clientWidth; draw(); shown = {}; }
      const was = shown; shown = { ...s, clock: fmtTime(s.t), px: x(s.t).toFixed(1) };
      if (was.playing !== s.playing) { pp.innerHTML = s.playing ? PAUSE : PLAY; pp.title = s.playing ? "pause" : "play"; }
      if (was.clock !== shown.clock) now.textContent = shown.clock;
      if (was.px !== shown.px) { done.setAttribute("width", shown.px); at.setAttribute("x", (shown.px - 2.5).toFixed(1)); }
      if (was.speed !== s.speed) el.querySelectorAll('[data-r="speed"]').forEach((b) => b.classList.toggle("on", +b.dataset.v === s.speed));
      if (was.view !== s.view) view.textContent = s.view;
      if (was.info !== s.info) $('[data-r="info"]').classList.toggle("on", s.info);
    },
  };
}
