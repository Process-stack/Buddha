// The weather in Kathmandu now, from Open-Meteo (free for non-commercial use, no key; CC BY 4.0, credited in the footer).
// If it cannot be reached the site simply keeps its usual fair weather.
import { clamp } from './maths';

export type Kind = 'clear' | 'cloudy' | 'rain' | 'fog' | 'snow';
export type WeatherChoice = 'now' | Kind;
export interface Weather { kind: Kind; /** all 0 to 1 */ cloud: number; rain: number; snow: number; fog: number; /** km/h */ wind: number; /** degrees Celsius, when it is a real reading */ temp?: number; /** in words */ say: string; choice: WeatherChoice; /** a real reading has come in */ live: boolean }
type Reading = Omit<Weather, 'choice' | 'live'>;

const SAMPLES: Record<Kind, Reading> = {
  clear: { kind: 'clear', cloud: 0.1, rain: 0, snow: 0, fog: 0, wind: 4, say: 'clear' }, cloudy: { kind: 'cloudy', cloud: 1, rain: 0, snow: 0, fog: 0.08, wind: 9, say: 'cloudy' },
  rain: { kind: 'rain', cloud: 1, rain: 0.75, snow: 0, fog: 0.22, wind: 14, say: 'rain' }, fog: { kind: 'fog', cloud: 0.8, rain: 0, snow: 0, fog: 1, wind: 2, say: 'fog' }, snow: { kind: 'snow', cloud: 1, rain: 0, snow: 0.7, fog: 0.35, wind: 7, say: 'snow' },
};
const FAIR: Reading = { kind: 'clear', cloud: 0.4, rain: 0, snow: 0, fog: 0, wind: 6, say: '' };
/** WMO weather codes, as Open-Meteo uses them. */
const CODES: [number[], Kind, string, number][] = [
  [[0], 'clear', 'clear', 0], [[1], 'clear', 'mostly clear', 0], [[2], 'clear', 'partly cloudy', 0], [[3], 'cloudy', 'cloudy', 0], [[45, 48], 'fog', 'fog', 0],
  [[51, 53, 55, 56, 57], 'rain', 'drizzle', 0.3], [[61, 66, 80], 'rain', 'light rain', 0.45], [[63, 81], 'rain', 'rain', 0.7], [[65, 67, 82], 'rain', 'heavy rain', 1], [[95, 96, 99], 'rain', 'thunderstorm', 1], [[71, 77, 85], 'snow', 'light snow', 0.45], [[73], 'snow', 'snow', 0.7], [[75, 86], 'snow', 'heavy snow', 1],
];
interface Answer { current?: { temperature_2m?: number; weather_code?: number; cloud_cover?: number; visibility?: number; wind_speed_10m?: number } }
/** Turns an answer from the service into what the site needs, or null if it makes no sense. */
export function understand(a: Answer): Reading | null {
  const c = a?.current, hit = CODES.find((k) => k[0].includes(Number(c?.weather_code))); if (!c || !hit) return null; const [, kind, say, wet] = hit, num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const cloud = kind === 'clear' ? clamp(num(c.cloud_cover, 30) / 100, 0, 0.7) : kind === 'fog' ? 0.8 : 1, haze = kind === 'fog' ? 1 : clamp((6000 - num(c.visibility, 2e4)) / 6000, 0, 0.6), t = num(c.temperature_2m, NaN);
  return { kind, say, cloud, rain: kind === 'rain' ? wet : 0, snow: kind === 'snow' ? wet : 0, fog: Math.max(haze, kind === 'rain' ? 0.12 + wet * 0.14 : kind === 'snow' ? 0.35 : 0), wind: clamp(num(c.wind_speed_10m, 6), 0, 60), temp: Number.isNaN(t) ? undefined : Math.round(t) };
}

const ASK = 'https://api.open-meteo.com/v1/forecast?latitude=27.7&longitude=85.32&current=temperature_2m,weather_code,cloud_cover,visibility,wind_speed_10m', KEY = 'kathmandu-weather', FRESH = 15 * 6e4;
const asked = new URLSearchParams(location.search).get('weather') ?? ''; // ?weather=rain shows one kind of weather
let choice: WeatherChoice = asked in SAMPLES ? (asked as Kind) : 'now', real: Reading | null = null, at = 0, busy = false, now: Weather, key = ''; const fans = new Set<() => void>();
function settle() {
  const w: Weather = { ...(choice === 'now' ? real ?? FAIR : SAMPLES[choice]), choice, live: !!real }, k = JSON.stringify(w); if (k === key) return; key = k; now = w; document.documentElement.dataset.weather = w.kind; fans.forEach((f) => f());
}
async function ask() {
  if (busy || document.hidden || Date.now() - at < FRESH) return; busy = true;
  try { const stop = new AbortController(), t = setTimeout(() => stop.abort(), 8000), r = await fetch(ASK, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); clearTimeout(t); const w = r.ok ? understand(await r.json()) : null; if (w) { real = w; at = Date.now(); try { sessionStorage.setItem(KEY, JSON.stringify({ at, w })); } catch { /* private browsing */ } } else at = Date.now() - FRESH + 6e4; } catch { at = Date.now() - FRESH + 6e4; } // no answer: try again in a minute
  if (real && Date.now() - at > 2 * 36e5) real = null; busy = false; settle();
}
try { const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); if (s && Date.now() - s.at < FRESH) { real = s.w; at = s.at; } } catch { /* nothing kept */ }
settle(); void ask(); setInterval(() => void ask(), 6e4); document.addEventListener('visibilitychange', () => void ask());

export const getWeather = () => now;
export const watchWeather = (f: () => void) => { fans.add(f); return () => void fans.delete(f); };
/** See the site in another kind of weather, or go back to the real one. */
export const setWeather = (c: WeatherChoice) => { choice = c; settle(); };
