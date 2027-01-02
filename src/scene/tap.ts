// Tapping the aircraft: the dots that sit on it, and which part lies under a finger.
// Simple solids stand in for the detailed model, so a test costs almost nothing. Metres: nose +x, up +y, right wing +z.
import * as THREE from 'three';
import { craft, type Part } from '../lib/store';

type Spot = Exclude<Part, 'all'>;
/** Where each dot sits, drawn on the right-hand side and mirrored to whichever side faces the camera. The way it faces decides when it can be seen. */
const DOTS: Record<Spot, { at: [number, number, number]; out: [number, number, number]; left?: boolean }> = {
  deck: { at: [10.15, 0.58, 0.98], out: [0.45, 0.35, 0.82] }, props: { at: [4.1, 1.02, 4.05], out: [0.75, 0, 0.66] }, wing: { at: [0.1, 1.72, 8.2], out: [0, 0.9, 0.45] },
  cabin: { at: [6.9, 0.18, 1.45], out: [0, 0.1, 1] }, door: { at: [-7.7, -0.1, -1.44], out: [0, 0, -1], left: true }, gear: { at: [-0.75, -1.12, 1.9], out: [0, -0.2, 1] }, tail: { at: [-13.1, 3.4, 0.16], out: [0, 0.1, 1] },
};
/** Long round bodies: along x from a to b, centred on y and z. */
const TUBES = [{ a: -13.5, b: 12.2, y: 0, z: 0, r: 1.36 }, { a: -1.1, b: 3.3, y: 1.0, z: 4.05, r: 0.62 }, { a: -1.1, b: 3.3, y: 1.0, z: -4.05, r: 0.62 }];
const HIDERS = [{ ...TUBES[0], b: 8.6 }, TUBES[1], TUBES[2]]; // what can stand in front of a dot: the nose is left out because it tapers
/** Flat ones, as boxes: [part, low corner, high corner]. */
const SLABS: [Spot, THREE.Box3][] = ([['wing', [-1.4, 1.35, -13.5], [1.4, 1.85, 13.5]], ['tail', [-14.95, 1.3, -0.16], [-10.0, 5.1, 0.16]], ['tail', [-14.7, 4.4, -3.7], [-12.5, 4.75, 3.7]], ['gear', [-3.3, -1.5, -1.85], [3.0, -0.6, 1.85]], ['gear', [-1.5, -2.6, -2.4], [0.3, -1.4, 2.4]], ['gear', [9.9, -2.6, -0.4], [10.8, -1.1, 0.4]], ['props', [3.1, -0.95, 2.08], [3.75, 3.0, 6.02]], ['props', [3.1, -0.95, -6.02], [3.75, 3.0, -2.08]]] as [Spot, number[], number[]][]).map(([p, a, b]) => [p, new THREE.Box3(new THREE.Vector3(...a), new THREE.Vector3(...b))]);

const ray = new THREE.Ray(), inv = new THREE.Matrix4(), v = new THREE.Vector3(), eye = new THREE.Vector3(), q = new THREE.Vector3(), n = new THREE.Vector3();
/** Distance along the ray to a tube, or Infinity. */
const tube = (t: typeof TUBES[number], grow = 0) => { const { origin: o, direction: d } = ray, y = o.y - t.y, z = o.z - t.z, a = d.y * d.y + d.z * d.z, b = y * d.y + z * d.z, c = y * y + z * z - (t.r + grow) ** 2, k = b * b - a * c; if (a < 1e-9 || k < 0) return Infinity; const s = (-b - Math.sqrt(k)) / a, x = o.x + d.x * s; return s > 0 && x > t.a && x < t.b ? s : Infinity; };

export class Tap {
  private dots = [...document.querySelectorAll<HTMLElement>('.dot')].map((el) => ({ el, k: el.dataset.part as Spot, a: 0 })); private cam?: THREE.PerspectiveCamera; private on = 0;
  ready() { craft.pick = (x, y) => this.pick(x, y); }
  dispose() { craft.pick = undefined; }

  /** Puts every dot over its place on the aircraft. `on` is how far the section's words have faded in. */
  frame(cam: THREE.PerspectiveCamera, rig: THREE.Object3D, W: number, H: number, on: number, still: boolean, dt: number) {
    this.cam = cam; this.on = on; if (on <= 0) { for (const d of this.dots) if (d.a || d.el.style.visibility !== 'hidden') { d.a = 0; d.el.style.visibility = 'hidden'; } return; }
    rig.updateWorldMatrix(true, false); inv.copy(rig.matrixWorld).invert(); eye.copy(cam.position).applyMatrix4(inv);
    for (const d of this.dots) {
      const s = DOTS[d.k], m = s.left || eye.z >= 0 ? 1 : -1; q.set(s.at[0], s.at[1], s.at[2] * m); n.set(s.out[0], s.out[1], s.out[2] * m); v.copy(q).sub(eye); const far = v.length(); v.divideScalar(far);
      let seen = -n.dot(v) > 0.12; if (seen) { ray.set(eye, v); seen = !HIDERS.some((t) => tube(t) < far - 0.35) && (d.k === 'wing' || !ray.intersectBox(SLABS[0][1], n) || n.distanceTo(eye) > far - 0.35); }
      v.copy(q).applyMatrix4(rig.matrixWorld).project(cam); const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H; seen &&= v.z < 1 && x > 16 && x < W - 16 && y > 84 && y < H * 0.9;
      const goal = seen ? on : 0; d.a = still ? goal : d.a + (goal - d.a) * (1 - Math.exp(-dt * 9)); d.el.style.visibility = d.a > 0.03 ? 'visible' : 'hidden'; d.el.style.opacity = d.a.toFixed(2); d.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    }
  }

  /** The part under a point on the page, or null. */
  pick(x: number, y: number): Spot | null {
    if (!this.cam || this.on < 0.5) return null; v.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2, 0.5).unproject(this.cam).applyMatrix4(inv); ray.origin.copy(eye); ray.direction.copy(v.sub(eye)).normalize();
    let best = Infinity, part: Spot | null = null; const take = (d: number, p: Spot) => { if (d < best) { best = d; part = p; } };
    for (const [p, b] of SLABS) if (ray.intersectBox(b, n)) { if (p === 'gear' && n.y < -1.5 && craft.part !== 'gear') continue; take(n.distanceTo(eye), p); } // the legs count only while they are down
    TUBES.forEach((t, i) => { const d = tube(t, 0.06); if (d === Infinity) return; ray.at(d, n); take(d, i ? 'props' : n.x > 9 ? 'deck' : n.x < -10 ? 'tail' : n.z < -0.6 && Math.abs(n.x + 7.7) < 0.9 ? 'door' : 'cabin'); });
    return part;
  }
}
