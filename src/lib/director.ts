// Decides, from the scroll position, where the camera and aircraft are and what the light is doing.
import * as THREE from 'three';
import { AIRPORTS } from '../data/flights';
import { LAT0, LON0, KX, KZ, wx, wz, type Range, type World } from '../scene/world';
import { craft, getRoute, routeSince, type Part } from './store';
import { clamp, damp, ease, lerp, span } from './maths';
import { quality } from './quality';

/** Scene light is scaled so sunlit snow and white paint stay under 1.0. Only lamps pass the bloom threshold of 1.1. */
export const RADIANCE = 0.27;
const C = (h: string, k = 1) => new THREE.Color(h).multiplyScalar(k * RADIANCE);
const sun = (az: number, el: number) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)); // az 0 = south, + = east
const MOODS = {
  golden: { zen: C('#1f5cc0', 1.15), hor: C('#ffc48e', 1.45), fog: C('#a9b0cc', 1.0), glow: C('#ff9d58', 1.0), sun: C('#ffbd86', 4.2), amb: C('#6d92d6', 0.8), dir: sun(1.0, 0.24), shade: [-9, -8], fogD: 0.0125, fogH: 1.5, dusk: 1 },
  map: { zen: C('#3b7fd0', 1.6), hor: C('#d3e3f7', 2.2), fog: C('#d3e3f7', 2.2), glow: C('#fff0d0', 0.3), sun: C('#fff1dc', 7.0), amb: C('#8fb0e0', 1.35), dir: sun(-1.25, 0.62), shade: [-9, -8], fogD: 0.00022, fogH: 3, dusk: 0.1 },
  morning: { zen: C('#1c5fb8', 1.15), hor: C('#cfe0f2', 1.35), fog: C('#a9c3e4', 1.2), glow: C('#ffd9a0', 0.7), sun: C('#ffeeda', 3.8), amb: C('#6f9ae0', 0.85), dir: sun(1.3, 0.36), shade: [-9, -8], fogD: 0.011, fogH: 2.1, dusk: 0.35 },
};
type Mood = keyof typeof MOODS;
const EX = { ground: 1.15, climb: 1.3, map: 3.4, view: 1.5 }; // vertical exaggeration per shot

export interface Shot {
  T: THREE.Vector3; D: number; az: number; el: number; fov: number; sx: number; sy: number; ex: number;
  P: THREE.Vector3; S: number; yaw: number; pitch: number; roll: number; show: boolean; cloud: number; map: number;
  throttle: number; gear: number; landing: number;
}
const shot = (): Shot => ({ T: new THREE.Vector3(), D: 1, az: 0, el: 0, fov: 25, sx: 0, sy: 0, ex: 1, P: new THREE.Vector3(), S: 0.001, yaw: 0, pitch: 0, roll: 0, show: true, cloud: 0, map: 0, throttle: 1, gear: 0, landing: 0 });

const PARTS: Record<Part, { az: number; el: number; D: number; at: [number, number, number] }> = {
  all: { az: 0.62, el: 0.1, D: 46, at: [0, 0.6, 0] }, wing: { az: 0.35, el: 0.62, D: 30, at: [0, 1, 2] }, props: { az: 1.0, el: 0.05, D: 15, at: [3.4, 0.9, 2.4] },
  cabin: { az: 0.3, el: 0.02, D: 15, at: [6.2, 0.3, 0.6] }, tail: { az: -0.72, el: 0.12, D: 21, at: [-11, 2.4, 0] }, gear: { az: 0.6, el: -0.03, D: 13, at: [0.6, -1.6, 1.2] },
};
export interface Layout { W: number; H: number; routes: number; climb: number; everest: number; stage: number; stageH: number; craft: number; end: number }
export type Chapter = 'ground' | 'climb' | 'map' | 'view' | 'craft';

export class Director {
  y = scrollY; flip = getRoute().side === 'left' ? 1 : 0; t = 0; L!: Layout; chapter: Chapter = 'ground'; p = 0; out = shot(); dusk = 1; mapOn = 0; groundY = 0; age = 9;
  private s = { ground: shot(), climb: shot(), map: shot(), view: shot(), craft: shot(), a: shot() };
  private goal = { x: -98, z: -25, D: 1230 }; private c = { ...PARTS.all, at: [...PARTS.all.at] }; private turn = 0; private gearDown = 0;
  private path: THREE.CatmullRomCurve3; private home: THREE.Vector3; curve?: THREE.QuadraticBezierCurve3; curveKey = '';
  constructor(private w: World) {
    this.path = new THREE.CatmullRomCurve3([[85.62, 27.72, 6.5], [86.32, 27.6, 6.7], [86.93, 27.66, 7.0]].map(([lo, la, h]) => new THREE.Vector3(wx(lo), h, wz(la))));
    const a = AIRPORTS.PKR; this.home = new THREE.Vector3(wx(a.lon), w.heightAt(a.lon, a.lat) + 0.03, wz(a.lat)); this.y = scrollY;
  }
  get narrow() { return this.L.W < 860; }
  private tall() { return Math.max(1, Math.pow(1.62 / (this.L.W / this.L.H), 0.86)); }

  // ---- shots
  private ground(u: number): Shot { // on the stand at Pokhara, Machapuchare behind
    const o = this.s.ground, f = ease(this.flip), n = this.narrow, idle = quality.still ? 0 : 1;
    o.ex = EX.ground; o.P.copy(this.home); o.P.y = this.home.y * o.ex + 0.00256; o.yaw = Math.PI * (1 - f); o.pitch = o.roll = 0;
    const roll = ease(span(u, 0.2, 0.62)), up = ease(span(u, 0.5, 1)); // take-off run, then rotate and climb away
    const way = -Math.cos(f * Math.PI); o.P.x += way * (roll * 0.16 + up * 0.5); o.P.y += up * 0.11; o.pitch = 0.15 * ease(span(u, 0.42, 0.62)) + Math.sin(this.t * 31) * 0.0003 * idle;
    o.T.copy(o.P); o.T.y += 0.0002; o.T.x -= way * 0.0012 * (1 - roll);
    o.D = lerp(0.052, 0.064, roll) * this.tall() * (n ? 0.86 : 1); o.fov = 25; o.az = lerp(lerp(-0.52, 0.52, f), lerp(-0.2, 0.2, f), roll); o.el = lerp(n ? -0.016 : 0.010, 0.03, roll);
    o.sx = n ? 0 : 0.17; o.sy = n ? 0.13 : 0.115; o.cloud = 0; o.map = 0; o.S = 0.001; o.show = true;
    o.throttle = 0.02 + 0.98 * ease(span(u, 0.02, 0.32)); o.gear = 1 - ease(span(u, 0.66, 0.95)); o.landing = 0.8 * (1 - span(u, 0.75, 1)); return o;
  }
  private climb(u: number): Shot { // up over the valley with the Annapurna range alongside
    const o = this.s.climb, f = ease(this.flip), way = -Math.cos(f * Math.PI), n = this.narrow, q = quality.still ? 0 : 1;
    o.ex = EX.climb; o.P.set(this.home.x + way * lerp(3, 9, u) + 2, lerp(3.7, 4.7, u) * o.ex, wz(28.17)); o.T.copy(o.P); o.D = 0.071 * this.tall() * (n ? 0.92 : 1); o.az = lerp(-0.5, 0.5, f); o.el = -0.03 + Math.sin(f * Math.PI) * 0.1;
    o.yaw = Math.PI * (1 - f); o.roll = Math.sin(f * Math.PI) * 0.4 + Math.sin(this.t * 0.5) * 0.012 * q; o.pitch = 0.07 + Math.sin(this.t * 0.37) * 0.006 * q;
    o.sx = n ? 0 : 0.15; o.sy = n ? 0.16 : 0.09; o.cloud = 0.95; o.throttle = 1; o.gear = 0; o.landing = 0; return o;
  }
  private map(dt: number): Shot {
    const o = this.s.map, r = getRoute(), n = this.narrow, key = `${r.from}-${r.to}`;
    if (key !== this.curveKey) { this.curveKey = key; this.curve = this.arc(r.from, r.to); }
    const a = [wx(r.a.lon), wz(r.a.lat)], b = [wx(r.b.lon), wz(r.b.lat)], d = Math.hypot(a[0] - b[0], a[1] - b[1]), far = r.a.abroad || r.b.abroad, lean = far ? 0.7 : n ? 0.55 : 0.1, g = this.goal;
    g.x = damp(g.x, lerp(-98, (a[0] + b[0]) / 2, lean), 2.2, dt); g.z = damp(g.z, lerp(-25, (a[1] + b[1]) / 2, lean), 2.2, dt); g.D = damp(g.D, far ? 1400 : 1230, 2.2, dt);
    o.ex = EX.map; o.T.set(g.x, 0, g.z); o.fov = 34; o.D = g.D * (n ? 1.9 : Math.max(1, 1.36 / ((this.L.W - Math.min(430, this.L.W * 0.38)) / this.L.H))); o.az = 0; o.el = 0.86; o.cloud = 0; o.map = 1; o.sx = n ? 0 : Math.min(0.17, 215 / this.L.W); o.sy = n ? 0.25 : -0.02; o.throttle = 1; o.gear = 0; o.landing = 0;
    const cyc = (this.age - 0.9) / (4 + d / 70), t = quality.still ? 0.55 : cyc < 0 ? 0 : cyc % 1, k = ease(clamp(t)); this.curve!.getPoint(k, o.P); const v = this.curve!.getTangent(Math.min(0.999, k)); o.yaw = Math.atan2(-v.z, v.x); o.pitch = Math.asin(v.y) * 0.8; o.roll = 0;
    o.S = 2.5 * (n ? 1.5 : 1) * Math.min(1, Math.max(0.02, Math.min(k, 1 - k) * 14)) * clamp(0.55 + d / 420, 0.6, 1.1); return o;
  }
  private view(p: number): Shot {
    const o = this.s.view, u = ease(span(p, 0, 0.86)) * 0.55 + span(p, 0, 0.86) * 0.45; this.path.getPointAt(clamp(u), o.T); o.ex = EX.view; o.T.y *= o.ex; o.fov = this.narrow ? 30 : 25; o.D = 0.075; o.el = -0.028; o.az = lerp(0.05, -0.02, u); o.sx = o.sy = 0; o.cloud = 0.95; o.map = 0;
    const e = 1 - Math.pow(1 - span(p, 0.87, 1), 2.2); o.show = p > 0.87; o.P.copy(o.T); o.P.x -= (1 - e) * 0.085; o.S = 0.001; o.yaw = 0; o.pitch = 0.02; o.roll = (1 - e) * 0.25; o.throttle = 1; o.gear = 0; o.landing = 0; return o;
  }
  private craftShot(dt: number): Shot {
    const o = this.s.craft, g = PARTS[craft.part], c = this.c; for (const k of ['az', 'el', 'D'] as const) c[k] = damp(c[k], g[k], 3.2, dt); c.at = c.at.map((a, i) => damp(a, g.at[i], 3.2, dt)); this.turn = damp(this.turn, craft.turn, 9, dt); this.gearDown = damp(this.gearDown, craft.part === 'gear' ? 1 : 0, 2.2, dt);
    this.path.getPointAt(1, o.P); o.ex = EX.view; o.P.y *= o.ex; o.T.set(o.P.x + c.at[0] * 0.001, o.P.y + c.at[1] * 0.001, o.P.z + c.at[2] * 0.001); o.S = 0.001; o.D = c.D * 0.00135 * (this.narrow ? this.tall() * 0.95 : 1); o.az = c.az; o.el = c.el; o.fov = 25; o.yaw = this.turn; o.pitch = 0.02; o.roll = 0;
    o.sx = this.narrow ? 0 : 215 / this.L.W; o.sy = this.narrow ? 0.25 : 0; o.cloud = 0.95; o.throttle = craft.part === 'props' ? 0.1 : 1; o.gear = this.gearDown; o.landing = this.gearDown * 0.7; o.show = true; o.map = 0; return o;
  }
  private blend(a: Shot, b: Shot, t: number, o: Shot): Shot {
    const lg = (x: number, y: number) => Math.exp(lerp(Math.log(x), Math.log(y), t)); o.D = lg(a.D, b.D); o.S = lg(a.S, b.S); const big = Math.abs(b.D - a.D) > 10, w = big ? clamp((o.D - a.D) / (b.D - a.D)) : t, k = big ? Math.pow(w, 0.7) : t;
    o.T.lerpVectors(a.T, b.T, k); o.P.lerpVectors(a.P, b.P, k); if (big) o.P.lerp(o.T, clamp((1 - t) * 0.999 * (1 - t * t)));
    for (const q of ['az', 'el', 'fov', 'sx', 'sy', 'ex', 'pitch', 'roll', 'map', 'throttle', 'gear', 'landing'] as const) o[q] = lerp(a[q], b[q], t);
    let dy = (b.yaw - a.yaw) % (Math.PI * 2); if (dy > Math.PI) dy -= Math.PI * 2; if (dy < -Math.PI) dy += Math.PI * 2; o.yaw = a.yaw + dy * t; o.cloud = lerp(a.cloud, b.cloud, big ? clamp(t * 1.8) : t); o.show = a.show || b.show; return o;
  }

  point(c: string) { const a = AIRPORTS[c]; return new THREE.Vector3(wx(a.lon), this.w.heightAt(a.lon, a.lat) * EX.map + 0.6, wz(a.lat)); }
  arc(a: string, b: string) { const p = this.point(a), q = this.point(b), m = p.clone().add(q).multiplyScalar(0.5); m.y = Math.max(p.y, q.y) + 8 + p.distanceTo(q) * 0.3; return new THREE.QuadraticBezierCurve3(p, m, q); }

  private mood(a: Mood, b: Mood, t: number, pick: number) {
    const A = MOODS[a], B = MOODS[b], U = this.w.U; for (const [u, k] of [['uZenith', 'zen'], ['uHorizon', 'hor'], ['uFog', 'fog'], ['uGlow', 'glow'], ['uSunCol', 'sun'], ['uAmb', 'amb']] as const) U[u].value.lerpColors(A[k], B[k], t);
    U.uSunDir.value.lerpVectors(A.dir, B.dir, t).normalize(); U.uShade.value.set(lerp(A.shade[0], B.shade[0], t), lerp(A.shade[1], B.shade[1], t)); U.uFogD.value = Math.exp(lerp(Math.log(A.fogD), Math.log(B.fogD), t)); U.uFogH.value = lerp(A.fogH, B.fogH, t); U.uSunPick.value = pick; this.dusk = lerp(A.dusk, B.dusk, t);
  }

  /** Works out this frame's shot. Returns null when the page below covers the scene. */
  step(dt: number): Shot | null {
    const { L } = this; this.t += dt; this.age = (performance.now() - routeSince()) / 1000 + (routeSince() ? 0 : 9);
    this.y = quality.still || Math.abs(scrollY - this.y) > L.H * 2.5 ? scrollY : damp(this.y, scrollY, 11, dt); const y = this.y;
    this.flip = clamp(this.flip + (getRoute().side === 'left' ? 1 : -1) * (quality.still ? 1 : dt / 2.6)); if (y > L.end + 4) return null;
    let o: Shot;
    if (y < L.everest) {
      this.w.use('annapurna' satisfies Range); const g = clamp(y / Math.max(1, L.climb)), c = span(y, L.climb * 0.86, L.climb * 1.2), m = span(y, L.routes - L.H * 1.05, L.routes);
      const air = c <= 0 ? this.ground(g) : c >= 1 ? this.climb(span(y, L.climb, L.routes)) : this.blend(this.ground(g), this.climb(span(y, L.climb, L.routes)), ease(c), this.s.a);
      const e = ease(m); o = m <= 0 ? air : m >= 1 ? this.map(dt) : this.blend(air, this.map(dt), e, this.out); this.mood('golden', 'map', span(e, 0.15, 0.7), 0); this.chapter = m > 0.5 ? 'map' : c > 0.5 ? 'climb' : 'ground'; this.p = 0;
    } else {
      this.w.use('range'); this.p = clamp((y - L.stage) / Math.max(1, L.stageH - L.H)); const c = span(y, L.craft - L.H, L.craft - L.H * 0.05), a = this.view(this.p); o = c <= 0 ? a : this.blend(a, this.craftShot(dt), ease(c), this.out); this.mood('morning', 'morning', 0, 1); this.chapter = c > 0.4 ? 'craft' : 'view';
    }
    this.mapOn = clamp((o.map - 0.78) / 0.22); this.groundY = this.home.y * o.ex; return o;
  }
  /** Where the apron sits relative to the aircraft, in metres. */
  apron(o: Shot, v: THREE.Vector3) { return v.set(this.home.x, this.groundY + 0.00256, this.home.z).sub(o.P).divideScalar(o.S); }

  /** True if a ridge stands between the camera and a summit. */
  hidden(p: THREE.Vector3, from: THREE.Vector3, ex: number) { for (let i = 4; i < 47; i++) { const t = i / 48, x = lerp(from.x, p.x, t), z = lerp(from.z, p.z, t); if (this.w.heightAt(x / KX + LON0, LAT0 - z / KZ) * ex > lerp(from.y, p.y * ex, t) + 0.12) return true; } return false; }
}
