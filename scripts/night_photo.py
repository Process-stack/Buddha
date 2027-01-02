"""Makes public/photos/aircraft_night*.webp: the supplied photograph as it would look by moonlight, with its cabin windows lit.

    python scripts/night_photo.py        (needs numpy, scipy and Pillow). The daytime photograph is not changed."""
import os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
P = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'photos')
im = np.asarray(Image.open(os.path.join(P, 'aircraft.webp')).convert('RGBA')).astype(np.float32) / 255; c, a = im[..., :3] ** 2.2, im[..., 3:]
l = (c @ np.array([.25, .62, .13], np.float32))[..., None]; c = (l + (c - l) * .62) * np.array([.50, .64, 1.0], np.float32) * .46   # moonlight: dim, blue, less colour
H, W = a.shape[:2]; y, x = np.mgrid[0:H, 0:W].astype(np.float32); c *= (1.12 - .42 * np.clip((y - 250) / 420, 0, 1))[..., None]                  # light from above
# centres of the cabin windows in the photograph
WIN = [(853, 556), (901, 548), (949, 540), (998, 532), (1047, 524), (1095, 515), (1145, 507), (1195, 498), (1247, 489), (1298, 479), (1350, 470), (1400, 462), (1449, 453), (1501, 444), (1551, 436), (1600, 427), (1651, 418), (1699, 411), (1798, 393), (1847, 385), (1894, 377), (1941, 368), (1991, 361), (2041, 352), (2091, 343)]
t = np.radians(-9.7); m = np.zeros((H, W), np.float32)
for i, (u, v) in enumerate(WIN): p, q = (x - u) * np.cos(t) + (y - v) * np.sin(t), -(x - u) * np.sin(t) + (y - v) * np.cos(t); m += np.clip(1.15 - (np.abs(p / 9.6) ** 3.4 + np.abs(q / 13.6) ** 3.4), 0, 1) * (.72 + .28 * np.sin(i * 2.4)) * (1 - .25 * np.clip(q / 13, -1, 1))
warm = np.array([1.0, .70, .36], np.float32); c = c * (1 - .9 * np.clip(m, 0, 1))[..., None] + (np.clip(m, 0, 1.2) * .86)[..., None] * warm + ((G(m, 7) * .22 + G(m, 24) * .10)[..., None] * warm)
out = (np.dstack([np.clip(c, 0, 1) ** (1 / 2.2), a]) * 255 + .5).astype(np.uint8); I = Image.fromarray(out, 'RGBA')
I.save(os.path.join(P, 'aircraft_night.webp'), quality=86, method=6); I.resize((1300, 379), Image.LANCZOS).save(os.path.join(P, 'aircraft_night_s.webp'), quality=84, method=6); print([os.path.getsize(os.path.join(P, n)) // 1024 for n in ('aircraft_night.webp', 'aircraft_night_s.webp')], 'KB')
