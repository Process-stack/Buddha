// Page furniture that follows the camera: airport pins, peak names, the cabin window and header colours.
import * as THREE from 'three';
import { PEAKS, type Peak } from '../data/flights';
import { wx, wz, type World } from '../scene/world';
import type { Director, Shot } from './director';
import { clamp, damp, ease, lerp, span } from './maths';
import { quality } from './quality';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
type Mark = Peak & { el: HTMLElement; pos: THREE.Vector3; a: number; lane?: number };

export class Hud {
  private peaks: Mark[]; private pins: { el: HTMLElement; pos: THREE.Vector3 }[]; private v = new THREE.Vector3(); private now = '';
  private e = { head: $('header'), hero: $('.hero'), climb: $('#climb'), hole: $('#hole'), note: $('#wall-note'), big: $('#passing'), stage: $('#view .sticky'), list: $('#peaks') };
  constructor(private d: Director, w: World) {
    this.peaks = PEAKS.map((p) => { const [lo, la, h] = w.summit(p.lon, p.lat), el = document.createElement('div'); el.className = 'peak' + (p.top ? ' top' : ''); el.innerHTML = `<b>${p.name}</b><span>${p.m} m</span>`; this.e.list.append(el); return { ...p, el, pos: new THREE.Vector3(wx(lo), h, wz(la)), a: 0 }; });
    this.pins = [...document.querySelectorAll<HTMLElement>('.pin')].map((el) => ({ el, pos: d.point(el.dataset.c!) })); this.measure();
  }
  dispose() { this.peaks.forEach((p) => p.el.remove()); }
  measure() { const top = (s: string) => $(s).getBoundingClientRect().top + scrollY; this.d.L = { W: innerWidth, H: innerHeight, climb: top('#climb'), routes: top('#routes'), everest: top('#everest'), stage: top('#view'), stageH: $('#view').offsetHeight, craft: top('#aircraft'), end: top('#company') }; }
  chrome() {
    const { L } = this.d, y = scrollY, b = document.body.classList, end = y > L.end - 64, p = (y - L.stage) / Math.max(1, L.stageH - L.H), toMap = L.routes - L.H * 0.5;
    this.e.head.classList.toggle('on-wall', y > L.everest - 4 && y < L.stage + 20); this.e.head.classList.toggle('on-white', end);
    b.toggle('light', end || (y > toMap && y < L.everest) || (y >= L.everest && p < 0.1) || y > L.craft - L.H * 0.4); b.toggle('sheet-on', y > L.craft - 60 && !end);
    this.e.hero.style.setProperty('--fade', (1 - span(y, L.H * 0.12, L.H * 0.55)).toFixed(3)); this.e.climb.style.setProperty('--fade', (span(y, L.climb - L.H * 0.35, L.climb) * (1 - span(y, L.routes - L.H * 1.05, L.routes - L.H * 0.7))).toFixed(3));
  }
  frame(o: Shot, cam: THREE.PerspectiveCamera, dt: number) {
    const { d, v, e } = this, { W, H } = d.L, still = quality.still, n = d.narrow; document.body.classList.toggle('on-map', d.mapOn > 0.9 && d.y < d.L.everest - H * 0.4);
    if (d.mapOn > 0.5) for (const p of this.pins) { v.copy(p.pos).project(cam); p.el.style.transform = `translate(${((v.x + 1) / 2 * W).toFixed(1)}px,${((1 - v.y) / 2 * H).toFixed(1)}px)`; }
    if (d.chapter !== 'view' && d.chapter !== 'craft') return;
    const z = ease(span(d.p, 0.06, 0.24)); e.hole.style.transform = `scale(${(1 + z * z * 7.5).toFixed(3)})`; e.hole.style.visibility = z >= 1 ? 'hidden' : 'visible'; e.note.style.opacity = String(1 - span(d.p, 0.05, 0.13));
    const lab = span(d.p, 0.2, 0.26) * (1 - span(d.p, 0.84, 0.88)), row: { q: Mark; x: number; y: number }[] = []; let best: { q: Mark; off: number } | undefined;
    for (const q of this.peaks) {
      v.copy(q.pos); v.y *= o.ex; v.project(cam); const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H, vis = v.z < 1 && x > 30 && x < W - 30 && y > 0 && y < H * 0.8 && !d.hidden(q.pos, cam.position, o.ex);
      q.a = still ? (vis ? lab : 0) : damp(q.a, vis ? lab : 0, 7, dt); if (vis) { const off = Math.abs(x / W - 0.5) - (q.top ? 0.12 : 0); if (!best || off < best.off) best = { q, off }; row.push({ q, x, y }); } else q.el.style.opacity = q.a.toFixed(2);
    }
    row.sort((a, b) => b.x - a.x); const lanes: number[] = [];
    for (const r of row) { let k = 0; while (lanes[k] !== undefined && lanes[k] - r.x < (n ? 92 : 128)) k++; lanes[k] = r.x; r.q.lane = lerp(r.q.lane ?? k, k, 1 - Math.exp(-dt * 8)); r.q.el.style.opacity = r.q.a.toFixed(2); r.q.el.style.transform = `translate(${r.x.toFixed(1)}px,${(r.y - 5).toFixed(1)}px)`; r.q.el.style.setProperty('--h', `${Math.max(20, Math.min(26 + r.q.lane * 46, r.y - 60)).toFixed(0)}px`); }
    e.big.style.opacity = String(lab); e.stage.style.setProperty('--dusk', clamp(lab).toFixed(2));
    if (best && best.q.name !== this.now && lab > 0) { this.now = best.q.name; e.big.innerHTML = `<b>${best.q.name}</b><span lang="ne">${best.q.ne}</span><i>${best.q.m} m</i>`; for (const q of this.peaks) q.el.classList.toggle('here', q.name === this.now); }
  }
}
