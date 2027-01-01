// Picks how many pixels to draw so that scrolling stays smooth on this particular computer.
import { quality } from './quality';

const TARGET = 13, SLOW = 18.5; // graphics milliseconds to aim for, and the gap between frames that counts as falling behind
const mid = (a: number[]) => [...a].sort((p, q) => p - q)[a.length >> 1];

export class Pace {
  /** Pixels in the picture. Starts at a size most laptops manage and is corrected from real timings. */
  pixels = quality.pixels ?? (quality.low ? 0.9e6 : 1.35e6);
  private gl: WebGL2RenderingContext; private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null; private asked: WebGLQuery[] = []; private open: WebGLQuery | null = null;
  private gpu: number[] = []; private gaps: number[] = []; private before = 0; private was = 0; private stuck = false; private skip = 0; private most = 3.2e6;
  constructor(gl: WebGL2RenderingContext) { this.gl = gl; this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); }

  /** Device pixels per page pixel. */
  ratio(W: number, H: number) { return Math.min(quality.dpr[1], devicePixelRatio || 1, Math.sqrt(this.pixels / (W * H))); }
  begin() { if (!this.ext || this.asked.length > 4) return; this.open = this.gl.createQuery(); if (this.open) this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.open); }
  end() { if (this.ext && this.open) { this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.asked.push(this.open); this.open = null; } this.collect(); }
  private collect() {
    const g = this.gl; while (this.ext && this.asked.length) { const q = this.asked[0]; if (!g.getQueryParameter(q, g.QUERY_RESULT_AVAILABLE)) break; const ms = g.getQueryParameter(q, g.QUERY_RESULT) / 1e6, bad = g.getParameter(this.ext.GPU_DISJOINT_EXT); g.deleteQuery(q); this.asked.shift(); if (!bad && ms > 0 && ms < 400) this.gpu.push(ms); }
  }
  /** Call once a frame with the time since the last one. `free` means nobody is watching closely, so the picture may also get sharper. */
  frame(gap: number, free: boolean) {
    if (quality.pixels || quality.still) return; if (this.skip-- > 0) { this.gpu.length = this.gaps.length = 0; return; } if (gap < 200) this.gaps.push(gap); if (this.gaps.length < 30) return;
    const gaps = mid(this.gaps), gpu = this.gpu.length > 8 ? mid(this.gpu) : 0; this.gaps.length = this.gpu.length = 0;
    if (gaps > SLOW && (gpu ? gpu > TARGET * 1.2 : !this.stuck)) {
      if (!gpu && this.before && gaps > this.was * 0.93) { this.pixels = this.before; this.stuck = true; return; } // fewer pixels did not help, so something else sets the pace: take them back
      this.before = this.pixels; this.was = gaps; this.pixels = Math.max(quality.low ? 0.5e6 : 0.8e6, this.pixels * Math.min(0.85, Math.max(0.55, (gpu ? TARGET / gpu : 16 / gaps)))); this.most = this.pixels * 1.05; this.skip = 6; // never climb back to a size that was too slow
    } else if (free && gpu && gpu < TARGET * 0.55 && this.pixels < this.most) { this.pixels = Math.min(this.most, this.pixels * 1.2); this.skip = 6; }
  }
}
