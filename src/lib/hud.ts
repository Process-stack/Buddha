// Page furniture that follows the camera: airport pins, peak names, the cabin window and header colours.
import * as THREE from 'three';
import { PEAKS, RANGE, type Peak } from '../data/flights';
import { wx, wz, type World } from '../scene/world';
import { PICTURE, type Director, type Shot } from './director';
import { clamp, damp, lerp, span } from './maths';
import { quality } from './quality';
import { CURVE, getSeat, groundVersion, sights } from './seat';
import { getRoute } from './store';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const Y = new THREE.Vector3(0, 1, 0);
type Mark = Peak & { el: HTMLElement; pos: THREE.Vector3; a: number; lane?: number };

type Place = 'sky' | 'arrive' | 'cabin' | 'everest' | 'aircraft' | 'seat' | 'takeoff';

export class Hud {
  private peaks: Mark[]; private far: Mark[] = []; private seenKey = ''; private seenAt = [0, 0]; private seen = new Set<string>(); private base = 0; private m = new THREE.Vector3(); private pins: { el: HTMLElement; pos: THREE.Vector3 }[]; private v = new THREE.Vector3(); private now = '';
  private e = { head: $('header'), big: $('#passing'), stage: $('#shade'), list: $('#peaks'), veil: $('#veil'), plate: $('#plate'), ship: $('#ship'), pic: $('#plate img'), bar: $('#progress i') };
  private stops = [...document.querySelectorAll<HTMLElement>('[data-show]')].map((el) => ({ el, k: el.dataset.show!.split(' ').map(Number), c: el.dataset.in as Place }));
  constructor(private d: Director, private w: World) {
    this.peaks = PEAKS.map((p) => { const [lo, la, h] = w.summit(p.lon, p.lat), el = document.createElement('div'); el.className = 'peak' + (p.top ? ' top' : ''); el.innerHTML = `<b>${p.name}</b><span>${p.m} m</span>`; this.e.list.append(el); return { ...p, el, pos: new THREE.Vector3(wx(lo), h, wz(la)), a: 0 }; });
    this.pins = [...document.querySelectorAll<HTMLElement>('.pin')].map((el) => ({ el, pos: d.point(el.dataset.c!) })); this.measure();
  }
  dispose() { [...this.peaks, ...this.far].forEach((p) => p.el.remove()); }
  /** Names outside the chosen window. A name shows only when that summit is really in sight and inside the glass. */
  private window(o: Shot, cam: THREE.PerspectiveCamera, dt: number, on: number) {
    const { d, v, m, w } = this, { W, H } = d.L, q = getSeat(), r = getRoute(), p = d.seatSpot, n = d.narrow; if (!w.ranged || !p) return;
    if (!this.far.length) this.far = RANGE.map((k) => { let [lo, la, h] = [k.lon, k.lat, -1]; for (let a = -0.014; a <= 0.014; a += 0.0007) for (let b = -0.014; b <= 0.014; b += 0.0007) { const g = w.groundAt(k.lon + a, k.lat + b); if (g > h) [lo, la, h] = [k.lon + a, k.lat + b, g]; } const el = document.createElement('div'); el.className = 'peak' + (k.top ? ' top' : ''); el.innerHTML = `<b>${k.name}</b><span></span>`; this.e.list.append(el); return { ...k, el, pos: new THREE.Vector3(wx(lo), h, wz(la)), a: 0 }; });
    const key = `${d.seatKey} ${q.row} ${q.aisle} ${groundVersion()}`; if (key !== this.seenKey || Math.hypot(p.lon - this.seenAt[0], p.lat - this.seenAt[1]) > 0.02) { this.seenKey = key; this.seenAt = [p.lon, p.lat]; this.seen = new Set(sights(r, q, d.seatAt, true).map((k) => k.peak.name)); for (const k of this.far) k.el.lastElementChild!.textContent = `${Math.round(Math.hypot(k.pos.x - o.P.x, k.pos.z - o.P.z))} km`; }
    const row: { q: Mark; x: number; y: number; up: number }[] = [], eye = m.copy(cam.position).sub(o.P).multiplyScalar(1000).applyAxisAngle(Y, -o.yaw).clone();
    for (const k of this.far) {
      if (!this.seen.has(k.name)) { k.a = quality.still ? 0 : damp(k.a, 0, 9, dt); k.el.style.opacity = k.a.toFixed(2); continue; }
      v.copy(k.pos); const dx = v.x - cam.position.x, dz = v.z - cam.position.z; v.y = (v.y - (dx * dx + dz * dz) / CURVE) * o.ex; m.copy(v).sub(cam.position).applyAxisAngle(Y, -o.yaw); const t = (d.pane.z * 1.45 - eye.z) / m.z, gx = eye.x + m.x * t - d.pane.x, gy = eye.y + m.y * t - 0.28, ok0 = t > 0 && (gx / 0.138) ** 4 + (gy / 0.2) ** 4 < 1;
      let ok = ok0; const up = v.y / Math.hypot(dx, dz); v.project(cam); const sx = (v.x + 1) / 2 * W; ok &&= sx > 10 && sx < W - k.name.length * (n ? 8 : 9.2) - 20; k.a = quality.still ? (ok ? on : 0) : damp(k.a, ok ? on : 0, 9, dt); if (ok) row.push({ q: k, x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, up }); k.el.style.opacity = k.a.toFixed(2);
    }
    // Everest first, then the tallest-looking; names stand in up to three shared rows, and any that would collide are left out
    row.sort((a, b) => +!!b.q.top - +!!a.q.top || b.up - a.up); const top = row.reduce((t, k) => Math.min(t, k.y), 1e9) - 4, lanes = Math.max(1, Math.min(3, Math.floor((top - 34 - (n ? 66 : 78)) / 40) + 1)), kept: { x: number; w: number; lane: number }[] = [];
    this.base = quality.still || Math.abs(this.base - top) > 90 ? top : damp(this.base, top, 6, dt);
    for (const k of row) {
      const wide = k.q.name.length * (n ? 8 : 9.2) + 22, free = (l: number) => !kept.some((c) => (c.lane === l ? k.x < c.x + c.w && c.x < k.x + wide : c.lane > l ? c.x > k.x && c.x < k.x + wide - 12 : k.x > c.x && k.x < c.x + c.w - 12)), all = [0, 1, 2].slice(0, lanes), lane = (k.q.top ? all.reverse() : all).find(free); if (lane === undefined || kept.length >= (n ? 3 : 6)) { k.q.el.style.opacity = '0'; continue; }
      kept.push({ x: k.x, w: wide, lane }); k.q.lane = quality.still ? lane : lerp(k.q.lane ?? lane, lane, 1 - Math.exp(-dt * 9)); k.q.el.style.transform = `translate(${k.x.toFixed(1)}px,${(k.y - 4).toFixed(1)}px)`; k.q.el.style.setProperty('--h', `${(k.y - 4 - this.base + 34 + k.q.lane * 40).toFixed(1)}px`);
    }
  }
  measure() { const top = (s: string) => $(s).getBoundingClientRect().top + scrollY; this.d.L = { W: innerWidth, H: innerHeight, sky: top('#sky-run'), arrive: top('#arrive'), cabin: top('#cabin'), everest: top('#everest'), aircraft: top('#aircraft'), seat: top('#seat'), takeoff: top('#takeoff'), routes: top('#routes'), end: top('#company') }; }
  /** Header colours, one-word titles and the progress line. They follow the camera, not the raw scroll, so words and picture stay together. */
  chrome() {
    const { L, veil } = this.d, H = L.H, y = clamp(this.d.y, 0, 1e9), b = document.body.classList, end = scrollY > L.end - H + 24, map = y > L.routes - H * 0.5, hero = scrollY < H - 60;
    this.e.head.classList.toggle('on-white', end); b.toggle('light', end || map); b.toggle('hero', hero);
    const at: Record<Place, [number, number]> = { sky: [L.sky, L.arrive], arrive: [L.arrive, L.cabin], cabin: [L.cabin, L.everest], everest: [L.everest, L.aircraft - H], aircraft: [L.aircraft - H, L.seat - H * 0.5], seat: [L.seat - H * 0.5, L.takeoff - H * 0.5], takeoff: [L.takeoff - H * 0.5, L.routes - H * 0.7] };
    let dark = 0; for (const { el, k, c } of this.stops) { const q = (y - at[c][0]) / (at[c][1] - at[c][0]), a = span(q, k[0], k[1]) * (1 - span(q, k[2], k[3])); el.style.opacity = a.toFixed(3); el.style.visibility = a > 0.01 ? 'visible' : 'hidden'; if (el.classList.contains('stop')) dark = Math.max(dark, a); }
    const [pa, push] = this.d.plate; this.e.plate.style.opacity = pa.toFixed(3); this.e.plate.style.visibility = pa > 0.002 ? 'visible' : 'hidden'; this.e.pic.style.transform = `scale(${(1 + push * 0.09).toFixed(4)})`;
    this.shade = dark; const [r, g, bl, a] = veil; this.e.veil.style.cssText = `background:rgb(${r},${g},${bl});opacity:${(scrollY > L.end ? 0 : a).toFixed(3)}`; this.e.bar.style.transform = `scaleY(${clamp(y / Math.max(1, L.end - H)).toFixed(4)})`;
  }
  private shade = 0;
  frame(o: Shot, cam: THREE.PerspectiveCamera, dt: number) {
    const { d, v, e } = this, { W, H } = d.L, still = quality.still, n = d.narrow, p = d.ship; document.body.classList.toggle('on-map', d.mapOn > 0.9 && d.y < d.L.end - H * 0.35);
    e.ship.style.visibility = p.a > 0.003 ? 'visible' : 'hidden'; if (p.a > 0.003) { e.ship.style.opacity = p.a.toFixed(3); e.ship.style.transform = `translate(${(p.x - PICTURE.ax).toFixed(2)}px,${(p.y - PICTURE.ay).toFixed(2)}px) rotate(${p.r.toFixed(3)}deg) scale(${p.s.toFixed(4)})`; }
    if (d.mapOn > 0.5) { $('#pins').style.transform = `translateY(${Math.max(0, scrollY - (d.L.end - H)).toFixed(1)}px)`; } // the map stays put while its section scrolls away
    if (d.mapOn > 0.5) for (const p of this.pins) { v.copy(p.pos).project(cam); p.el.style.transform = `translate(${((v.x + 1) / 2 * W).toFixed(1)}px,${((1 - v.y) / 2 * H).toFixed(1)}px)`; }
    if (d.chapter === 'seat') { const q = (d.y - d.L.seat + H * 0.5) / (d.L.takeoff - d.L.seat); this.window(o, cam, dt, span(q, 0.12, 0.2) * (1 - span(q, 0.82, 0.88))); } else if (this.seenKey) { this.seenKey = ''; this.far.forEach((k) => { k.a = 0; k.el.style.opacity = '0'; }); }
    const flying = d.chapter === 'view' || d.chapter === 'craft'; e.stage.style.opacity = String(Math.max(this.shade, flying ? span(d.p, 0.2, 0.26) * (1 - span(d.p, 0.9, 0.97)) : 0)); if (!flying) { if (e.big.style.opacity !== '0') { e.big.style.opacity = '0'; this.peaks.forEach((q) => { q.a = 0; q.el.style.opacity = '0'; }); } return; }
    const lab = span(d.p, 0.24, 0.30) * (1 - span(d.p, 0.9, 0.96)), row: { q: Mark; x: number; y: number }[] = []; let best: { q: Mark; off: number } | undefined;
    for (const q of this.peaks) {
      v.copy(q.pos); v.y *= o.ex; v.project(cam); const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H, vis = v.z < 1 && x > 30 && x < W - 30 && y > 0 && y < H * 0.8 && !d.hidden(q.pos, cam.position, o.ex);
      q.a = still ? (vis ? lab : 0) : damp(q.a, vis ? lab : 0, 7, dt); if (vis) { const off = Math.abs(x / W - 0.5) - (q.top ? 0.24 : 0); if (!best || off < best.off) best = { q, off }; row.push({ q, x, y }); } else q.el.style.opacity = q.a.toFixed(2);
    }
    row.sort((a, b) => b.x - a.x); const lanes: number[] = [];
    for (const r of row) { let k = 0; while (lanes[k] !== undefined && lanes[k] - r.x < (n ? 92 : 128)) k++; lanes[k] = r.x; r.q.lane = lerp(r.q.lane ?? k, k, 1 - Math.exp(-dt * 8)); r.q.el.style.opacity = r.q.a.toFixed(2); r.q.el.style.transform = `translate(${r.x.toFixed(1)}px,${(r.y - 5).toFixed(1)}px)`; r.q.el.style.setProperty('--h', `${Math.max(20, Math.min(26 + r.q.lane * 46, r.y - 60)).toFixed(0)}px`); }
    e.big.style.opacity = String(lab);
    if (best && best.q.name !== this.now && lab > 0) { this.now = best.q.name; e.big.innerHTML = `<b>${best.q.name}</b><span lang="ne">${best.q.ne}</span><i>${best.q.m} m</i>`; for (const q of this.peaks) q.el.classList.toggle('here', q.name === this.now); }
  }
}
