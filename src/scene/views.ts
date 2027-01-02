// The Everest range rendered in Blender (Cycles) from points along the flight, projected back onto the live terrain.
// The live mesh supplies the parallax, the pictures supply the rock, snow and light, so the scroll still flies the camera.
import * as THREE from 'three';
import { resolve, url } from '../lib/assets';
import { clamp, damp, span } from '../lib/maths';
import type { World } from './world';

// Where along the flight each picture was rendered, 0 to 1, in the order of blender/data/everest_path.json: every 4 km, then every 2 km among the big peaks.
const STOPS = [...Array.from({ length: 21 }, (_, i) => ({ id: i, at: i / 20 })), ...Array.from({ length: 10 }, (_, i) => ({ id: 21 + i, at: (10.5 + i) / 20 }))].sort((a, b) => a.at - b.at);
const D = Math.PI / 180, SPAN = [-32 * D, 32 * D, -18 * D, 7 * D] as const, END = [-76 * D, 68 * D, -50 * D, 8 * D] as const;
const TAN = { l: -0.66, r: 0.66, t: 0.14, b: -0.345 }; // the part of the view each depth picture covers

/** Shader side. seen() returns the rendered colour in rgb, mountain (1) or sky (0) in a, and how far to trust it in `m`. */
export const VIEWS = /* glsl */`
  uniform sampler2D vA,vB,vR,dA,dB; uniform vec3 eA,eB; uniform vec2 uK; uniform vec4 uPic; uniform vec4 uV; // trust in A, in B, in the wide view from the last point, and how far from A to B
  vec2 lonlat(vec3 d){ return vec2(atan(d.x,-d.z),asin(clamp(d.y/length(d),-1.,1.))); }
  float trust(sampler2D dep, vec3 d, bool sky){
    if(d.z>-.01) return 0.; vec2 a=lonlat(d), e=min(a-vec2(${SPAN[0].toFixed(5)},${SPAN[2].toFixed(5)}),vec2(${SPAN[1].toFixed(5)},${SPAN[3].toFixed(5)})-a); float c=smoothstep(0.,.05,e.x)*smoothstep(0.,.02,sky?1.:e.y); if(sky&&e.y<=0.) return 0.;
    vec2 q=(d.xy/-d.z-vec2(${TAN.l},${TAN.b}))/vec2(${(TAN.r - TAN.l).toFixed(4)},${(TAN.t - TAN.b).toFixed(4)}); vec2 p=vec2(.0009,.0018); float z=max(max(texture2D(dep,q+p).r,texture2D(dep,q-p).r),max(texture2D(dep,q+vec2(p.x,-p.y)).r,texture2D(dep,q+vec2(-p.x,p.y)).r));
    float l=length(d); return c*(sky?smoothstep(.55,.7,z/l):1.-smoothstep(1.025,1.07,l/max(z,.01))); }
  vec4 shot(sampler2D t, vec3 d){ vec2 a=lonlat(d); return texture2D(t,vec2((a.x-(${SPAN[0].toFixed(5)}))/${(SPAN[1] - SPAN[0]).toFixed(5)},(${SPAN[3].toFixed(5)}-a.y)/${(SPAN[3] - SPAN[2]).toFixed(5)})); }
  vec4 seen(vec3 p, bool sky, out float m){
    m=0.; vec4 c=vec4(0.); float a=0.,b=0.; vec3 da=p-eA, db=p-eB;
    if(uV.x>0.) a=uV.x*trust(dA,da,sky); if(uV.y>0.) b=uV.y*trust(dB,db,sky);
    if(sky){ a*=uK.x; b*=uK.y; } // skylines have no distance to go by, so they only count close to where they were rendered
    float wa=a*(1.-uV.w)+a*1e-3, wb=b*uV.w+b*1e-3; m=max(a,b); if(wa+wb>1e-5){ if(wa>0.) c+=shot(vA,da)*wa; if(wb>0.) c+=shot(vB,db)*wb; c/=wa+wb; }
    if(uV.z>0.){ // rendered from this very spot, so it goes over the others
      vec3 d=p-eB; vec2 l=lonlat(d), lo=vec2(${END[0].toFixed(5)},${END[2].toFixed(5)}), hi=vec2(${END[1].toFixed(5)},${END[3].toFixed(5)}), e=min(l-lo,hi-l); float r=d.z>0.&&abs(l.x)>2.?0.:uV.z*smoothstep(0.,.05,e.x)*smoothstep(0.,.05,l.y-lo.y)*step(l.y,hi.y);
      if(r>0.){ vec4 k=texture2D(vR,vec2((l.x-lo.x)/(hi.x-lo.x),(hi.y-l.y)/(hi.y-lo.y))); float n=mix(m,1.,r); c=mix(c*m,k,r)/max(n,1e-4); m=n; } }
    c.rgb=mix(vec3(dot(c.rgb,vec3(.25,.6,.15))),c.rgb,uPic.a)*uPic.rgb; return c; }
`;

/** A picture goes to the graphics chip in strips, one a frame, because sending it whole would hold up the scroll. */
interface Slot { tex?: THREE.Texture; rt?: THREE.WebGLRenderTarget; strips?: ImageBitmap[]; sent: number; t: number; used: number }
const STRIP = 0.7e6; // pixels
const drop = (s: Slot) => { s.strips?.slice(s.sent).forEach((b) => b.close()); s.rt?.dispose(); };
export class Views {
  private slots = new Map<string, Slot>(); private frame = 0; private cam = new THREE.PerspectiveCamera(); private blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); private eyes: THREE.Vector3[]; private off = false;
  /** For each point on the flight, how far the ground is in every direction. All made behind the opening film. */
  private depth = STOPS.map(() => undefined as THREE.WebGLRenderTarget | undefined);
  readonly U = { vA: { value: this.blank as THREE.Texture }, vB: { value: this.blank as THREE.Texture }, vR: { value: this.blank as THREE.Texture }, dA: { value: this.blank as THREE.Texture }, dB: { value: this.blank as THREE.Texture }, eA: { value: new THREE.Vector3() }, eB: { value: new THREE.Vector3() }, uV: { value: new THREE.Vector4() }, uK: { value: new THREE.Vector2() } };
  constructor(path: THREE.CatmullRomCurve3, private ex: number) { this.blank.needsUpdate = true; this.eyes = STOPS.map((s) => { const p = path.getPointAt(s.at); p.y *= ex; return p; }); }

  private get(name: string): Slot {
    let s = this.slots.get(name); if (s) { s.used = this.frame; return s; } s = { t: 0, used: this.frame, sent: 0 }; this.slots.set(name, s); const slot = s;
    void (async () => {
      const blob = await (await fetch(resolve(url(`/views/everest_${name}.webp`)))).blob(), img = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); const n = Math.ceil(img.width * img.height / STRIP), tall = Math.ceil(img.height / n), strips = await Promise.all(Array.from({ length: n }, (_, i) => createImageBitmap(img, 0, i * tall, img.width, Math.min(tall, img.height - i * tall), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))), { width, height } = img; img.close(); if (this.off || this.slots.get(name) !== slot) { strips.forEach((b) => b.close()); return; }
      slot.rt = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, colorSpace: THREE.SRGBColorSpace, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); slot.rt.texture.flipY = false; slot.strips = strips;
    })().catch(() => { /* the live mountains stay on show */ });
    return s;
  }
  /** Sends one strip of whichever picture is needed most. */
  private send(gl: THREE.WebGLRenderer) {
    let s: Slot | undefined; for (const k of this.slots.values()) if (k.strips && (!s || k.used > s.used)) s = k; if (!s) return;
    const b = s.strips![s.sent], tall = Math.ceil(s.rt!.height / s.strips!.length), from = new THREE.Texture(b as unknown as HTMLImageElement); from.flipY = false; from.colorSpace = THREE.SRGBColorSpace; if (!s.sent) gl.initRenderTarget(s.rt!);
    gl.copyTextureToTexture(from, s.rt!.texture, null, new THREE.Vector2(0, s.sent * tall)); from.dispose(); b.close(); if (++s.sent === s.strips!.length) { s.strips = undefined; s.tex = s.rt!.texture; }
  }
  /** What the terrain hides from one of the points: distance to the first ground in every direction. */
  private survey(gl: THREE.WebGLRenderer, w: World, i: number) {
    const had = this.depth[i]; if (had) return had; const r = (this.depth[i] = new THREE.WebGLRenderTarget(1280, 534, { type: THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }));
    const c = this.cam, n = 0.4, was = w.U.uEx.value; c.projectionMatrix.makePerspective(TAN.l * n, TAN.r * n, TAN.t * n, TAN.b * n, n, 500, gl.coordinateSystem); c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); c.position.copy(this.eyes[i]); c.quaternion.identity(); c.updateMatrixWorld(true);
    w.use('everest'); w.U.uEx.value = this.ex; w.depth(gl, c, r); w.U.uEx.value = was; return r;
  }
  /** Surveys a few more points. Called while the opening film covers the scene. */
  prepare(gl: THREE.WebGLRenderer, w: World, many: number) { for (let i = 0; i < STOPS.length && many > 0; i++) if (!this.depth[i]) { this.survey(gl, w, i); many--; } }
  /** near: how much of the Everest flight is on screen, 0 to 1. Pictures ahead of the camera load before they are needed. */
  update(gl: THREE.WebGLRenderer, w: World, eye: THREE.Vector3, on: boolean, soon: boolean, dt: number, still: boolean) {
    const V = this.U.uV.value, e = this.eyes, n = STOPS.length - 1; this.frame++; this.send(gl);
    if (!on) { V.set(0, 0, 0, 0); this.U.vA.value = this.U.vB.value = this.U.vR.value = this.blank; // let go of pictures before they are released
      if (soon) { this.get('00'); this.get('01'); this.get('end'); } else if (this.slots.size) this.trim(0); return; }
    let i = 0; while (i < n - 1 && eye.x > e[i + 1].x) i++; const f = clamp((eye.x - e[i].x) / (e[i + 1].x - e[i].x)), id = (k: number) => String(STOPS[k].id).padStart(2, '0');
    const step = (s: Slot) => { s.t = s.tex ? (still ? 1 : damp(s.t, 1.02, 5, dt)) : 0; return Math.min(1, s.t); }, A = this.get(id(i)), B = this.get(id(i + 1)); if (i + 2 <= n) this.get(id(i + 2)); if (i > 0) this.get(id(i - 1));
    this.U.dA.value = this.survey(gl, w, i).texture; this.U.dB.value = this.survey(gl, w, i + 1).texture; // after the first visit this only looks them up
    const R = this.get('end'), r = i >= n - 6 ? step(R) * (1 - span(eye.distanceTo(e[n]), 0.15, 1.2)) : 0;
    this.U.vA.value = A.tex ?? this.blank; this.U.vB.value = B.tex ?? this.blank; this.U.vR.value = R.tex ?? this.blank; this.U.eA.value.copy(e[i]); this.U.eB.value.copy(e[i + 1]); V.set(step(A), step(B), r, f); this.U.uK.value.set(1 - span(eye.distanceTo(e[i]), 0.03, 0.25), 1 - span(eye.distanceTo(e[i + 1]), 0.03, 0.25)); this.trim(7);
  }
  private trim(keep: number) { if (this.slots.size <= keep) return; for (const [k, s] of [...this.slots].sort((a, b) => a[1].used - b[1].used)) { if (this.slots.size <= keep || s.used >= this.frame - 1) break; drop(s); this.slots.delete(k); } }
  dispose() { this.off = true; this.slots.forEach(drop); this.depth.forEach((d) => d?.dispose()); this.blank.dispose(); }
}
