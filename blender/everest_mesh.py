"""everest_mesh.py: the Everest range as seen from one point on the flight, as a mesh for Blender.

Plain Python (numpy, scipy, numba). The mesh is a fan centred on the camera, so every part of it is about one pixel fine:
a few metres close by, tens of metres on the horizon. The survey gives the shape down to 44 m. Below that it adds what rock
and snow do at that size: gullies down the fall line, ledges along the strata, snow that fills hollows and slides off cliffs.
Used by everest_views.py."""
import gzip, json, math, os
import numpy as np
from numba import njit, prange
from scipy.ndimage import gaussian_filter as G
HERE = os.path.dirname(os.path.abspath(__file__)); TER = os.path.join(HERE, '..', 'public', 'terrain'); F = np.float32
LON0, LAT0, KX, KZ = 85.36, 27.7, 98.29, 110.85; EX = 1.28; SNOW = float(os.environ.get('SNOW', 0))   # SNOW 0 to 1: fresh snow for the opening picture
# same as src/scene/world.ts and EX.view in director.ts
wx = lambda lo: (lo - LON0) * KX * 1000
wz = lambda la: (LAT0 - la) * KZ * 1000

def unpack(name):
    t = json.load(open(os.path.join(TER, 'meta.json')))[name]; w, h, n = t['w'], t['h'], t['w'] * t['h']
    raw = np.frombuffer(gzip.decompress(open(os.path.join(TER, name + '.bin'), 'rb').read()), np.uint8); z = raw[:n].astype(np.int32) | (raw[n:2 * n].astype(np.int32) << 8)
    d = ((z >> 1) ^ -(z & 1)).reshape(h, w); return (np.cumsum(np.cumsum(d, 1), 0) * t['step'] + t['min']).astype(F), t['bbox']

def grids():
    z = np.load(os.path.join(HERE, 'data', 'everest_dem.npz')); box = [float(v) for v in z['box']]; h = np.load(os.path.join(HERE, 'data', 'everest_carved.npy')).astype(F) / 4; r = float(z['res']) * 1000
    s = G(h, 1.6); gy, gx = np.gradient(s, r); hol1 = (G(h, 260 / r) - h) / 45; hol2 = (G(h, 95 / r) - h) / 14
    fine = np.stack([h, gx, gy, np.clip(hol1, -2, 2), np.clip(hol2, -2, 2)], -1).astype(F)
    n, nb = unpack('nepal'); rn = (nb[2] - nb[0]) * KX * 1000 / n.shape[1]; rz = (nb[3] - nb[1]) * KZ * 1000 / n.shape[0]; ny, nx = np.gradient(G(n, .8)); nx, ny = nx / rn, ny / rz
    wide = np.stack([n, nx, ny, np.clip((G(n, 2) - n) / 90, -2, 2), np.zeros_like(n)], -1).astype(F)
    geo = lambda b, a: np.array([wx(b[0]), wz(b[3]), wx(b[2]), wz(b[1]), a.shape[1], a.shape[0]], np.float64)
    return fine, geo(box, fine), wide, geo(nb, wide)

@njit(fastmath=True)
def sm(a, b, x):
    t = (x - a) / (b - a); t = 0. if t < 0 else 1. if t > 1 else t; return t * t * (3 - 2 * t)
@njit(fastmath=True)
def cub(t):  # B-spline weights: smooth slopes, no facets
    a = 1 - t; return a * a * a / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (3 * a * a * a - 6 * a * a + 4) / 6, t * t * t / 6
@njit(fastmath=True)
def grab(g, geo, x, z, out):
    H, W, K = g.shape; u = (x - geo[0]) / (geo[2] - geo[0]) * W - .5; v = (z - geo[1]) / (geo[3] - geo[1]) * H - .5; i = int(math.floor(u)); j = int(math.floor(v)); a = cub(u - i); b = cub(v - j)
    for k in range(K): out[k] = 0.
    for m in range(4):
        jj = min(H - 1, max(0, j - 1 + m))
        for n in range(4):
            ii = min(W - 1, max(0, i - 1 + n)); w = a[n] * b[m]
            for k in range(K): out[k] += g[jj, ii, k] * w
@njit(fastmath=True)
def vn(T, x, y):  # value noise, 0..1
    ix = math.floor(x); iy = math.floor(y); a = x - ix; b = y - iy; a = a * a * a * (a * (a * 6 - 15) + 10); b = b * b * b * (b * (b * 6 - 15) + 10); i = int(ix) & 511; j = int(iy) & 511; I = (i + 1) & 511; J = (j + 1) & 511
    return (T[j, i] * (1 - a) + T[j, I] * a) * (1 - b) + (T[J, i] * (1 - a) + T[J, I] * a) * b
@njit(fastmath=True)
def fbm(T, x, y, cell, floor, o):  # octaves finer than `floor` metres are left out so nothing shimmers
    s = 0.; t = 0.; a = 1.; c = cell
    for i in range(o):
        k = sm(floor * 1.2, floor * 2.4, c); s += a * (k * vn(T, x / c + i * 37.3, y / c + i * 91.7) + (1 - k) * .5); t += a; a *= .5; c *= .5
    return s / t
@njit(fastmath=True)
def vn3(T, x, y, z):  # the same in three dimensions, so cliffs are not smeared
    iy = math.floor(y); b = y - iy; b = b * b * b * (b * (b * 6 - 15) + 10); j = int(iy); u0 = vn(T, x + (j * 57 & 511), z + (j * 131 & 511)); j += 1; u1 = vn(T, x + (j * 57 & 511), z + (j * 131 & 511)); return u0 * (1 - b) + u1 * b
@njit(fastmath=True)
def fb3(T, x, y, z, cell, floor, o):
    s = 0.; t = 0.; a = 1.; c = cell
    for i in range(o):
        k = sm(floor * 1.2, floor * 2.4, c); v = vn3(T, x / c + i * 37.3, y / c + i * 11.9, z / c + i * 91.7) if k > 0 else .5; s += a * (k * v + (1 - k) * .5); t += a; a *= .56; c *= .5
    return .5 + (s / t - .5) * 1.25
@njit(fastmath=True)
def rib(T, x, z, px, pz, cell, freq):  # ribs and gullies running down the slope (px, pz)
    X = x / cell; Z = z / cell; ix = math.floor(X); iz = math.floor(Z); va = 0.; wt = 1e-6
    for a in range(-1, 2):
        for b in range(-1, 2):
            i = (int(ix) + b) & 511; j = (int(iz) + a) & 511; dx = X - ix - b - T[j, i]; dz = Z - iz - a - T[(j + 171) & 511, (i + 67) & 511]; w = math.exp(-(dx * dx + dz * dz) * 2.2)
            va += math.cos((dx * -pz + dz * px) * freq + T[(j + 301) & 511, (i + 211) & 511] * 6.283) * w; wt += w
    return va / wt

@njit(parallel=True, fastmath=True)
def raise_(T, xs, zs, floor, fine, gf, wide, gw, H0, S, I):
    """Rock surface and what the snow needs to know. xs, zs: positions; floor: sample spacing there, in metres."""
    n, m = xs.shape
    for r in prange(n):
        A = np.zeros(5, np.float32); B = np.zeros(5, np.float32)
        for c in range(m):
            x = xs[r, c]; z = zs[r, c]; fl = floor[r, c]; ex = min(x - gf[0], gf[2] - x); ez = min(z - gf[1], gf[3] - z); k = sm(0., 4000., min(ex, ez)); grab(wide, gw, x, z, B)
            if k > 0:
                grab(fine, gf, x, z, A)
                for q in range(5): B[q] = B[q] * (1 - k) + A[q] * k
            h = B[0]; y3 = h; gx = B[1]; gz = B[2]; s = math.sqrt(gx * gx + gz * gz) + 1e-4; px = -gx / s; pz = -gz / s
            hi = sm(3600., 5200., h); st = sm(.22, .95, s) * (.42 + .58 * hi); g = 0.
            d = max(0., -B[3]) * 45 * .34 * hi + max(0., -B[4]) * 14 * .75 * hi      # crests come to an edge
            m1 = fbm(T, x + 300., z, 1300., fl, 4); m2 = fbm(T, x, z - 300., 380., fl, 4)
            # wander the fall line a little so the ribs are not ruler-straight
            wa = (fbm(T, x, z, 340., fl, 3) - .5) * 1.3; qx = px * math.cos(wa) - pz * math.sin(wa); qz = px * math.sin(wa) + pz * math.cos(wa); a = 1.; first = 0.
            for o in range(5):
                cell = (470., 205., 92., 43., 21.)[o]; f = sm(fl * 1.6, fl * 3.2, cell)
                if f > 0:
                    v = rib(T, x + o * 811., z - o * 477., qx, qz, cell, 5.2); v = 1 - 2 * math.sqrt(abs(v) + .015) if o < 3 else v; k2 = f * (sm(.30, .62, m1) if o < 2 else sm(.34, .66, m2)); k2 = .25 * f + .95 * k2
                    k2 *= 1. if o < 2 else sm(.40, .80, s) if o == 2 else sm(.62, 1.05, s) * .8; d += v * k2 * cell * (.095, .110, .10, .08, .08)[o] * st * min(s, 1.5); g += v * k2 * (.35, .35, .2, .1, .05)[o]
            # strata: ledges a few tens of metres apart, dipping gently north, broken up along their length
            br = fbm(T, x, z, 900., fl, 5)
            for o in range(3):
                per = (118., 46., 17.)[o]; f = sm(fl * .8, fl * 1.8, per / max(s, .4)) * sm(.30, .62, fbm(T, x + 5000. * o, z, 520., fl, 3) + .12)
                if f > 0:
                    t = (h + d + .16 * z + .05 * x + (br - .5) * 260.) / per; t -= math.floor(t); d += (sm(.0, .72, t) * .72 + sm(.72, 1., t) * .28 - t) * per * (.80, .75, .6)[o] * f * sm(.45, .95, s) * (.35 + .65 * hi)
            cr = fb3(T, x, y3, z, 150., fl * .7, 7) - .5; d += cr * (56. * sm(.35, 1.1, s) * (.35 + .65 * hi) + 19.); oc = sm(.515, .60, fb3(T, x + 1700., y3, z, 210., fl * .7, 7) + .10 * (s - .5)); lump = vn3(T, x / 31., y3 / 31., z / 31.) * .6 + vn3(T, x / 13. + 9., y3 / 13., z / 13.) * .4; d += oc * (5. + 9. * lump) * sm(.10, .35, s) * (.5 + .5 * hi); cr += oc * .28 - .06; fi = fb3(T, x - 2200., y3, z, 44., fl * .7, 5) - .5; d += fi * (13. + 15. * sm(.3, 1., s)) * (.4 + .6 * sm(3900., 4700., h)); cr += fi * 1.1
            H0[r, c] = h + d; S[r, c] = h; I[r, c, 0] = s; I[r, c, 1] = B[3]; I[r, c, 2] = B[4]; I[r, c, 3] = g; I[r, c, 4] = pz; I[r, c, 5] = br; I[r, c, 6] = cr

@njit(parallel=True, fastmath=True)
def cover(T, xs, zs, floor, R, S, I, sl, conc, H1, col):
    """Decides what lies where, lets snow fill the ground, and colours it. sl: slope of the rock mesh; conc: how hollow it is."""
    n, m = xs.shape
    for r in prange(n):
        for c in range(m):
            x = xs[r, c]; z = zs[r, c]; fl = floor[r, c]; h = R[r, c]; y3 = S[r, c]; s0 = I[r, c, 0]; ho = I[r, c, 1]; ho2 = I[r, c, 2]; g = I[r, c, 3]; pz = I[r, c, 4]; br = I[r, c, 5]; s = sl[r, c]; cv = conc[r, c]
            n1 = fbm(T, x, z, 2600., fl, 5); n2 = fbm(T, x + 900., z, 430., fl, 5); n3 = fb3(T, x, y3, z + 700., 95., fl * .6, 6); north = -pz   # +1 where the slope faces north
            dry = sm(wz_(28.02), wz_(28.22), z); line = 5180 - 420 * SNOW + 700 * dry - 330 * north
            up = sm(-320., 520., h - line + (n1 - .5) * 900 + (n2 - .5) * 420 + ho * 190)
            hold = 1.20 + .52 * SNOW + .30 * sm(5900., 7200., h) + .34 * min(1.2, max(-1.2, cv)) + .16 * ho + .20 * north - .16 * g - .30 * sm(7700., 8500., h) * sm(.6, 1.1, s0)      # wind strips the highest ridges
            sn = up * (1 - sm(-.15, .13, s - hold + (n3 - .5) * .50 + (n2 - .5) * .75 + (n1 - .5) * .35)); sn = max(sn, .95 * up * sm(.55, 1.05, cv) * (1 - sm(1.9, 2.6, s)))
            # valley glaciers: flat, high, hollow; bare rubble on the lower tongues
            gl = sm(4700., 5100., h) * (1 - sm(.16, .30, s0)) * sm(.05, .55, ho); rub = gl * (1 - sm(5500., 5900., h + (n1 - .5) * 500)); sn = max(sn, gl * sm(5400., 5800., h)) * (1 - .92 * rub)
            fill = sn * (1 - sm(.9, 1.7, s)); H1[r, c] = h + (S[r, c] - h) * fill * .72 + sn * 3.0
            # rock: grey gneiss low down, warmer and banded towards the top
            w = sm(.42, .62, n1 * .6 + br * .4); band = .5 + .5 * math.sin((h + .16 * z + (br - .5) * 260.) / 27.); band2 = .5 + .5 * math.sin((h + .12 * z + (n1 - .5) * 1200.) / 105.); t = (.62 + .26 * band + .30 * band2 + (n3 - .5) * 1.6 + (n2 - .5) * .8 + I[r, c, 6] * .9) * (1 - .22 * max(0., min(1.4, cv)))
            t = min(2., max(.22, t)); a0 = (.088 * (1 - w) + .128 * w) * t; a1 = (.084 * (1 - w) + .106 * w) * t; a2 = (.084 * (1 - w) + .086 * w) * t
            yb = sm(8130., 8210., h + (n2 - .5) * 110) * (1 - sm(8400., 8480., h + (n2 - .5) * 110)); a0 += (.30 * t - a0) * .55 * yb; a1 += (.225 * t - a1) * .55 * yb; a2 += (.125 * t - a2) * .55 * yb
            sc = sm(.36, .52, s) * (1 - sm(.70, .92, s)) * (.4 + .6 * sm(-.3, .6, ho)); sc = max(sc, rub); q = .85 + (n3 - .5) * 1.2 + (n2 - .5) * .5; oc = sm(.515, .575, fb3(T, x + 1700., y3, z, 210., fl * .7, 7) + .10 * (s - .5)); f2 = sm(.36, .64, fb3(T, x, y3, z + 4000., 34., fl * .6, 5)); q *= .62 + .72 * f2; sc *= (1 - .85 * oc); a0 += (.142 * q - a0) * sc * .85; a1 += (.130 * q - a1) * sc * .85; a2 += (.118 * q - a2) * sc * .85
            # below the rock: dry alpine grass, then forest
            gr = (1 - sm(4500., 5050., h + (n1 - .5) * 700 + (n2 - .5) * 500)) * (1 - sm(.80, 1.12, s + (n3 - .5) * .3)); gr *= (1 - .8 * oc); q = (.8 + (n3 - .5) * 1.0 + (n2 - .5) * .8) * (.60 + .75 * f2); a0 += (.090 * q - a0) * gr; a1 += (.074 * q - a1) * gr; a2 += (.040 * q - a2) * gr
            tr = sm(.35, .62, vn(T, x / 17., z / 17.) * .55 + vn(T, x / 8.5, z / 8.5) * .45) if fl < 7 else .5; fo = (1 - sm(3550., 4100., h + (n1 - .5) * 650 + (n2 - .5) * 500 + 160 * north)) * (1 - sm(1.25, 1.6, s)); q = .45 + .6 * tr + (n3 - .5) * 1.1 + (n2 - .5) * .5; a0 += (.030 * q - a0) * fo; a1 += (.042 * q - a1) * fo; a2 += (.024 * q - a2) * fo
            fa = (1 - sm(1700., 2400., h + (n1 - .5) * 900)) * (1 - sm(.45, .7, s)) * sm(.46, .56, n2 * .6 + n1 * .4); a0 += (.110 - a0) * fa; a1 += (.115 - a1) * fa; a2 += (.052 - a2) * fa
            ba = sm(wz_(28.25), wz_(28.45), z); ba *= (1 - sm(5200., 5700., h)); q = .85 + (n2 - .5) * .7; a0 += (.235 * q - a0) * ba; a1 += (.190 * q - a1) * ba; a2 += (.140 * q - a2) * ba     # Tibet: bare and tawny
            ic = sm(.95, 1.5, s) * .7 * sn; b0 = .885 - .20 * ic + (n3 - .5) * .05; b1 = .900 - .13 * ic + (n3 - .5) * .05; b2 = .925 - .05 * ic + (n3 - .5) * .045; e = sm(.40, .56, sn + (n3 - .5) * .9 * (1 - sm(.75, 1., sn)))
            f3 = .70 + .60 * sm(.36, .64, fb3(T, x + 6100., y3, z, 27., fl * .6, 4)); a0 *= f3; a1 *= f3; a2 *= f3
            col[r, c, 0] = a0 + (b0 - a0) * e; col[r, c, 1] = a1 + (b1 - a1) * e; col[r, c, 2] = a2 + (b2 - a2) * e; col[r, c, 3] = e
@njit
def wz_(la): return (27.7 - la) * 110850.

TAB = np.random.default_rng(11).random((512, 512)).astype(F)
def surface(xs, zs, floor, g):
    fine, gf, wide, gw = g; sh = xs.shape; R, S, H1 = (np.empty(sh, F) for _ in range(3)); I = np.empty((*sh, 7), F); col = np.empty((*sh, 4), F); raise_(TAB, xs, zs, floor, fine, gf, wide, gw, R, S, I)
    dx = [np.gradient(a, axis=i) for a in (xs, zs) for i in (0, 1)]; hr, hc = np.gradient(R, axis=0), np.gradient(R, axis=1); det = dx[0] * dx[3] - dx[1] * dx[2]; det = np.where(np.abs(det) < 1e-6, 1e-6, det)
    gx = (hr * dx[3] - hc * dx[2]) / det; gz = (hc * dx[0] - hr * dx[1]) / det; sl = np.sqrt(gx * gx + gz * gz).astype(F); del dx, hr, hc, gx, gz; sl = G(sl, .8); conc = ((G(R, 3) - R) / (floor * 1.15 + 2)).astype(F)
    cover(TAB, xs, zs, floor, R, S, I, sl, conc, H1, col); return H1, col

def rows(eye, az, g, nr, r0=900., r1=230000.):
    """How far out each vertex lies, worked out for every direction by itself: packed onto the slopes that face the camera, sparse on what is hidden."""
    n = max(240, min(1400, len(az) // 3)); r = np.geomspace(r0, r1, 3600); a = np.linspace(az[0], az[-1], n); X = eye[0] + np.sin(a)[None] * r[:, None]; Z = eye[2] - np.cos(a)[None] * r[:, None]; H, _ = low(X, Z, g)
    e = np.arctan2(H * EX - eye[1], r[:, None]); hor = np.maximum.accumulate(np.vstack([np.full((1, n), -9.), e[:-1]]), 0); d = np.maximum(0, e - np.maximum(hor, np.vstack([e[:1] - 1, e[:-1]])))[1:]; near = (e[1:] > hor[1:] - .004) * np.abs(np.diff(e, axis=0)) * .35; d = np.maximum(d, near)
    d = np.maximum(G(d, (2.5, 5)), G(d, (14, 5)) * .8); w = d / d.sum(0) * .93 + .07 / len(d); c = np.vstack([np.zeros((1, n)), np.cumsum(w, 0)]); t = np.linspace(0, 1, nr); lr = np.log(r); R = np.stack([np.interp(t * c[-1, k], c[:, k], lr) for k in range(n)], 1)
    u = (np.asarray(az) - az[0]) / (az[-1] - az[0]) * (n - 1); k = np.minimum(u.astype(int), n - 2); f = u - k; return np.exp(R[:, k] * (1 - f) + R[:, k + 1] * f)
@njit(parallel=True)
def low_(xs, zs, fine, gf, wide, gw, out):
    for r in prange(xs.shape[0]):
        A = np.zeros(5, np.float32); B = np.zeros(5, np.float32)
        for c in range(xs.shape[1]):
            x = xs[r, c]; z = zs[r, c]; k = sm(0., 4000., min(min(x - gf[0], gf[2] - x), min(z - gf[1], gf[3] - z))); grab(wide, gw, x, z, B)
            if k > 0: grab(fine, gf, x, z, A); B[0] = B[0] * (1 - k) + A[0] * k
            out[r, c] = B[0]
def low(X, Z, g): o = np.empty(X.shape, F); low_(X.astype(np.float64), Z.astype(np.float64), *g, o); return o, None

def fan(eye, a0, a1, na, nr, g):
    """eye: x, y, z in metres, y already stretched by EX. Returns vertices relative to the eye (x east, y north, z up) and colours."""
    az = np.linspace(a0, a1, na); r = rows(eye, az, g, nr); X = (eye[0] + np.sin(az)[None] * r).astype(np.float64); Z = (eye[2] - np.cos(az)[None] * r).astype(np.float64)
    floor = (r * (az[1] - az[0])).astype(F); H, col = surface(X, Z, floor, g)
    return np.stack([X - eye[0], eye[2] - Z, H * EX - eye[1]], -1).astype(F), col

def path(u):
    """The flight past the peaks: same Catmull-Rom curve as director.ts, by distance."""
    P = np.array([[wx(lo), h * 1000, wz(la)] for lo, la, h in ((86.12, 27.64, 6.4), (86.55, 27.60, 6.7), (86.93, 27.66, 7.0))]); return P
