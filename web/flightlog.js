// The flight log (issue 19): the flights the player saved, kept in this browser (localStorage), newest first.
//
//   flights()          the saved flights
//   addFlight(f, makeRoom)   puts one on top; the oldest go once there are more than KEEP. makeRoom(): called when the
//                      storage is full, before any line goes; true if it freed something. Returns false if the browser won't
//                      store it: kept until the page closes
//   removeFlight(at)   takes one out
//   clearFlights()     removes them all
//   flightDate(ms)     "Today 16:42", "Yesterday 21:08", "19 Dec 18:14"
//   statusWord(result) how the flight ended, as shown: flights saved before 22 Dec 2026 hold two older words
//   a flight: { at [ms], kite, pilot, wind [m/s], result, time [s], optimum [%] or null, energy [J], power [W], best [W], cycles, highest [m], force [N] }
const KEY = "awesim-log", VERSION = 1, KEEP = 100;
let unsaved = null;                                    // the list when the browser won't store it: kept until the page closes

export function flights() {
  if (unsaved) return unsaved;
  try {
    const log = JSON.parse(localStorage.getItem(KEY));
    return log?.v === VERSION && Array.isArray(log.flights) ? log.flights : [];
  } catch (e) { return []; }                           // storage off, or not ours
}
export function addFlight(f, makeRoom = () => false) {
  const list = [f, ...flights()].slice(0, KEEP);       // read again each time: another tab may have added one
  // storage full: other things first, then the oldest half goes, until it fits
  for (let n = list.length; n >= 1; n = makeRoom() ? n : Math.floor(n / 2)) {
    try { localStorage.setItem(KEY, JSON.stringify({ v: VERSION, flights: list.slice(0, n) })); unsaved = null; return true; } catch (e) { /* full, or off */ }
  }
  unsaved = list;
  return false;
}
export function removeFlight(at) {
  const list = flights().filter((f) => f.at !== at);
  if (unsaved) { unsaved = list; return; }
  try { localStorage.setItem(KEY, JSON.stringify({ v: VERSION, flights: list })); } catch (e) { /* storage off */ }
}
export function clearFlights() {
  unsaved = null;
  try { localStorage.removeItem(KEY); } catch (e) { /* storage off */ }
}
export const statusWord = (result) => ({ "Run complete": "Complete", "Crash report": "Crashed" })[result] ?? result;
export function flightDate(ms, now = new Date()) {
  const d = new Date(ms), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((day(now) - day(d)) / 864e5), clock = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (ago === 0 || ago === 1) return `${ago ? "Yesterday" : "Today"} ${clock}`;
  const date = `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? `${date} ${clock}` : `${date} ${d.getFullYear()}`;
}
