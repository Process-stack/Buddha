// Decides, from the scroll position, where the camera and aircraft are and what the light is doing.
import * as THREE from 'three';
import { AIRPORTS } from '../data/flights';
import { EVEREST_EX, LAT0, LON0, KX, KZ, everestPath, wx, wz, type World } from '../scene/world';
import { craft, getRoute, routeSince, type Part } from './store';
import { PITCH, TALL, bestMoment, eyeOf, gaze, getSeat, seatSince, spot, stretch, type Spot } from './seat';
import { clamp, damp, ease, lerp, span } from './maths';
import { quality } from './quality';

/** Scene light is scaled so sunlit snow and white paint stay under 1.0. Only lamps pass the bloom threshold of 1.1. */
export const RADIANCE = 0.27;
const C = (h: string, k = 1) => new THREE.Color(h).multiplyScalar(k * RADIANCE);
const sun = (az: number, el: number) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)); // az 0 = south, + = east
const SUNRISE = sun(Math.PI / 2, 0.095); // straight down the runway
const MOODS = {
  golden: { zen: C('#1f5cc0', 1.15), hor: C('#ffc48e', 1.45), fog: C('#a9b0cc', 1.0), glow: C('#ff9d58', 1.0), sun: C('#ffcda3', 4.1), amb: C('#6d92d6', 0.8), dir: sun(1.0, 0.24), shade: [-9, -8], fogD: 0.0125, fogH: 1.5, dusk: 1 },
  runway: { zen: C('#1d62cf', 1.2), hor: C('#ffcf96', 1.75), fog: C('#d9b796', 1.0), glow: C('#ffa04e', 1.5), sun: C('#ffb877', 4.4), amb: C('#6f93d8', 0.85), dir: SUNRISE, shade: [-9, -8], fogD: 0.013, fogH: 1.4, dusk: 1 },
  map: { zen: C('#3b7fd0', 1.6), hor: C('#d3e3f7', 2.2), fog: C('#d3e3f7', 2.2), glow: C('#fff0d0', 0.3), sun: C('#fff1dc', 7.0), amb: C('#8fb0e0', 1.35), dir: sun(-1.25, 0.62), shade: [-9, -8], fogD: 0.00022, fogH: 3, dusk: 0.1 },
  morning: { zen: C('#1c5fb8', 1.15), hor: C('#cfe0f2', 1.35), fog: C('#a9c3e4', 1.2), glow: C('#ffd9a0', 0.7), sun: C('#ffeeda', 3.8), amb: C('#6f9ae0', 0.85), dir: sun(1.3, 0.36), shade: [-9, -8], fogD: 0.0135, fogH: 2.1, dusk: 0.35 },
  // seen from the cabin: the same sun as morning, in clearer air
  day: { zen: C('#1a5dbb', 1.2), hor: C('#cfe2f6', 1.45), fog: C('#a8c6ea', 1.25), glow: C('#ffe2b4', 0.5), sun: C('#fff1e0', 4.3), amb: C('#6f9ae0', 0.9), dir: sun(1.3, 0.36), shade: [-9, -8], fogD: 0.0095, fogH: 1.9, dusk: 0.1 },
};
type Mood = keyof typeof MOODS;
const EX = { ground: 1.15, climb: 1.3, map: 3.4, view: EVEREST_EX, seat: TALL }; // vertical exaggeration per shot

export interface Shot {
  T: THREE.Vector3; D: number; az: number; el: number; fov: number; sx: number; sy: number; ex: number;
  P: THREE.Vector3; S: number; yaw: number; pitch: number; roll: number; show: boolean; cloud: number; map: number;
  throttle: number; gear: number; landing: number;
  /** Where the camera is and which way it faces, worked out from the orbit unless a shot sets them itself. */
  eye: THREE.Vector3; aim: THREE.Quaternion;
  clouds: number; cover: number; band: [number, number]; cabin: boolean; apron: boolean;
  /** Looking out of a chosen seat. */ seat: boolean;
  /** Lens for the far mountains compared with the aircraft's. Under 1 is wider, which brings more of the range into the picture; the horizon stays where it is. */ wide: number;
  /** Draw the 3D aircraft. Off where the picture (see Ship) stands in for it; it then only casts its shadow. */ model: boolean;
}
/** The aircraft picture on screen: where its anchor sits, in pixels, its scale, turn in degrees and opacity. */
export interface Ship { x: number; y: number; s: number; r: number; a: number }
/** The picture (public/photos/aircraft_front.webp), 1344 pixels wide. `lens`, `az`, `el` and `far` were solved by matching it to the 3D aircraft, so ground and shadow agree with it: lens in pixels, far in metres. */
export const PICTURE = { ax: 636, ay: 446, wide: 1260, lens: 3638, az: 2.463, el: 0.242, far: 67.3 };
const shot = (): Shot => ({ T: new THREE.Vector3(), D: 1, az: 0, el: 0, fov: 25, sx: 0, sy: 0, ex: 1, P: new THREE.Vector3(), S: 0.001, yaw: 0, pitch: 0, roll: 0, show: true, cloud: 0, map: 0, throttle: 1, gear: 0, landing: 0, eye: new THREE.Vector3(), aim: new THREE.Quaternion(), clouds: 0, cover: 0.5, band: [2.2, 3.7], cabin: false, apron: false, seat: false, wide: 1, model: false });

/** Where each part is in the picture, in its own pixels, and how far to move in. */
const PARTS: Record<Part, { x: number; y: number; k: number }> = {
  all: { x: 636, y: 400, k: 1 }, wing: { x: 800, y: 330, k: 1.25 }, props: { x: 610, y: 450, k: 2.0 }, cabin: { x: 440, y: 450, k: 1.9 }, tail: { x: 840, y: 345, k: 1.25 }, gear: { x: 560, y: 470, k: 1.75 },
};
export interface Layout { W: number; H: number; sky: number; arrive: number; cabin: number; everest: number; aircraft: number; seat: number; takeoff: number; routes: number; end: number }
export type Chapter = 'sky' | 'arrive' | 'cabin' | 'view' | 'craft' | 'seat' | 'takeoff' | 'map';
const M4 = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), va = new THREE.Vector3(), vb = new THREE.Vector3(), qa = new THREE.Quaternion();
const facing = (from: THREE.Vector3, to: THREE.Vector3, q: THREE.Quaternion) => q.setFromRotationMatrix(M4.lookAt(from, to, UP));

// The walk through the cabin, in the aircraft's own metres: x forward, y up, z right. [progress, eye, look at]
type Key = [number, [number, number, number], [number, number, number]];
const CLOUD = 0.75; // how far down the first stretch the airport takes over from the sky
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
  y = scrollY; flip = getRoute().side === 'left' ? 1 : 0; t = 0; L!: Layout; chapter: Chapter = 'sky'; p = 0; out = shot(); dusk = 1; mapOn = 0; groundY = 0; age = 9; /** The golden-hour picture between clouds and airport: how visible, and how far it has pushed in. */ plate = [0, 0]; /** A flash of dark glass or sun that hides a change of place: [r, g, b, amount]. */ veil = [0, 0, 0, 0]; way = 1;
  private s = { sky: shot(), arrive: shot(), cabin: shot(), view: shot(), craft: shot(), seat: shot(), run: shot(), map: shot(), a: shot() };
  /** The picture of the aircraft this frame. */ readonly ship: Ship = { x: 0, y: 0, s: 1, r: 0, a: 0 };
  private goal = { x: -98, z: -25, D: 1230 }; private c = { ...PARTS.all };
  private path: THREE.CatmullRomCurve3; private home: THREE.Vector3; curve?: THREE.QuadraticBezierCurve3; curveKey = '';
  constructor(private w: World) {
    this.path = everestPath();
    const a = AIRPORTS.PKR; this.home = new THREE.Vector3(wx(a.lon), w.heightAt(a.lon, a.lat) + 0.03, wz(a.lat)); this.y = scrollY;
  }
  get narrow() { return this.L.W < 860; }
  private tall() { return Math.max(1, Math.pow(1.62 / (this.L.W / this.L.H), 0.86)); }

  /** Fills in the camera for a shot described as an orbit round T. */
  private orbit(o: Shot): Shot { const c = Math.cos(o.el); va.set(Math.sin(o.az) * c, Math.sin(o.el), Math.cos(o.az) * c); o.eye.copy(o.T).addScaledVector(va, o.D); facing(o.eye, o.T, o.aim); return o; }
  private base(o: Shot): Shot { o.cloud = 0; o.map = 0; o.S = 0.001; o.show = true; o.cabin = false; o.apron = false; o.seat = false; o.model = false; o.wide = 1; o.pitch = o.roll = 0; o.clouds = 0; o.throttle = 1; o.gear = 0; o.landing = 0; o.sx = o.sy = 0; return o; }

  // ---- shots
  /** Golden hour above the clouds: from the sun round to the Annapurna range, with the aircraft coming by. Then the airport, handing over to arrive() at u = 1.
      The two are joined by a picture of the last moment above the clouds (#plate), so there is never an empty screen between them. */
  private sky(u: number): Shot {
    const ground = u > CLOUD ? this.arrive(0) : undefined, p = this.ship, { W, H } = this.L, slim = this.narrow;
    { // the aircraft overtakes from the right, settles in the middle, and is still there when the airport takes over from the sky
      const q = span(u, 0, 0.64), fly = 1 - Math.pow(1 - span(q, 0.30, 1), 2.2), k = ease(span(u, 0.64, 0.87)), s = (slim ? 0.94 : 0.50) * W / PICTURE.wide, sway = quality.still ? 0 : 1 - k, e = this.stand(0, 0);
      const x = lerp(1.75, 0.5, fly) * W, y = lerp(0.50, slim ? 0.50 : 0.60, fly) * H + Math.sin(this.t * 0.7) * 0.006 * H * sway, r = lerp(9, 5, fly) + Math.sin(this.t * 0.45) * 0.5 * sway;
      p.x = lerp(x, e.x, k); p.y = lerp(y, e.y, k); p.s = lerp(s * lerp(1.25, 1, fly), e.s, k); p.r = r * (1 - k); p.a = q > 0.28 ? 1 : 0;
    }
    if (ground) return ground;
    const o = this.base(this.s.sky), n = this.L.W < this.L.H, q = span(u, 0, 0.64), pan = ease(span(q, 0.04, 0.92)), sink = ease(q), s = MOODS.golden.dir, m = (k: number) => k * 0.001;
    o.ex = EX.ground; o.eye.set(this.home.x - 2.8, lerp(6.15, 5.05, sink), this.home.z + 2); const az = lerp(Math.atan2(s.x + 0.10, s.z - 0.18), Math.PI - 0.10, pan), tilt = lerp(-0.045, n ? -0.03 : -0.012, pan);
    o.fov = lerp(n ? 58 : 44, n ? 34 : 27, pan); va.set(Math.sin(az), tilt, Math.cos(az)); vb.copy(o.eye).add(va); facing(o.eye, vb, o.aim);
    va.set(Math.sin(az), 0, Math.cos(az)).normalize(); o.P.copy(o.eye).addScaledVector(va, m(74));
    o.T.copy(o.P); o.D = m(74); o.clouds = 1; o.cover = 0.56; o.band = [2.0, 3.75]; return o;
  }
  /** The picture standing at the airport. `near` 0 to 1 is the approach, `into` 0 to 1 the move in to a cabin window. */
  private stand(near: number, into: number): Ship {
    const { W, H } = this.L, n = this.narrow, s = (n ? 0.98 : Math.min(0.42, 0.75 * H / W)) * W / PICTURE.wide * lerp(0.86, 1, near), x = (n ? 0.49 : 0.50) * W, y = (n ? 0.68 : 0.775) * H, wx0 = 447 - PICTURE.ax, wy0 = 499 - PICTURE.ay, k = s * Math.exp(Math.log(9) * into), t = ease(span(into, 0, 0.7));
    return { x: lerp(x + wx0 * s, W / 2, t) - wx0 * k, y: lerp(y + wy0 * s, H / 2, t) - wy0 * k, s: k, r: 0, a: 1 };
  }
  /** The aircraft on the stand at Pokhara, seen from exactly where the picture was taken, then in at a cabin window. Moving in is a longer lens, so the ground stays true under it. */
  private arrive(v: number): Shot {
    const o = this.base(this.s.arrive), { W, H } = this.L, into = Math.pow(span(v, 0.62, 1), 1.5), p = Object.assign(this.ship, this.stand(ease(span(v, 0, 0.5)), into));
    o.ex = EX.ground; o.P.copy(this.home); o.P.y = this.home.y * o.ex + 0.00256; o.yaw = Math.PI; o.apron = true; o.gear = 1; o.throttle = 0; o.T.copy(o.P); o.D = PICTURE.far * 0.001; o.az = PICTURE.az + Math.PI; o.el = PICTURE.el;
    o.fov = 2 * Math.atan(H / 2 / (p.s * PICTURE.lens)) * 180 / Math.PI; o.sx = p.x / W - 0.5; o.sy = 0.5 - p.y / H; o.wide = this.narrow ? 0.85 : 0.56; return this.orbit(o);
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
  private craftShot(dt: number, v: number, c: number): Shot {
    const o = this.base(this.s.craft), g = PARTS[craft.part === 'all' && v < 0.20 ? 'props' : craft.part], q = this.c, n = this.narrow, { W, H } = this.L, p = this.ship; for (const k of ['x', 'y', 'k'] as const) q[k] = quality.still ? g[k] : damp(q[k], g[k], 3.2, dt);
    this.path.getPointAt(1, o.P); o.ex = EX.view; o.P.y *= o.ex; o.T.copy(o.P); o.D = 0.057; o.az = 0.62 + (q.x - PICTURE.ax) * 0.00022; o.el = 0.10; o.fov = lerp(25, 20, span(q.k, 1, 2)); o.sx = n ? 0 : 0.10; o.sy = n ? 0.14 : 0.02; o.cloud = 0.95;
    const s = (n ? 0.98 : Math.min(0.62, 1.02 * H / W)) * W / PICTURE.wide * q.k, sway = quality.still ? 0 : 1; p.r = Math.sin(this.t * 0.45) * 0.45 * sway; p.s = s; p.x = (n ? 0.5 : lerp(0.56, 0.62, span(q.k, 1, 1.25))) * W - (q.x - PICTURE.ax) * s + (1 - c) * W * 1.1; p.y = (n ? 0.34 : lerp(0.43, 0.33, span(q.k, 1, 1.25))) * H - (q.y - PICTURE.ay) * s + Math.sin(this.t * 0.7) * 0.005 * H * sway; p.a = c > 0 ? 1 : 0; return this.orbit(o);
  }
  /** Low on the runway facing the sunrise. The aircraft comes over from behind and climbs away. */
  private takeoff(v: number): Shot {
    const o = this.base(this.s.run), n = this.narrow, g = this.home.y * EX.ground + 0.00256, run = ease(span(v, 0, 0.46)), m = (k: number) => k * 0.001;
    o.ex = EX.ground; o.apron = true; o.eye.set(this.home.x + m(190 + 210 * run), g + m(lerp(-2.05, -1.35, run)), this.home.z + m(0.35)); o.fov = n ? 46 : 34; o.yaw = 0;
    const t = span(v, 0.16, 1), x = lerp(-46, 34, span(t, 0, 0.26)) + 620 * Math.pow(span(t, 0.2, 1), 1.7), h = lerp(3.6, 6.2, span(t, 0, 0.26)) + 330 * Math.pow(span(t, 0.2, 1), 1.9);
    o.P.set(o.eye.x + m(x), g + m(h), this.home.z); o.pitch = lerp(0.10, 0.17, span(t, 0.2, 0.6)); o.roll = quality.still ? 0 : Math.sin(this.t * 0.9) * 0.008; o.landing = 0;
    // hold the horizon and the sun, then follow the aircraft up into the blue
    va.set(o.eye.x + 1, o.eye.y + lerp(0.030, 0.055, run), o.eye.z); facing(o.eye, va, o.aim); facing(o.eye, o.P, qa); const chase = ease(span(t, 0.30, 0.62)) ; o.aim.slerp(qa, chase); o.sy = lerp(0, n ? 0.08 : 0.05, chase);
    { const { W, H } = this.L, q = this.ship, f = span(v, 0.10, 1), up = Math.pow(span(f, 0.25, 1), 1.3), sway = quality.still ? 0 : 1; // the picture comes in from the right, lifts its nose and climbs away to the left
      q.x = lerp(1.7, n ? 0.52 : 0.55, 1 - Math.pow(1 - span(f, 0, 0.62), 2.4)) * W - up * (n ? 0.04 : 0.12) * W; q.y = lerp(n ? 0.56 : 0.66, n ? 0.30 : 0.36, up) * H + Math.sin(this.t * 0.9) * 0.004 * H * sway; q.r = lerp(13, 25, ease(span(f, 0.12, 0.6))); q.s = lerp(n ? 1.0 : 0.62, n ? 0.72 : 0.40, up) * W / PICTURE.wide; q.a = v > 0.1 ? 1 : 0; }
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
    o.fov = n ? 46 : 32; o.sy = n ? 0.20 : 0.10; o.T.copy(o.P); o.D = 0.01; o.cabin = o.seat = o.model = true; o.clouds = 0.9; o.cover = 0.42; o.band = [1.7, 2.7]; o.throttle = 1; return o;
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

  private mood(a: Mood, b: Mood, t: number) {
    const A = MOODS[a], B = MOODS[b], U = this.w.U; for (const [u, k] of [['uZenith', 'zen'], ['uHorizon', 'hor'], ['uFog', 'fog'], ['uGlow', 'glow'], ['uSunCol', 'sun'], ['uAmb', 'amb']] as const) U[u].value.lerpColors(A[k], B[k], t);
    U.uSunDir.value.lerpVectors(A.dir, B.dir, t).normalize(); U.uShade.value.set(lerp(A.shade[0], B.shade[0], t), lerp(A.shade[1], B.shade[1], t)); U.uFogD.value = Math.exp(lerp(Math.log(A.fogD), Math.log(B.fogD), t)); U.uFogH.value = lerp(A.fogH, B.fogH, t); this.dusk = lerp(A.dusk, B.dusk, t);
  }

  /** One scroll position in every scene. */
  rehearsal() { const { L } = this, at = (a: number, b: number, t: number) => a + (b - a) * t; return [at(L.sky, L.arrive, 0.2), at(L.sky, L.arrive, 0.6), at(L.sky, L.arrive, 0.8), at(L.arrive, L.cabin, 0.4), at(L.cabin, L.everest, 0.4), at(L.everest, L.aircraft, 0.5), at(L.aircraft, L.seat, 0.3), at(L.takeoff, L.routes, 0.3), at(L.takeoff, L.routes, 0.6), L.routes + 2]; }
  /** Works out this frame's shot. Returns null when the page below covers the scene. */
  step(dt: number, pose?: number): Shot | null {
    const { L } = this; this.t += dt; this.age = (performance.now() - routeSince()) / 1000 + (routeSince() ? 0 : 9);
    this.y = quality.still || Math.abs(scrollY - this.y) > L.H * 3 ? scrollY : damp(this.y, scrollY, 5.2, dt); const y = pose ?? this.y; this.plate[0] = 0; // a slow, heavy camera
    this.way = getRoute().side === 'left' ? 1 : -1; this.flip = clamp(this.flip + this.way * (quality.still ? 1 : dt / 2.6)); if (y > L.end + 4) return null;
    const v = this.veil; v[3] = 0; this.ship.a = 0; const at = (r: number, g: number, b: number, a: number) => { if (a > v[3]) { v[0] = r; v[1] = g; v[2] = b; v[3] = a; } }; this.p = 0; let o: Shot;
    if (y < L.arrive) { this.chapter = 'sky'; this.w.use('annapurna'); const u = span(y, L.sky, L.arrive); o = this.sky(u); this.mood('golden', 'golden', 0); this.plate[0] = ease(span(u, 0.655, CLOUD - 0.015)) * (1 - ease(span(u, CLOUD + 0.015, 0.97))); this.plate[1] = span(u, CLOUD - 0.03, 1); }
    else if (y < L.cabin) { this.chapter = 'arrive'; this.w.use('annapurna'); const q = span(y, L.arrive, L.cabin); o = this.arrive(q); this.mood('golden', 'golden', 0); at(9, 11, 16, ease(span(q, 0.84, 0.96))); }
    else if (y < L.everest) { this.chapter = 'cabin'; this.w.use('everest'); const q = span(y, L.cabin, L.everest); o = this.cabin(q); this.mood('morning', 'morning', 0); at(9, 11, 16, 1 - span(q, 0.0, 0.07)); }
    else if (y < L.seat - L.H * 0.5) {
      this.w.use('everest'); this.p = span(y, L.everest, L.aircraft - L.H); const c = ease(span(y, L.aircraft - L.H, L.aircraft - L.H * 0.1)), a = this.view(this.p); this.chapter = c > 0.4 ? 'craft' : 'view';
      if (c <= 0) o = a; else { const b = this.craftShot(dt, span(y, L.aircraft - L.H * 0.1, L.seat - L.H), c); o = b; if (c < 1) { o = this.s.a; const k = o.T; Object.assign(o, { ...b, T: k, eye: o.eye, aim: o.aim, P: o.P }); o.T.copy(b.T); o.P.copy(b.P); o.eye.lerpVectors(a.eye, b.eye, c); o.aim.slerpQuaternions(a.aim, b.aim, c); o.fov = lerp(a.fov, b.fov, c); o.sx = b.sx * c; o.sy = b.sy * c; } }
      this.mood('morning', 'morning', 0); at(9, 11, 16, ease(span(y, L.seat - L.H * 0.9, L.seat - L.H * 0.56)));
    } else if (y < L.takeoff - L.H * 0.5) {
      this.w.use('range'); o = this.seatShot(dt); this.chapter = 'seat'; this.mood('day', 'day', 0); if (!quality.still) at(9, 11, 16, 1 - ease(span(this.t - this.blink, 0.05, 0.6))); at(9, 11, 16, this.w.settled ? 1 - ease(span(y, L.seat - L.H * 0.44, L.seat - L.H * 0.1)) : 1); at(255, 226, 184, ease(span(y, L.takeoff - L.H * 1.0, L.takeoff - L.H * 0.55)));
    } else {
      this.w.use('annapurna'); const m = span(y, L.routes - L.H * 1.0, L.routes), t = span(y, L.takeoff - L.H * 0.5, L.routes - L.H * 1.0), a = this.takeoff(t), e = ease(m); o = m <= 0 ? a : m >= 1 ? this.map(dt) : this.blend(a, this.map(dt), e, this.s.a);
      this.mood('runway', 'map', span(e, 0.1, 0.6)); this.chapter = m > 0.5 ? 'map' : 'takeoff'; if (m > 0) { const q = this.ship, k = ease(span(m, 0, 0.3)); q.a *= 1 - span(m, 0.12, 0.3); q.s *= lerp(1, 0.25, k); q.y -= k * L.H * 0.25; q.x -= k * L.W * 0.12; } o.model = m > 0.7; if (o.model) o.S *= Math.max(0.02, span(m, 0.7, 1)); // the map keeps its small 3D aircraft, which can point along any route
      at(255, 226, 184, 1 - ease(span(t, 0, 0.12)));
    }
    this.ship.a *= 1 - v[3]; this.mapOn = clamp((o.map - 0.78) / 0.22); this.groundY = this.home.y * o.ex; return o;
  }
  /** Where the apron sits relative to the aircraft, in metres. */
  apron(o: Shot, v: THREE.Vector3) { return v.set(this.home.x, this.groundY + 0.00256, this.home.z).sub(o.P).divideScalar(o.S); }

  /** True if a ridge stands between the camera and a summit. */
  hidden(p: THREE.Vector3, from: THREE.Vector3, ex: number) { for (let i = 4; i < 47; i++) { const t = i / 48, x = lerp(from.x, p.x, t), z = lerp(from.z, p.z, t); if (this.w.heightAt(x / KX + LON0, LAT0 - z / KZ) * ex > lerp(from.y, p.y * ex, t) + 0.12) return true; } return false; }
}
