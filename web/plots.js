// The plots' shared frame, colours and small parts, as SVG text: the sidebar's plots (game.js) and the flight review's
// (review.js) are drawn with them. No DOM.
// (grid, axis lines, tick labels and limits as the plot spec, _dev/references/06-B/plots/SPEC.md)
export const C3 = { ink: "#1a1d21", mag: "#c0399a", trail: "#2f6fb5", red: "#d6332b", amb: "#f2b233", lab: "#5a616b",
             grid: "#eceef0", grey: "#b5bbc2", axis: "#c9ced4", tick: "#6b7380" /* = --b-label-2 (an SVG attribute reads no CSS variable) */, limit: "#8a919a", bar: "#c9ced4" };
export const PW = 350;                                        // [px] every plot as wide as the text column
export const ptsOf = (pts, X, Y) => pts.map(([a, b]) => `${X(a).toFixed(1)},${Y(b).toFixed(1)}`).join(" ");
export const axText = (x, y, s, anchor = "middle", style = "") => `<text class="ax" x="${(+x).toFixed(1)}" y="${(+y).toFixed(1)}" text-anchor="${anchor}"${style ? ` style="${style}"` : ""}>${s}</text>`;
// a word that turns semi-bold when it is chosen: it always takes the bold word's room, so its neighbours stay put (index.html .bt)
export const boldRoom = (s) => `<span class="bt" data-t="${s}">${s}</span>`;
export const minus = (s) => String(s).replace(/^-/, "−");
export function niceStep(range, n) { const r = range / n, e = 10 ** Math.floor(Math.log10(r)); return [1, 2, 2.5, 5, 10].map((k) => k * e).find((k) => k >= r); }
export const subscr = (c, i) => `${c}<tspan baseline-shift="sub" font-size="9">${i}</tspan>`;
// The plots' shared frame (06 visual identity step 35): inside the margins L, R, T, B the plot area, the grid
// at the ticks (the line at 0 and the x axis in the axis grey), the tick labels (y right-aligned 6 px left of
// the area, x centred 15 px under it) and the axis titles, as a normal plot: the y title turned 90° about its
// anchor; the axis titles AT_GAP from the box edges (y title centred on the area's height, x title on its width).
// Every sidebar plot draws on it, so their margins and titles can't drift apart; each adds its lines in the
// spec's order (limits, last cycle, set level, your curve, optimum, current trail, dot, labels) and wraps the
// result with plot(). xTicks: values with a grid line and a label; xGrid false (the bars) for no vertical grid.
export const hl = (x1, x2, y, col, extra = "") => `<line x1="${(+x1).toFixed(1)}" x2="${(+x2).toFixed(1)}" y1="${(+y).toFixed(1)}" y2="${(+y).toFixed(1)}" stroke="${col}"${extra}/>`;
export const vl = (x, y1, y2, col, extra = "") => `<line x1="${(+x).toFixed(1)}" x2="${(+x).toFixed(1)}" y1="${(+y1).toFixed(1)}" y2="${(+y2).toFixed(1)}" stroke="${col}"${extra}/>`;
export const DOTTED = ` stroke-width="1.4" stroke-dasharray="1.5 3" stroke-linecap="round"`;   // limits only (max force, max speed)
export const DASHED = ` stroke-width="1.4" stroke-dasharray="4 3"`;                            // the optimum
// a line's label: 12.5 px with a white halo, in ink or the line's colour
export const lineLab = (x, y, s, anchor = "start", col = C3.ink) => `<text class="ll" x="${(+x).toFixed(1)}" y="${(+y).toFixed(1)}" text-anchor="${anchor}" fill="${col}">${s}</text>`;
export const dotAt = (x, y) => `<circle cx="${(+x).toFixed(1)}" cy="${(+y).toFixed(1)}" r="4.5" fill="${C3.ink}" stroke="#fff" stroke-width="1.5"/>`;
export const AT_GAP = 6, AT_CAP = 9.2;                        // [px] axis titles: gap to the box edge (to the y title's letter tops, the x title's baseline); cap height of the 13 px font
export function plotFrame({ W = PW, H, L, R, T, B, x: [x0, x1], y: [y0, y1], xTicks, yTicks, xFmt, yFmt, xTitle, yTitle, xGrid = true, clamp = true }) {
  const xR = W - R, yB = H - B, fmt = (v) => minus(+v.toFixed(3));
  const inside = (v, a, b) => clamp ? Math.min(Math.max(v, a), b) : v;   // held at the edge, or free (what is drawn is then cut off there)
  const X = (v) => L + (xR - L) * (inside(v, x0, x1) - x0) / (x1 - x0);
  const Y = (v) => yB - (yB - T) * (inside(v, y0, y1) - y0) / (y1 - y0);
  const zero = (v) => Math.abs(v) < 1e-9;
  let g = "";
  if (xGrid) for (const v of xTicks) g += vl(X(v), T, yB, zero(v) ? C3.axis : C3.grid);
  for (const v of yTicks) g += hl(L, xR, Y(v), zero(v) && v !== y0 ? C3.axis : C3.grid);
  g += hl(L, xR, yB, C3.axis);                          // the x axis
  for (const v of xTicks) g += axText(X(v), yB + 15, (xFmt || fmt)(v));
  for (const v of yTicks) g += axText(L - 6, Y(v) + 4, (yFmt || fmt)(v), "end");
  // the axis titles one gap from the box's edges, to their letters: the y title's tops from the left, the x title's baseline from the bottom (descenders hang below, as in text)
  const ya = AT_GAP + AT_CAP, yc = (T + yB) / 2, xb = H - AT_GAP;
  g += `<text class="at" x="${ya.toFixed(1)}" y="${yc.toFixed(1)}" text-anchor="middle" transform="rotate(-90 ${ya.toFixed(1)} ${yc.toFixed(1)})">${yTitle}</text>` +
       `<text class="at" x="${((L + xR) / 2).toFixed(1)}" y="${xb.toFixed(1)}" text-anchor="middle">${xTitle}</text>`;
  return { X, Y, g, L, R: xR, T, B: yB, W, H };
}
// ticks from lo to hi every step (rounded, so 0.1 + 0.05 stays 0.15)
export const ticksOf = (lo, hi, step) => { const t = []; for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) t.push(+v.toFixed(6)); return t; };
export const optNum = (x, y, v, digits = 1) => `<text class="onum" x="${(+x).toFixed(1)}" y="${(+y).toFixed(1)}">${minus(v.toFixed(digits))}</text>`;
export const plotPower = (...W) => Math.max(...W.map(Math.abs)) >= 999.5e3 ? [1e6, "MW"] : [1e3, "kW"];   // a plot's [divisor, unit]
