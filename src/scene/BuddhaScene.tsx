import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, createPortal, useFrame, useThree } from '@react-three/fiber';
import { Environment, useGLTF } from '@react-three/drei';
import { BloomEffect, ClearPass, Effect, EffectComposer, EffectPass, Pass, RenderPass, ToneMappingEffect, ToneMappingMode, VignetteEffect } from 'postprocessing';
import * as THREE from 'three';
import { AIRPORTS, FLIGHTS } from '../data/flights';
import { FILES, resolve, url, withDraco } from '../lib/assets';
import { Director, DOWN, RADIANCE } from '../lib/director';
import { Hud } from '../lib/hud';
import { clamp, ease, lerp } from '../lib/maths';
import { Tap } from './tap';
import { getSky, suffix } from '../lib/clock';
import { Pace } from '../lib/pace';
import { quality } from '../lib/quality';
import { setGround, setScreen } from '../lib/seat';
import { getRoute } from '../lib/store';
import { clear, suspend } from 'suspend-react';
import { AtrAircraft, type AircraftHandle } from './AtrAircraft';
import { CABIN, Cabin, WindowSeal, dim } from './Cabin';
import { buildClouds } from './clouds';
import { HimalayaTerrain } from './HimalayaTerrain';
import { GROUND, NightLights, Tarmac, TyreSmoke, contact, puff } from './Tarmac';
import type { World } from './world';

/** Blender's "Medium High Contrast" look on top of AgX, which three.js does not have built in. */
class LookEffect extends Effect { constructor() { super('Look', 'void mainImage(const in vec4 c,const in vec2 uv,out vec4 o){ vec3 x=c.rgb; float l=dot(x,vec3(.2126,.7152,.0722)); x=max(mix(vec3(l),x,1.34),0.); x=mix(x,x*x*(3.-2.*x),.45); o=vec4(x,c.a); }'); } }
/** One pixel that is not a number would be smeared over the whole screen by the bloom and turn it black. This stops it first. */
class CleanPass extends Pass {
  constructor() { super('Clean'); this.fullscreenMaterial = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { t: { value: null } }, vertexShader: 'out vec2 u; void main(){ u=position.xy*.5+.5; gl_Position=vec4(position.xy,1.,1.); }', fragmentShader: 'in vec2 u; out vec4 o; uniform sampler2D t; void main(){ vec3 c=texture(t,u).rgb; o=vec4(any(isnan(c))||any(isinf(c))?vec3(0.):clamp(c,0.,80.),1.); }' }); }
  render(gl: THREE.WebGLRenderer, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget | null) { (this.fullscreenMaterial as THREE.ShaderMaterial).uniforms.t.value = from.texture; gl.setRenderTarget(this.renderToScreen ? null : to); gl.render(this.scene, this.camera); }
}
const SIZE = new THREE.Vector2();
const EXPOSURE = 2.55; // set so sunlit white paint lands just under display white

function Routes({ director }: { director: Director }) {
  const kit = useMemo(() => {
    const g = new THREE.Group(), dim = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.9, 0.9), transparent: true, opacity: 0 }), arcs: Record<string, THREE.Mesh> = {}, dots: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>> = {};
    for (const k of Object.keys(FLIGHTS)) { const [a, b] = k.split('-'); if (arcs[`${b}-${a}`]) continue; g.add((arcs[k] = new THREE.Mesh(new THREE.TubeGeometry(director.arc(a, b), 48, 0.55, 6), dim))); }
    const ring = new THREE.CylinderGeometry(3.6, 3.6, 1.4, 28); for (const c of Object.keys(AIRPORTS)) { const m = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ transparent: true })); m.position.copy(director.point(c)); g.add((dots[c] = m)); }
    const hot = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ transparent: true, uniforms: { uA: { value: 0 }, uG: { value: 1 }, uC: { value: new THREE.Color('#f08a00') } }, vertexShader: 'varying float u;void main(){u=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float u;uniform float uA,uG;uniform vec3 uC;void main(){if(u>uG)discard;gl_FragColor=vec4(uC*.75,uA);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' })); hot.renderOrder = 3; g.add(hot);
    return { g, dim, arcs, dots, hot, key: '' };
  }, [director]);
  useFrame(() => {
    const on = director.mapOn, r = getRoute(), k = `${r.from}-${r.to}`; kit.g.visible = on > 0; if (!on) return; kit.dim.opacity = on * 0.8; kit.hot.material.uniforms.uA.value = on; kit.hot.material.uniforms.uG.value = quality.still ? 1 : ease(clamp(director.age / 1.1));
    if (director.curve && kit.key !== director.curveKey) { kit.key = director.curveKey; kit.hot.geometry.dispose(); kit.hot.geometry = new THREE.TubeGeometry(director.curve, 72, 1.5, 8); }
    for (const [c, m] of Object.entries(kit.dots)) { const a = c === r.from || c === r.to, z = (a ? 1.35 : 0.8) * (director.narrow ? 1.5 : 1); m.material.opacity = on; m.material.color.set(a ? '#e08200' : '#f4f4f4'); m.scale.set(z, 1, z); }
    for (const [n, m] of Object.entries(kit.arcs)) m.visible = n !== k && n !== `${r.to}-${r.from}`;
  }, 0);
  useEffect(() => () => kit.g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }), [kit]);
  return <primitive object={kit.g} />;
}

/** Everything measured in metres: aircraft, apron, its lights and shadows. */
function Hangar({ world, seal, cabin, craft, rig, plane, apron, sun, env, flood }: { flood: React.RefObject<THREE.PointLight | null>; world: World; rig: React.RefObject<THREE.Group | null>; plane: React.RefObject<AircraftHandle | null>; apron: React.RefObject<THREE.Group | null>; sun: React.RefObject<THREE.DirectionalLight | null>; cabin: React.RefObject<THREE.Group | null>; seal: React.RefObject<THREE.Group | null>; craft: React.RefObject<THREE.Group | null>; env: React.RefObject<THREE.HemisphereLight | null> }) {
  const target = useMemo(() => new THREE.Object3D(), []), size = quality.low ? 1024 : 2048;
  return (
    <>
      <Environment files={FILES.sky} background={false} environmentIntensity={0.62} />
      <fogExp2 attach="fog" args={[world.U.uFog.value, 0.00042]} />
      <directionalLight ref={sun} castShadow target={target} shadow-mapSize={[size, size]} shadow-bias={-0.0003} shadow-normalBias={0.035} shadow-radius={3} shadow-camera-left={-34} shadow-camera-right={34} shadow-camera-top={24} shadow-camera-bottom={-24} shadow-camera-near={1} shadow-camera-far={140} />
      <primitive object={target} />
      <hemisphereLight ref={env} args={['#ffffff', '#6f6a60', 0.2]} />
      <group ref={rig} rotation-order="YZX">
        <group ref={craft}><AtrAircraft ref={plane} sun={world.U.uSunDir.value} sunColour={world.U.uSunCol.value} /></group>
        <group ref={cabin} visible={false}><Cabin /></group>
        <group ref={seal} visible={false}><WindowSeal /></group>
      </group>
      <group ref={apron}><Tarmac /><NightLights on={world.U.uNight} /><TyreSmoke at={DOWN} /></group>
      <pointLight ref={flood} position={[13, 9, 17]} color="#ffe0b0" distance={70} decay={1.7} intensity={0} />
    </>
  );
}

function Stage({ world, onReady }: { world: World; onReady: () => void }) {
  const sky3d = suspend(() => buildClouds(world), ['clouds', world]);
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene), pace = useMemo(() => new Pace(gl.getContext() as WebGL2RenderingContext), [gl]), hangar = useMemo(() => new THREE.Scene(), []), director = useMemo(() => new Director(world), [world]), hud = useMemo(() => new Hud(director, world), [director, world]), tap = useMemo(() => new Tap(), []);
  const cam = useMemo(() => new THREE.PerspectiveCamera(30, 1, 1, 3000), []), cam2 = useMemo(() => new THREE.PerspectiveCamera(30, 1, 0.3, 6000), []), v = useMemo(() => new THREE.Vector3(), []);
  const flood = useRef<THREE.PointLight>(null), rig = useRef<THREE.Group>(null), plane = useRef<AircraftHandle>(null), apron = useRef<THREE.Group>(null), cabin = useRef<THREE.Group>(null), craftG = useRef<THREE.Group>(null), sun = useRef<THREE.DirectionalLight>(null), sky = useRef<THREE.HemisphereLight>(null), wind = useRef(0), shown = useRef(0), warm = useRef(false), seal = useRef<THREE.Group>(null), drawn = useRef(''), touched = useRef(0), owed = useRef(0);
  useEffect(() => { const f = () => { touched.current = performance.now(); }, list = ['scroll', 'pointerdown', 'pointermove', 'keydown', 'wheel', 'input']; list.forEach((n) => addEventListener(n, f, { passive: true })); return () => list.forEach((n) => removeEventListener(n, f)); }, []);

  // Two scenes, one lens: mountains in kilometres first, then the aircraft in metres over them.
  const post = useMemo(() => {
    if (quality.low) return null;
    const c = new EffectComposer(gl, { frameBufferType: THREE.HalfFloatType, multisampling: Math.min(4, gl.capabilities.maxSamples) }), near = new RenderPass(hangar, cam2); near.clear = false; near.ignoreBackground = true;
    const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.1, luminanceSmoothing: 0.08, intensity: 0.85, radius: 0.68 }), tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX }), edge = new VignetteEffect({ offset: 0.3, darkness: 0.3 });
    (c.inputBuffer as THREE.WebGLRenderTarget).resolveDepthBuffer = false; // nothing reads it back
    c.addPass(new RenderPass(scene, cam)); c.addPass(new ClearPass(false, true, false)); c.addPass(near); c.addPass(new CleanPass()); const last = new EffectPass(cam, bloom, tone, new LookEffect(), edge); c.addPass(last); return { c, near, edge };
  }, [gl, scene, hangar, cam, cam2]);
  useEffect(() => { gl.toneMapping = post ? THREE.NoToneMapping : THREE.AgXToneMapping; gl.toneMappingExposure = EXPOSURE; gl.domElement.classList.toggle('graded', !post); return () => post?.c.dispose(); }, [gl, post]);
  useEffect(() => { hud.measure(); const m = () => hud.measure(); addEventListener('resize', m); const o = new ResizeObserver(m); o.observe(document.body); return () => { removeEventListener('resize', m); o.disconnect(); hud.dispose(); }; }, [hud]);
  useEffect(() => { tap.ready(); return () => tap.dispose(); }, [tap]);
  useEffect(() => () => { hangar.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); ([] as THREE.Material[]).concat(m.material).forEach((q) => q.dispose()); } }); hangar.environment?.dispose(); useGLTF.clear(FILES.aircraft); useGLTF.clear(CABIN); sky3d.dispose(); }, [hangar, sky3d]);

  useFrame((_, raw) => {
    const U = world.U, stops = director.rehearsal(), fresh = warm.current && scrollY < director.L.H * 0.3, early = shown.current < stops.length || fresh; // draw every scene once behind the opening film, so nothing has to be prepared mid-scroll
    const done = shown.current > stops.length, at = gl.getSize(SIZE), calm = performance.now() - touched.current > 1200 && Math.abs(scrollY - director.y) < 1;
    pace.frame(raw * 1000, scrollY < 2 || calm); const ratio = pace.ratio(at.x, at.y), same = drawn.current === `${at.x} ${at.y} ${ratio}` && gl.getPixelRatio() === ratio;
    if (done && !early && same) { if (scrollY < 2 && director.y < 2) { hud.chrome(); return; } if (calm && !quality.still && (owed.current += raw) < 0.030) return; } // the opening film covers everything; and a still camera needs only thirty frames a second
    const dt = clamp(Math.max(raw, owed.current), 0.001, 0.05); owed.current = 0;
    if (!same) { gl.setPixelRatio(ratio); post?.c.setSize(at.x, at.y); drawn.current = `${at.x} ${at.y} ${ratio}`; } // in the same breath as drawing, so the page never shows an empty picture
    if (!done) world.views?.prepare(gl, world, 4);
    hud.chrome(); const o = director.step(dt, fresh ? director.L.seat + director.L.H : early ? stops[shown.current] : undefined); warm.current = false; if (!o) return; const { W, H } = director.L;
    U.uEx.value = o.ex; U.uMap.value = clamp(o.map * 1.6 - 0.6); U.uCloud.value = o.cloud; U.uT.value = director.t; if (!quality.still) wind.current += (director.chapter === 'sky' ? 0.02 : 0.03) * dt; U.uWind.value.set(wind.current, 0);

    cam.position.copy(o.eye); cam.quaternion.copy(o.aim);
    cam.fov = o.fov; cam.aspect = W / H; cam.near = clamp(o.D * 0.05, 0.25, 60); cam.far = Math.max(520, o.D * 3.2); cam.setViewOffset(W, H, -o.sx * W, o.sy * H, W, H); cam.updateMatrixWorld();
    cam2.fov = cam.fov; cam2.aspect = cam.aspect; cam2.quaternion.copy(cam.quaternion); cam2.position.copy(o.eye).sub(o.P).divideScalar(o.S);
    if (cabin.current && craftG.current) { cabin.current.visible = o.cabin; craftG.current.visible = !o.cabin || o.seat; cabin.current.scale.set(o.seat ? 1 : director.way, 1, o.seat ? director.pane.mirror : 1); cabin.current.position.x = o.seat ? director.pane.shift : 0; dim(cabin.current, lerp(o.seat ? 0.40 : 0.64, o.seat ? 0.085 : 0.38, Math.round(director.hour.night * 50) / 50)); if (seal.current) { seal.current.visible = o.seat; seal.current.position.set(director.pane.x, 0.28, director.pane.z * 1.485); seal.current.scale.z = director.pane.z; } }
    if (apron.current) { director.apron(o, apron.current.position); contact.uAt.value.set(-apron.current.position.x, -apron.current.position.z); contact.uYaw.value = o.yaw; contact.uOn.value = clamp(1 + apron.current.position.y / 5); apron.current.visible = o.apron && apron.current.position.y > -6000; }
    const reach = cam2.position.length(), onApron = !!apron.current?.visible; cam2.near = o.cabin ? 0.012 : onApron ? clamp(reach * 0.02, 0.08, 4) : Math.max(0.3, reach - 40); cam2.far = o.cabin ? 60 : onApron ? 9000 : reach + 60; cam2.setViewOffset(W, H, -o.sx * W, o.sy * H, W, H); cam2.updateMatrixWorld();

    rig.current?.rotation.set(o.roll, o.yaw, o.pitch); plane.current?.inside(o.seat); plane.current?.update({ time: director.t, throttle: o.throttle, gear: o.gear, landing: o.landing, dusk: director.dusk, night: director.hour.night }, dt);
    if (sun.current) { const c = U.uSunCol.value, m = Math.max(c.r, c.g, c.b); sun.current.color.copy(c).multiplyScalar(1 / m); sun.current.intensity = m * Math.PI * 0.80; sun.current.position.copy(U.uSunDir.value).multiplyScalar(70); }
    if (sky.current) { sky.current.color.copy(U.uAmb.value).multiplyScalar(1 / RADIANCE); sky.current.intensity = 0.16; }
    const { gold, night } = director.hour; hangar.environmentIntensity = lerp(0.62, 0.13, night) * (1 - 0.22 * clamp(director.air.cloud * 2 - 1)); contact.uLow.value = gold * (1 - director.air.cloud * 0.8); contact.uDull.value = clamp(director.air.cloud * 2 - 1) * (1 - night); contact.uRain.value = Math.max(director.air.rain, director.air.snow * 0.6); puff.uAge.value = director.smoke; puff.uWay.value = director.way; { const f = U.uFog.value, l = (f.r + f.g + f.b) / 3 * 1.35 + 0.035 * director.hour.night; puff.uLit.value.setRGB(l * 1.01, l, l * 1.03); } if (flood.current && apron.current) { const a = apron.current.position; flood.current.position.set(a.x + 13, a.y + 9, a.z + 17); flood.current.intensity = night * (onApron && director.chapter !== 'takeoff' ? 300 : 0); } const haze = hangar.fog as THREE.FogExp2 | null; if (haze) { haze.color.copy(U.uFog.value); haze.density = 0.00042 + (onApron ? 0.0036 * director.air.fog ** 2 : 0); }

    pace.begin();
    // volume clouds for the big skies; the light version keeps flat sheets in the Everest valleys
    const valley = !quality.low && o.cloud > 0.01 && o.clouds < 0.01; if (valley) U.uCloud.value = 0;
    sky3d.draw(gl, cam, valley ? o.cloud * (1 - o.map) : o.clouds, valley ? lerp(0.45, 0.58, director.air.cloud) : o.cover, valley ? [3.1, 5.0] : o.band);
    world.view(o.D > 160, cam.position); if (!early) { hud.frame(o, cam, dt); if (rig.current) tap.frame(cam2, rig.current, W, H, director.chapter === 'craft' ? hud.craftOn : 0, quality.still, dt); }
    const ch = director.chapter; if (!early) world.views?.update(gl, world, cam.position, ch === 'view' || ch === 'craft' || (ch === 'cabin' && director.y > director.L.cabin + (director.L.everest - director.L.cabin) * 0.05), ch === 'arrive' && director.y > (director.L.arrive + director.L.cabin) / 2, dt, quality.still);
    if (post) { post.near.enabled = o.show; post.c.render(dt); } else { gl.autoClear = false; gl.clear(); gl.render(scene, cam); if (o.show) { gl.clearDepth(); gl.render(hangar, cam2); } }
    pace.end();
    if (shown.current <= stops.length && shown.current++ === stops.length) { onReady(); document.body.classList.add('ready'); (window as { __ready?: boolean }).__ready = true; setTimeout(() => void world.loadRange(gl, () => { setGround(world.groundAt); const a = plane.current; if (a) setScreen(a.covers); warm.current = true; (window as { __range?: boolean }).__range = true; }), 600); }
  }, 1);

  return (<><Routes director={director} />{createPortal(<Hangar world={world} cabin={cabin} craft={craftG} rig={rig} seal={seal} plane={plane} apron={apron} sun={sun} env={sky} flood={flood} />, hangar)}</>);
}

/** The 3D picture. If the graphics chip drops it, a still takes its place while a lighter version starts up. */
export default function BuddhaScene() {
  const [run, setRun] = useState(0), [world, setWorld] = useState<World>(), ready = useCallback((w: World) => setWorld(w), []), start = useCallback(() => document.body.classList.remove('rest'), []), timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const lost = (n: number) => { document.body.classList.add('rest'); if (n >= 2) { document.body.classList.add('no3d'); return; } timer.current = window.setTimeout(() => { clear(['himalaya', quality.low]); quality.low = true; setWorld(undefined); setRun(n + 1); }, 700); };
  return (
    <>
      <Canvas key={run} id="sky" aria-hidden dpr={1} shadows="percentage" gl={{ antialias: quality.low, alpha: false, powerPreference: 'high-performance' }} onCreated={({ gl }) => { gl.info.autoReset = true; let told = false; gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!told && gl.domElement.isConnected) { told = true; lost(run); } }); }}>
        <Suspense fallback={null}><HimalayaTerrain onReady={ready} /></Suspense>
        {world && <Suspense fallback={null}><Stage key={run} world={world} onReady={start} /></Suspense>}
      </Canvas>
      <div id="rest" aria-hidden="true" style={{ backgroundImage: `url(${resolve(url(`/sky/golden${suffix(getSky().look)}.webp`))})` }} />
    </>
  );
}
useGLTF.preload(FILES.aircraft, false, false, withDraco as never);
useGLTF.preload(CABIN, false, false, withDraco as never);
