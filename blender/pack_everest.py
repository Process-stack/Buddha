"""pack_everest.py: adds the site's own morning air to the Cycles views and saves them for the web.

    python pack_everest.py <view> <parts> [--preview out.png]"""
import json, math, os, sys
import numpy as np, OpenEXR
from PIL import Image
from scipy.ndimage import distance_transform_edt as edt
HERE = os.path.dirname(os.path.abspath(__file__)); TMP = '/tmp/everest'; K = .27
lin = lambda h: np.array([((c / 255 + .055) / 1.055) ** 2.4 for c in bytes.fromhex(h)])
FOG, GLOW, FD, FH, EX = lin('a9c3e4') * 1.2 * K, lin('ffd9a0') * .7 * K, .0135, 2.1, 1.28; AZ, EL = 1.3, .36; SUN = np.array([math.sin(AZ) * math.cos(EL), math.sin(EL), math.cos(AZ) * math.cos(EL)])
def load(v, k):
    f = OpenEXR.File(f'{TMP}/view_{v}_{k}.exr'); ch = {}
    for p in f.parts:
        for k, c in p.channels.items(): ch[k] = c.pixels
    im = next(ch[k] for k in ch if 'Combined' in k); z = next(ch[k] for k in ch if 'Depth' in k); z = z[..., 0] if z.ndim == 3 else z; return im.astype(np.float32), z
def air(col, z, eye, span):
    """Same formula as AIR in src/scene/world.ts. z: distance in km."""
    H, W = z.shape; lo = np.linspace(span[0], span[1], W)[None]; la = np.linspace(span[3], span[2], H)[:, None]; d = np.stack(np.broadcast_arrays(np.sin(lo) * np.cos(la), np.sin(la), -np.cos(lo) * np.cos(la)), -1); y = eye[1] + d[..., 1] * z; h = FH * EX
    a, b = max(eye[1], 0) / h, np.maximum(y, 0) / h; q = np.abs(a - b); k = np.where(q < 1e-3, np.exp(-a), (np.exp(-np.minimum(a, b)) - np.exp(-np.maximum(a, b))) / np.maximum(q, 1e-3)); f = 1 - np.exp(-z * FD * (k + .06)); s = np.maximum(d @ SUN, 0) ** 4
    return col * (1 - f[..., None]) + (FOG + GLOW * s[..., None] * .35) * f[..., None]
def agx(c):  # three.js / postprocessing AgX, for previews only
    A = np.array([[.856627153315983, .137318972929847, .11189821299995], [.0951212405381588, .761241990602591, .0767994186031903], [.0482516061458583, .101439036467562, .811302368396859]]); B = np.array([[1.1271005818144368, -.1413297634984383, -.14132976349843826], [-.11060664309660323, 1.157823702216272, -.11060664309660294], [-.016493938717834573, -.016493938717834257, 1.2519364065950405]])
    R = np.array([[.6274, .3293, .0433], [.0691, .9195, .0113], [.0164, .0880, .8956]]); c = np.maximum(c, 0) @ R.T; c = np.clip((np.log2(np.maximum(c @ A, 1e-10)) + 12.47393) / 16.5, 0, 1); x2 = c * c; x4 = x2 * x2; c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232
    c = np.maximum(c @ B, 0) ** 2.2; c = np.clip(c @ np.linalg.inv(R).T, 0, 1); return np.where(c < .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
def join(v, parts):
    """Cross-fades the overlapping slices, adds the air, fills the colour out past the skyline so edges stay clean."""
    ims = [load(v, k) for k in range(parts)]; spans = [np.load(f'{TMP}/mesh_{v}_{k}.npz')['span'] for k in range(parts)]; H, w = ims[0][1].shape; ppd = w / math.degrees(spans[0][1] - spans[0][0]); over = round(ppd); step = w - over; W = step * parts + over; full = np.zeros((H, W, 4), np.float32); dep = np.zeros((H, W), np.float32); wt = np.zeros(W, np.float32)
    for k, (im, z) in enumerate(ims): x = np.arange(w) + .5; r = np.clip(np.minimum(x / over, (w - x) / over), 1e-3, 1); full[:, k * step:k * step + w] += im[..., :4] * r[:, None]; dep[:, k * step:k * step + w] += np.minimum(z, 400) * r; wt[k * step:k * step + w] += r
    full /= wt[:, None]; dep /= wt; h = over // 2; full, dep = full[:, h:W - h], dep[:, h:W - h]; span = [spans[0][0] + math.radians(.5), spans[-1][1] - math.radians(.5), spans[0][2], spans[0][3]]
    a = np.clip(full[..., 3:4], 0, 1); c = full[..., :3] / np.maximum(a, 1e-3); eye = json.load(open(os.path.join(HERE, 'data', 'everest_path.json')))[v]; solid = a[..., 0] > .6; j = edt(~solid, return_distances=False, return_indices=True); c = np.minimum(c, 1.3)[j[0], j[1]]; dep = dep[j[0], j[1]]; return air(c, dep, eye, span), a, span
if __name__ == '__main__':
    v, parts = int(sys.argv[1]), int(sys.argv[2]); c, a, span = join(v, parts); print(v, c.shape, 'brightest', c.max())
    if '--preview' in sys.argv: sky = np.linspace(1, 0, len(c))[:, None, None] * (lin('1c5fb8') - lin('cfe0f2')) * .3 + lin('cfe0f2') * 1.35 * K; Image.fromarray((agx((c * a + sky * (1 - a)) * 2.55) * 255).astype(np.uint8)).save(sys.argv[sys.argv.index('--preview') + 1])
    else:
        name = sys.argv[sys.argv.index('--name') + 1] if '--name' in sys.argv else f'{v:02d}'; out = os.path.join(HERE, '..', 'public', 'views'); os.makedirs(out, exist_ok=True); s = np.clip(c / 1.2, 0, 1); s = np.where(s < .0031308, s * 12.92, 1.055 * s ** (1 / 2.4) - .055); im = Image.fromarray((np.dstack([s, a]) * 255 + .5).astype(np.uint8), 'RGBA')
        q = int(sys.argv[sys.argv.index('--q') + 1]) if '--q' in sys.argv else 80; im.save(os.path.join(out, f'everest_{name}.webp'), 'WEBP', quality=q, method=6, exact=True, alpha_quality=80); print(os.path.getsize(os.path.join(out, f'everest_{name}.webp')) // 1024, 'KB')
