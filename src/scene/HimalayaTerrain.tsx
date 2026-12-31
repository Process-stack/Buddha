import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { suspend } from 'suspend-react';
import { quality } from '../lib/quality';
import { buildWorld, type World } from './world';

/** The real Himalaya, from satellite elevation data, with sky occlusion and mountain shadows ray traced in Blender.
 *  It lives in the main scene, in kilometres. BuddhaScene drives its light, haze and vertical scale every frame. */
export function HimalayaTerrain({ onReady }: { onReady: (w: World) => void }) {
  const scene = useThree((s) => s.scene);
  const world = suspend(() => buildWorld({ low: quality.low }), ['himalaya', quality.low]);
  useEffect(() => { scene.add(world.scene); onReady(world); return () => { scene.remove(world.scene); }; }, [scene, world, onReady]);
  return null;
}
