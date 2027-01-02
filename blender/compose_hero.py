"""compose_hero.py: joins the golden-hour layers into ../public/video/hero.mp4 (wide) and hero_tall.mp4 (phones), with a poster for each.

    hero_range.py > everest_views.py --view 99 --golden > hero_clouds.py > render_hero.py > this      (numpy, Pillow, scipy, opencv, OpenEXR, ffmpeg)
--look day or --look night relights the same layers for that time of day (hero_day.mp4, hero_night.mp4 and so on); --still makes the posters only; --aircraft puts the Blender aircraft in (run render_hero.py first); --planes <folder> uses other aircraft frames."""
import json, math, os, subprocess, sys
import cv2, numpy as np, OpenEXR
from PIL import Image
from scipy.ndimage import gaussian_filter as G
from pack_everest import agx
HERE = os.path.dirname(os.path.abspath(__file__)); TMP = '/tmp/everest'; OUT = os.path.join(HERE, '..', 'public', 'video'); F = np.float32; A = sys.argv; IN = A[A.index('--planes') + 1] if '--planes' in A else os.path.join(HERE, 'hero'); FPS, T = 30, 12
LOOK = A[A.index('--look') + 1] if '--look' in A else 'gold'
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def exr(p): return next(iter(OpenEXR.File(p).channels().values())).pixels.astype(F)
def light(c, k=1.):  # the layers were lit at golden hour: take most of that colour out, then put the new light in
    if LOOK == 'gold': return c
    l = c.mean(-1, keepdims=True); t = np.array([.95, 1.0, 1.08], F) if LOOK == 'day' else np.array([.52, .66, 1.0], F)
    return ((l * .80 + .30 * l * l) * t + .045 * (k > 1) + (c - l) * .16) * 1.34 if LOOK == 'day' else (l * .93 + .02 * l * l) * t * .235 * k
def sky(X, Y):  # degrees: right of north, above level
    if LOOK != 'gold':
        lo, mid, hi = (np.array([.80, .89, 1.0], F) * .60, np.array([.37, .60, .97], F) * .56, np.array([.13, .31, .72], F) * .52) if LOOK == 'day' else (np.array([.40, .52, .80], F) * .105, np.array([.24, .33, .58], F) * .082, np.array([.13, .18, .36], F) * .062)
        t, u = ss(-2, 5.0, Y)[..., None], ss(2.5, 12, Y)[..., None]; return (lo * (1 - t) + mid * t) * (1 - u) + hi * u
    lo, mid, hi = np.array([1.0, .60, .30], F) * .60, np.array([.66, .54, .47], F) * .46, np.array([.17, .24, .38], F) * .50; t = ss(-2, 5.5, Y)[..., None]; u = ss(2.5, 10, Y)[..., None]; c = (lo * (1 - t) + mid * t) * (1 - u) + hi * u
    left = ss(24, -6, X)[..., None]; c = c * (1 - left * .42) + np.array([.34, .36, .44], F) * .30 * left * .42
    d = np.hypot((X - 37.5) * .8, (Y - 2.6) * 1.5); return c + np.array([1.0, .66, .30], F) * (2.3 * np.exp(-d / 2.6) + .50 * np.exp(-d / 10))[..., None]
def warp(img, x, y): r = cv2.remap(img.astype(F), np.asarray(x, F), np.asarray(y, F), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE); return r if r.ndim == 3 else r[..., None]
q = np.load(f'{TMP}/range.npz'); RIM, RZ, RS = q['im'], q['z'], q['span']; sea, near = np.load(f'{TMP}/clouds_sea.npz'), np.load(f'{TMP}/clouds_near.npz')
SEA = {k: sea[k] for k in sea.files}; NEAR = {'c': G(near['c'], (1.3, 1.3, 0)), 'd': near['d'], 'lon': near['lon'], 'lat': near['lat']}   # a touch of softness: it is close and out of focus
MODEL = '--aircraft' in A   # the site lays a photograph over the film; this puts the Blender aircraft in instead
PL = [exr(os.path.join(IN, 'plane_01.exr'))] if MODEL else [np.zeros((2, 2, 4), F)]; PH, PW = PL[0].shape[:2]
if MODEL and os.path.exists(os.path.join(IN, 'plane_02_0.exr')):
    bx = json.load(open(os.path.join(IN, 'props.json')))
    for f in range(2, 5):
        p = PL[0].copy()
        for j, (a, b, c, d) in enumerate(bx): x0, x1, y0, y1 = max(0, int(a * PW) + 2), min(PW, int(b * PW) - 2), max(0, int((1 - d) * PH) + 2), min(PH, int((1 - c) * PH) - 2); e = exr(os.path.join(IN, 'plane_%02d_%d.exr' % (f, j))); p[y0:y1, x0:x1] = e[y0:y1, x0:x1]
        PL.append(p)
def grade(c):  # gentle film curve: warm lights, slightly cool shadows
    c = agx(c * 1.55); l = c.mean(-1, keepdims=True); c = l + (c - l) * 1.42; c = np.clip(c, 0, 1); c = c * .55 + .45 * c * c * (3 - 2 * c); return np.clip(c * (np.array([1.015, 1.0, .965]) if LOOK == 'gold' else 1.) + (1 - l) * np.array([.0, .0, .010]), 0, 1)
class Shot:
    def __init__(s, W, H, lon0, top, deg, plane):  # deg: degrees across the picture
        s.W, s.H, s.k = W, H, W / deg; s.plane = plane; s.X, s.Y = np.meshgrid(lon0 + np.arange(W) / s.k, top - np.arange(H) / s.k); s.X, s.Y = s.X.astype(F), s.Y.astype(F); s.sky = sky(s.X, s.Y) + s.stars(); u, v = np.meshgrid(np.linspace(0, 1, W), np.linspace(0, 1, H)); dk = ss(.62, .0, u) * ss(.10, .45, v) if W > H else ss(.75, 1, v) * .6 + ss(.40, .0, v) * .35; s.shade = ((1 - .52 * dk) * (1 - .22 * ss(.60, 1, v)))[..., None].astype(F)   # darker where the words sit
        h, w = RZ.shape; m = warp(np.dstack([RIM, np.minimum(RZ, 200)]), (s.X - RS[0]) / (RS[1] - RS[0]) * w - .5, (RS[3] - s.Y) / (RS[3] - RS[2]) * h - .5); a = m[..., 3:4] * 1 * (s.Y < RS[3] - .05)[..., None]
        z = m[..., 4:5]; m[..., :3] = light(m[..., :3]); y = 6.4 + np.tan(np.radians(s.Y))[..., None] * z / 1.28; f = 1 - np.exp(-z * .0105 * (.10 + np.exp(-np.maximum(y, 0) / 2.3) * 1.15)); fog = sky(s.X, np.full_like(s.Y, -.6)) * (np.array([.80, .76, .78], F) if LOOK == 'gold' else np.array([.86, .88, .92], F)); c = m[..., :3]; l = c.mean(-1, keepdims=True); rock = ss(.30, .06, l); c = (c * (1 - .55 * rock) + l * np.array([.92, .94, 1.06], F) * .55 * rock) * (1.30 - .4 * rock); f = 1 - (1 - f) * (1 - .92 * ss(-.2, -2.6, s.Y)[..., None])
        s.back = s.sky * (1 - a) + (c * (1 - f) + fog * f) * a; floor = ss(-3.2, -4.6, s.Y)[..., None]; s.back = s.back * (1 - floor) + fog * .42 * floor
    def stars(s):
        if LOOK != 'night': return 0
        r = np.random.default_rng(8848); n = int(s.W * s.H / s.k ** 2 * 3.4); o = np.zeros((s.H, s.W), F); x, y, b = r.integers(2, s.W - 2, n), (r.random(n) ** 1.0 * (s.H - 4)).astype(int) + 2, r.random(n) ** 10
        for i in range(n): o[y[i], x[i]] += .10 + 1.5 * b[i]; 
        o = G(o, .62) * 2.1 + G(o * (o > .7), 2.2) * 1.6; return (o * ss(.6, 5, s.Y))[..., None] * np.array([.86, .93, 1.0], F)
    def cloud(s, L, dx, zoom=1., dy=0., glow=1., off=0.):
        c = L['c']; lo, la = L['lon'], L['lat']; h, w = c.shape[:2]; X = s.X / zoom + dx + off; Y = (s.Y - dy) / zoom; m = warp(c, (X - lo[0]) / (lo[1] - lo[0]) * w - .5, (la[0] - Y) / (la[0] - la[1]) * h - .5); m = m * (Y < la[0] - .05)[..., None]; d = warp(L['d'][..., None], (X - lo[0]) / (lo[1] - lo[0]) * w - .5, (la[0] - Y) / (la[0] - la[1]) * h - .5)[..., 0]
        f = (1 - np.exp(-d * .0125))[..., None]; fog = sky(s.X, np.full_like(s.Y, -.8)) * np.array([.92, .88, .86], F); warm = (.72 + .55 * ss(-4, 36, s.X))[..., None] * glow if LOOK == 'gold' else .95 * glow; m[..., :3] = light(m[..., :3], 1.25); return np.dstack([m[..., :3] * warm * (1 - f) + fog * f * m[..., 3:4], m[..., 3:4]])
    def drift(s, L, t, speed, **k):  # two copies of the same cloud, half a loop apart, faded into each other: no visible start or end
        u = (t / T) % 1; v = (u + .5) % 1; w = math.sin(math.pi * u) ** 2; a = s.cloud(L, (u - .5) * speed, **k) if w > .004 else 0; b = s.cloud(L, (v - .5) * speed, **k) if w < .996 else 0; return a * w + b * (1 - w)
    def frame(s, t, n):
        c = s.back.copy(); m = s.drift(SEA, t, 1.1); c = c * (1 - m[..., 3:]) + m[..., :3]
        if MODEL: c = s.aircraft(c, t, n)
        m = s.drift(NEAR, t, 3.2, off=-13 if s.W > s.H else -6, zoom=1.5, dy=s.low, glow=1.05); fade = ss(s.edge, s.edge - 3.2, s.Y)[..., None]; m = m * fade; c = c * (1 - m[..., 3:]) + m[..., :3]
        l = c.mean(-1, keepdims=True); b = cv2.resize(c * np.clip(l - .62, 0, 1) / np.maximum(l, 1e-3), (s.W // 8, s.H // 8), interpolation=cv2.INTER_AREA); b = cv2.resize(cv2.GaussianBlur(b, (0, 0), s.W / 560), (s.W, s.H), interpolation=cv2.INTER_CUBIC); return grade((c + b * .35) * s.shade)
    def aircraft(s, c, t, n):
        x, y, wd = s.plane; p = PL[n % len(PL)]; r = PW / (wd * s.W); by = math.sin(2 * math.pi * t / T) * .0028 * s.W; ro = math.radians(.35) * math.sin(2 * math.pi * t / T + 1.1)
        gx, gy = np.meshgrid(np.arange(s.W) - x * s.W, np.arange(s.H) - y * s.H - by); ux, uy = (gx * math.cos(ro) - gy * math.sin(ro)) * r + PW / 2, (gx * math.sin(ro) + gy * math.cos(ro)) * r + PH / 2; ok = ((ux > 1) & (ux < PW - 2) & (uy > 1) & (uy < PH - 2))[..., None]; src = s.mip(p, r, n); q = s.mipk; m = warp(src, ux / q - .25 * (q > 1), uy / q - .25 * (q > 1)) * ok
        air = .02; fog = sky(s.X, np.zeros_like(s.Y)); return c * (1 - m[..., 3:]) + m[..., :3] * (1 - air) + fog * air * m[..., 3:]
    mips = None; mipk = 1; low = -8.; edge = -9.
    def mip(s, p, r, n):
        s.mips = s.mips or {}; j = n % len(PL)
        if r < 1.6: s.mipk = 1; return p
        s.mipk = 2
        if j not in s.mips: a = p[:PH // 2 * 2, :PW // 2 * 2]; s.mips[j] = (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
        return s.mips[j]
SHOTS = {'hero': Shot(1920, 1080, -.5, 7.4, 37.5, (.635, .535, .775)), 'hero_tall': Shot(900, 1600, 1.5, 17.8, 18.0, (.52, .625, 1.12))}
SHOTS['hero_tall'].edge = -11.5; SHOTS['hero_tall'].low = -10.
if __name__ == '__main__':
    for name, s in SHOTS.items():
        out = name if LOOK == 'gold' else name.replace('hero', 'hero_' + LOOK)
        if '--only' in A and A[A.index('--only') + 1] != name: continue
        im = Image.fromarray((s.frame(0, 0) * 255 + .5).astype(np.uint8)); im.save(os.path.join(OUT, out + '.webp'), quality=88, method=6); im.save(f'/tmp/{out}.png'); print(out, os.path.getsize(os.path.join(OUT, out + '.webp')) // 1024, 'KB', flush=True)
        if '--still' in A: continue
        ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{s.W}x{s.H}', '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', os.path.join(OUT, out + '.mp4')], stdin=subprocess.PIPE)
        for n in range(FPS * T): ff.stdin.write((s.frame(n / FPS, n) * 255 + .5).astype(np.uint8).tobytes())
        ff.stdin.close(); ff.wait(); print(out, os.path.getsize(os.path.join(OUT, out + '.mp4')) // 1024, 'KB', flush=True)
