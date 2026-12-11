// New York time maths for the reel clock. Pure: no DOM.
const F = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23',
  hour: '2-digit', minute: '2-digit', second: '2-digit' });
export function nySeconds(d) {
  const p = Object.fromEntries(F.formatToParts(d).map((x) => [x.type, x.value]));
  return +p.hour * 3600 + +p.minute * 60 + +p.second;
}
// Seconds to 21:00 New York time, or null between 21:00 and midnight.
// ponytail: DST days off by an hour (wall-clock maths); use Temporal when Safari ships it.
export const toNine = (d) => { const s = nySeconds(d); return s < 75600 ? 75600 - s : null; };
export const hms = (s) => [s / 3600 | 0, (s / 60 | 0) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
