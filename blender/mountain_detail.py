"""mountain_detail.py: turns the elevation blocks into the mountains you see on the site.

    python mountain_detail.py annapurna everest range [--preview]        (numpy, scipy, Pillow)

Where the survey is coarse it carves erosion gullies that follow the real slopes. It then decides, metre by metre,
what lies there (snow, ice, rock, scree, alpine grass, forest, terraces) from height, steepness, aspect and hollows,
colours that with public-domain photographs, and traces the sun and sky over it.
Writes ../public/terrain/<block>.bin and <block>_colour.webp, <block>_form.webp (R,G slope, B sunlight), plus half-size *_s.webp."""
import gzip, json, math, os, sys, time
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G, map_coordinates, zoom
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'public', 'terrain'); rng = np.random.default_rng(3); F = np.float32
SUN = {'annapurna': (1.0, .24), 'everest': (1.3, .36), 'range': (1.3, .36)}
MESH = {'range': 150}   # metres between mesh heights; 62 for the two close blocks
CREST = ((82.9, 83.49, 84.56, 85.13, 85.52, 86.93, 88.15, 88.5), (28.75, 28.70, 28.55, 28.39, 28.26, 27.99, 27.70, 27.65))   # where the main ridge runs, for the dry side behind it
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def noise(shape, cell, seed):  # smooth value noise, cell in pixels
    r = np.random.default_rng(seed); h, w = shape; g = r.random((int(h / cell) + 4, int(w / cell) + 4)).astype(F); y = np.arange(h, dtype=F) / cell + 1; x = np.arange(w, dtype=F) / cell + 1
    iy, ix = y.astype(int), x.astype(int); fy, fx = (y - iy), (x - ix); fy, fx = (fy * fy * (3 - 2 * fy))[:, None], (fx * fx * (3 - 2 * fx))[None]
    a, b, c, d = g[np.ix_(iy, ix)], g[np.ix_(iy, ix + 1)], g[np.ix_(iy + 1, ix)], g[np.ix_(iy + 1, ix + 1)]; return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
fbm = lambda s, c, seed, o=5: sum(noise(s, max(c / 2 ** i, 1.01), seed + i) * .5 ** i for i in range(o)) / sum(.5 ** i for i in range(o))
def gullies(h, res, cell, seed, freq=5.4):
    """Ribs and gullies running straight down the slope, in cells about `cell` metres wide."""
    H, W = h.shape; s = G(h, cell / res * .45); gy, gx = np.gradient(s, res); mag = np.sqrt(gx * gx + gy * gy) + 1e-4; px, py = -gy / mag, gx / mag; c = cell / res
    Y, X = np.meshgrid(np.arange(H, dtype=F) / c, np.arange(W, dtype=F) / c, indexing='ij'); iy, ix = np.floor(Y).astype(np.int32), np.floor(X).astype(np.int32); fy, fx = Y - iy, X - ix; r = np.random.default_rng(seed); n = (H // int(c) + 9, W // int(c) + 9); jx, jy, ph = r.random(n).astype(F), r.random(n).astype(F), r.random(n).astype(F) * 6.283; va = np.zeros_like(h, F); wt = np.zeros_like(h, F)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            q = (iy + a + 2, ix + b + 2); dy, dx = fy - a - jy[q], fx - b - jx[q]; w = np.exp(-(dx * dx + dy * dy) * 2.2); va += np.cos((dx * px + dy * py) * freq + ph[q] * .35) * w; wt += w
    return va / wt, mag
def photo(name): a = np.asarray(Image.open(os.path.join(HERE, 'photos', name)).convert('RGB').resize((1024, 1024)), F) / 255; l = a @ np.array([.3, .59, .11], F); return a, (l - G(l, 60, mode='wrap')) / (l.std() + 1e-3)
def tile(t, u, v): n = t.shape[0]; return t[np.mod((v * n).astype(np.int32), n), np.mod((u * n).astype(np.int32), n)]

def light(h, res, az, el):
    """Soft sun shadows and sky occlusion from the height field."""
    d = 2; q = h[::d, ::d]; r = res * d; dx, dy, up = math.sin(az), math.cos(az), math.tan(el); H, W = q.shape; Y, X = np.mgrid[0:H, 0:W].astype(F); lit = np.ones_like(q); far = 9000 / math.tan(el) * .75; s = r
    while s < far:
        z = map_coordinates(q, [Y + dy * s / r, X + dx * s / r], order=1, mode='nearest'); lit = np.minimum(lit, np.clip((q + up * s - z) / (s * .022 + 6) + .5, 0, 1)); s *= 1.045; s += r * .35
    d2 = 4; p = h[::d2, ::d2]; r2 = res * d2; H, W = p.shape; Y, X = np.mgrid[0:H, 0:W].astype(F); occ = np.zeros_like(p)
    for k in range(12):
        a = k / 12 * 2 * math.pi; hor = np.zeros_like(p)
        for s in r2 * 1.55 ** np.arange(0, 10): hor = np.maximum(hor, (map_coordinates(p, [Y + math.sin(a) * s / r2, X + math.cos(a) * s / r2], order=1, mode='nearest') - p) / s)
        occ += 1 - np.sin(np.arctan(hor)) ** 1.0
    f = lambda a: map_coordinates(a, [np.linspace(0, a.shape[0] - 1, h.shape[0])[:, None] * np.ones((1, h.shape[1])), np.linspace(0, a.shape[1] - 1, h.shape[1])[None] * np.ones((h.shape[0], 1))], order=1)
    return f(lit), f(occ / 12)

def run(name):
    t0 = time.time(); z = np.load(os.path.join(HERE, 'data', name + '_dem.npz')); h = z['h'].astype(F) / 2; box, res = [float(v) for v in z['box']], float(z['res']) * 1000; coarse = 1 - z['fine'].astype(F) / 255; S = h.shape
    if 'mid' in z: # where the 90 m survey is in, carve less and give ridges back the edge that sampling took off
        mid = z['mid'].astype(F) / 255; coarse *= 1 - .62 * mid; h += (h - G(h, 70 / res)) * .75 * mid + (h - G(h, 200 / res)) * .16 * mid
    # ---- carve: strongest where the survey was coarse, a touch everywhere
    gul = np.zeros_like(h)
    for i, (cell, amp) in enumerate(((1150, .085), (560, .095), (280, .105), (150, .10))):
        if cell < res * 2.6: continue
        v, m = gullies(h, res, cell, 20 + i); k = np.clip(m - .12, 0, 1.25); hi = .55 + .45 * sm(2600, 4300, h); a = v * k * cell * amp * hi * ((.12 if cell > 300 else .55) + (.88 if cell > 300 else .45) * coarse); h = h + a; gul += v * [.30, .30, .25, .15][i]
    rough = fbm(S, 420 / res, 60, 5) - .5; h += rough * 95 * sm(.45, 1.1, G(m, 2)) * (.15 + .85 * coarse) * sm(2800, 4600, h)
    print(name, S, 'carved %.0fs' % (time.time() - t0), h.max(), flush=True)
    if name == 'everest': np.save(os.path.join(HERE, 'data', 'everest_carved.npy'), np.round(h * 4).astype(np.uint16))   # read by everest_views.py
    gy, gx = np.gradient(h, res); slope = np.sqrt(gx * gx + gy * gy); sl2 = G(slope, 1.2); hollow = np.clip((G(h, 260 / res) - h) / 45, -1.4, 1.4); hollow2 = np.clip((G(h, 90 / res) - h) / 14, -1.4, 1.4); north = np.clip(gy / (slope + .2), -1, 1)   # row index grows southwards, so rising to the south faces north
    y, x = np.mgrid[0:S[0], 0:S[1]].astype(F); x *= res; y *= res; lat = box[3] - y / 110850; n1, n2, n3 = fbm(S, 2600 / res, 5), fbm(S, 520 / res, 6), fbm(S, 130 / res, 7, 3)
    # ---- photographs, wrapped round the cliffs by looking along whichever axis the face points
    rf, rl = photo('rock_face_03_diff_1k.jpg'); _, r2 = photo('rock_face_diff_1k.jpg'); _, ar = photo('aerial_rocks_04_diff_1k.jpg'); _, gr = photo('aerial_ground_rock_diff_1k.jpg'); _, sn = photo([f for f in os.listdir(os.path.join(HERE, 'photos')) if f.startswith('snow_field')][0])
    wx = np.abs(gx) / (np.abs(gx) + np.abs(gy) + 1e-3); wx = sm(.3, .7, wx)
    face = lambda t, s: tile(t, y / s, h / s) * wx + tile(t, x / s, h / s) * (1 - wx); flat = lambda t, s: tile(t, x / s, y / s)
    rockd = face(rl, 2300.) * .55 + face(r2, 1100.) * .30 + face(rl, 610.) * .35
    # ---- ground cover
    dry = sm(28.62, 28.80, lat - (box[0] - 83.35) * 0) if name == 'annapurna' else sm(28.02, 28.22, lat) if name == 'everest' else sm(.05, .25, lat - np.interp(box[0] + x / 98290, *CREST).astype(F)); line = 4950 + 620 * dry - 260 * north
    hold = 1.02 + .55 * sm(5700, 7300, h) + .38 * hollow2 + .30 * hollow - .22 * gul + .16 * north; snow = sm(-260, 420, h - line + (n1 - .5) * 700 + (n2 - .5) * 420 + hollow * 210) * (1 - sm(-.16, .20, sl2 - hold + rockd * .13 + (n3 - .5) * .30))
    snow = np.maximum(snow, .8 * sm(300, 900, h - line) * sm(.35, .9, hollow2) * (1 - sm(1.7, 2.4, sl2)))          # snow lodged in the gullies
    rib = sm(.1, -.9, hollow2) * sm(.9, 1.5, sl2); snow *= 1 - .55 * rib
    C = lambda r, g, b: np.array([r, g, b], F); col = np.zeros((*S, 3), F)
    strata = .5 + .5 * np.sin((h + .22 * x * .3 + (n1 - .5) * 900 + (n2 - .5) * 160) / 62.); strata2 = .5 + .5 * np.sin((h - .1 * y * .4 + (n1 - .5) * 1400) / 210.)
    tone = 1 + rockd * .27 + (strata - .5) * .16 + (strata2 - .5) * .18 + (n2 - .5) * .35; warm = np.clip(n1 * 1.5 - .3 + (strata2 - .5) * .5, 0, 1)[..., None]; rock = (C(.335, .325, .318) * (1 - warm) + C(.415, .355, .290) * warm) * np.clip(tone, .35, 1.8)[..., None]
    if name == 'everest': band = sm(8150, 8230, h + (n2 - .5) * 90) * (1 - sm(8430, 8500, h + (n2 - .5) * 90)); rock = rock * (1 - .55 * band[..., None]) + C(.60, .49, .32) * (.55 * band * np.clip(tone, .6, 1.4))[..., None]      # the Yellow Band
    scree = C(.43, .405, .37) * (1 + flat(gr, 700.) * .12 + (n3 - .5) * .22)[..., None]; k = (sm(.42, .62, sl2) * (1 - sm(.78, 1.0, sl2)) * sm(3900, 4500, h) * (.35 + .65 * sm(-.2, .7, hollow)))[..., None]; hillrock = rock * (1 - k) + scree * k
    meadow = (C(.325, .295, .225) * (1 - n2[..., None] * .5) + C(.275, .270, .195) * n2[..., None] * .5) * (1 + flat(ar, 800.) * .15 + (n3 - .5) * .24)[..., None]
    canopy = 1 + (noise(S, 1.6, 90) - .5) * .40 + (n3 - .5) * .5 + flat(ar, 520.) * .07; forest = (C(.120, .158, .098) * (1 - n1[..., None]) + C(.175, .200, .105) * n1[..., None]) * canopy[..., None]
    steps = .5 + .5 * np.sin(h / 4.2 + n2 * 6); crop = noise(S, 3.1, 95)[..., None]; terrace = (C(.33, .33, .175) * crop + C(.42, .37, .235) * (1 - crop)) * (.88 + .20 * steps + (n3 - .5) * .25)[..., None]
    a = sm(3500, 4050, h + (n1 - .5) * 700 + (n2 - .5) * 350 + north * -120)[..., None]; col = forest * (1 - a) + meadow * a
    t = (sm(.50, .60, n1 * .55 + n2 * .45 + .04) * (1 - sm(1900, 2500, h + (n2 - .5) * 500)) * (1 - sm(.55, .8, sl2)))[..., None]; col = col * (1 - t) + terrace * t
    b = np.maximum(sm(4150, 4750, h + (n1 - .5) * 600 + (n2 - .5) * 500), sm(.98, 1.32, sl2 + rockd * .08) * sm(2300, 3500, h))[..., None]; col = col * (1 - b) + hillrock * b
    ice = C(.80, .855, .905) * (1 + flat(sn, 900.) * .025)[..., None]; pow_ = C(.935, .945, .960) * (1 + flat(sn, 1300.) * .02 + (n3 - .5) * .035)[..., None]; i = (sm(1.05, 1.6, sl2) * .75)[..., None]; white = pow_ * (1 - i) + ice * i; col = col * (1 - snow[..., None]) + white * snow[..., None]
    river = (sm(.75, 1.25, hollow) * (1 - sm(.10, .20, sl2)) * (1 - sm(2600, 3200, h)))[..., None] * .55; col = col * (1 - river) + C(.50, .485, .455) * river
    print(' coloured %.0fs' % (time.time() - t0), flush=True)
    lit, sky = light(h, res, *SUN[name]); ao = np.clip(sky * 1.12, 0, 1) * (1 - .16 * np.clip(hollow2, 0, 1)); col = np.clip(col, 0, 1) * (.42 + .58 * ao)[..., None]
    enc = lambda s: .5 + .5 * np.sign(s) * np.sqrt(np.minimum(np.abs(s), 4) / 4); form = np.stack([enc(gx), enc(gy), lit], -1)
    for a_, n_, q in ((col, 'colour', 84), (form, 'form', 86)):
        im = Image.fromarray((np.clip(a_, 0, 1) * 255 + .5).astype(np.uint8)); p = os.path.join(OUT, f'{name}_{n_}.webp'); im.save(p, 'WEBP', quality=q, method=5); im.resize((S[1] // 2, S[0] // 2), Image.BOX).save(p.replace('.webp', '_s.webp'), 'WEBP', quality=q - 4, method=5); print(' ', n_, os.path.getsize(p) // 1024, 'KB', os.path.getsize(p.replace('.webp', '_s.webp')) // 1024, 'KB', flush=True)
    # ---- heights for the mesh
    dm = MESH.get(name, 62); W, H = int(S[1] * res / dm), int(S[0] * res / dm); m = map_coordinates(G(h, .5), [np.linspace(0, S[0] - 1, H)[:, None] * np.ones((1, W)), np.linspace(0, S[1] - 1, W)[None] * np.ones((H, 1))], order=1); step = 4; lo = int(m.min()); q = np.round((m - lo) / step).astype(np.int32); d = q.copy(); d[1:, 1:] = q[1:, 1:] - q[1:, :-1] - q[:-1, 1:] + q[:-1, :-1]; d[0, 1:] = np.diff(q[0]); d[1:, 0] = np.diff(q[:, 0]); e = ((d << 1) ^ (d >> 31)).astype(np.uint16).ravel(); open(os.path.join(OUT, name + '.bin'), 'wb').write(gzip.compress((e & 255).astype(np.uint8).tobytes() + (e >> 8).astype(np.uint8).tobytes(), 9))
    meta = json.load(open(os.path.join(OUT, 'meta.json'))); meta[name] = dict(w=W, h=H, min=lo, step=step, bbox=box); json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w'), indent=1); print(' done %.0fs, mesh %dx%d %d KB' % (time.time() - t0, W, H, os.path.getsize(os.path.join(OUT, name + '.bin')) // 1024), flush=True)
    if '--preview' in sys.argv:
        az, el = SUN[name]; nz = 1 / np.sqrt(1 + slope ** 2); ndl = np.clip((-gx * math.sin(az) * math.cos(el) - gy * math.cos(az) * math.cos(el) + math.sin(el)) * nz, 0, 1); v = col ** 2.2 * (ndl * lit * np.array([3.2, 2.7, 2.2]).reshape(3, 1, 1)).transpose(1, 2, 0) + col ** 2.2 * np.array([.22, .30, .45]); Image.fromarray((np.clip(v, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)).save('/tmp/prev_%s.png' % name)
for n in [a for a in sys.argv[1:] if not a.startswith('--')]: run(n)
