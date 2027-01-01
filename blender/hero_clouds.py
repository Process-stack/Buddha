"""hero_clouds.py: the sea of cloud for the opening picture, marched through the same cloud volume as the live site but far finer.

    python hero_clouds.py        after hero_range.py and everest_views.py --view 99 (numpy, numba). Writes /tmp/everest/clouds_*.npy, premultiplied light."""
import gzip, math, os, sys, time
import numpy as np
from numba import njit, prange
HERE = os.path.dirname(os.path.abspath(__file__)); TMP = '/tmp/everest'; EX = 1.28; PPD = 64
raw = np.frombuffer(gzip.decompress(open(os.path.join(HERE, '..', 'public', 'terrain', 'cloud.bin'), 'rb').read()), np.uint8)
B = raw[:96 ** 3].reshape(96, 96, 96).astype(np.float32) / 255; D = raw[96 ** 3:96 ** 3 + 32 ** 3].reshape(32, 32, 32).astype(np.float32) / 255
@njit(fastmath=True)
def tex(V, x, y, z):
    n = V.shape[0]; x = (x % 1.) * n - .5; y = (y % 1.) * n - .5; z = (z % 1.) * n - .5; i = math.floor(x); j = math.floor(y); k = math.floor(z); a = x - i; b = y - j; c = z - k; i = int(i) % n; j = int(j) % n; k = int(k) % n; I = (i + 1) % n; J = (j + 1) % n; K = (k + 1) % n
    return ((V[k, j, i] * (1 - a) + V[k, j, I] * a) * (1 - b) + (V[k, J, i] * (1 - a) + V[k, J, I] * a) * b) * (1 - c) + ((V[K, j, i] * (1 - a) + V[K, j, I] * a) * (1 - b) + (V[K, J, i] * (1 - a) + V[K, J, I] * a) * b) * c
@njit(fastmath=True)
def ss(a, b, x): t = (x - a) / (b - a); t = 0. if t < 0 else 1. if t > 1 else t; return t * t * (3 - 2 * t)
@njit(fastmath=True)
def dens(B, D, x, y, z, lo, hi, cover, fine, S):
    h = (y - lo) / (hi - lo)
    if h <= 0 or h >= 1: return 0.
    x *= S; z *= S; y *= S * 1.15; big = tex(B, x * .031 + .2, y * .031, z * .031 + .6); n = tex(B, x * .105, y * .105, z * .105); d = (n * .62 + big * .5) * ss(0., .16, h) * (1 - ss(.25 + .67 * big, 1., h)) - (1 - cover) * .74
    if d <= 0: return 0.
    if fine > 0: d -= (1 - tex(D, x * .62, y * .62, z * .62)) * .17 * (1 - ss(0., .45, d)) + (1 - tex(B, x * .41, y * .41, z * .41)) * .10
    if fine > 1: d -= ((1 - tex(D, x * 1.9, y * 1.9, z * 1.9)) * .12 + (1 - tex(D, x * 4.7, y * 4.7, z * 4.7)) * .06) * (1 - ss(0., .55, d))
    return min(1., max(0., d * 3.1))
@njit(fastmath=True)
def hg(c, g): return (1 - g * g) / (4 * math.pi * (1 + g * g - 2 * g * c) ** 1.5)
@njit(parallel=True, fastmath=True)
def march(B, D, lon, lat, far, eye, sun, lo, hi, cover, S, ext, steps, sc, ac, out, dist):
    for j in prange(len(lat)):
        cy, sy = math.cos(lat[j]), math.sin(lat[j])
        for i in range(len(lon)):
            dx, dy, dz = math.sin(lon[i]) * cy, sy, -math.cos(lon[i]) * cy; a = (lo * EX - eye[1]) / (dy if abs(dy) > 1e-5 else 1e-5); b = (hi * EX - eye[1]) / (dy if abs(dy) > 1e-5 else 1e-5); t0 = max(min(a, b), .02); t1 = min(max(a, b), 130., far[j, i])
            if t1 <= t0: continue
            mu = dx * sun[0] + dy * sun[1] + dz * sun[2]; ph = (hg(mu, .66) * .58 + hg(mu, -.18) * .42) * 3.2 + .32; q = (52.9829189 * ((i * .06711056 + j * .00583715) % 1.)) % 1.; T = 1.; L0 = L1 = L2 = dd = ww = 0.; r = (t1 / t0) ** (1. / steps); s = t0 * r ** q
            for k in range(steps):
                ds = s * (r - 1); x, y, z = eye[0] + dx * s, (eye[1] + dy * s) / EX, eye[2] + dz * s; d = dens(B, D, x, y, z, lo, hi, cover, 2 if s < 40 else 1, S)
                if d > .003:
                    d *= 1 - ss(90., 130., s); od = 0.
                    for m in range(1, 7): e = m * m * .045 / S; od += dens(B, D, x + sun[0] * e, y + sun[1] * e / EX, z + sun[2] * e, lo, hi, cover, 1 if m < 3 else 0, S) * (2 * m - 1) * .045 * 1.5
                    beer = math.exp(-od * 5.2) + .30 * math.exp(-od * 1.1); powd = 1 - .68 * math.exp(-d * 5.5); hg_ = min(1., max(0., (y - lo) / (hi - lo))); al = 1 - math.exp(-d * ds * ext); w = T * al; f = w * beer * ph * powd; g = w * (.36 + .80 * hg_)
                    L0 += f * sc[0] + g * ac[0]; L1 += f * sc[1] + g * ac[1]; L2 += f * sc[2] + g * ac[2]; dd += w * s; ww += w; T *= 1 - al
                    if T < .01: T = 0.; break
                s *= r
                if s > t1: break
            out[j, i, 0] = L0; out[j, i, 1] = L1; out[j, i, 2] = L2; out[j, i, 3] = 1 - T; dist[j, i] = dd / max(ww, 1e-4)
def layer(name, eye, lon, lat, lo, hi, cover, S=1., far=None, ext=7.5, steps=170, k=1.):
    t = time.time(); az, el = 2.30, .22; sun = np.array([math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el)]); n = lambda a, b: np.radians(np.linspace(a, b, round(abs(b - a) * PPD * k)))
    X, Y = n(*lon), n(*lat); out = np.zeros((len(Y), len(X), 4), np.float32); dist = np.zeros((len(Y), len(X)), np.float32); f = np.full((len(Y), len(X)), 999., np.float32) if far is None else far(np.degrees(X), np.degrees(Y))
    march(B, D, X, Y, f, np.array(eye), sun, lo, hi, cover, S, ext, steps, np.array([1.0, .57, .27]) * 3.5, np.array([.30, .30, .41]) * .40, out, dist); np.savez(f'{TMP}/clouds_{name}.npz', c=out, d=dist, lon=lon, lat=lat); print(name, out.shape, '%.0fs' % (time.time() - t), flush=True)
if __name__ == '__main__':
    only = sys.argv[1:]; pick = lambda n: not only or n in only
    if pick('sea'): layer('sea', (146.0, 6.4 * EX, 17.0), (-10, 44), (2.0, -14.5), 2.9, 5.45, .565, 1.05)
    if pick('near'): layer('near', (212.0, 5.05 * EX, 60.0), (-26, 24), (1.0, -16), 2.9, 4.75, .57, 2.6, None, 11, 190)
