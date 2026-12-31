import { DefaultLoadingManager } from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Normal builds read /public. The offline page carries the same files inside itself as data URLs.
const packed = (globalThis as { __PACKED?: Record<string, string> }).__PACKED;
export const url = (p: string) => (packed ? p.replace(/^\//, '') : import.meta.env.BASE_URL + p.replace(/^\//, ''));
export const resolve = (u: string) => packed?.[u.replace(/^(\.?\/)+/, '')] ?? u;
if (packed) DefaultLoadingManager.setURLModifier(resolve);

export const FILES = { aircraft: url('/models/atr72_realistic.glb'), sky: url('/hdri/himalaya_golden.hdr') };

let draco: DRACOLoader | undefined;
/** Uses the Draco decoder that ships with the site, so nothing is fetched from another host. */
export const withDraco = (loader: GLTFLoader) => { draco ??= new DRACOLoader().setDecoderPath(url('/draco/')); loader.setDRACOLoader(draco); };
