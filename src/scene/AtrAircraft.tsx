import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { FILES, withDraco } from '../lib/assets';
import { clamp, ease, span } from '../lib/maths';
import { SKIN_WIN, type Screen } from '../lib/seat';
import { quality } from '../lib/quality';

export interface AircraftState {
  time: number;
  /** 0 idle on the stand, 1 climb power. */
  throttle: number;
  /** 0 gear up, 1 gear down. */
  gear: number;
  /** 0 off, 1 full landing and taxi lights. */
  landing: number;
  /** How bright lamps and cabin should read: 1 at dusk, lower in full daylight. */
  dusk: number;
  /** 1 at night, when the cabin lights show through the windows. */
  night: number;
}
export interface AircraftHandle { update(s: AircraftState, dt: number): void; /** Seen from a seat inside: only the wing, engines and propellers are left. */ inside(on: boolean): void; /** Does the wing or an engine cover this direction from this seat? */ covers: Screen }

const mesh = (o: THREE.Object3D) => o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
/** Meshes below a named node: a glTF node with several materials becomes a group. */
const meshes = (o?: THREE.Object3D) => { const l: ReturnType<typeof mesh>[] = []; o?.traverse((m) => (m as THREE.Mesh).isMesh && l.push(mesh(m))); return l; };

const DISC = {
  vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec2 p; varying vec3 n, v; void main(){ p=vec2(position.y,position.z); vec4 w=modelMatrix*vec4(position,1.); n=normalize(mat3(modelMatrix)*vec3(1.,0.,0.)); v=normalize(cameraPosition-w.xyz); gl_Position=projectionMatrix*viewMatrix*w; }',
  fragmentShader: `varying vec2 p; varying vec3 n, v; uniform float uSpin,uOn,uGlint; uniform vec3 uSun,uSunCol;
    void main(){
      float r=length(p)/1.985, a=atan(p.y,p.x);
      // what a camera sees of six fast blades: each one a dark edge with its own smear trailing behind it
      float f=fract((a+uSpin)*.95493+r*.10), smear=smoothstep(0.,.07,f)*(1.-smoothstep(.15,.66,f)); // .95493 = 6 / 2 pi
      float body=smoothstep(.13,.22,r)*(1.-smoothstep(.975,1.,r)), root=1.-.12*smoothstep(.25,1.,r);
      float tip=smoothstep(.915,.935,r)*(1.-smoothstep(.985,1.,r));
      float face=abs(dot(normalize(n),normalize(v)));
      // seen nearly edge-on the blades overlap and the disc closes up
      float al=body*(.40+.66*smear)*root*mix(1.15,1.,face);
      vec3 c=mix(vec3(.012,.013,.016),vec3(.34,.23,.02),tip*(.08+.50*smear));
      // sun catching the blades as two faint wedges
      float g=pow(abs(dot(normalize(vec3(1e-5,p)),normalize(vec3(0.,uSun.yz)))),26.)*uGlint;
      gl_FragColor=vec4(c+uSunCol*g*.05*body,clamp(al,0.,.95)*uOn);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};
const CONE = {
  vertexShader: 'varying float k; varying vec3 n, v; void main(){ k=uv.y; vec4 w=modelMatrix*vec4(position,1.); n=normalize(mat3(modelMatrix)*normal); v=normalize(cameraPosition-w.xyz); gl_Position=projectionMatrix*viewMatrix*w; }',
  fragmentShader: `varying float k; varying vec3 n, v; uniform float uOn; uniform vec3 uCol;
    void main(){ float edge=pow(abs(dot(normalize(n),normalize(v))),1.7); float fall=pow(clamp(k,0.,1.),2.4); // edge samples can land just outside 0 to 1, and a power of a negative is not a number
      gl_FragColor=vec4(uCol*edge*fall*uOn,1.); }`,
};

/** The ATR 72-600 baked from Blender. Its own scene is in metres: nose +x, right wing +z. */
export const AtrAircraft = forwardRef<AircraftHandle, { sun: THREE.Vector3; sunColour: THREE.Color }>(function AtrAircraft({ sun, sunColour }, ref) {
  const { scene } = useGLTF(FILES.aircraft, false, false, withDraco as never);
  const spin = useRef(0);

  const kit = useMemo(() => {
    const get = (n: string) => scene.getObjectByName(n);
    scene.traverse((o) => { const m = mesh(o); if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; for (const t of [m.material.map, m.material.normalMap, m.material.roughnessMap]) if (t) t.anisotropy = 8; m.material.envMapIntensity = 1; } });
    // two-stage propellers
    const prop = (['Left', 'Right'] as const).map((s) => {
      const blades = get(`Prop_${s}_Blades`)!, blur = meshes(get(`Prop_${s}_Blur`))[0];
      const list = meshes(blades).map((m) => { m.material = m.material.clone(); return m; });
      const disc = new THREE.ShaderMaterial({ ...DISC, transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uSpin: { value: 0 }, uOn: { value: 0 }, uGlint: { value: 1 }, uSun: { value: sun }, uSunCol: { value: sunColour } } });
      blur.material = disc as never; blur.castShadow = blur.receiveShadow = false; blur.renderOrder = 6;
      return { blades, list, blur, disc };
    });
    const lamp = (n: string) => { const l = meshes(get(n)).map((m) => { m.material = m.material.clone(); m.castShadow = false; return m.material; }); return (power: number) => l.forEach((m) => { m.emissiveIntensity = power; }); };
    const gear = (['Gear_Front', 'Gear_Left', 'Gear_Right'] as const).map((n) => { const o = get(n)!; return { o, base: o.quaternion.clone() }; });
    const glass = meshes(get('Cabin_Glass')).map((m) => { // only the cabin windows light up; pilots keep the flight deck dark
      const g = m.material; g.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vAlong;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong=position.x;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAlong;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance*=step(vAlong,8.5)*(.72+.28*sin(floor((6.94-vAlong)/.5444+.5)*2.4));'); }; g.needsUpdate = true; return g;
    });
    // the wing and engines on their own, for looking at them from inside the cabin
    const body = meshes(get('Airframe')), wings = body.map((m) => {
      const g = m.geometry, p = g.attributes.position, i = g.index!, keep: number[] = []; for (let k = 0; k < i.count; k += 3) { const a = i.getX(k), b = i.getX(k + 1), c = i.getX(k + 2), far = (q: number) => Math.abs(p.getZ(q)) > 1.52 && p.getX(q) > -6; if (far(a) && far(b) && far(c)) keep.push(a, b, c); }
      const w = new THREE.BufferGeometry(); for (const n of Object.keys(g.attributes)) w.setAttribute(n, g.attributes[n]); w.setIndex(keep); const o = new THREE.Mesh(w, m.material); o.visible = false; o.frustumCulled = false; m.parent!.add(o); return o;
    });
    const hull = [...body, ...['Cabin_Glass', 'Gear_Front', 'Gear_Left', 'Gear_Right', 'Lamps', 'Beacon', 'Beacon_Belly'].flatMap((n) => meshes(get(n)))];
    return { hull, wings, prop, gear, glass, red: lamp('Nav_Red'), green: lamp('Nav_Green'), beacon: lamp('Beacon'), belly: lamp('Beacon_Belly'), strobe: lamp('Strobe_Tail'), lamps: lamp('Lamps') };
  }, [scene, sun, sunColour]);

  // volumetric cones: open-ended, brightest at the lamp
  const cone = useMemo(() => new THREE.ShaderMaterial({ ...CONE, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uOn: { value: 0 }, uCol: { value: new THREE.Color('#ffe9c8').multiplyScalar(0.085) } } }), []);
  const beam = useMemo(() => { const g = new THREE.CylinderGeometry(0.07, 2.5, 20, 40, 1, true); g.translate(0, -10, 0); g.rotateZ(Math.PI / 2); return g; }, []); // opens towards +x
  const pool = useRef<THREE.SpotLight>(null), wash = useRef<THREE.PointLight>(null), aim = useMemo(() => { const o = new THREE.Object3D(); o.position.set(26, -2.6, 0); return o; }, []);
  const beams = useRef<THREE.Group>(null);

  const panes = useRef<THREE.Group>(null), within = useRef(false);
  useImperativeHandle(ref, () => ({
    covers: (eye, dir) => { const w = kit.wings[0]; if (!w) return false; kit.wings.forEach((m) => m.updateWorldMatrix(true, false)); RAY.set(VA.set(...eye).applyMatrix4(w.matrixWorld), VB.set(...dir).transformDirection(w.matrixWorld)); RAY.far = 16; kit.wings.forEach((m) => { m.visible = true; }); const hit = RAY.intersectObjects(kit.wings, false).length > 0; kit.wings.forEach((m) => { m.visible = within.current; }); return hit; },
    inside(on) { within.current = on; for (const m of kit.hull) m.visible = !on; for (const m of kit.wings) m.visible = on; if (panes.current) panes.current.visible = !on; if (on && beams.current) beams.current.visible = false; },
    update({ time, throttle, gear, landing, dusk, night }, dt) {
      // stage one: crisp blades at idle. Stage two: the blurred disc as power comes up.
      const rps = quality.still ? 0 : 0.55 + throttle * 15; spin.current = (spin.current + rps * dt * Math.PI * 2) % (Math.PI * 2);
      const disc = ease(span(throttle, 0.12, 0.55)), solid = 1 - ease(span(throttle, 0.22, 0.7));
      for (const [i, p] of kit.prop.entries()) {
        p.blades.rotation.x = -spin.current - i * 0.4; p.blur.visible = disc > 0.01; p.disc.uniforms.uOn.value = disc; p.disc.uniforms.uSpin.value = quality.still ? 0.4 : time * 7.3 + i;
        for (const m of p.list) { const hub = /Paint/.test(m.material.name); m.visible = hub || solid > 0.01; if (!hub) { m.material.transparent = solid < 0.995; m.material.opacity = solid; m.castShadow = solid > 0.5; } }
      }
      // steady port red and starboard green; beacon and strobe flash
      const flash = (period: number, at: number, len: number) => { const u = (time + at) % period; return quality.still ? 0.35 : u < len ? Math.sin(u / len * Math.PI) : 0; };
      const b = flash(1.15, 0, 0.17), l = 0.45 + 0.55 * dusk;
      kit.red(11 * l); kit.green(9 * l); kit.beacon(0.25 + 30 * b * l); kit.belly(0.25 + 30 * flash(1.15, 0.56, 0.17) * l); kit.strobe(0.1 + 34 * Math.max(flash(1.4, 0.3, 0.05), flash(1.4, 0.18, 0.05)) * l); kit.lamps(0.4 + landing * 16);
      if (wash.current) wash.current.intensity = b * 26 * l * dusk;
      for (const m of kit.glass) m.emissiveIntensity = 0.02 + 0.03 * dusk + 1.0 * night; panes.current?.traverse((m) => { if (m.name === 'pane') ((m as THREE.Mesh).material as THREE.MeshPhysicalMaterial).emissiveIntensity = 0.008 + 0.36 * night; });
      cone.uniforms.uOn.value = landing * (0.35 + 0.65 * dusk); if (beams.current) beams.current.visible = landing > 0.01 && !quality.low && !within.current;
      if (pool.current) pool.current.intensity = landing * 420 * dusk;
      // gear folds away: nose leg forwards, main legs in towards the fuselage
      const up = ease(1 - clamp(gear)); for (const { o, base } of kit.gear) { o.visible = up < 0.98; o.quaternion.copy(base).multiply(Q.setFromAxisAngle(o.name === 'Gear_Front' ? Z : XA, (o.name === 'Gear_Left' ? -1 : 1) * up * (o.name === 'Gear_Front' ? 1.5 : 1.25))); o.scale.setScalar(1 - 0.25 * up); }
    },
  }), [kit, cone]);

  useEffect(() => () => { cone.dispose(); beam.dispose(); for (const p of kit.prop) p.disc.dispose(); for (const m of kit.wings) { m.removeFromParent(); m.geometry.dispose(); } }, [kit, cone, beam]);

  return (
    <group>
      <primitive object={scene} />
      <group ref={panes}><WindowFrame side={1} /><WindowFrame side={-1} /></group>
      <group ref={beams}>
        {[-1.27, 1.27].map((z) => <mesh key={z} geometry={beam} material={cone} position={[2.5, -1.12, z]} scale={[1, 0.7, 0.7]} rotation={[0, 0, -0.055]} renderOrder={8} />)}
        <mesh geometry={beam} material={cone} position={[10.5, -1.62, 0]} rotation={[0, 0, -0.03]} scale={[0.6, 0.6, 0.6]} renderOrder={8} />
      </group>
      <primitive object={aim} />
      <spotLight ref={pool} position={[10.3, -1.5, 0]} target={aim} color="#ffe6c2" angle={0.5} penumbra={0.9} distance={46} decay={1.6} intensity={0} />
      <pointLight ref={wash} position={[-3.7, 2.0, 0]} color="#ff2a16" distance={16} decay={2} intensity={0} />
    </group>
  );
});
/** A crisp frame and pane over the window the camera flies in through; the baked texture is too soft that close. */
export function WindowFrame({ side }: { side: 1 | -1 }) {
  const kit = useMemo(() => {
    const path = (w: number, h: number, r: number) => { const s = new THREE.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2, false); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false); return s; };
    const rim = path(0.345, 0.43, 0.13); rim.holes.push(path(0.268, 0.348, 0.098)); const seal = path(0.28, 0.36, 0.103); seal.holes.push(path(0.248, 0.328, 0.09));
    return { rim: new THREE.ExtrudeGeometry(rim, { depth: 0.004, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.003, bevelSegments: 3, curveSegments: 20 }), seal: new THREE.ExtrudeGeometry(seal, { depth: 0.002, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.006, bevelSegments: 3, curveSegments: 20 }), pane: new THREE.ShapeGeometry(path(0.262, 0.342, 0.096), 20) };
  }, []);
  useEffect(() => () => Object.values(kit).forEach((g) => g.dispose()), [kit]);
  return (
    <group position={[SKIN_WIN, 0.18, side * 1.431]} rotation={[side > 0 ? -0.152 : 0.152, side > 0 ? 0 : Math.PI, 0]}>
      <mesh geometry={kit.rim}><meshPhysicalMaterial color="#e9ebee" roughness={0.3} clearcoat={0.6} clearcoatRoughness={0.12} /></mesh>
      <mesh geometry={kit.seal}><meshStandardMaterial color="#17181b" roughness={0.6} /></mesh>
      <mesh name="pane" geometry={kit.pane} position-z={0.004}><meshPhysicalMaterial color="#15191f" roughness={0.05} emissive="#ffdcb4" emissiveIntensity={0.008} /></mesh>
    </group>
  );
}
const RAY = new THREE.Raycaster(), VA = new THREE.Vector3(), VB = new THREE.Vector3();
const Q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), XA = new THREE.Vector3(1, 0, 0);
