"""compose_hero.py: puts the hero layers together into ../public/video/hero.mp4 (ten seconds, seamless loop) and its poster."""
import glob, math, os, subprocess, sys
import numpy as np
from PIL import Image, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__)); IN = os.path.join(HERE, 'hero'); OUT = os.path.join(HERE, '..', 'public', 'video'); W, H, FPS, T = 1920, 1080, 30, 10; F = np.float32
def layer(path, width, lift=None, blur=0, fade=1.0):
    im = Image.open(path).convert('RGBA'); im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    if blur: im = im.filter(ImageFilter.GaussianBlur(blur))
    a = np.asarray(im, F) / 255
    if lift is not None: v = a[..., :3].mean(-1, keepdims=True); a[..., :3] = np.array([.985, .988, 1.0], F) * (lift + (1 - lift) * np.clip(v * 1.22, 0, 1))  # keep the shading, lose the storm
    a[..., 3] *= fade; a[..., :3] *= a[..., 3:]; return a
def put(dst, a, x, y):  # premultiplied, sub-pixel in x and y
    h, w = a.shape[:2]; ix, iy = math.floor(x), math.floor(y); fx, fy = x - ix, y - iy; b = np.zeros((h + 1, w + 1, 4), F); b[:h, :w] += a * (1 - fx) * (1 - fy); b[:h, 1:] += a * fx * (1 - fy); b[1:, :w] += a * (1 - fx) * fy; b[1:, 1:] += a * fx * fy
    x0, y0, x1, y1 = max(0, ix), max(0, iy), min(W, ix + w + 1), min(H, iy + h + 1)
    if x1 <= x0 or y1 <= y0: return
    s = b[y0 - iy:y1 - iy, x0 - ix:x1 - ix]; d = dst[y0:y1, x0:x1]; d *= 1 - s[..., 3:]; d += s[..., :3]
g = np.linspace(0, 1, H, dtype=F)[:, None, None]; BG = np.broadcast_to(np.array([.905, .912, .934], F) * (1 - g) + np.array([.868, .880, .912], F) * g, (H, W, 3)).copy()
c = [os.path.join(IN, 'cloud_%d.png' % k) for k in range(4)]
big, left, right = layer(c[0], 1560, .64), layer(c[1], 760, .76, fade=.9), layer(c[2], 820, .76, fade=.85); low = layer(c[2], 1500, .78, 3); wisp1, wisp2 = layer(c[3], 1250, .93, 14, .85), layer(c[3], 900, .95, 9, .75)
planes = [layer(p, 1640) for p in sorted(glob.glob(os.path.join(IN, 'plane_*.png')))]
for p in planes[1:]:  # frames after the first hold only the propeller area
    w, h = p.shape[1], p.shape[0]; x0, x1, y0 = int(w * .545), int(w * .695), 0; y1 = int(h * .655); q = planes[0].copy(); q[y0:y1, x0:x1] = p[y0:y1, x0:x1]; p[...] = q
ph = planes[0].shape[0]; N = 1 if '--still' in sys.argv else FPS * T
def back(t):
    f = BG.copy(); d = 11.0 * t; put(f, left, -300 - d * .7, -150); put(f, right, 1490 - d * .8, 20); put(f, big, 190 - d, 210); put(f, low, 620 - d * 1.5, 640); return f
ff = None if N == 1 else subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', os.path.join(OUT, 'hero.mp4')], stdin=subprocess.PIPE)
rng = np.random.default_rng(1); grain = rng.normal(0, .004, (H, W, 1)).astype(F)
for i in range(N):
    t = i / FPS; f = back(t); X = 2.0
    if t > T - X: k = (t - (T - X)) / X; k = k * k * (3 - 2 * k); f = f * (1 - k) + back(t - T) * k   # the slow clouds hand over to themselves
    a = 2 * math.pi * t / T; px, py = 175 + 9 * math.sin(a), 455 + 7 * math.sin(2 * a + .6) + 4 * math.sin(3 * a)
    s = (t / T * 1.0 + .62) % 1; put(f, wisp2, W + 60 - s * (W + 1100), 600 + 14 * math.sin(a)); put(f, planes[i % len(planes)], px, py)
    b = (t % 1.25) / 1.25; glow = max(0, 1 - abs(b - .1) / .08)
    if glow: yy, xx = np.mgrid[0:H, 0:W][:, 760:900, 700:860].astype(F); q = np.exp(-((xx - px - 604) ** 2 + (yy - py - 363) ** 2) / 90) * glow; f[760:900, 700:860] = f[760:900, 700:860] * (1 - q[..., None] * .8) + q[..., None] * np.array([1, .25, .2], F)
    for ofs, y in ((0, 850), (.5, 900)): s = (t / T * 1.0 + ofs) % 1; put(f, wisp1, W + 60 - s * (W + 1400), y)
    f = np.clip(f + grain, 0, 1); o = (f * 255 + .5).astype(np.uint8)
    if i == 0: Image.fromarray(o).save(os.path.join(OUT, 'hero.webp'), 'WEBP', quality=86)
    if ff: ff.stdin.write(o.tobytes())
if ff: ff.stdin.close(); ff.wait(); print('hero.mp4 %.1f MB' % (os.path.getsize(os.path.join(OUT, 'hero.mp4')) / 1e6))
