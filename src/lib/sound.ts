// Sound for the journey, made in the browser with no audio files: two propellers, cabin air and mountain wind.
// It follows the scroll position, and nothing is created until someone presses the Sound button.
import { clamp, ease, lerp, span } from './maths';
import { craft } from './store';
import { getSeat } from './seat';
import { getWeather } from './weather';

/** What should be heard at one moment. Levels run 0 to 1. */
export interface Mix { engine: number; /** 0 idling, 1 full power */ power: number; /** how clearly the engines are heard: 0 far away or behind a wall, 1 close */ clear: number; pan: number; cabin: number; wind: number; /** 0 soft air, 1 a high ridge */ gale: number; /** how open this place is to the rain */ open: number }
const QUIET: Mix = { engine: 0, power: 0.6, clear: 0.3, pan: 0, cabin: 0, wind: 0, gale: 0, open: 0 };
export interface Places { H: number; sky: number; arrive: number; cabin: number; everest: number; aircraft: number; seat: number; takeoff: number; routes: number }

/** The mix for a scroll position. It mirrors the shots in director.ts. */
export function mixAt(y: number, L: Places, seatRow = 5, part = 'all'): Mix {
  const { H } = L, m = { ...QUIET };
  if (L.routes < H * 3) return { ...m, wind: 0.3 * (1 - span(y, 0, H)), open: 1 - span(y, 0, H) }; // the page without 3D
  if (y < L.arrive) {
    const u = span(y, L.sky, L.arrive), q = span(u, 0, 0.36), hero = 1 - span(y, 0, H * 0.8), fly = 1 - Math.pow(1 - span(q, 0.28, 1), 2.2), land = ease(span(u, 0.44, 0.92)), low = span(u, 0.40, 0.50);
    const by = { engine: lerp(0.55 * hero, 0.72, fly), power: 0.82, clear: lerp(0.3, 0.72, fly), pan: lerp(-0.75, 0, Math.max(fly, hero)), wind: lerp(0.34, 0.2, fly), gale: 0.15 };
    return { ...m, engine: lerp(by.engine, 0.42, land), power: lerp(by.power, 0.18, land), clear: lerp(by.clear, 0.6, land), pan: by.pan * (1 - land), wind: lerp(by.wind, 0.08, land), gale: 0.15 * (1 - land), open: Math.max(hero, low) };
  }
  if (y < L.cabin) { const v = span(y, L.arrive, L.cabin), near = ease(span(v, 0, 0.5)), into = ease(span(v, 0.72, 0.98)); return { ...m, engine: lerp(lerp(0.42, 0.72, near), 0.58, into), power: lerp(0.18, 0.5, into), clear: lerp(lerp(0.6, 0.95, near), 0.16, into), cabin: 0.75 * into, wind: 0.08 * (1 - into), open: lerp(1, 0.22, into) }; }
  if (y < L.everest) { const q = span(y, L.cabin, L.everest), out = ease(span(q, 0.84, 1)); return { ...m, engine: lerp(0.6, 0.05, out), power: lerp(0.5, 0.8, span(q, 0, 0.3)), clear: 0.16, cabin: 0.8 * (1 - out), wind: 0.42 * out, gale: 0.35 * out, open: 0.22 * (1 - span(q, 0, 0.5)) }; }
  if (y < L.seat - H * 0.5) {
    const p = span(y, L.everest, L.aircraft - H), c = ease(span(y, L.aircraft - H, L.aircraft - H * 0.1)), v = span(y, L.aircraft - H * 0.1, L.seat - H), leave = ease(span(y, L.seat - H * 0.9, L.seat - H * 0.56));
    // the propellers turn slowly for the close-up, then wind up to speed as the camera pulls back
    const slow = part === 'props' || (part === 'all' && v < 0.42), up = part === 'props' ? 0 : slow ? 0 : part === 'all' ? ease(span(v, 0.42, 0.62)) : 1;
    return { ...m, engine: c * lerp(lerp(0.34, 0.8, up), 0.55, leave), power: lerp(0.02, 0.85, up), clear: lerp(part === 'wing' || part === 'props' ? 0.95 : 0.8, 0.16, leave), wind: lerp(lerp(0.42, 0.78, ease(p)), part === 'gear' ? 0.42 : 0.24, c) * (1 - leave), gale: lerp(lerp(0.35, 1, p), 0.3, c), cabin: 0.7 * leave };
  }
  if (y < L.takeoff - H * 0.5) { const near = Math.exp(-(((seatRow - 5) / 3.5) ** 2)), out = ease(span(y, L.takeoff - H, L.takeoff - H * 0.55)); return { ...m, engine: lerp(0.5, 0.78, near) * (1 - out), power: 0.82, clear: 0.14 + 0.07 * near, cabin: 0.78 * (1 - out), wind: 0.1 * out }; }
  const t = span(span(y, L.takeoff - H * 0.5, L.routes - H), 0.16, 1), x = lerp(-46, 34, span(t, 0, 0.26)) + 620 * Math.pow(span(t, 0.2, 1), 1.7), h = lerp(3.6, 6.2, span(t, 0, 0.26)) + 330 * Math.pow(span(t, 0.2, 1), 1.9), d = Math.hypot(x, h, 9), gone = 1 - span(y, L.routes - H, L.routes - H * 0.2), come = span(t, 0, 0.07);
  return { ...m, engine: gone * come * clamp(Math.pow(15 / d, 0.7)), power: 1 - 0.16 * x / d, clear: clamp(1.1 - d / 330, 0.08, 1), wind: 0.13 * gone, gale: 0.05, open: gone * span(y, L.takeoff - H * 0.45, L.takeoff - H * 0.1) }; // power falls as it passes, the way a passing engine drops in pitch
}

const loop = (ctx: BaseAudioContext, secs: number, make: (out: Float32Array) => void) => { // noise that repeats without a click: the end fades into the start
  const n = Math.round(ctx.sampleRate * secs), f = Math.round(ctx.sampleRate * 0.5), raw = new Float32Array(n + f); make(raw); const b = ctx.createBuffer(1, n, ctx.sampleRate), o = b.getChannelData(0); let e = 0;
  for (let i = 0; i < n; i++) { const k = i < f ? i / f : 1; o[i] = raw[i] * Math.sqrt(k) + (i < f ? raw[n + i] * Math.sqrt(1 - k) : 0); e += o[i] * o[i]; } const g = 0.25 / Math.sqrt(e / n); for (let i = 0; i < n; i++) o[i] *= g; return b;
};
const brown = (o: Float32Array) => { let v = 0; for (let i = 0; i < o.length; i++) o[i] = v = (v + 0.02 * (Math.random() * 2 - 1)) / 1.02; };
const pink = (o: Float32Array) => { let a = 0, b = 0, c = 0; for (let i = 0; i < o.length; i++) { const w = Math.random() * 2 - 1; a = 0.99765 * a + w * 0.099; b = 0.963 * b + w * 0.2965; c = 0.57 * c + w * 1.0527; o[i] = a + b + c + w * 0.1848; } };

/** Every sound source, always running; `set` only moves levels, filters and pitch. */
export class Voices {
  private ctx: BaseAudioContext; readonly out: GainNode; private p: Record<'eng' | 'lowpass' | 'pan' | 'wash' | 'washCut' | 'whine' | 'cab' | 'vent' | 'wind' | 'ridge' | 'body' | 'rain' | 'rainCut', AudioParam>; private pitch: [AudioParam, number][] = [];
  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx; const gain = (v: number, to?: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }, filter = (type: BiquadFilterType, f: number, q: number, to: AudioNode) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
    const osc = (f: number, to: AudioNode | AudioParam, wave?: PeriodicWave) => { const o = ctx.createOscillator(); o.frequency.value = f; if (wave) o.setPeriodicWave(wave); o.connect(to as AudioNode); o.start(); return o; }, noise = (b: AudioBuffer, at: number, to: AudioNode) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(to); s.start(0, at); };
    const B = loop(ctx, 7, brown), P = loop(ctx, 5, pink); this.out = gain(1); const rumble = filter('highpass', 48, 0.5, this.out);
    // --- propellers. Six blades at about 1,000 turns a minute beat the air some 100 times a second; the two engines are a hair apart, which gives the slow throb of a turboprop.
    const pan = ctx.createStereoPanner(); pan.connect(rumble); const eng = gain(0, pan), low = filter('lowpass', 900, 0.4, eng), n = 15, wave = ctx.createPeriodicWave(new Float32Array(n), Float32Array.from({ length: n }, (_, i) => i ? Math.pow(i, -0.95) * (i % 2 ? 1 : 0.8) : 0));
    for (const [d, side] of [[0, -0.35], [0.43, 0.35]]) { const s = ctx.createStereoPanner(); s.pan.value = side; s.connect(low); const g = gain(0.34, s), o = osc(98 + d, g, wave); this.pitch.push([o.frequency, 1 + d / 98]); const sway = gain(0.05, undefined); sway.connect(g.gain); this.pitch.push([osc(16.3 + d, sway).frequency, 1 / 6]); } // the uneven blade that comes round once a turn
    const wash = gain(0, eng), washCut = filter('lowpass', 1400, 0.3, wash), chop = gain(0.75, washCut), beat = gain(0.3); beat.connect(chop.gain); this.pitch.push([osc(98.2, beat).frequency, 1]); noise(P, 0, chop); // air thrown back, chopped by the blades
    const whine = gain(0, eng), thin = filter('bandpass', 2350, 9, whine); noise(P, 2.1, thin); // the turbine
    // --- cabin: air round the skin and out of the vents
    const cab = gain(0, rumble); noise(B, 0, filter('lowpass', 420, 0.3, cab)); const vent = gain(0, this.out); noise(P, 1.3, filter('bandpass', 760, 0.5, vent));
    // --- wind: three bands of air that rise and fall out of step, left and right
    const wind = gain(0, rumble), body = gain(0.7, wind), ridge = gain(0, wind); noise(B, 3, filter('lowpass', 330, 0.5, body));
    for (const [f, q, sway, speed, side, from] of [[430, 1.3, 190, 0.073, -0.55, 0.4], [640, 2.0, 270, 0.113, 0.6, 2.7], [1020, 3.2, 380, 0.167, 0.1, 4.1]]) {
      const s = ctx.createStereoPanner(); s.pan.value = side; s.connect(ridge); const g = gain(0.62, s), b = filter('bandpass', f, q, g); noise(P, from, b); const a = gain(sway); a.connect(b.frequency); osc(speed, a); const k = gain(0.42); k.connect(g.gain); osc(speed * 1.37, k); const k2 = gain(0.16); k2.connect(g.gain); osc(speed * 3.9, k2);
    }
    // --- rain: a broad hiss, and a lower patter under it
    const rain = gain(0, this.out), rainCut = filter('lowpass', 7000, 0.3, rain); noise(P, 0.9, filter('highpass', 1100, 0.4, gain(1.5, rainCut))); noise(P, 3.3, filter('bandpass', 480, 0.7, gain(0.5, rainCut)));
    this.p = { eng: eng.gain, lowpass: low.frequency, pan: pan.pan, wash: wash.gain, washCut: washCut.frequency, whine: whine.gain, cab: cab.gain, vent: vent.gain, wind: wind.gain, ridge: ridge.gain, body: body.gain, rain: rain.gain, rainCut: rainCut.frequency };
  }
  /** Moves towards a mix; `ease` is how long that takes, in seconds. */
  set(m: Mix, ease = 0.22, at = this.ctx.currentTime, rain = 0) {
    const go = (p: AudioParam, v: number) => p.setTargetAtTime(v, at, ease), q = this.p, turn = lerp(56, 102, m.power);
    go(q.eng, m.engine * 0.62); go(q.lowpass, 130 * Math.pow(22, m.clear)); go(q.pan, m.pan); go(q.wash, 0.95 * m.clear * lerp(0.35, 1, m.power)); go(q.washCut, lerp(300, 2300, m.clear)); go(q.whine, 0.9 * m.clear * m.clear * lerp(0.25, 1, m.power));
    for (const [p, k] of this.pitch) go(p, turn * k); go(q.cab, m.cabin * 0.34); go(q.vent, m.cabin * 0.17); go(q.wind, m.wind); go(q.ridge, lerp(0.4, 1.3, m.gale)); go(q.body, lerp(0.42, 0.5, m.gale)); go(q.rain, rain * m.open * 0.55); go(q.rainCut, lerp(900, 9000, m.open * m.open));
  }
  /** The soft two-note cabin chime. */
  chime(at = this.ctx.currentTime) { for (const [f, d] of [[659.3, 0], [523.3, 0.55]]) for (const [k, v] of [[1, 0.055], [2, 0.012], [3.01, 0.004]]) { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.frequency.value = f * k; g.gain.setValueAtTime(0, at + d); g.gain.linearRampToValueAtTime(v, at + d + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + d + 1.5 / k); o.connect(g); g.connect(this.out); o.start(at + d); o.stop(at + d + 1.6); } }
}

let ctx: AudioContext | undefined, voices: Voices | undefined, main: GainNode, on = false, clock = 0, rest = 0, was = 0, rung = -1e9; const fans = new Set<() => void>();
export const canPlay = typeof AudioContext !== 'undefined';
export const soundOn = () => on;
export const watchSound = (f: () => void) => { fans.add(f); return () => void fans.delete(f); };
const top = (id: string) => (document.getElementById(id)?.getBoundingClientRect().top ?? 0) + scrollY;
const places = (): Places => ({ H: innerHeight, sky: top('sky-run'), arrive: top('arrive'), cabin: top('cabin'), everest: top('everest'), aircraft: top('aircraft'), seat: top('seat'), takeoff: top('takeoff'), routes: top('routes') });
let map: Places | undefined, mapped = 0; // where the sections are, looked up again once a second
const listen = (ease?: number) => { if (!voices || !ctx) return; if (!map || performance.now() - mapped > 1000) { map = places(); mapped = performance.now(); } const L = map, y = scrollY, door = L.cabin + (L.everest - L.cabin) * 0.05; voices.set(mixAt(y, L, getSeat().row, craft.part), ease, undefined, getWeather().rain); if (was < door && y >= door && y < L.everest && performance.now() - rung > 20000) { rung = performance.now(); voices.chime(ctx.currentTime + 0.35); } was = y; };
const wake = () => { if (!ctx || !on) return; if (document.hidden) void ctx.suspend(); else void ctx.resume(); };

/** Turns sound on or off. Must be called from a click or key press, because browsers keep pages silent until then. */
export function setSound(v: boolean) {
  if (v === on || !canPlay) return; on = v; clearTimeout(rest); clearInterval(clock);
  if (v) {
    if (!ctx) { ctx = new AudioContext(); voices = new Voices(ctx); main = ctx.createGain(); main.gain.value = 0; const cap = ctx.createDynamicsCompressor(); cap.threshold.value = -14; cap.ratio.value = 5; cap.attack.value = 0.01; cap.release.value = 0.3; voices.out.connect(cap); cap.connect(main); main.connect(ctx.destination); document.addEventListener('visibilitychange', wake); }
    void ctx.resume(); was = scrollY; listen(0.01); main.gain.cancelScheduledValues(ctx.currentTime); main.gain.setTargetAtTime(0.85, ctx.currentTime, 0.45); clock = window.setInterval(() => listen(), 60);
  } else if (ctx) { main.gain.cancelScheduledValues(ctx.currentTime); main.gain.setTargetAtTime(0, ctx.currentTime, 0.12); rest = window.setTimeout(() => void ctx?.suspend(), 800); }
  fans.forEach((f) => f());
}
