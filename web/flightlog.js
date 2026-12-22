// The flight log (issue 19): the flights that ended, kept in this browser (localStorage), newest first.
//
//   flights()          the saved flights
//   addFlight(f)       puts one on top; the oldest go once there are more than KEEP
//   flightDate(ms)     "Today 16:42", "Yesterday 21:08", "19 Dec 18:14"
//   a flight: { at [ms], kite, pilot, wind [m/s], result, time [s], optimum [%] or null, energy [J], power [W], best [W], cycles, highest [m], force [N] }
const KEY = "awesim-log", VERSION = 1, KEEP = 100;

export function flights() {
  try {
    const log = JSON.parse(localStorage.getItem(KEY));
    return log?.v === VERSION && Array.isArray(log.flights) ? log.flights : [];
  } catch (e) { return []; }                           // storage off, or not ours
}
export function addFlight(f) {
  const list = [f, ...flights()].slice(0, KEEP);       // read again each time: another tab may have added one
  try { localStorage.setItem(KEY, JSON.stringify({ v: VERSION, flights: list })); } catch (e) { /* storage off */ }
}
export function flightDate(ms, now = new Date()) {
  const d = new Date(ms), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((day(now) - day(d)) / 864e5), clock = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (ago === 0 || ago === 1) return `${ago ? "Yesterday" : "Today"} ${clock}`;
  const date = `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? `${date} ${clock}` : `${date} ${d.getFullYear()}`;
}
