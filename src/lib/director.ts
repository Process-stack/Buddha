// Decides, from the scroll position, where the camera and aircraft are and what the light is doing.
import * as THREE from 'three';
import { AIRPORTS } from '../data/flights';
import { EVEREST_EX, LAT0, LON0, KX, KZ, everestPath, wx, wz, type World } from '../scene/world';
import { craft, getRoute, routeSince, type Part } from './store';
import { PITCH, SKIN_WIN, TALL, bestMoment, eyeOf, gaze, getSeat, seatSince, spot, stretch, type Spot } from './seat';
import { getSky } from './clock';
import { clamp, damp, ease, lerp, span } from './maths';
import { getWeather } from './weather';
import { quality } from './quality';

/** Scene light is scaled so sunlit snow and white paint stay under 1.0. Only lamps pass the bloom threshold of 1.1. */
export const RADIANCE = 0.27;
const C = (h: string, k = 1) => new THREE.Color(h).multiplyScalar(k * RADIANCE);
const sun = (az: number, el: number) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)); // az 0 = south, + = east
const SUNRISE = sun(Math.PI / 2, 0.095); // straight down the runway
interface Light { zen: THREE.Color; hor: THREE.Color; fog: THREE.Color; glow: THREE.Color; sun: THREE.Color; amb: THREE.Color; /** the pale band low in the sky */ mid: THREE.Color; dir: THREE.Vector3; shade: number[]; fogD: number; fogH: number; dusk: number; /** 0 when cloud hides the sun */ disc?: number }
const band = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace), PALE = band(0.248, 0.341, 0.496);
/** Moonlight. Bright enough to read the mountains by, as the eye gets used to it. */
const moonlit = (fogD: number, fogH: number, dir = sun(0.9, 0.62)): Light => ({ zen: C('#111d3f', 0.62), hor: C('#36496f', 0.62), fog: C('#202e50', 0.62), glow: C('#9db4ea', 0.07), sun: C('#bccaf0', 0.88), amb: C('#566fae', 0.46), mid: band(0.016, 0.026, 0.056), dir, shade: [-9, -8], fogD, fogH, dusk: 1 });
/** The light in each scene at sunrise or sunset, by day and by night. */
const MOODS = {
  golden: {
    gold: { zen: C('#1f5cc0', 1.15), hor: C('#ffc48e', 1.45), fog: C('#a9b0cc', 1.0), glow: C('#ff9d58', 1.0), sun: C('#ffcda3', 4.1), amb: C('#6d92d6', 0.8), mid: PALE, dir: sun(1.0, 0.24), shade: [-9, -8], fogD: 0.0125, fogH: 1.5, dusk: 1 },
    day: { zen: C('#1f62c4', 1.25), hor: C('#d3e3f6', 1.5), fog: C('#b2cae8', 1.15), glow: C('#ffe8c6', 0.5), sun: C('#fff0de', 4.6), amb: C('#7ba3e0', 0.95), mid: PALE, dir: sun(1.0, 0.56), shade: [-9, -8], fogD: 0.0115, fogH: 1.5, dusk: 0.12 },
    night: moonlit(0.0115, 1.5),
  },
  stand: {} as Record<'gold' | 'day' | 'night', Light>, // the airport at Pokhara: the same light as above the clouds, with the weather under them
  runway: {
    gold: { zen: C('#1d62cf', 1.2), hor: C('#ffcf96', 1.75), fog: C('#d9b796', 1.0), glow: C('#ffa04e', 1.5), sun: C('#ffb877', 4.4), amb: C('#6f93d8', 0.85), mid: PALE, dir: SUNRISE, shade: [-9, -8], fogD: 0.013, fogH: 1.4, dusk: 1 },
    day: { zen: C('#1d62cf', 1.25), hor: C('#d6e5f7', 1.6), fog: C('#c0d4ec', 1.1), glow: C('#fff0d0', 0.6), sun: C('#fff2e2', 4.1), amb: C('#7ba3e0', 0.95), mid: PALE, dir: sun(Math.PI / 2, 0.58), shade: [-9, -8], fogD: 0.011, fogH: 1.4, dusk: 0.12 },
    night: moonlit(0.011, 1.4, sun(Math.PI / 2, 0.5)),
  },
  map: {
    gold: undefined as unknown as Light,
    day: { zen: C('#3b7fd0', 1.6), hor: C('#d3e3f7', 2.2), fog: C('#d3e3f7', 2.2), glow: C('#fff0d0', 0.3), sun: C('#fff1dc', 7.0), amb: C('#8fb0e0', 1.35), mid: PALE, dir: sun(-1.25, 0.62), shade: [-9, -8], fogD: 0.00022, fogH: 3, dusk: 0.1 },
    night: { ...moonlit(0.00022, 3, sun(-1.25, 0.62)), hor: C('#1a2950', 0.9), fog: C('#1a2950', 0.9), sun: C('#b9c9f2', 2.3), amb: C('#5d7ac0', 0.75) },
  },
  // the sun stays where it was when the Everest pictures were rendered, so their shadows agree with the live mountains
  morning: {
    gold: { zen: C('#1f58b0', 1.1), hor: C('#ffcfa0', 1.35), fog: C('#b9b6cf', 1.05), glow: C('#ff9d58', 0.9), sun: C('#ffc692', 3.8), amb: C('#7393d4', 0.8), mid: PALE, dir: sun(1.3, 0.22), shade: [-9, -8], fogD: 0.0135, fogH: 2.1, dusk: 1 },
    day: { zen: C('#1c5fb8', 1.15), hor: C('#cfe0f2', 1.35), fog: C('#a9c3e4', 1.2), glow: C('#ffd9a0', 0.7), sun: C('#ffeeda', 3.8), amb: C('#6f9ae0', 0.85), mid: PALE, dir: sun(1.3, 0.36), shade: [-9, -8], fogD: 0.0135, fogH: 2.1, dusk: 0.35 },
    night: moonlit(0.0125, 2.1, sun(1.3, 0.42)),
  },
  // seen from the cabin: the same sun as morning, in clearer air
  seat: {
    gold: { zen: C('#1d59b6', 1.15), hor: C('#ffd2a4', 1.4), fog: C('#b4b6d4', 1.1), glow: C('#ffa562', 0.8), sun: C('#ffca98', 4.1), amb: C('#7393d4', 0.85), mid: PALE, dir: sun(1.3, 0.22), shade: [-9, -8], fogD: 0.0095, fogH: 1.9, dusk: 1 },
    day: { zen: C('#1a5dbb', 1.2), hor: C('#cfe2f6', 1.45), fog: C('#a8c6ea', 1.25), glow: C('#ffe2b4', 0.5), sun: C('#fff1e0', 4.3), amb: C('#6f9ae0', 0.9), mid: PALE, dir: sun(1.3, 0.36), shade: [-9, -8], fogD: 0.0095, fogH: 1.9, dusk: 0.1 },
    night: moonlit(0.0088, 1.9, sun(1.3, 0.42)),
  },
} satisfies Record<string, Record<'gold' | 'day' | 'night', Light>>;
Object.assign(MOODS.stand, MOODS.golden); MOODS.map.gold = MOODS.map.day; // the map is for reading, so it has only a light and a dark version
type Mood = keyof typeof MOODS;
/** How much of the weather reaches each scene: [grey light, fog]. The map is for reading and has none. */
const UNDER: Record<Mood, [number, number]> = { golden: [0.42, 0.05], runway: [1, 1], stand: [1, 1], map: [0, 0], morning: [0.34, 0.06], seat: [0.5, 0.1] };
const blank = (): Light => ({ zen: new THREE.Color(), hor: new THREE.Color(), fog: new THREE.Color(), glow: new THREE.Color(), sun: new THREE.Color(), amb: new THREE.Color(), mid: new THREE.Color(), dir: new THREE.Vector3(), shade: [-9, -8], fogD: 0.01, fogH: 2, dusk: 1 });
const EX = { ground: 1.15, climb: 1.3, map: 3.4, view: EVEREST_EX, seat: TALL }; // vertical exaggeration per shot

export interface Shot {
  T: THREE.Vector3; D: number; az: number; el: number; fov: number; sx: number; sy: number; ex: number;
  P: THREE.Vector3; S: number; yaw: number; pitch: number; roll: number; show: boolean; cloud: number; map: number;
  throttle: number; gear: number; landing: number;
  /** Where the camera is and which way it faces, worked out from the orbit unless a shot sets them itself. */
  eye: THREE.Vector3; aim: THREE.Quaternion;
  clouds: number; cover: number; band: [number, number]; cabin: boolean; apron: boolean;
  /** Looking out of a chosen seat. */ seat: boolean;
}
const shot = (): Shot => ({ T: new THREE.Vector3(), D: 1, az: 0, el: 0, fov: 25, sx: 0, sy: 0, ex: 1, P: new THREE.Vector3(), S: 0.001, yaw: 0, pitch: 0, roll: 0, show: true, cloud: 0, map: 0, throttle: 1, gear: 0, landing: 0, eye: new THREE.Vector3(), aim: new THREE.Quaternion(), clouds: 0, cover: 0.5, band: [2.2, 3.7], cabin: false, apron: false, seat: false });

const PARTS: Record<Part, { az: number; el: number; D: number; at: [number, number, number] }> = {
  all: { az: 0.62, el: 0.07, D: 42, at: [0, 0.6, 0] }, wing: { az: 0.35, el: 0.62, D: 30, at: [0, 1, 2] }, props: { az: 0.86, el: 0.035, D: 7.2, at: [3.16, 1.02, 3.7] },
  deck: { az: 0.95, el: 0.07, D: 11.5, at: [10.2, 0.35, 0.3] }, door: { az: 3.62, el: 0.03, D: 14, at: [-7.7, -0.05, -1.2] },
  cabin: { az: 0.3, el: 0.02, D: 15, at: [6.2, 0.3, 0.6] }, tail: { az: -0.72, el: 0.12, D: 21, at: [-11, 2.4, 0] }, gear: { az: 0.6, el: -0.03, D: 13, at: [0.6, -1.6, 1.2] },
};
export interface Layout { W: number; H: number; sky: number; arrive: number; cabin: number; everest: number; aircraft: number; seat: number; takeoff: number; routes: number; end: number }
export type Chapter = 'sky' | 'arrive' | 'cabin' | 'view' | 'craft' | 'seat' | 'takeoff' | 'map';
const M4 = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), va = new THREE.Vector3(), vb = new THREE.Vector3(), qa = new THREE.Quaternion();
const facing = (from: THREE.Vector3, to: THREE.Vector3, q: THREE.Quaternion) => q.setFromRotationMatrix(M4.lookAt(from, to, UP));

// The walk through the cabin, in the aircraft's own metres: x forward, y up, z right. [progress, eye, look at]
type Key = [number, [number, number, number], [number, number, number]];
/** What a change of place passes through. Always light: a dark one looks like the page has failed. */
const CABIN_LIGHT = [229, 220, 209], MIST = [214, 225, 238], SUNRISE_GLOW = [255, 226, 184], DARK: Record<number, number[]> = { 229: [104, 92, 80], 214: [44, 58, 96], 255: [44, 58, 96] }, NOON = [226, 236, 247]; // and by night, when white would dazzle
const CLOUD = 0.44; // how far down the first stretch we are inside the cloud, with the landing below it
const TOUCH = 0.50; /** Where on the runway the wheels touch, in metres before the stand. */ export const DOWN = 540;
const WIN_IN = 4.985, WIN_OUT = 5.75; // the window we come in by, and the one we leave by
const WALK: Key[] = [
  [0.00, [WIN_IN, 0.29, 1.34], [WIN_IN + 0.1, 0.27, -1.4]], [0.12, [WIN_IN - 0.05, 0.50, 0.95], [WIN_IN + 0.9, 0.26, -1.4]], [0.30, [2.2, 0.66, 0.16], [6.6, 0.24, -1.0]],
  [0.42, [0.2, 0.68, 0.02], [7.2, 0.22, -0.55]], [0.62, [1.0, 0.68, 0.0], [7.2, 0.24, -0.62]], [0.80, [4.3, 0.62, -0.20], [WIN_OUT + 0.25, 0.27, -1.45]], [0.92, [WIN_OUT + 0.03, 0.33, -0.80], [WIN_OUT + 0.02, 0.27, -2.2]], [1.0, [WIN_OUT, 0.285, -1.62], [WIN_OUT, 0.262, -4.0]],
];
const walk = (t: number, k: 1 | 2, out: THREE.Vector3) => { // Catmull-Rom with uneven spacing
  let i = 0; while (i < WALK.length - 2 && t > WALK[i + 1][0]) i++; const a = WALK[Math.max(0, i - 1)], b = WALK[i], c = WALK[i + 1], d = WALK[Math.min(WALK.length - 1, i + 2)], h = c[0] - b[0], u = clamp((t - b[0]) / h);
  const f = (n: number) => { const m1 = (c[k][n] - a[k][n]) / Math.max(1e-6, c[0] - a[0]) * h, m2 = (d[k][n] - b[k][n]) / Math.max(1e-6, d[0] - b[0]) * h, u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * b[k][n] + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * c[k][n] + (u3 - u2) * m2; }; return out.set(f(0), f(1), f(2));
};

export class Director {
  y = scrollY; flip = getRoute().side === 'left' ? 1 : 0; t = 0; L!: Layout; chapter: Chapter = 'sky'; p = 0; out = shot(); dusk = 1; mapOn = 0; groundY = 0; age = 9; /** Falling through the cloud: 0 above it, 1 below. */ pass = 0; /** A flash of cabin light, mist or sun that hides a change of place: [r, g, b, amount]. */ veil = [0, 0, 0, 0]; way = 1;
  private s = { sky: shot(), arrive: shot(), cabin: shot(), view: shot(), craft: shot(), seat: shot(), run: shot(), map: shot(), a: shot() };
  private goal = { x: -98, z: -25, D: 1230 }; private c = { ...PARTS.all, at: [...PARTS.all.at] }; private turn = 0; private gearDown = 0;
  private path: THREE.CatmullRomCurve3; private home: THREE.Vector3; curve?: THREE.QuadraticBezierCurve3; curveKey = '';
  constructor(private w: World) {
    this.path = everestPath();
    const a = AIRPORTS.PKR; this.home = new THREE.Vector3(wx(a.lon), w.heightAt(a.lon, a.lat) + 0.03, wz(a.lat)); this.y = scrollY;
  }
  get narrow() { return this.L.W < 860; }
  private tall() { return Math.max(1, Math.pow(1.62 / (this.L.W / this.L.H), 0.86)); }

  /** Fills in the camera for a shot described as an orbit round T. */
  private orbit(o: Shot): Shot { const c = Math.cos(o.el); va.set(Math.sin(o.az) * c, Math.sin(o.el), Math.cos(o.az) * c); o.eye.copy(o.T).addScaledVector(va, o.D); facing(o.eye, o.T, o.aim); return o; }
  private base(o: Shot): Shot { o.cloud = 0; o.map = 0; o.S = 0.001; o.show = true; o.cabin = false; o.apron = false; o.seat = false; o.pitch = o.roll = 0; o.clouds = 0; o.throttle = 1; o.gear = 0; o.landing = 0; o.sx = o.sy = 0; return o; }

  // ---- shots
  /** Golden hour above the clouds: from the sun round to the Annapurna range, with the aircraft coming by. Then down through the cloud, and land() brings it in to Pokhara. */
  private sky(u: number): Shot {
    if (u > CLOUD) return this.land(span(u, CLOUD, 1));
    const o = this.base(this.s.sky), n = this.L.W < this.L.H, q = span(u, 0, 0.36), dive = span(u, 0.30, CLOUD), pan = ease(span(q, 0.04, 0.92)), sink = ease(q), s = MOODS.golden.gold.dir, m = (k: number) => k * 0.001;
    o.ex = EX.ground; o.eye.set(this.home.x - 2.8, lerp(6.15, 5.05, sink), this.home.z + 2); o.eye.y -= 1.75 * dive * dive; const az = lerp(Math.atan2(s.x + 0.10, s.z - 0.18), Math.PI - 0.10, pan), tilt = lerp(-0.045, n ? -0.03 : -0.012, pan) - 0.07 * ease(dive);
    o.fov = lerp(n ? 58 : 44, n ? 34 : 27, pan); va.set(Math.sin(az), tilt, Math.cos(az)); vb.copy(o.eye).add(va); facing(o.eye, vb, o.aim);
    // the aircraft overtakes from the left and settles in the middle
    const fly = 1 - Math.pow(1 - span(q, 0.30, 1), 2.2), away = n ? 128 : 74, side = lerp(n ? -75 : -95, 3, fly), up = lerp(-9, n ? -1 : -3.2, fly) + (quality.still ? 0 : Math.sin(this.t * 0.7) * 0.25 * (1 - sink));
    va.set(Math.sin(az), 0, Math.cos(az)).normalize(); o.P.copy(o.eye).addScaledVector(va, m(away)); o.P.x += -va.z * m(side); o.P.z += va.x * m(side); o.P.y += m(up - 7 * dive * dive); o.yaw = lerp(-0.12, -0.50, fly); o.pitch = lerp(0.03, -0.07, ease(dive)); o.roll = lerp(0.14, 0.03, fly); o.show = q > 0.28;
    o.T.copy(o.P); o.D = m(away); o.clouds = 1; o.cover = 0.56; o.band = [2.0, 3.75]; return o;
  }
  /** One unbroken landing: out of the cloud behind the aircraft, down to the runway, wheels on, and a long roll to the stand, where it becomes arrive(0). */
  private land(w: number): Shot {
    const o = this.arrive(0), way = -Math.cos(ease(this.flip) * Math.PI), m = (k: number) => k * 0.001, air = clamp(w / TOUCH), roll = span(w, TOUCH, 1), alive = quality.still ? 0 : 1 - span(w, TOUCH - 0.08, TOUCH);
    const s = w < TOUCH ? lerp(-1180, -DOWN, air) : -DOWN * Math.pow(1 - roll, 1.62), h = 74 * Math.pow(1 - air, 1.32); // metres before the stand, and metres up; both speeds carry through the touchdown
    o.P.x += way * m(s); o.P.y += m(h) + m(Math.sin(this.t * 0.8) * 0.35 * alive * Math.min(1, h / 20)); o.pitch = lerp(0.008, 0.075, ease(span(w, TOUCH * 0.55, TOUCH * 0.97))) * (1 - ease(span(w, TOUCH + 0.01, TOUCH + 0.13))); o.roll = alive * Math.sin(this.t * 0.62) * 0.022;
    o.gear = ease(span(w, 0.10, 0.32)); o.landing = lerp(1, 0.8, roll); o.throttle = lerp(0.9, 0.58, span(w, 0.2, 0.9));
    // behind it at first, then round to its side as it slows
    const k = ease(span(w, 0.26, 0.97)), D = o.D, n = this.narrow; o.az = lerp(-1.36 * way, o.az, k); o.el = lerp(0.115, o.el, ease(span(w, 0.22, 0.80))); o.D = lerp(m(n ? 96 : 66), D, k); o.fov = lerp(n ? 34 : 31, o.fov, k); o.sy = lerp(-0.07, 0, k);
    o.T.copy(o.P); this.arrive2(o, k); this.smoke = span(w, TOUCH, TOUCH + 0.17); return this.orbit(o);
  }
  /** The stand shot looks a little ahead of the aircraft's middle; ease into that. */
  private arrive2(o: Shot, k: number) { const way = -Math.cos(ease(this.flip) * Math.PI); o.T.x -= way * 0.0010 * k; o.T.y += 0.0004 * k; }
  /** Tyre smoke at the touchdown point: 0 to 1, over once it is 1. */ smoke = 1;
  /** Swoops to the aircraft on the stand at Pokhara, then goes in at a cabin window. */
  private arrive(v: number): Shot {
    const o = this.base(this.s.arrive), f = ease(this.flip), n = this.narrow, way = -Math.cos(f * Math.PI), near = ease(span(v, 0, 0.44)), into = ease(span(v, 0.60, 1));
    o.ex = EX.ground; o.P.copy(this.home); o.P.y = this.home.y * o.ex + 0.00256; o.yaw = Math.PI * (1 - f); o.apron = true;
    o.T.copy(o.P); o.T.x += lerp(-way * 0.0010, way * SKIN_WIN * 0.001, ease(span(v, 0.56, 0.86))); o.T.y += lerp(0.0004, 0.00018, into); o.T.z += lerp(0, 0.00144, into);
    const rest = 0.049 * this.tall() * (n ? 0.86 : 1); o.D = Math.exp(lerp(lerp(Math.log(rest * 1.28), Math.log(rest), near), Math.log(0.00052), into)); o.fov = lerp(27, 40, into);
    o.az = lerp(lerp(0.34 * way, 0.50 * way, near) + 0.10 * way * span(v, 0.44, 0.62), 0, into); o.el = lerp(lerp(0.030, 0.012, near), 0, into); o.sy = lerp(n ? 0.05 : 0.03, 0, into) * near;
    // engines running, so the propellers blur
    o.throttle = 0.58; o.gear = 1; o.landing = 0.8 * (1 - into); return this.orbit(o);
  }
  /** Through the cabin and out at the window on the mountain side. By now the aircraft is flying past Everest. */
  private cabin(q: number): Shot {
    const o = this.base(this.s.cabin); this.path.getPointAt(0, o.P); o.ex = EX.view; o.P.y *= o.ex; const w = this.way;
    walk(q, 1, va); walk(q, 2, vb); va.x *= w; vb.x *= w; if (!quality.still) { va.y += Math.sin(this.t * 1.1) * 0.0022; va.x += Math.sin(this.t * 0.8) * 0.0016; }
    o.eye.copy(o.P).addScaledVector(va, 0.001); vb.multiplyScalar(0.001).add(o.P); facing(o.eye, vb, o.aim); o.fov = lerp(lerp(48, this.narrow ? 74 : 60, ease(span(q, 0, 0.25))), this.narrow ? 30 : 25, ease(span(q, 0.80, 1)));
    o.T.copy(o.P); o.D = 0.01; o.cabin = true; o.yaw = 0; o.cloud = 0.95; return o;
  }
  private map(dt: number): Shot {
    const o = this.base(this.s.map), r = getRoute(), n = this.narrow, key = `${r.from}-${r.to}`;
    if (key !== this.curveKey) { this.curveKey = key; this.curve = this.arc(r.from, r.to); }
    const a = [wx(r.a.lon), wz(r.a.lat)], b = [wx(r.b.lon), wz(r.b.lat)], d = Math.hypot(a[0] - b[0], a[1] - b[1]), far = r.a.abroad || r.b.abroad, lean = far ? 0.7 : n ? 0.55 : 0.1, g = this.goal;
    g.x = damp(g.x, lerp(-98, (a[0] + b[0]) / 2, lean), 2.2, dt); g.z = damp(g.z, lerp(-25, (a[1] + b[1]) / 2, lean), 2.2, dt); g.D = damp(g.D, far ? 1400 : 1230, 2.2, dt);
    o.ex = EX.map; o.T.set(g.x, 0, g.z); o.fov = 34; o.D = g.D * (n ? 1.9 : Math.max(1, 1.36 / ((this.L.W - Math.min(430, this.L.W * 0.38)) / this.L.H))); o.az = 0; o.el = 0.86; o.cloud = 0; o.map = 1; o.sx = n ? 0 : Math.min(0.17, 215 / this.L.W); o.sy = n ? 0.25 : -0.02; o.throttle = 1; o.gear = 0; o.landing = 0;
    const cyc = (this.age - 0.9) / (4 + d / 70), t = quality.still ? 0.55 : cyc < 0 ? 0 : cyc % 1, k = ease(clamp(t)); this.curve!.getPoint(k, o.P); const v = this.curve!.getTangent(Math.min(0.999, k)); o.yaw = Math.atan2(-v.z, v.x); o.pitch = Math.asin(v.y) * 0.8; o.roll = 0;
    o.S = 2.5 * (n ? 1.5 : 1) * Math.min(1, Math.max(0.02, Math.min(k, 1 - k) * 14)) * clamp(0.55 + d / 420, 0.6, 1.1); return this.orbit(o);
  }
  private view(p: number): Shot {
    const o = this.base(this.s.view), u = ease(span(p, 0, 0.88)) * 0.55 + span(p, 0, 0.88) * 0.45; this.path.getPointAt(clamp(u), o.T); o.ex = EX.view; o.T.y *= o.ex; o.fov = this.narrow ? 30 : 25; o.D = 0.0016; o.el = -0.009; o.az = lerp(0, -0.02, u); o.cloud = 0.95;
    o.show = false; return this.orbit(o);
  }
  /** The aircraft by itself. It opens tight on a propeller and pulls back as you scroll. */
  private craftShot(dt: number, v: number): Shot {
    const o = this.base(this.s.craft), g = PARTS[craft.part === 'all' && v < 0.42 ? 'props' : craft.part], c = this.c; for (const k of ['az', 'el', 'D'] as const) c[k] = damp(c[k], g[k], 3.2, dt); c.at = c.at.map((a, i) => damp(a, g.at[i], 3.2, dt)); this.turn = damp(this.turn, craft.turn, 9, dt); this.gearDown = damp(this.gearDown, craft.part === 'gear' ? 1 : 0, 2.2, dt);
    this.path.getPointAt(1, o.P); o.ex = EX.view; o.P.y *= o.ex; o.T.set(o.P.x + c.at[0] * 0.001, o.P.y + c.at[1] * 0.001, o.P.z + c.at[2] * 0.001); o.S = 0.001; o.D = c.D * 0.00135 * (this.narrow ? this.tall() * 0.95 : 1); o.az = c.az; o.el = c.el; o.fov = 25; o.yaw = this.turn; o.pitch = 0.02; o.roll = 0;
    o.sx = this.narrow ? 0 : 0.10; o.sy = this.narrow ? 0.14 : 0.02; o.cloud = 0.95; o.throttle = g === PARTS.props ? 0.02 : lerp(0.02, 1, span(v, 0.42, 0.6)); o.gear = this.gearDown; o.landing = this.gearDown * 0.7; return this.orbit(o);
  }
  /** Low on the runway facing the sunrise. The aircraft comes over from behind and climbs away. */
  private takeoff(v: number): Shot {
    const o = this.base(this.s.run), n = this.narrow, g = this.home.y * EX.ground + 0.00256, run = ease(span(v, 0, 0.46)), m = (k: number) => k * 0.001;
    o.ex = EX.ground; o.apron = true; o.eye.set(this.home.x + m(190 + 210 * run), g + m(lerp(-2.05, -1.35, run)), this.home.z + m(0.35)); o.fov = n ? 46 : 34; o.yaw = 0;
    const t = span(v, 0.16, 1), x = lerp(-46, 34, span(t, 0, 0.26)) + 620 * Math.pow(span(t, 0.2, 1), 1.7), h = lerp(3.6, 6.2, span(t, 0, 0.26)) + 330 * Math.pow(span(t, 0.2, 1), 1.9);
    o.P.set(o.eye.x + m(x), g + m(h), this.home.z); o.pitch = lerp(0.10, 0.17, span(t, 0.2, 0.6)); o.roll = quality.still ? 0 : Math.sin(this.t * 0.9) * 0.008; o.gear = 1 - ease(span(t, 0.34, 0.62)); o.landing = 0; o.show = v > 0.1;
    // hold the horizon and the sun, then follow the aircraft up into the blue
    va.set(o.eye.x + 1, o.eye.y + lerp(0.030, 0.055, run), o.eye.z); facing(o.eye, va, o.aim); facing(o.eye, o.P, qa); const chase = ease(span(t, 0.30, 0.62)) ; o.aim.slerp(qa, chase); o.sy = lerp(0, n ? 0.08 : 0.05, chase);
    vb.copy(o.eye).sub(o.P); o.T.copy(o.P); o.D = vb.length(); o.el = Math.asin(vb.y / o.D); o.az = Math.atan2(vb.x, vb.z); o.cloud = 0; return o;
  }
  /** Where the aircraft is while you look out, and the seat's window in the aircraft's own metres. */
  seatSpot!: Spot; seatAt = 0; seatKey = ''; readonly pane = { x: 0, z: 1, shift: 0, mirror: 1 }; private head = new THREE.Vector3(0, 0, 9); private look = new THREE.Vector2(); private blink = -9; private seen = 0;
  /** In the chosen seat, leaning to the glass or sitting by the aisle, over the real place on the route. */
  private seatShot(dt: number): Shot {
    const o = this.base(this.s.seat), r = getRoute(), q = getSeat(), key = `${r.from}-${r.to} ${q.side} ${q.at}`, n = this.narrow, w = this.w, [lo, hi] = stretch(r), from = q.at ?? bestMoment(r);
    if (this.chapter !== 'seat') this.seen = this.t; const aloft = quality.still ? 0 : Math.min(this.t - this.seen, (performance.now() - seatSince()) / 1000), drift = 9 * (1 - Math.exp(-aloft * 0.125 / 9)); // real speed, 125 metres a second, easing to a hover
    this.seatAt = clamp(from + drift / r.km, lo, hi); const p = this.seatSpot = spot(r, this.seatAt), z = q.side === 'left' ? -1 : 1, out = (p.heading + z * 90) * Math.PI / 180;
    o.ex = EX.seat; o.P.set(wx(p.lon), p.h * o.ex, wz(p.lat)); o.yaw = Math.PI / 2 - p.heading * Math.PI / 180; const fresh = key !== this.seatKey; w.spread(o.P.x, o.P.z, out, fresh); this.seatKey = key;
    // the modelled cabin has 13 windows; slide it along so the chosen row lines up with the right place beside the wing
    const model = [2, 2, 2, 4, 4, 6, 6, 8, 8][q.row - 1] ?? 10; this.pane.x = 7.28 - PITCH * q.row; this.pane.z = z; this.pane.shift = PITCH * (model - q.row); this.pane.mirror = r.side === 'right' ? -1 : 1;
    vb.set(...eyeOf(q)); if (Math.hypot(this.head.x - vb.x, (this.head.z - vb.z) * 1.5) > 1.1) this.blink = this.t; if (this.blink === this.t || quality.still) this.head.copy(vb); // a long way to another seat: blink rather than fly through the cabin
    else this.head.lerp(vb, 1 - Math.exp(-dt * 3.4));
    va.copy(this.head); if (!quality.still) { va.y += Math.sin(this.t * 1.3) * 0.0016 + Math.sin(this.t * 0.53) * 0.002; va.x += Math.sin(this.t * 0.7) * 0.0016; }
    this.look.x = damp(this.look.x, gaze.yaw, quality.still ? 1e3 : 7, dt); this.look.y = damp(this.look.y, gaze.pitch, quality.still ? 1e3 : 7, dt);
    va.multiplyScalar(0.001).applyAxisAngle(UP, o.yaw); o.eye.copy(o.P).add(va); const a = out - z * this.look.x, e = (q.aisle ? 0.012 : 0.004) + this.look.y; vb.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).add(o.eye); facing(o.eye, vb, o.aim);
    o.fov = n ? 46 : 32; o.sy = n ? 0.20 : 0.10; o.T.copy(o.P); o.D = 0.01; o.cabin = o.seat = true; o.clouds = 0.9; o.cover = lerp(0.38, 0.50, this.air.cloud); o.band = [1.7, 2.7]; o.throttle = 1; return o;
  }
  private blend(a: Shot, b: Shot, t: number, o: Shot): Shot {
    const lg = (x: number, y: number) => Math.exp(lerp(Math.log(x), Math.log(y), t)); o.D = lg(a.D, b.D); o.S = lg(a.S, b.S); const big = Math.abs(b.D - a.D) > 10, w = big ? clamp((o.D - a.D) / (b.D - a.D)) : t, k = big ? Math.pow(w, 0.7) : t;
    o.T.lerpVectors(a.T, b.T, k); o.P.lerpVectors(a.P, b.P, k); if (big) o.P.lerp(o.T, clamp((1 - t) * 0.999 * (1 - t * t)));
    for (const q of ['az', 'el', 'fov', 'sx', 'sy', 'ex', 'pitch', 'roll', 'map', 'throttle', 'gear', 'landing'] as const) o[q] = lerp(a[q], b[q], t);
    let dy = (b.yaw - a.yaw) % (Math.PI * 2); if (dy > Math.PI) dy -= Math.PI * 2; if (dy < -Math.PI) dy += Math.PI * 2; o.yaw = a.yaw + dy * t; o.cloud = lerp(a.cloud, b.cloud, big ? clamp(t * 1.8) : t); o.clouds = lerp(a.clouds, b.clouds, t); o.show = a.show || b.show; o.apron = a.apron && t < 0.5; o.cabin = false;
    if (big && a.apron) o.el = lerp(a.el, b.el, ease(span(t, 0, 0.26))); // climb first, pull back second, so the camera clears the hills around the airport
    this.orbit(o); if (big && a.apron) { const lat = LAT0 - o.eye.z / KZ, lon = o.eye.x / KX + LON0; let g = 0; for (const [i, j] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) g = Math.max(g, this.w.heightAt(lon + i * 0.004, lat + j * 0.004)); const low = g * o.ex + 0.06; if (o.eye.y < low && t > 0.03) { o.eye.y = lerp(o.eye.y, low, span(t, 0.03, 0.12)); facing(o.eye, o.T, o.aim); } }
    if (big) { qa.copy(a.aim).slerp(o.aim, clamp(t * 3)); if (t < 0.34) o.aim.copy(qa); } return o;
  }

  point(c: string) { const a = AIRPORTS[c]; return new THREE.Vector3(wx(a.lon), this.w.heightAt(a.lon, a.lat) * EX.map + 0.6, wz(a.lat)); }
  arc(a: string, b: string) { const p = this.point(a), q = this.point(b), m = p.clone().add(q).multiplyScalar(0.5); m.y = Math.max(p.y, q.y) + 8 + p.distanceTo(q) * 0.3; return new THREE.QuadraticBezierCurve3(p, m, q); }

  /** How much of each light there is now. It follows the clock in Nepal, and eases over when that changes. */
  readonly hour = { ...getSky() }; private skyAt = performance.now();
  private follow() { const g = getSky(), now = performance.now(), k = quality.still ? 1 : 1 - Math.exp(-(now - this.skyAt) / 450); this.skyAt = now; for (const n of ['gold', 'day', 'night'] as const) this.hour[n] += (g[n] - this.hour[n]) * k; const w = getWeather(), f = this.air; for (const n of ['cloud', 'rain', 'snow', 'fog'] as const) f[n] += (w[n] - f[n]) * k; }
  /** The weather, easing over when it changes. */
  readonly air = (({ cloud, rain, snow, fog }) => ({ cloud, rain, snow, fog }))(getWeather());
  private la = blank(); private lb = blank();
  private now(m: Mood, out: Light) {
    const M = MOODS[m], S = this.hour; for (const k of ['zen', 'hor', 'fog', 'glow', 'sun', 'amb', 'mid'] as const) out[k].setRGB(0, 0, 0); out.dir.set(0, 0, 0); let d = 0, h = 0, k2 = 0;
    for (const n of ['gold', 'day', 'night'] as const) { const w = S[n], L = M[n]; if (w < 1e-4) continue; for (const k of ['zen', 'hor', 'fog', 'glow', 'sun', 'amb', 'mid'] as const) { out[k].r += L[k].r * w; out[k].g += L[k].g * w; out[k].b += L[k].b * w; } out.dir.addScaledVector(L.dir, w); d += Math.log(L.fogD) * w; h += L.fogH * w; k2 += L.dusk * w; out.shade = L.shade; }
    out.dir.normalize(); out.fogD = Math.exp(d); out.fogH = h; out.dusk = k2; out.disc = 1;
    // Weather. Down at the airport it is all around; the flights cruise above most of it, so up there the light only softens.
    const a = this.air, [low, mist] = UNDER[m], grey = low * clamp(span(a.cloud, 0.62, 1) * 0.72 + Math.max(a.rain, a.snow) * 0.28), murk = mist * a.fog; if (grey > 0.002 || murk > 0.002) {
      const flat = clamp(grey + murk * 0.6); for (const k of ['zen', 'hor', 'mid', 'fog', 'amb'] as const) { const c = out[k], l = c.r * 0.25 + c.g * 0.6 + c.b * 0.15, t = flat * (k === 'amb' ? 0.7 : 0.86); c.setRGB(lerp(c.r, l * 0.97, t), lerp(c.g, l, t), lerp(c.b, l * 1.07, t)); }
      const nt = this.hour.night, dark = 1 - 0.34 * grey * (0.5 + a.rain * 0.5) + nt * flat * 0.95; // at night low cloud glows a little from the town below
      out.zen.lerp(out.hor, flat * 0.78).multiplyScalar(dark); out.hor.multiplyScalar(dark); out.mid.multiplyScalar(dark * (1 - 0.25 * grey)); out.fog.multiplyScalar(lerp(1, 0.9, grey) + nt * flat * 0.7); out.glow.multiplyScalar(1 - 0.94 * flat); out.sun.multiplyScalar(1 - 0.84 * flat * (1 - nt * 0.6)); out.amb.multiplyScalar(1 + (0.28 + nt * 0.5) * flat);
      out.disc = clamp(1 - flat * 1.6); out.fogD *= 1 + grey * 0.9 + murk * murk * 60; out.fogH *= 1 + murk * 0.6; out.dusk = Math.max(out.dusk, 0.55 * flat);
    } return out;
  }
  private mood(a: Mood, b: Mood, t: number) {
    const A = this.now(a, this.la), B = a === b ? A : this.now(b, this.lb), U = this.w.U; for (const [u, k] of [['uZenith', 'zen'], ['uHorizon', 'hor'], ['uFog', 'fog'], ['uGlow', 'glow'], ['uSunCol', 'sun'], ['uAmb', 'amb'], ['uMid', 'mid']] as const) U[u].value.lerpColors(A[k], B[k], t);
    U.uSunDir.value.lerpVectors(A.dir, B.dir, t).normalize(); U.uShade.value.set(lerp(A.shade[0], B.shade[0], t), lerp(A.shade[1], B.shade[1], t)); U.uFogD.value = Math.exp(lerp(Math.log(A.fogD), Math.log(B.fogD), t)); U.uFogH.value = lerp(A.fogH, B.fogH, t); U.uDisc.value = lerp(A.disc ?? 1, B.disc ?? 1, t); this.dusk = lerp(A.dusk, B.dusk, t);
    const { gold: g, day: d, night: n } = this.hour; U.uNight.value = n; U.uPic.value.set(1.2 * d + 1.34 * g + 0.118 * n, 1.2 * d + 1.05 * g + 0.158 * n, 1.2 * d + 0.90 * g + 0.285 * n, d + g + 0.30 * n); // the Everest pictures were rendered by day
  }

  /** One scroll position in every scene. */
  rehearsal() { const { L } = this, at = (a: number, b: number, t: number) => a + (b - a) * t; return [at(L.sky, L.arrive, 0.2), at(L.sky, L.arrive, 0.6), at(L.sky, L.arrive, 0.8), at(L.arrive, L.cabin, 0.4), at(L.cabin, L.everest, 0.4), at(L.everest, L.aircraft, 0.5), at(L.aircraft, L.seat, 0.3), at(L.takeoff, L.routes, 0.3), at(L.takeoff, L.routes, 0.6), L.routes + 2]; }
  /** Works out this frame's shot. Returns null when the page below covers the scene. */
  step(dt: number, pose?: number): Shot | null {
    const { L } = this; this.follow(); this.t += dt; this.age = (performance.now() - routeSince()) / 1000 + (routeSince() ? 0 : 9);
    this.y = quality.still || Math.abs(scrollY - this.y) > L.H * 3 ? scrollY : damp(this.y, scrollY, 5.2, dt); const y = pose ?? this.y; this.pass = 0; this.smoke = 1; // a slow, heavy camera
    this.way = getRoute().side === 'left' ? 1 : -1; this.flip = clamp(this.flip + this.way * (quality.still ? 1 : dt / 2.6)); if (y > L.end + 4) return null;
    const v = this.veil; v[3] = 0; const S = this.hour, at = (c: readonly number[], a: number) => { if (a > v[3]) { const n = DARK[c[0]], d = c === SUNRISE_GLOW ? NOON : c; for (let i = 0; i < 3; i++) v[i] = Math.round(c[i] * S.gold + d[i] * S.day + n[i] * S.night); v[3] = a; } }; this.p = 0; let o: Shot;
    if (y < L.arrive) { this.chapter = 'sky'; this.w.use('annapurna'); const u = span(y, L.sky, L.arrive); o = this.sky(u); this.mood('golden', 'stand', u > CLOUD ? 1 : 0); if (u < CLOUD) o.cover = lerp(0.50, 0.66, this.air.cloud); this.pass = span(u, CLOUD - 0.12, CLOUD + 0.12); at(MIST, ease(span(u, CLOUD - 0.07, CLOUD - 0.008)) * (1 - ease(span(u, CLOUD + 0.008, CLOUD + 0.085)))); }
    else if (y < L.cabin) { this.chapter = 'arrive'; this.w.use('annapurna'); const q = span(y, L.arrive, L.cabin); o = this.arrive(q); this.mood('stand', 'stand', 0); at(CABIN_LIGHT, span(q, 0.92, 0.985)); }
    else if (y < L.everest) { this.chapter = 'cabin'; this.w.use('everest'); const q = span(y, L.cabin, L.everest); o = this.cabin(q); this.mood('morning', 'morning', 0); at(CABIN_LIGHT, 1 - span(q, 0.0, 0.07)); }
    else if (y < L.seat - L.H * 0.5) {
      this.w.use('everest'); this.p = span(y, L.everest, L.aircraft - L.H); const c = ease(span(y, L.aircraft - L.H, L.aircraft - L.H * 0.1)), a = this.view(this.p); this.chapter = c > 0.4 ? 'craft' : 'view';
      if (c <= 0) o = a; else { const b = this.craftShot(dt, span(y, L.aircraft - L.H * 0.1, L.seat - L.H)); o = b; if (c < 1) { o = this.s.a; const k = o.T; Object.assign(o, { ...b, T: k, eye: o.eye, aim: o.aim, P: o.P }); o.T.copy(b.T); o.P.copy(b.P); o.P.x -= (1 - c) * 0.06; o.eye.lerpVectors(a.eye, b.eye, c); o.aim.slerpQuaternions(a.aim, b.aim, c); o.fov = lerp(a.fov, b.fov, c); o.sx = b.sx * c; o.sy = b.sy * c; } }
      this.mood('morning', 'morning', 0); at(MIST, ease(span(y, L.seat - L.H * 0.9, L.seat - L.H * 0.56)));
    } else if (y < L.takeoff - L.H * 0.5) {
      this.w.use('range'); o = this.seatShot(dt); this.chapter = 'seat'; this.mood('seat', 'seat', 0); if (!quality.still) at(MIST, 1 - ease(span(this.t - this.blink, 0.05, 0.6))); at(MIST, this.w.settled ? 1 - ease(span(y, L.seat - L.H * 0.44, L.seat - L.H * 0.1)) : 1); at(SUNRISE_GLOW, ease(span(y, L.takeoff - L.H * 1.0, L.takeoff - L.H * 0.55)));
    } else {
      this.w.use('annapurna'); const m = span(y, L.routes - L.H * 1.0, L.routes), t = span(y, L.takeoff - L.H * 0.5, L.routes - L.H * 1.0), a = this.takeoff(t), e = ease(m); o = m <= 0 ? a : m >= 1 ? this.map(dt) : this.blend(a, this.map(dt), e, this.s.a);
      this.mood('runway', 'map', span(e, 0.1, 0.6)); this.chapter = m > 0.5 ? 'map' : 'takeoff'; at(SUNRISE_GLOW, 1 - ease(span(t, 0, 0.12)));
    }
    this.mapOn = clamp((o.map - 0.78) / 0.22); this.groundY = this.home.y * o.ex; return o;
  }
  /** Where the apron sits relative to the aircraft, in metres. */
  apron(o: Shot, v: THREE.Vector3) { return v.set(this.home.x, this.groundY + 0.00256, this.home.z).sub(o.P).divideScalar(o.S); }

  /** True if a ridge stands between the camera and a summit. */
  hidden(p: THREE.Vector3, from: THREE.Vector3, ex: number) { for (let i = 4; i < 47; i++) { const t = i / 48, x = lerp(from.x, p.x, t), z = lerp(from.z, p.z, t); if (this.w.heightAt(x / KX + LON0, LAT0 - z / KZ) * ex > lerp(from.y, p.y * ex, t) + 0.12) return true; } return false; }
}
