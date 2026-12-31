// Writes blender/data/everest_path.json: the points the Blender views are rendered from. Same curve and order as src/scene/views.ts.
import * as THREE from 'three';
import { writeFileSync } from 'node:fs';
const LON0 = 85.36, LAT0 = 27.7, KX = 98.29, KZ = 110.85, EX = 1.28;
const path = new THREE.CatmullRomCurve3([[86.12, 27.64, 6.4], [86.55, 27.60, 6.7], [86.93, 27.66, 7.0]].map(([lo, la, h]) => new THREE.Vector3((lo - LON0) * KX, h, (LAT0 - la) * KZ)));
const at = [...Array.from({ length: 21 }, (_, i) => i / 20), ...Array.from({ length: 10 }, (_, i) => (10.5 + i) / 20)];
writeFileSync(new URL('../blender/data/everest_path.json', import.meta.url), JSON.stringify(at.map((u) => { const p = path.getPointAt(u); return [p.x, p.y * EX, p.z].map((v) => +v.toFixed(5)); })));
