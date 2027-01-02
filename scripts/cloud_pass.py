"""The cloud the camera sinks through before the landing: soft fractal puffs, lit from above. Writes public/sky/pass.webp"""
import numpy as np
from scipy.ndimage import gaussian_filter, zoom
from PIL import Image
r = np.random.default_rng(7); W, H = 1280, 900
def n(c, a): return zoom(r.random((H // c + 5, W // int(c * 1.6) + 5)), (c, int(c * 1.6)), order=3)[:H, :W] * a
f = n(230, 1) + n(120, .6) + n(60, .36) + n(30, .22) + n(15, .12) + n(7, .05); f = (f - f.min()) / (f.max() - f.min())
env = np.sin(np.pi * np.linspace(0, 1, H)[:, None]) ** .7
d = np.clip((f * env - .24) / .52, 0, 1); d = d * d * (3 - 2 * d)
fine = gaussian_filter(f, 5); slope = gaussian_filter(np.gradient(fine, axis=0), 5); light = np.clip(.90 + slope / np.abs(slope).max() * .22 + (f - .5) * .16, .68, 1)
a = gaussian_filter(np.clip(d * 1.25, 0, 1), 2) * .96
Image.fromarray(np.dstack([light * 247, light * 250, light * 255, a * 255]).clip(0, 255).astype('uint8'), 'RGBA').resize((960, 675), Image.LANCZOS).save('public/sky/pass.webp', quality=66, method=6)
