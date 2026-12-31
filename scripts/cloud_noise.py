"""Tiling 3D noise for the clouds: a 96-cube of billows and a 32-cube of wisps, one byte per voxel, gzipped."""
import gzip, numpy as np
rng = np.random.default_rng(11)
def perlin(n, p):
    g = rng.standard_normal((p, p, p, 3)); g /= np.linalg.norm(g, axis=-1, keepdims=True); c = (np.arange(n) + .5) / n * p; i = c.astype(int); f = c - i; u = f ** 3 * (f * (f * 6 - 15) + 10); out = 0
    for a in (0, 1):
        for b in (0, 1):
            for d in (0, 1):
                G = g[np.ix_((i + a) % p, (i + b) % p, (i + d) % p)]; X, Y, Z = np.meshgrid(f - a, f - b, f - d, indexing='ij'); w = np.einsum('i,j,k->ijk', u if a else 1 - u, u if b else 1 - u, u if d else 1 - u); out = out + w * (G[..., 0] * X + G[..., 1] * Y + G[..., 2] * Z)
    return out
def worley(n, p):
    q = rng.random((p, p, p, 3)); c = (np.arange(n) + .5) / n * p; i = c.astype(int); f = c - i; best = np.full((n, n, n), 9.)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for d in (-1, 0, 1):
                Q = q[np.ix_((i + a) % p, (i + b) % p, (i + d) % p)]; dx = a + Q[..., 0] - f[:, None, None]; dy = b + Q[..., 1] - f[None, :, None]; dz = d + Q[..., 2] - f[None, None, :]; best = np.minimum(best, dx * dx + dy * dy + dz * dz)
    return 1 - np.clip(np.sqrt(best), 0, 1)
norm = lambda a: (a - a.min()) / (a.max() - a.min())
n = 96; w = worley(n, 4) * .6 + worley(n, 8) * .27 + worley(n, 16) * .13; pn = norm(perlin(n, 4) + .5 * perlin(n, 8) + .25 * perlin(n, 16)); base = norm(np.clip(norm(w) * .72 + pn * .42, 0, 2))
m = 32; det = norm(worley(m, 4) * .55 + worley(m, 8) * .30 + worley(m, 16) * .15)
b = (base * 255).astype(np.uint8).tobytes() + (det * 255).astype(np.uint8).tobytes(); open('public/terrain/cloud.bin', 'wb').write(gzip.compress(b, 9)); print(len(gzip.compress(b, 9)) // 1024, 'KB', np.percentile(base, [5, 50, 95]))
