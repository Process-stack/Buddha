// Which mountains a given seat really sees: the route on the map, the height of the aircraft, the ridges in between and the curve of the Earth.
import { RANGE, type Peak, type Route } from '../data/flights';
import { clamp, lerp } from './maths';

export const ROWS = 17, PITCH = 0.765;
export const SKIN_WIN = 4.762; // where the camera goes in, seen from outside: real cabin windows sit closer together than the seats, so the nearest one is a hand's width aft
export interface Seat { row: number; side: 'left' | 'right'; aisle: boolean; /** How far along the route, 0 to 1. Null means the best moment. */ at: number | null }
export interface Spot { lon: number; lat: number; /** km above sea level */ h: number; /** degrees from north */ heading: number }
export interface Sight { peak: Peak; km: number; /** degrees from straight out of the window, towards the nose positive */ off: number; /** degrees above the horizontal */ up: number }

const KX = 98.29, KZ = 110.85, DEG = 180 / Math.PI;
/** Twice the radius of the Earth in km, a sixth larger because air bends light downwards. */
export const CURVE = 2 * 6371 * 7 / 6;
/** Our assumption, not the airline's figures: short hops stay lower. km above sea level. */
const cruise = (km: number) => (km < 110 ? 3.35 : km < 190 ? 3.8 : km < 330 ? 4.9 : 5.5);

/** Heights are drawn a fifth taller than life in the seat view. */
export const TALL = 1.2;
export type Ground = (lon: number, lat: number) => number;
let ground: Ground | null = null, version = 0; const watchers = new Set<() => void>();
/** The scene hands over the real heights once the range has loaded. Until then ridges are ignored. */
export const setGround = (g: Ground | null) => { ground = g; version++; cache.clear(); watchers.forEach((f) => f()); };
export const watchGround = (f: () => void) => { watchers.add(f); return () => void watchers.delete(f); };
export const groundVersion = () => version;

export function spot(r: Route, s: number): Spot {
  const lon = lerp(r.a.lon, r.b.lon, s), lat = lerp(r.a.lat, r.b.lat, s), g = (a: number, b: number) => ground?.(a, b) ?? 0.5;
  const top = cruise(r.km), from = g(r.a.lon, r.a.lat) + s * r.km * 0.055, to = g(r.b.lon, r.b.lat) + (1 - s) * r.km * 0.05; let h = Math.min(top, from, to);
  for (let i = -3; i <= 3; i++) { const t = clamp(s + i * 2 / r.km); h = Math.max(h, g(lerp(r.a.lon, r.b.lon, t), lerp(r.a.lat, r.b.lat, t)) + 0.5 * clamp(Math.min(s, 1 - s) * r.km / 6)); }
  return { lon, lat, h, heading: Math.atan2((r.b.lon - r.a.lon) * KX, (r.b.lat - r.a.lat) * KZ) * DEG };
}
/** The part of the route worth showing: clear of the two airports, and inside the area we have terrain for. */
export function stretch(r: Route): [number, number] {
  const edge = Math.min(0.3, 9 / r.km); let a = edge, b = 1 - edge; const S = 26.35;
  if (r.a.lat < S) a = Math.max(a, (S - r.a.lat) / (r.b.lat - r.a.lat)); if (r.b.lat < S) b = Math.min(b, (S - r.a.lat) / (r.b.lat - r.a.lat)); return [a, b];
}
function blocked(p: Spot, peak: Peak, top: number, km: number) { // does a nearer ridge stand in the way?
  if (!ground) return false; const n = Math.min(160, Math.ceil(km / 0.7));
  for (let i = 3; i < n - 3; i++) { const t = i / n, d = km * t; if (ground(lerp(p.lon, peak.lon, t), lerp(p.lat, peak.lat, t)) - d * d / CURVE > lerp(p.h, top, t) + 0.10) return true; } return false;
}
/** The passenger's eye in the aircraft's own metres: x forward, y up, z right. */
export const eyeOf = (q: Pick<Seat, 'row' | 'side' | 'aisle'>): [number, number, number] => [7.28 - PITCH * q.row + (q.aisle ? -0.02 : 0.005), q.aisle ? 0.37 : 0.325, (q.side === 'left' ? -1 : 1) * (q.aisle ? 0.62 : 0.98)];
export type Screen = (eye: [number, number, number], dir: [number, number, number]) => boolean;
let screen: Screen | null = null;
/** The scene hands over the modelled wing and engines, so a summit behind them does not count as seen. */
export const setScreen = (f: Screen | null) => { screen = f; version++; watchers.forEach((w) => w()); };
/** Degrees either side of straight out that you can see: cheek by the glass, or from the aisle. */
export const reach = (aisle: boolean) => (aisle ? 19 : 52);
export function sights(r: Route, q: Pick<Seat, 'side' | 'aisle'> & { row?: number }, s: number, wide = false): Sight[] {
  const { side, aisle, row } = q, hand = side === 'left' ? -1 : 1, eye = row ? eyeOf({ row, side, aisle }) : null, p = spot(r, s), out = p.heading + (side === 'left' ? -90 : 90), list: Sight[] = [];
  for (const peak of RANGE) {
    const x = (peak.lon - p.lon) * KX, z = (peak.lat - p.lat) * KZ, km = Math.hypot(x, z), top = +peak.m.replace(/,/g, '') / 1000 - km * km / CURVE; let a = Math.atan2(x, z) * DEG - out; a = ((a + 540) % 360) - 180;
    if (Math.abs(a) > reach(aisle && !wide) || km > 190 || blocked(p, peak, top, km)) continue;
    const off = -a * hand, up = Math.atan2(top - p.h, km) * DEG; if (eye && screen?.(eye, [Math.sin(off / DEG), Math.tan(up / DEG) * TALL, Math.cos(off / DEG) * hand])) continue;
    list.push({ peak, km, off, up });
  }
  return list.sort((a, b) => +!!b.peak.top - +!!a.peak.top || b.up - a.up);
}
/** How much mountain stands above the foothills, in degrees, with the three biggest counting most. */
const worth = (l: Sight[]) => l.map((q) => Math.atan2(+q.peak.m.replace(/,/g, '') / 1000 - 4.2, q.km) * DEG * (1 - Math.abs(q.off) / 80) * (q.peak.top ? 1.5 : 1)).sort((a, b) => b - a).reduce((n, v, i) => n + v * (i < 3 ? 1 : 0.35), 0);
const cache = new Map<string, number>();
/** The moment with the most mountain in the window, on the mountain side of the aircraft. */
export function bestMoment(r: Route): number {
  const k = `${r.from}-${r.to}`, had = cache.get(k); if (had !== undefined) return had; const edge = stretch(r), away = r.a.abroad || r.b.abroad, a = Math.max(edge[0], away ? 0.06 : 0.24), b = Math.min(edge[1], away ? 0.94 : 0.76); let best = clamp(0.5, a, b), top = -1;
  for (let i = 0; i <= 24; i++) { const s = lerp(a, b, i / 24), w = worth(sights(r, { side: r.side, aisle: false }, s)); if (w > top) { top = w; best = s; } } cache.set(k, best); return best;
}
export const clockOf = (r: Route, s: number) => Math.round(r.f.minutes * s);

let seat: Seat = { row: 13, side: 'left', aisle: false, at: null }, since = 0; const fans = new Set<() => void>();
export const getSeat = () => seat;
export const seatSince = () => since;
export const watchSeat = (f: () => void) => { fans.add(f); return () => void fans.delete(f); };
export const setSeat = (s: Partial<Seat>) => { seat = { ...seat, ...s }; since = performance.now(); gaze.yaw = gaze.pitch = 0; fans.forEach((f) => f()); };
/** Where the passenger has turned their head by dragging, in radians. */
export const gaze = { yaw: 0, pitch: 0 };

