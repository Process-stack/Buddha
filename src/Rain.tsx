import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getWeather, watchWeather } from './lib/weather';

const top = (s: string) => (document.querySelector(s)?.getBoundingClientRect().top ?? 0) + scrollY;
/** How much rain or snow falls in front of the camera here: on the first page, at the airport and at take-off. High over Everest and inside the cabin there is none. */
export function outdoors(y: number, H: number, at: { arrive: number; cabin: number; takeoff: number; routes: number }) {
  const up = (a: number, b: number) => Math.min(1, Math.max(0, (y - a) / (b - a))), air = at.arrive - (at.arrive - H) * 0.34;
  if (at.routes < H * 3) return 1 - up(0, H * 0.7); // the page without 3D
  return Math.max(1 - up(H * 0.5, H * 1.1), up(air - H * 0.25, air + H * 0.15) * (1 - up(at.cabin - (at.cabin - at.arrive) * 0.34, at.cabin - (at.cabin - at.arrive) * 0.16)), up(at.takeoff - H * 0.45, at.takeoff - H * 0.1) * (1 - up(at.routes - H * 1.5, at.routes - H * 0.9)));
}
/** Falling rain or snow, in three depths. */
export function Rain() {
  const el = useRef<HTMLCanvasElement>(null), w = useSyncExternalStore(watchWeather, getWeather), wet = w.rain > 0 || w.snow > 0;
  useEffect(() => {
    const c = el.current; if (!c || !wet || matchMedia('(prefers-reduced-motion: reduce)').matches) return; const g = c.getContext('2d')!; let W = 0, H = 0, id = 0, last = 0, shown = 0, at = { arrive: 0, cabin: 0, takeoff: 0, routes: 0 }, looked = -1e9;
    const snow = w.snow > 0, amount = Math.max(w.rain, w.snow), lean = Math.min(0.42, w.wind / 60) + 0.05, many = Math.round((snow ? 150 : 210) * (0.35 + amount * 0.75) * Math.min(1, innerWidth / 1100 + 0.25)), drop = Array.from({ length: many }, (_, i) => ({ x: Math.random() * 1.4 - 0.2, y: Math.random(), d: i % 3, s: 0.8 + Math.random() * 0.4, p: Math.random() * 6.28 }));
    const fit = () => { W = c.width = innerWidth; H = c.height = innerHeight; looked = -1e9; }; fit(); addEventListener('resize', fit);
    const draw = (t: number) => {
      id = requestAnimationFrame(draw); if (t - last < 15) return; const dt = Math.min(0.05, (t - last) / 1000); last = t; if (t - looked > 1000) { looked = t; at = { arrive: top('#arrive'), cabin: top('#cabin'), takeoff: top('#takeoff'), routes: top('#routes') }; }
      const on = outdoors(scrollY, innerHeight, at); shown += (on - shown) * Math.min(1, dt * 5); if (shown < 0.01) { if (c.style.opacity !== '0') { c.style.opacity = '0'; g.clearRect(0, 0, W, H); } return; } c.style.opacity = shown.toFixed(2); g.clearRect(0, 0, W, H); g.lineCap = 'round';
      for (let d = 0; d < 3; d++) {
        const near = [0.5, 0.75, 1.15][d]; g.beginPath(); g.strokeStyle = `rgba(222,232,246,${[0.20, 0.28, 0.34][d]})`; g.fillStyle = `rgba(250,252,255,${[0.5, 0.7, 0.9][d]})`; g.lineWidth = [0.8, 1.1, 1.6][d];
        for (const p of drop) { if (p.d !== d) continue; const v = (snow ? 0.11 : 1.55) * near * p.s; p.y += v * dt; p.x -= v * dt * lean * (H / W) * (snow ? 1.4 : 1); if (p.y > 1.05) { p.y = -0.06; p.x = Math.random() * 1.5 - 0.1; }
          const x = p.x * W + (snow ? Math.sin(t / 900 + p.p) * 14 * near : 0), y = p.y * H; if (snow) { const r = near * 2.1 * p.s; g.moveTo(x + r, y); g.arc(x, y, r, 0, 6.29); } else { const l = 46 * near * p.s; g.moveTo(x, y); g.lineTo(x + l * lean, y - l); } }
        if (snow) g.fill(); else g.stroke();
      }
    };
    id = requestAnimationFrame(draw); return () => { cancelAnimationFrame(id); removeEventListener('resize', fit); };
  }, [wet, w.rain, w.snow, w.wind]);
  return wet ? <canvas ref={el} id="rain" aria-hidden="true" /> : null;
}
