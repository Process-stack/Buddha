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
