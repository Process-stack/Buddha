import { useEffect, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { url, withDraco } from '../lib/assets';

export const CABIN = url('/models/cabin.glb');
/** The cabin, lit in Blender. Its window openings are real holes, so the live mountains show through them. */
export function Cabin() {
  const { scene } = useGLTF(CABIN, false, false, withDraco as never);
  const made = useMemo(() => {
    const list: THREE.Material[] = [];
    scene.traverse((o) => { const m = o as THREE.Mesh<THREE.BufferGeometry, any>; if (!m.isMesh) return; const light = m.material.emissiveMap ?? m.material.map; if (light) { light.colorSpace = THREE.SRGBColorSpace; light.anisotropy = 8; }
      m.material = new THREE.MeshBasicMaterial({ map: light, color: new THREE.Color(0.64, 0.64, 0.64), fog: false, side: THREE.DoubleSide }); m.frustumCulled = m.castShadow = m.receiveShadow = false; list.push(m.material); }); // Blender already did the lighting
    return list;
  }, [scene]);
  useEffect(() => () => made.forEach((m) => m.dispose()), [made]);
  return <primitive object={scene} />;
}
/** Eyes set for the bright mountains see the cabin darker than eyes set for the cabin. */
export const dim = (g: THREE.Object3D, k: number) => g.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined; if (m?.color && m.color.r !== k) m.color.setScalar(k); });
/** A crisp rubber seal and a faintly tinted pane for the window you sit at; the baked light is too soft that close. */
export function WindowSeal() {
  const kit = useMemo(() => {
    const path = (w: number, h: number, r: number) => { const s = new THREE.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2, false); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false); return s; };
    const ring = path(0.42, 0.54, 0.16); ring.holes.push(path(0.262, 0.388, 0.12)); return { ring: new THREE.ShapeGeometry(ring, 24), pane: new THREE.ShapeGeometry(path(0.266, 0.392, 0.122), 24) };
  }, []);
  useEffect(() => () => { kit.ring.dispose(); kit.pane.dispose(); }, [kit]);
  return (<>
    <mesh geometry={kit.ring} position-z={-0.004}><meshBasicMaterial color="#14161a" side={THREE.DoubleSide} fog={false} /></mesh>
    <mesh geometry={kit.pane} renderOrder={9}><meshBasicMaterial color="#9fc0e8" transparent opacity={0.035} side={THREE.DoubleSide} fog={false} depthWrite={false} /></mesh>
  </>);
}
