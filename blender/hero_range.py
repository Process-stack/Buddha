"""hero_range.py: Everest, Lhotse and Makalu at golden hour, for the opening picture. From the real terrain, 50 km south-west of the summit.

    python hero_range.py        then: $BPY everest_views.py --view 99 --part 0 --ppd 64 --samples 28 --golden"""
import math, os, sys
import numpy as np
os.environ.setdefault('SNOW', '.9')
import everest_mesh as M
D = math.radians; tmp = '/tmp/everest'; os.makedirs(tmp, exist_ok=True); g = M.grids()
EYE = np.array([146.0, 6.4 * M.EX, 17.0]) * 1000; span = [D(x) for x in (-5, 39, -5, 6.5)]   # km east and south of Kathmandu, as in world.ts
if __name__ == '__main__':
    P, C = M.fan(EYE, span[0] - .012, span[1] + .012, 2450, 2500, g)
    x, z = np.arange(-60000, 60001, 200.), np.arange(-60000, 40001, 200.); X, Z = np.meshgrid(EYE[0] + x, EYE[2] + z); H, Cw = M.surface(X, Z, np.full(X.shape, 200., M.F), g)
    Pw = np.stack([X - EYE[0], EYE[2] - Z, H * M.EX - EYE[1] - 90], -1)[::-1].astype(M.F); np.savez(f'{tmp}/mesh_99_0.npz', P=P, C=C, Pw=Pw, Cw=Cw[::-1], span=np.array(span)); print(P.shape)
