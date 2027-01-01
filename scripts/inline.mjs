// Folds dist-offline into one HTML page that opens with a double-click: no server, no internet.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
const D = 'dist-offline', types = { glb: 'model/gltf-binary', hdr: 'application/octet-stream', bin: 'application/octet-stream', json: 'application/json', webp: 'image/webp', woff2: 'font/woff2', wasm: 'application/wasm', js: 'text/javascript', mp4: 'video/mp4' };
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const packed = {};
for (const dir of ['models', 'hdri', 'terrain', 'textures', 'draco', 'fonts', 'video', 'views', 'sky', 'photos']) for (const p of walk(join(D, dir))) packed[relative(D, p).replaceAll('\\', '/')] = `data:${types[p.split('.').pop()]};base64,${readFileSync(p).toString('base64')}`;
let html = readFileSync(join(D, 'index.html'), 'utf8');
const read = (u) => readFileSync(join(D, u.replace(/^\.\//, '')), 'utf8');
html = html.replace(/<link rel="modulepreload"[^>]*>/g, '').replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_, u) => `<style>${read(u)}</style>`);
let code = ''; html = html.replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g, (_, u) => { code = read(u); return ''; });
html = html.replace('</body>', () => `<script>window.__PACKED=${JSON.stringify(packed)}</script>\n<script type="module">${code.replaceAll('</script', '<\\/script')}</script>\n</body>`);
writeFileSync('Buddha Air 3D.html', html); console.log('Buddha Air 3D.html', (html.length / 1e6).toFixed(1), 'MB');
