"""cloud_volumes.py: four soft cumulus clouds as lit volumes, saved with transparency to hero/cloud_*.png (numpy, scipy, Pillow)."""
import gzip, os, numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates, gaussian_filter as G
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'hero'); os.makedirs(OUT, exist_ok=True); F = np.float32
raw = np.frombuffer(gzip.decompress(open(os.path.join(HERE, '..', 'public', 'terrain', 'cloud.bin'), 'rb').read()), np.uint8); N = raw[:96 ** 3].reshape(96, 96, 96).astype(F) / 255
def n3(x, y, z, f): return map_coordinates(N, [np.mod(z * f, 96), np.mod(y * f, 96), np.mod(x * f, 96)], order=1, mode='grid-wrap').astype(F)
def cloud(k, seed, w, h, count):
    r = np.random.default_rng(seed); asp = w / h; D = int(h * .46); z, y, x = np.meshgrid(np.arange(D, dtype=F) / h - D / h / 2, 1 - np.arange(h, dtype=F) / h, (np.arange(w, dtype=F) / h - asp / 2), indexing='ij'); field = np.full(z.shape, -9, F)
    for i in range(count):  # heaped spheres: wide and flat below, towers in the middle
        u = r.uniform(-1, 1); top = (1 - abs(u) ** 2.4) ** .7; v = r.uniform(0, 1) ** .9 * top; R = r.uniform(.085, .175) * (1.25 - .55 * v); cx, cy, cz = u * (asp / 2 - .22) * (1 - .30 * v), .17 + v * .60, r.uniform(-.09, .09)
        lo = [max(0, int((cz + D / h / 2 - R * 1.7) * h)), max(0, int((1 - cy - R * 1.7) * h)), max(0, int((cx + asp / 2 - R * 1.7) * h))]; hi = [int((cz + D / h / 2 + R * 1.7) * h) + 1, int((1 - cy + R * 1.7) * h) + 1, int((cx + asp / 2 + R * 1.7) * h) + 1]; s = tuple(slice(a, b) for a, b in zip(lo, hi))
        d = 1 - np.sqrt((x[s] - cx) ** 2 + (y[s] - cy) ** 2 + (z[s] - cz) ** 2) / R; m = np.maximum(field[s], d); q = np.clip(.5 + (d - field[s]) / .24, 0, 1); field[s] = np.where(field[s] < -5, d, field[s] * (1 - q) + d * q + .24 * .5 * q * (1 - q))
    on = field > -.75; b = np.zeros_like(field); X, Y, Z = x[on] + seed, y[on], z[on] + seed * .7; b[on] = (n3(X, Y, Z, 150) - .5) * .85 + (n3(X, Y, Z, 390) - .5) * .42 + (n3(X, Y, Z, 960) - .5) * .20
    dens = np.clip((field + b * .62 - .02) * 2.6, 0, 1); dens *= np.clip((y - .05 - b * .05) / .16, 0, 1); dens = G(dens, .7); print(k, dens.shape, float(dens.mean()), flush=True)
    sun = np.zeros_like(dens); L = np.array([-.42, -.74, -.52]); s = 2.0  # towards the light: front, up, left
    for i in range(13): o = np.round(L[[0, 1, 2]] * s).astype(int); sun += np.roll(dens, (-o[0], -o[1], -o[2]), (0, 1, 2)) * s * .42; s *= 1.36
    t = sun / h * 34; del sun; lit = (.62 * np.exp(-t * .55) + .38 * np.exp(-t * .10)).astype(F); del t; sky = ((np.exp(-np.cumsum(dens, 1) / h * 5.0) * .5 + .5) * (.62 + .38 * y)).astype(F)
    T = np.ones((h, w), F); A = np.zeros((h, w), F); Q, K = A.copy(), A.copy()  # composite front to back
    for i in range(dens.shape[0]): al = 1 - np.exp(-dens[i] * 34 / h); g = T * al; A += g; Q += g * lit[i]; K += g * sky[i]; T *= 1 - al
    d = np.maximum(A, 1e-4)[..., None]; C = (Q[..., None] * np.array([1.0, .985, .965], F) * .60 + K[..., None] * np.array([.80, .85, .93], F) * .50) / d; C = np.clip(C * 1.02, 0, 1) ** .72
    Image.fromarray((np.dstack([C, np.clip(A * 1.03, 0, 1)]) * 255).astype(np.uint8)).resize((w * 2, h * 2), Image.LANCZOS).save(os.path.join(OUT, 'cloud_%d.png' % k))
for a in ((0, 3, 720, 376, 95), (1, 8, 512, 320, 55), (2, 15, 560, 304, 60), (3, 21, 688, 240, 70)): cloud(*a)
