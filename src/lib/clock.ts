// What time it is in Nepal, how high the sun stands over Kathmandu, and so which light the site is in.
// Nepal is 5 hours 45 minutes ahead of UTC all year, so this is right wherever the visitor is.
import { clamp } from './maths';

export type Look = 'dawn' | 'day' | 'dusk' | 'night';
export type Choice = 'now' | Look;
const LAT = 27.7, LON = 85.32, AHEAD = 345, D = Math.PI / 180;
/** The sun's height in degrees, for a moment in time. Good to about a quarter of a degree. */
export function sunHeight(ms: number, lat = LAT, lon = LON) {
  const n = ms / 864e5 - 10957.5, g = (357.528 + 0.9856003 * n) * D, q = 280.46 + 0.9856474 * n, l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D, e = 23.439 * D; // days since 1 January 2000, noon
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l)), sidereal = (280.46062 + 360.98564737 * n + lon) * D, h = sidereal - ra;
  return Math.asin(Math.sin(lat * D) * Math.sin(dec) + Math.cos(lat * D) * Math.cos(dec) * Math.cos(h)) / D;
}
const pad = (n: number) => String(n).padStart(2, '0');
// ?time=21:30 shows the site as it would be at that time today; ?time=night (or dawn, day, dusk) picks a light
const asked = new URLSearchParams(location.search).get('time') ?? '', forced = /^(\d{1,2}):(\d{2})$/.exec(asked);
const moment = () => { const now = Date.now(); if (!forced) return now; const local = now + AHEAD * 6e4; return Math.floor(local / 864e5) * 864e5 + (+forced[1] * 60 + +forced[2] - AHEAD) * 6e4; };

export interface Sky { look: Look; /** 0 to 1, and together 1 */ gold: number; day: number; night: number; /** 21:30 */ time: string; choice: Choice }
const smooth = (x: number, a: number, b: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const PICK: Record<Look, [number, number, number]> = { dawn: [1, 0, 0], day: [0, 1, 0], dusk: [1, 0, 0], night: [0, 0, 1] };
let choice: Choice = asked in PICK ? asked as Look : 'now', sky = read(), key = ''; const fans = new Set<() => void>();
function read(): Sky {
  const ms = moment(), t = new Date(ms + AHEAD * 6e4), time = `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
  if (choice !== 'now') { const [gold, day, night] = PICK[choice]; return { look: choice, gold, day, night, time, choice }; }
  const h = sunHeight(ms), night = 1 - smooth(h, -9, -3), day = smooth(h, 5, 14), gold = 1 - night - day; // night ends as the first light comes, and full day starts an hour or so after sunrise
  return { look: night > 0.5 ? 'night' : day > 0.5 ? 'day' : t.getUTCHours() < 12 ? 'dawn' : 'dusk', gold, day, night, time, choice };
}
function check() { const s = read(), k = `${s.look} ${s.time} ${s.choice}`; if (k === key) return; key = k; sky = s; document.documentElement.dataset.sky = s.look; fans.forEach((f) => f()); }
check(); setInterval(check, 5000); document.addEventListener('visibilitychange', check);

export const getSky = () => sky;
export const watchSky = (f: () => void) => { fans.add(f); return () => void fans.delete(f); };
/** See the site in another light, or go back to the real time. */
export const setChoice = (c: Choice) => { choice = c; check(); };
/** Which set of pictures and films goes with a light: sunrise and sunset share one. */
export const suffix = (l: Look) => (l === 'day' ? '_day' : l === 'night' ? '_night' : '');
