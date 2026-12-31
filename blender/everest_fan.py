"""python everest_fan.py <view> <part> <parts> [--round] [--across 1500] [--rings 3000]
Writes the mesh for one slice of one view (see everest_views.py). Slices overlap by a degree so they can be joined without a seam."""
import json, math, os, sys
import numpy as np
import everest_mesh as M
v, part, parts = (int(a) for a in sys.argv[1:4]); arg = lambda k, d: int(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else d; tmp = '/tmp/everest'; os.makedirs(tmp, exist_ok=True); D = math.radians
eye = np.array(json.load(open(os.path.join(M.HERE, 'data', 'everest_path.json')))[v]) * 1000; full = '--round' in sys.argv; g = M.grids()
whole = (-76, 68, -50, 8) if full else (-32, 32, -18, 7); w = (whole[1] - whole[0]) / parts; a, b = whole[0] + w * part, whole[0] + w * (part + 1); span = [D(x) for x in (a - .5, b + .5, whole[2], whole[3])]
P, C = M.fan(eye, span[0] - .012, span[1] + .012, arg('--across', 1500), arg('--rings', 3000), g)
x, z = np.arange(-60000, 60001, 200.), np.arange(-60000, 40001, 200.); X, Z = np.meshgrid(eye[0] + x, eye[2] + z); H, Cw = M.surface(X, Z, np.full(X.shape, 200., M.F), g)
Pw = np.stack([X - eye[0], eye[2] - Z, H * M.EX - eye[1] - 90], -1)[::-1].astype(M.F); np.savez(f'{tmp}/mesh_{v}_{part}.npz', P=P, C=C, Pw=Pw, Cw=Cw[::-1], span=np.array(span)); print(P.shape, Pw.shape)
