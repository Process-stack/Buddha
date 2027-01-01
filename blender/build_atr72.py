"""Builds the ATR 72-600 used on the site, from published dimensions, and paints its
livery and panel-relief maps.

    blender --background --python build_atr72.py          (needs Pillow in Blender's Python)

Saves atr72_source.blend plus textures/atr72_livery.png (sRGB) and textures/atr72_relief.png (height).
Model space while building: nose +x, up +y, right wing +z, metres. Blender gets (x, -z, y).
All UVs are metric and packed into one non-overlapping 0-1 atlas.
"""
import bpy, math, os, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__)); TEX = os.path.join(HERE, 'textures'); os.makedirs(TEX, exist_ok=True)
RES = int(os.environ.get('ATR_TEX', 8192)); LEN, X0 = 27.17, 12.2
X = lambda s: X0 - s
WHITE, BLUE, GOLD = (240, 241, 240), (12, 36, 128), (252, 200, 8)   # measured from a photo of the real fleet in evening sun
random.seed(4)

# ---------------------------------------------------------------- profile
def pchip(xs, ys):
    n = len(xs); h = [xs[i + 1] - xs[i] for i in range(n - 1)]; d = [(ys[i + 1] - ys[i]) / h[i] for i in range(n - 1)]
    m = [d[0]] + [0 if d[i - 1] * d[i] <= 0 else (3 * h[i] + 3 * h[i - 1]) / ((2 * h[i] + h[i - 1]) / d[i - 1] + (h[i] + 2 * h[i - 1]) / d[i]) for i in range(1, n - 1)] + [d[-1]]
    def f(x):
        i = 0
        while i < n - 2 and x > xs[i + 1]: i += 1
        t = min(1, max(0, (x - xs[i]) / h[i])); t2, t3 = t * t, t ** 3
        return ys[i] * (2 * t3 - 3 * t2 + 1) + h[i] * m[i] * (t3 - 2 * t2 + t) + ys[i + 1] * (3 * t2 - 2 * t3) + h[i] * m[i + 1] * (t3 - t2)
    return f
ST = [0, .05, .2, .5, 1.0, 1.55, 2.2, 2.95, 4.1, 18.2, 20.4, 22.5, 24.5, 26.1, 26.95, 27.17]
HW = pchip(ST, [0, .2, .42, .7, .98, 1.17, 1.31, 1.395, 1.43, 1.43, 1.3, 1.0, .62, .3, .13, 0])
TP = pchip(ST, [-.5, -.33, -.18, .02, .25, .56, 1.04, 1.32, 1.40, 1.40, 1.40, 1.38, 1.3, 1.16, 1.05, .95])
BT = pchip(ST, [-.5, -.64, -.78, -.95, -1.12, -1.23, -1.31, -1.36, -1.38, -1.38, -1.0, -.42, .2, .66, .86, .95])

def body(s, a, off=0.0):
    """a = angle from the belly, 0..2pi, through the right side"""
    t, b, w = TP(s), BT(s), HW(s); c, h = (t + b) / 2, (t - b) / 2
    y, z = -math.cos(a), math.sin(a); n = math.hypot(y * w, z * h) or 1
    return (X(s), c + h * y + off * y * w / n, w * z + off * z * h / n)
def ang(s, y, side):
    t, b = TP(s), BT(s); a = math.acos(min(1, max(-1, ((t + b) / 2 - y) / ((t - b) / 2 or 1e-3))))
    return a if side > 0 else 2 * math.pi - a

# ---------------------------------------------------------------- mesh parts and atlas
PARTS = []   # dict(obj, verts, faces, uv(list per face of (island,u,v)), slot per face)
ISL = []     # dict(w,h,paint,base)
def island(w, h, base=WHITE, paint=None, mat=None):
    ISL.append(dict(w=max(w, .03), h=max(h, .03), base=base, paint=paint)); return len(ISL) - 1

def sheet(obj, P, slot='Paint', base=WHITE, paint=None, w=None, h=None, flip=None, slotfn=None, close=None):
    """P: rows x cols x 3 grid of points -> one island. flip None = decide by comparing with `close` centre."""
    P = np.asarray(P, float); R, C = P.shape[:2]
    du = np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1); dv = np.linalg.norm(np.diff(P, axis=1), axis=2)
    U = np.r_[0, np.cumsum(du)]; V = np.r_[0, np.cumsum(dv.mean(0))]
    if w is None: w = U[-1]
    if h is None: h = np.max(dv.sum(1))
    U = U / (U[-1] or 1); V = V / (V[-1] or 1)
    if hasattr(paint, 'us'): U = np.asarray(paint.us); V = np.linspace(0, 1, C)
    isl = island(w, h, base, paint)
    if flip is None:
        c = P.reshape(-1, 3).mean(0) if close is None else np.asarray(close, float); vol = 0
        a, b, d = P[:-1, :-1], P[1:, :-1], P[:-1, 1:]; n = np.cross(b - a, d - a); vol = (n * ((a + P[1:, 1:]) / 2 - c)).sum(); flip = vol < 0
    vs = [tuple(p) for p in P.reshape(-1, 3)]; fs, uv, sl = [], [], []
    for i in range(R - 1):
        for j in range(C - 1):
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            if flip: q = q[::-1]
            fs.append([a * C + b for a, b in q]); uv.append([(isl, U[a], V[b]) for a, b in q]); sl.append(slotfn(i / (R - 1), (j + .5) / (C - 1)) if slotfn else slot)
    PARTS.append(dict(obj=obj, v=vs, f=fs, uv=uv, s=sl)); return isl

def xform(P, at=(0, 0, 0), axis=None):
    P = np.asarray(P, float)
    if axis is not None:  # local x -> axis
        a = np.asarray(axis, float); a /= np.linalg.norm(a); t = np.array([0, 1, 0]) if abs(a[1]) < .9 else np.array([1, 0, 0]); b = np.cross(t, a); b /= np.linalg.norm(b); c = np.cross(a, b); P = P @ np.stack([a, b, c])
    return P + np.asarray(at, float)
def lathe(obj, prof, at, axis=(1, 0, 0), n=32, scale=(1, 1), **k):
    """prof: (along, radius)"""
    P = [[(x, r * math.cos(2 * math.pi * j / n) * scale[0], r * math.sin(2 * math.pi * j / n) * scale[1]) for j in range(n + 1)] for x, r in prof]
    c = np.mean([p[0] for p in prof]); return sheet(obj, xform(P, at, axis), close=xform([[[c, 0, 0]]], at, axis)[0, 0], **k)
def rod(obj, a, b, r, r2=None, n=16, **k):
    a, b = np.asarray(a, float), np.asarray(b, float); L = np.linalg.norm(b - a); r2 = r if r2 is None else r2
    return lathe(obj, [(0, 0), (0, r), (L, r2), (L, 0)], a, b - a, n, **k)
def ball(obj, c, s, n=28, m=16, x0=-1, **k):
    P = [[(c[0] + s[0] * math.cos(t), c[1] + s[1] * math.sin(t) * math.cos(p), c[2] + s[2] * math.sin(t) * math.sin(p)) for p in np.linspace(0, 2 * math.pi, n + 1)] for t in np.linspace(0, math.pi, m + 1)]
    return sheet(obj, P, close=c, **k)

def foil(c, t, n=26):
    y = lambda x: 5 * t * (.2969 * math.sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1036 * x ** 4)
    xs = [(1 - math.cos(math.pi * i / n)) / 2 for i in range(n + 1)]
    return [(x * c, y(x) * c * 1.15) for x in xs], [(x * c, -y(x) * c * .85) for x in xs]

# ---------------------------------------------------------------- painting helpers
class Pen:
    """Draws in an island's own metres on both the colour and the height image."""
    def __init__(s, col, hgt, x, y, ppm, w, h): s.c, s.h, s.x, s.y, s.k, s.W, s.H = ImageDraw.Draw(col), ImageDraw.Draw(hgt), x, y, ppm, w, h; s.img, s.himg = col, hgt
    def px(s, p): return (s.x + p[0] * s.k, RES - (s.y + p[1] * s.k))
    def poly(s, pts, col=None, hgt=None):
        q = [s.px(p) for p in pts]
        if col: s.c.polygon(q, fill=col)
        if hgt is not None: s.h.polygon(q, fill=hgt)
    def line(s, pts, w=.006, hgt=86, col=None):
        q = [s.px(p) for p in pts]; W = max(1, round(w * s.k))
        if hgt is not None: s.h.line(q, fill=hgt, width=W)
        if col: s.c.line(q, fill=col, width=W)
    def rivets(s, a, b, step=.034, hgt=150):
        L = math.dist(a, b); n = int(L / step)
        for i in range(n + 1):
            p = s.px((a[0] + (b[0] - a[0]) * i / max(n, 1), a[1] + (b[1] - a[1]) * i / max(n, 1))); s.h.ellipse([p[0] - 1, p[1] - 1, p[0] + 1, p[1] + 1], fill=hgt)
def stroke(col, a=.8): return tuple(int(c * a) for c in col)

# ---------------------------------------------------------------- TAIL ART
# Our own emblem, not the airline's: the skyline round Everest worked out from the elevation data, as seen from the Kathmandu to Bhadrapur flight, simplified by hand.
R = [[0, 0], [0.05, 0.07], [0.085, 0.045], [0.14, 0.135], [0.215, 0.075], [0.345, 0.25], [0.405, 0.2], [0.475, 0.415], [0.53, 0.285], [0.565, 0.35], [0.6, 0.27], [0.635, 0.285], [0.735, 0.135], [0.79, 0.165], [0.86, 0.105], [0.915, 0.14], [1, 0.06]]
SHADE,DEEP=(158,178,216),(36,68,178)
def ridge_art(poly, at, small=False):
    """Everest, Lhotse and Makalu as they stand on the horizon of the Kathmandu to Bhadrapur flight, over a sweep of yellow. x 0 to 1, y up."""
    rx,ry=[a for a,b in R],[b for a,b in R]; top=lambda x:float(np.interp(x,rx,ry)); g=lambda a,b,n=70:[a+(b-a)*i/(n-1) for i in range(n)]
    lift=lambda x:.20*x*x-.02*x; grow=lambda x:min(1,(x+.02)/.26)**.8*(min(1,max(0,1-x)/.22)**.7 if small else 1); snow=lambda x:lift(x)+top(x)*grow(x); low=lambda x:lift(x)-(.012+.055*x)*(min(1,max(0,1-x)/.3+.06) if small else 1)
    xs=sorted(set(rx)|set(g(0,1)))
    if not small: poly([at(x-.075-.03*x,snow(x)*.90+.02*grow(x)) for x in xs]+[at(x,low(x)) for x in g(1,0)],DEEP)   # a farther range behind
    poly([at(x,snow(x)) for x in xs]+[at(x,low(x)) for x in g(1,0)],WHITE)
    for i in range(1,len(R)-1):   # the side of each summit away from the sun, with a broken edge down the spine
        x,y=R[i]
        if not(y>R[i-1][1] and y>R[i+1][1]) or y<(.2 if small else .09): continue
        j=i+1
        while j<len(R)-1 and R[j+1][1]<=R[j][1]+.012: j+=1
        e=R[j][0]; w=min(e-x,.13); b=lambda t,k:at(x+w*t,low(x+w*t)+(snow(x+w*t)-low(x+w*t))*0+(snow(x)-low(x))*k)
        poly([at(*p) for p in [(q,snow(q)) for q in [x]+[r[0] for r in R[i+1:j+1]]]]+[b(1.0,.14),b(.80,.24),b(.62,.15),b(.44,.40),b(.30,.33),b(.16,.62),b(.04,.56)],SHADE)
    poly([at(x,low(x)-.028) for x in g(.03,1)]+[at(x,low(x)-.030-.085*x*(min(1,max(0,1-x)/.3+.04) if small else 1)) for x in g(1,.03)],GOLD)
    if not small: poly([at(x,low(x)-.058-.085*x) for x in g(.16,1)]+[at(x,low(x)-.062-.103*x) for x in g(1,.16)],WHITE)

# ---------------------------------------------------------------- FUSELAGE
HB = 4.5
def curve(pts, n=14):
    """Smooth line through (station, height) points."""
    q = [pts[0]] + list(pts) + [pts[-1]]; out = []
    for i in range(1, len(q) - 2):
        a, b, c, d = (np.array(v, float) for v in q[i - 1:i + 3])
        for k in range(n): t = k / n; out.append(tuple(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)))
    return out + [tuple(pts[-1])]
# The paint, as lines on the side of the aircraft. Blue climbs behind the flight deck, runs along the belly and rises to the tail, edged in yellow.
RIBBON = curve([(4.6, 1.5), (4.1, 1.25), (3.5, .95), (3.14, .52), (3.0, .08), (2.86, -.36), (2.74, -.76), (2.86, -1.12), (3.5, -1.5)])      # front of the blue
LEAD = curve([(3.14, .52), (2.93, .10), (2.66, -.36), (2.42, -.80), (2.48, -1.12), (2.95, -1.5)])                                         # yellow ahead of it, thinning to a point
SWEEP = curve([(5.75, 1.5), (5.2, 1.22), (4.12, .72), (3.78, .16), (3.92, -.36), (4.9, -.80), (7.8, -.85), (10.4, -.66), (13.1, -.26), (14.8, .08), (16.1, .42), (18.4, 1.04), (21.0, 1.5)])
CABIN = curve([(5.85, 1.5), (5.32, 1.22), (4.28, .72), (3.94, .16), (4.08, -.30), (5.0, -.69), (7.8, -.74), (10.4, -.52), (13.1, -.07), (14.8, .33), (16.1, .78), (17.3, 1.14), (18.7, 1.5)])
REAR = curve([(18.5, -1.5), (19.4, -1.25), (20.9, -.72), (22.4, -.10), (24.2, .72), (25.7, 1.5)]); CONE = curve([(19.9, -1.5), (20.6, -1.1), (22.4, -.46), (24.6, .46), (26.5, 1.5)])
def flag(p, at, h):
    """The flag of Nepal: crimson, blue border, moon and sun."""
    k = h / 1.22; F = lambda x, y: at(x * k, y * k); big = [(0, 0), (.92, 0), (.30, .60), (.92, .60), (0, 1.22)]; small = [(.055, .05), (.79, .05), (.19, .65), (.75, .65), (.055, 1.12)]
    p.poly([F(*q) for q in big], (0, 56, 147)); p.poly([F(*q) for q in small], (220, 20, 60)); C = lambda x, y, r, c, n=24: p.poly([F(x + r * math.cos(t), y + r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, n)], c)
    C(.24, .30, .115, (250, 250, 250)); C(.24, .80, .105, (250, 250, 250)); C(.24, .835, .10, (220, 20, 60))
def paint_body(side):
    def f(p):
        # island u = station, v = angle from belly / 180 deg
        P = lambda s, y: (s / LEN * p.W, (ang(s, y, 1) / math.pi) * HB)
        A = lambda s, d: (s / LEN * p.W, (1 - d / 180) * HB)  # degrees down from the crown
        fill = lambda a, b, col: p.poly([P(*q) for q in a] + [P(*q) for q in b[::-1]], col)
        fill(RIBBON, REAR[::-1], BLUE); fill(RIBBON[39:], LEAD, GOLD); fill(SWEEP[:1], SWEEP, GOLD); p.poly([P(*q) for q in SWEEP], GOLD); p.poly([P(*q) for q in CABIN], WHITE)
        fill(REAR, CONE, GOLD); p.poly([P(*q) for q in CONE] + [(p.W, HB), (p.W, 0)], WHITE)
        # skins, laps and rivets
        for s in [1.02, 2.98, 4.75, 6.3, 7.9, 9.5, 11.0, 12.6, 14.2, 15.8, 17.4, 19.0, 20.3, 21.6, 22.9, 24.2, 25.4]:
            p.line([A(s, d) for d in range(0, 181, 4)], .007); p.rivets(A(s - .03, 4), A(s - .03, 176)); p.rivets(A(s + .03, 4), A(s + .03, 176))
        for d in (28, 62, 104, 141): p.line([A(3, d), A(25, d)], .006); p.rivets(A(3, d + 1), A(25, d + 1)); p.rivets(A(3, d - 1), A(25, d - 1))
        def rr(s, y, w, h, r, n=10):
            out = []
            for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
                for i in range(n + 1):
                    q = math.radians(a0 + 90 * i / n); out.append(P(s + sx * (w / 2 - r) + r * math.cos(q), y + sy * (h / 2 - r) + r * math.sin(q)))
            return out
        for i in range(NWIN):
            s = WIN(i)
            p.poly(rr(s, .28, .37, .50, .15), (214, 219, 226), 118); p.poly(rr(s, .28, .30, .43, .13), (30, 32, 36), 60)
        def door(s, y, w, h, handle=1):
            o = rr(s, y, w, h, .11); q = o + o[:1]; dark = s > 19; p.line(q, .034 if dark else .016, 40, (236, 238, 240) if dark else (150, 154, 162)); p.line([(a, b) for a, b in rr(s, y, w - .07, h - .07, .09)] , .004, 100)
            c = P(s - w * .28, y + .05); p.poly([(c[0] - .09, c[1] - .03), (c[0] + .09, c[1] - .03), (c[0] + .09, c[1] + .03), (c[0] - .09, c[1] + .03)], (120, 124, 130), 70)
        if side < 0: door(3.74, 0, 1.27, 1.55); door(20.86, 0, .75, 1.72)
        else: door(3.78, .12, .56, 1.05); door(20.86, .1, .66, 1.27)
        for (s, y, w, h) in ((6.1, -.98, .5, .3), (9.4, -1.02, .4, .28), (16.9, -.95, .62, .36), (5.0, -.9, .22, .22)): q = rr(s, y, w, h, .03); p.line(q + q[:1], .007, 60)
        # what you notice up close: seams, static ports, service hatches, rescue arrows, drains. Colour follows the paint under it.
        def tint(q, k=.80):
            c = p.img.getpixel((min(p.img.width - 1, max(0, int(q[0]))), min(p.img.height - 1, max(0, int(q[1]))))); return tuple(int(v * k) for v in c) if sum(c) > 260 else tuple(int(v + (255 - v) * .16) for v in c)
        def seam(pts, w=.006, k=.80):
            q = [p.px(a) for a in pts]; W = max(2, round(w * p.k))
            for a, b in zip(q[:-1], q[1:]): p.c.line([a, b], fill=tint(((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), k), width=W)
        ring = lambda s, y, r, n=28: [P(s + r * math.cos(t), y + r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, n)]
        for s in (2.98, 4.75, 6.3, 7.9, 9.5, 11.0, 12.6, 14.2, 15.8, 17.4, 19.0, 20.3, 21.6, 22.9, 24.2): seam([A(s, d) for d in range(0, 181, 3)])
        for d in (28, 62, 104, 141): seam([A(s, d) for s in np.arange(3, 24.9, .25)], .005, .86)
        seam([A(1.02, d) for d in range(0, 181, 3)], .012, .62)                                                          # radome joint
        for d in (55, 80, 105, 130): seam([A(s, d) for s in np.linspace(.22, .98, 8)], .010, .70)                          # lightning strips on the radome
        def hatch(s, y, w, h, label=True):
            q = rr(s, y, w, h, min(w, h) * .18); seam(q + q[:1], .009, .60)
            for dx in (-.36, .36): p.poly(ring(s + dx * w, y + h * .36, .014, 10), tint(p.px(P(s, y)), .5), 70)
            if label: p.poly([P(s - w * .3, y - h / 2 - .035), P(s + w * .3, y - h / 2 - .035), P(s + w * .3, y - h / 2 - .060), P(s - w * .3, y - h / 2 - .060)], tint(p.px(P(s, y - h / 2 - .05)), .45))
        for h in ((1.55, -.72, .42, .26), (4.95, -.92, .34, .26), (6.15, -1.0, .52, .30), (7.35, -1.02, .30, .22), (16.95, -.98, .62, .34), (18.1, -.92, .34, .26), (19.3, -.80, .28, .22), (22.3, -.02, .46, .30), (23.9, .42, .36, .26)): hatch(*h)
        for s, y in ((2.16, -.50), (2.16, -.67)):                                                                          # static ports: bare metal in a red ring
            p.poly(ring(s, y, .075), (196, 30, 34)); p.poly(ring(s, y, .058), (206, 209, 213), 110)
            for q in ((0, 0), (.022, 0), (-.022, 0), (0, .022), (0, -.022)): p.poly(ring(s + q[0], y + q[1], .006, 8), (30, 30, 34), 30)
        def arrow(s, y, l, col): p.poly([P(s, y + .018), P(s + l * .6, y + .018), P(s + l * .6, y + .045), P(s + l, y), P(s + l * .6, y - .045), P(s + l * .6, y - .018), P(s, y - .018)], col)
        for s in ((4.50, 20.36) if side < 0 else (4.16, 20.42)): arrow(s, .20, .15 if s > 9 else .13, (206, 34, 36) if s < 9 else (240, 241, 242))   # which way the handle turns
        for s, h in ((3.74, 1.55), (20.86, 1.72)) if side < 0 else ((3.78, 1.05), (20.86, 1.27)):                          # hinges and sill plate
            for dy in (-.3, .3): w = (1.27 if s < 9 and side < 0 else .56 if s < 9 else .75 if side < 0 else .66) / 2; p.poly([P(s + w + .015, dy * h + .05), P(s + w + .05, dy * h + .05), P(s + w + .05, dy * h - .05), P(s + w + .015, dy * h - .05)], (176, 180, 186), 150)
            p.poly([P(s - .28, -h / 2 - .02), P(s + .28, -h / 2 - .02), P(s + .28, -h / 2 - .055), P(s - .28, -h / 2 - .055)], (186, 190, 196), 150)
        for s in (5.6, 8.1, 13.6, 17.9): p.poly(ring(s, -1.27, .028, 12), (40, 42, 48), 40)                                 # drains
        # flight deck surround
        for q in GLASS: p.poly([(s / LEN * p.W, (1 - d / 180) * HB) for s, d in grow(q, .034)], (40, 42, 48), 90)
        # titles
        def text(t, s0, y0, size, col, font=TITLE):
            f = ImageFont.truetype(font, 400); x0, y0_, x1, y1 = f.getbbox(t); im = Image.new('L', (x1 + 20, 560), 0); ImageDraw.Draw(im).text((0, 60), t, 255, font=f)
            asc = 60 + f.getmetrics()[0]; m = size / 400; Wm = im.width * m; Hm = im.height * m
            # canvas is drawn as seen from outside; nose is at small u
            im = im if side < 0 else im.transpose(Image.FLIP_LEFT_RIGHT)
            a = P(s0, y0); wpx = round(Wm * p.k); hpx = round(Hm * p.k); im = im.resize((wpx, hpx), Image.LANCZOS)
            x, yb = p.px(a); left = x if side < 0 else x - wpx; p.img.paste(Image.new('RGB', im.size, col), (round(left), round(yb - asc * m * p.k)), im)
        text('Buddha Air', 16.3 if side < 0 else 19.8, -.44, .56, (246, 247, 248))
        text('9N-AMF', 21.38 if side < 0 else 22.98, .28, .34, (246, 247, 248))
        flag(p, lambda x, y: P(2.52 + x if side < 0 else 2.52 + .26 - x, .02 + y), .40)
    f.us = [s / LEN for s in STATIONS]; return f
TITLE = os.path.join(HERE, 'data', 'AnekLatin-ExpandedBold.ttf')
STATIONS = [4.1 * (i / 46) ** 1.9 for i in range(47)] + [4.1 + 14.1 * i / 26 for i in range(1, 27)] + [18.2 + (LEN - 18.2) * i / 40 for i in range(1, 41)]
WIN = lambda i: 4.92 + i * .765
NWIN = 20
GLASS = [[(1.60, 2.2), (2.30, 2.2), (2.36, 31), (1.62, 43)], [(1.70, 47), (2.33, 35.4), (2.33, 65.6), (1.96, 67)], [(2.42, 36.0), (2.82, 48.5), (2.72, 64), (2.42, 65.2)]]
def grow(q, m):
    c = np.mean(q, 0); out = []
    for s, d in q: v = np.array([(s - c[0]), (d - c[1]) * .022]); n = np.linalg.norm(v); v = v / n * (n + m * 1.25); out.append((c[0] + v[0], max(0, c[1] + v[1] / .022)))
    return out
for side in (1, -1):
    aa = np.linspace(0, math.pi, 41); aa = aa if side > 0 else 2 * math.pi - aa
    sheet('Fuselage', [[body(s, a) for a in aa] for s in STATIONS], paint=paint_body(side), w=LEN, h=HB, close=(X(13), 0, 0))

# glass panes sit 3 mm proud of the skin
def pane(s, y, w, h, r, side):
    rows = []
    for k in np.linspace(0, 1, 5):
        row = []
        for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
            for i in range(7):
                q = math.radians(a0 + 15 * i); ss = s + k * (sx * (w / 2 - r) + r * math.cos(q)); yy = y + k * (sy * (h / 2 - r) + r * math.sin(q)); row.append(body(ss, ang(ss, yy, side), .003 + .004 * (1 - k * k)))
        rows.append(row + row[:1])
    sheet('Cabin_Glass', rows, 'Glass', (12, 14, 18), close=(X(s), y, 0), w=.12, h=.2)
for side in (1, -1):
    for i in range(NWIN): pane(WIN(i), .28, .275, .40, .125, side)
    for q in GLASS:
        q5 = q if len(q) == 5 else q[:1] + q[1:]; a, b = (q[0], q[1]), (q[3], q[2])
        if len(q) == 4: e0 = lambda t: tuple(np.array(q[0]) * (1 - t) + np.array(q[1]) * t); e1 = lambda t: tuple(np.array(q[3]) * (1 - t) + np.array(q[2]) * t)
        else:
            e0 = lambda t: tuple(np.array(q[0]) * (1 - t) + np.array(q[1]) * t)
            def e1(t, q=q): return tuple(np.array(q[4]) * (1 - t / .8) + np.array(q[3]) * t / .8) if t < .8 else tuple(np.array(q[3]) * (1 - (t - .8) / .2) + np.array(q[2]) * (t - .8) / .2)
        g = []
        for t in np.linspace(0, 1, 13):
            A, B = np.array(e0(t)), np.array(e1(t)); row = []
            for k in np.linspace(0, 1, 11): s, d = A * (1 - k) + B * k; row.append(body(s, math.pi - side * math.radians(d), .006))
            g.append(row)
        sheet('Cabin_Glass', g, 'Glass', (10, 12, 16), close=(X(3), 0, 0), w=.9, h=.7)
    # wipers
    a = body(1.62, math.pi - side * math.radians(10), .03); b = body(2.12, math.pi - side * math.radians(24), .025); rod('Fuselage', a, b, .012, slot='Rubber', base=(20, 20, 22), n=6)
    # pitot probes
    p0 = body(1.75, ang(1.75, -.35, side), 0); p1 = body(1.75, ang(1.75, -.35, side), .13); rod('Fuselage', p0, p1, .018, n=8, slot='Metal', base=(150, 150, 150)); rod('Fuselage', p1, (p1[0] + .2, p1[1], p1[2]), .013, n=8, slot='Metal', base=(150, 150, 150))
# blade antennas
for s, up in ((6.4, 1), (16.2, 1), (7.4, -1), (17.6, -1)):
    y0 = TP(s) if up > 0 else BT(s); P = []
    for k in np.linspace(0, 1, 6): u, l = foil(.34 - .16 * k, .12, 8); ring = u + l[::-1]; P.append([(X(s + x + .16 * k), y0 - .02 * up + up * .3 * k, z) for x, z in ring])
    P.append([(np.mean([q[0] for q in P[-1]]), y0 + up * .29, 0)] * len(ring)); sheet('Fuselage', P)

# ---------------------------------------------------------------- WING, TAIL
def paint_wing(rows, le0, te, spars=(.16, .62), base_line=True):
    """island u = span, v = chord from leading edge"""
    def f(p):
        W, H = p.W, p.H
        for v in spars: p.line([(0, v * H), (W, v * H)], .006, 80); p.rivets((0, v * H + .02), (W, v * H + .02)); p.rivets((0, v * H - .02), (W, v * H - .02))
        for u in np.arange(.45, W, .62): p.line([(u, .07 * H), (u, te * H)], .005, 92); p.rivets((u + .02, .08 * H), (u + .02, te * H))
        p.line([(0, te * H), (W, te * H)], .02, 14, (70, 74, 82))                      # hinge line
        for u in rows: p.line([(u * W, te * H), (u * W, H)], .022, 14, (70, 74, 82))   # flap, aileron and tab breaks
        for u in np.arange(.9, W, 1.24): p.poly([(u + .14 * math.cos(a), .4 * H + .09 * math.sin(a)) for a in np.linspace(0, 6.28, 18)], None, 104)
    return f
BOOT = .075
def lifting(obj, secs, rows, te, vertical=False, base=(226, 229, 233), paint=True, n=26):
    """secs: (span, station of LE, height, chord, thickness)"""
    up, lo = [], []
    for z, s, y, c, t in secs:
        u, l = foil(c, t, n)
        if vertical: up.append([(X(s + x), z, q) for x, q in u]); lo.append([(X(s + x), z, q) for x, q in l])
        else: up.append([(X(s + x), y + q, z) for x, q in u]); lo.append([(X(s + x), y + q, z) for x, q in l])
    c = np.mean([np.mean(up, (0, 1)), np.mean(lo, (0, 1))], 0)
    xs = [(1 - math.cos(math.pi * (i + .5) / n)) / 2 for i in range(n)]
    sf = lambda u, v: 'DeIce' if xs[min(n - 1, int(v * n))] < BOOT else 'Paint'
    for g, hint in ((up, 1), (lo, -1)):
        g = np.asarray(g); a = (g[1:, :-1] - g[:-1, :-1]); b = (g[:-1, 1:] - g[:-1, :-1]); nn = np.cross(a, b).mean((0, 1)); want = hint * (np.array([0, 0, 1]) if vertical else np.array([0, 1, 0]))
        sheet(obj, g, flip=bool((nn * want).sum() < 0), base=base, paint=paint_wing(rows, 0, te) if paint is True else paint, slotfn=sf if paint is True or paint == 'plain' or callable(paint) else None)

def tip(z, s, y, c, t, d=1, k=.32):  # rounded tip
    return [(z + d * k * math.sin(a) * .5, s + c * .5 * (1 - math.cos(a)) * .55, y, c * (1 - (1 - math.cos(a)) * .62), t * (.35 + .65 * math.cos(a))) for a in np.linspace(0, 1.45, 7)]
for d in (1, -1):
    r = [(0, 11.0, 1.58, 2.57, .18), (d * 1.2, 11.0, 1.585, 2.57, .18), (d * 3.0, 11.0, 1.59, 2.57, .175), (d * 4.92, 11.0, 1.6, 2.57, .17)]
    r += [(d * z, 11.0 + .45 * (z - 4.92) / 8.4, 1.6 + .12 * (z - 4.92) / 8.4, 2.57 - 1.0 * (z - 4.92) / 8.4, .17 - .04 * (z - 4.92) / 8.4) for z in (6.4, 8.0, 9.6, 11.2, 12.4)]
    r += tip(d * 13.3, 11.45, 1.72, 1.57, .13, d)
    lifting('Wing', r, (.30, .66, .72, .93), .715)
    for z, k in ((2.55, 1.0), (5.75, 1.0), (7.75, .88), (9.75, .76)):  # flap track fairings: a keel under the wing that runs out behind the flap
        P = []; y0 = 1.535 + .012 * max(0, z - 4.9)
        for t in np.linspace(0, 1, 16): a = math.sin(math.pi * min(1, t * .98 + .01)) ** .55; dp, wd = k * (.05 + .29 * math.sin(math.pi * t ** .8) ** 1.1), k * .075 * a; P.append([(X(12.35 + 1.75 * k * t), y0 + .05 - (dp + .05) * math.sin(q) ** .8 * a, d * z + wd * math.cos(q)) for q in np.linspace(0, math.pi, 13)])
        sheet('Wing', P, close=(X(13.1), y0 + .05, d * z), base=(232, 234, 237), w=.7, h=.2)
    # static wicks
    for z in (11.0, 11.8, 12.6): rod('Wing', (X(12.98), 1.69, d * z), (X(13.2), 1.69, d * z), .006, .003, 5, slot='Rubber', base=(24, 24, 24))
    lifting('Tail', [(0, 24.45, 5.0, 1.95, .12), (d * 1.2, 24.63, 5.0, 1.68, .12), (d * 2.4, 24.81, 5.01, 1.42, .115)] + tip(d * 3.42, 24.97, 5.02, 1.2, .11, d, .24), (.05, .95), .68)
ball('Wing', (X(12.35), 1.22, 0), (3.05, .60, 1.16), 48, 30)

FIN = [(1.0, 21.3, 0, 4.75, .09), (1.75, 21.95, 0, 4.25, .1), (2.6, 22.7, 0, 3.65, .11), (3.4, 23.2, 0, 3.22, .11), (4.2, 23.69, 0, 2.82, .11), (4.95, 24.15, 0, 2.45, .11)]
def paint_fin(p):
    paint_wing((.96,), 0, .66)(p); W, H = p.W, p.H; p.c.rectangle([p.px((0, H)), p.px((W, 0))], fill=BLUE)
    zz = [q[0] for q in FIN]; uu = np.r_[0, np.cumsum([np.mean([math.dist((a[0], a[1] + a[3] * x), (b[0], b[1] + b[3] * x)) for x in np.linspace(0, 1, 27)]) for a, b in zip(FIN[:-1], FIN[1:])])]; uu = uu / uu[-1]
    up = foil(1, .1)[0]; vx = [q[0] for q in up]; vv = np.r_[0, np.cumsum([math.dist(a, b) for a, b in zip(up[:-1], up[1:])])]; vv = vv / vv[-1]
    def at(s, z): le, c = np.interp(z, zz, [q[1] for q in FIN]), np.interp(z, zz, [q[3] for q in FIN]); return (W * (np.interp(z, zz, uu) if z <= zz[-1] else 1.02), H * (np.interp((s - le) / c, vx, vv) if 0 <= (s - le) / c <= 1 else (-.05 if s < le else 1.05)))
    clip = lambda pts: [at(*q) for q in pts]
    def dense(pts, col): q = pts + pts[:1]; p.poly(clip([(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for a, b in zip(q[:-1], q[1:]) for t in np.linspace(0, 1, 9)[:-1]]), col)
    ridge_art(dense, lambda x, y: (22.35 + x * 4.2 + y * .62, 2.05 + y * 4.35 + x * .12))
    # rudder, its tab and hinges, and the seams of the fin, drawn over the art as they are on the real thing
    line = lambda pts, w, col, h=60: p.line(clip(pts), w, h, col); dark = (6, 20, 78); cut = lambda z, x: (np.interp(z, zz, [q[1] for q in FIN]) + np.interp(z, zz, [q[3] for q in FIN]) * x, z)
    line([cut(z, .66) for z in np.linspace(1, 4.95, 30)], .030, dark, 10); line([cut(z, .675) for z in np.linspace(1, 4.95, 30)], .008, (70, 92, 170), None)
    line([cut(z, .88) for z in np.linspace(1.35, 2.9, 12)], .016, dark, 20); line([cut(1.35, x) for x in np.linspace(.88, 1, 5)], .016, dark, 20); line([cut(2.9, x) for x in np.linspace(.88, 1, 5)], .016, dark, 20)
    for z in (1.5, 2.45, 3.4, 4.35): p.poly(clip([cut(z - .05, .625), cut(z - .05, .70), cut(z + .05, .70), cut(z + .05, .625)]), None, 170)
    for z in (1.7, 2.35, 3.0, 3.65, 4.3): line([cut(z, x) for x in np.linspace(.09, .65, 14)], .006, (40, 66, 158), 84)
    line([cut(z, .30) for z in np.linspace(1.1, 4.9, 20)], .006, (40, 66, 158), 84)
lifting('Tail', FIN, (), .66, vertical=True, base=BLUE, paint=paint_fin)
for d in (1, -1):  # dorsal fillet
    P = []
    for k in np.linspace(0, 1, 22): s, top, w = 17.4 + 5.6 * k, 1.385 + 1.2 * k ** 2.1, .03 + .13 * k; P.append([(X(s), 1.2 + (top - 1.2) * math.sin(q), d * w * math.cos(q) ** .7 if math.cos(q) > 0 else 0) for q in np.linspace(0, math.pi / 2, 9)])
    def dorsal(p): p.poly([(0, 0), (p.W * .24, 0), (p.W * .30, p.H), (0, p.H)], WHITE); p.poly([(p.W * .24, 0), (p.W * .62, 0), (p.W * .70, p.H), (p.W * .30, p.H)], GOLD)
    sheet('Tail', P, base=BLUE, paint=dorsal, close=(X(20.5), 1.2, 0))
ball('Tail', (X(25.35), 5.0, 0), (1.42, .18, .17), 20, 18, base=BLUE)
for z in (3.3, 3.9, 4.5): e = np.interp(z, [q[0] for q in FIN], [q[1] + q[3] for q in FIN]); rod('Tail', (X(e - .02), z, 0), (X(e + .2), z - .02, 0), .007, .003, 5, slot='Rubber', base=(24, 24, 24))
for d in (1, -1):
    for z in (1.7, 2.3, 2.9): rod('Tail', (X(26.15), 5.01, d * z), (X(26.36), 5.0, d * z), .006, .003, 5, slot='Rubber', base=(24, 24, 24))
    rod('Tail', (X(23.35), 3.45, d * .10), (X(23.42), 3.47, d * .62), .012, .008, 8, slot='Metal', base=(170, 172, 176))   # VOR aerial

# ---------------------------------------------------------------- NACELLES
NS = [8.60, 8.66, 8.85, 9.3, 9.9, 10.8, 12.0, 13.2, 14.1, 14.62]
NW = pchip(NS, [.33, .39, .45, .51, .53, .53, .50, .42, .25, .06]); NT = pchip(NS, [.32, .37, .43, .52, .58, .60, .55, .42, .33, .27]); NB = pchip(NS, [-.60, -.68, -.73, -.77, -.77, -.70, -.55, -.32, -.02, .17])
HY = 1.02
def paint_nac(p):
    W, H = p.W, p.H
    q = max(W, H * 2.2); ridge_art(lambda pts, c: p.poly(pts, c), lambda x, y: (W * .125 + x * 1.42 + y * .18, H * .375 + y * 1.35), small=True)   # the tail emblem again, small
    p.poly([(W * .745, 0), (W * .765, 0), (W * .765, H), (W * .745, H)], WHITE); p.poly([(W * .775, 0), (W * .80, 0), (W * .80, H), (W * .775, H)], GOLD)
    edge = (52, 76, 164)
    for u in (.09, .385, .62): p.line([(u * W, 0), (u * W, H)], .010, 60, edge)
    for v in (.27, .70): p.line([(.09 * W, v * H), (.74 * W, v * H)], .010, 60, edge)
    for u in (.43, .50, .57): p.poly([(u * W, v * H) for u, v in ((u, .30), (u + .045, .30), (u + .045, .36), (u, .36))], None, 60); p.line([(a * W, b * H) for a, b in ((u, .30), (u + .045, .30), (u + .045, .36), (u, .36), (u, .30))], .008, 60, edge)   # oil, drain and borescope doors
    for u in (.30, .40, .52, .60):  # cowling latches
        for v in (.27, .70): p.poly([(u * W - .045, v * H - .014), (u * W + .045, v * H - .014), (u * W + .045, v * H + .014), (u * W - .045, v * H + .014)], (196, 199, 204), 50)
    for u in (.09, .2, .34, .47, .62, .78): p.line([(u * W, 0), (u * W, H)], .008, 60); p.rivets((u * W + .025, 0), (u * W + .025, H))
    for i in range(6): p.poly([(.43 * W + i * .05, .40 * H), (.43 * W + i * .05 + .025, .40 * H), (.43 * W + i * .05 + .025, .52 * H), (.43 * W + i * .05, .52 * H)], (38, 40, 44), 20)  # cooling louvres
for zc in (-4.05, 4.05):
    qs = [8.60 + 6.02 * (i / 46) ** 1.35 for i in range(47)]; L = []
    for side in (1, -1):
        P = []
        for q in qs:
            t, b, w = NT(q), NB(q), NW(q); c, h = (t + b) / 2, (t - b) / 2
            P.append([(X(q), HY + c - h * math.cos(a), zc + side * w * math.copysign(abs(math.sin(a)) ** .88, math.sin(a))) for a in np.linspace(0, math.pi, 25)])
        out = side * zc > 0
        sheet('Nacelle', P, close=(X(11), HY, zc), paint=paint_nac, base=BLUE, slotfn=(lambda u, v: 'Paint'))
    # face behind the spinner
    t, b, w = NT(8.6), NB(8.6), NW(8.6); ring = [(X(8.6), HY + (t + b) / 2 - (t - b) / 2 * math.cos(a), zc + w * math.copysign(abs(math.sin(a)) ** .88, math.sin(a))) for a in np.linspace(0, 2 * math.pi, 49)]
    sheet('Nacelle', [ring, [(X(8.59), HY, zc)] * 49], close=(X(9), HY, zc), base=BLUE)
    # chin intake: rolled lip and a dark throat
    cy, ry, rz = HY - .475, .135, .27; P = []
    for k in np.linspace(-1.6, 1.75, 15): r = .032; ox, rr = math.cos(k), math.sin(k); P.append([(X(8.60) + .02 + r * ox * 1.8, cy + (ry + r * rr) * math.cos(a), zc + (rz + r * rr) * math.copysign(abs(math.sin(a)) ** .8, math.sin(a))) for a in np.linspace(0, 2 * math.pi, 41)])
    sheet('Nacelle', P, 'DeIce', (26, 27, 30), flip=False)
    P = [[(X(8.60 + x), cy + ry * .97 * k * math.cos(a), zc + rz * .97 * k * math.copysign(abs(math.sin(a)) ** .8, math.sin(a))) for a in np.linspace(0, 2 * math.pi, 41)] for x, k in ((-.02, 1), (.012, .93), (.012, 0.0))]
    sheet('Nacelle', P, 'Soot', (9, 9, 10), flip=False)
    # exhaust stub on the outboard shoulder
    d = math.copysign(1, zc); at = np.array([X(12.55), HY + .20, zc + d * .40]); ax = np.array([-.93, .10, d * .36])
    lathe('Nacelle', [(-.35, .15), (.0, .165), (.24, .17), (.26, .163), (.24, .15), (.02, .14), (.02, 0)], at, ax, 28, (1, 1.35), slot='Soot', base=(46, 42, 39))
    ball('Nacelle', (X(12.45), HY + .16, zc + d * .36), (.62, .24, .19), 20, 14, base=BLUE)

# ---------------------------------------------------------------- GEAR FAIRINGS, LAMPS
for d in (1, -1):
    ball('Fuselage', (X(13.0), -1.10, d * 1.20), (2.75, .50, .68), 36, 28, base=BLUE)
    ball('Lamps', (X(10.56), -1.05, d * 1.32), (.05, .10, .10), 16, 8, slot='Lamp', base=(235, 238, 240))
ball('Fuselage', (X(13.0), -1.24, 0), (3.4, .36, 1.22), 40, 24, base=BLUE)

# ---------------------------------------------------------------- PROPELLERS (origin at the hub)
def blade(obj, a0, z0):
    P = []; n = 24
    for i in range(n + 1):
        k = i / n; r = .20 + 1.765 * k; ch = (.16 + .205 * math.sin(min(1, k * 1.22 + .02) * math.pi * .60)) * (1 - .62 * max(0, (k - .86) / .14) ** 2.2); th = .30 - .24 * min(1, k * 2.4) if k < .42 else .06
        tw = math.radians(64 - 42 * k); sw = -.20 * k ** 2.4; u, l = foil(ch, max(th, .05), 10); ring = u + l[::-1][1:]
        P.append([(-(x - ch * .42) * math.sin(tw) + y * math.cos(tw), r, (x - ch * .42) * math.cos(tw) + y * math.sin(tw) + sw) for x, y in ring])
    P.append([tuple(np.mean(P[-1], 0) + np.array([0, .006, 0]))] * len(P[-1]))
    P = np.asarray(P); c, s = math.cos(a0), math.sin(a0); Q = P.copy(); Q[..., 1] = P[..., 1] * c - P[..., 2] * s; Q[..., 2] = P[..., 1] * s + P[..., 2] * c
    def pt(p): p.poly([(p.W * .945, 0), (p.W, 0), (p.W, p.H), (p.W * .945, p.H)], (232, 176, 32)); p.poly([(p.W * .12, p.H * .40), (p.W * .7, p.H * .44), (p.W * .7, p.H * .56), (p.W * .12, p.H * .6)], (20, 21, 23), 110)
    sheet(obj, Q, 'Blade', (34, 36, 40), pt, close=np.array([0, .95 * c, .95 * s]))
HUB = {}
for name, zc in (('Prop_Left', -4.05), ('Prop_Right', 4.05)):
    HUB[name] = (X(8.42), HY, zc)
    for i in range(6): blade(name + '_Blades', i * math.pi / 3 + (.2 if zc > 0 else 0), 0)
    lathe(name + '_Blades', [(.66, 0), (.655, .035), (.63, .085), (.57, .15), (.46, .215), (.32, .265), (.14, .298), (0, .305), (-.16, .305), (-.16, 0)], (0, 0, 0), (1, 0, 0), 48, slot='Paint', base=(24, 25, 28))
    for i in range(6): a = i * math.pi / 3 + (.2 if zc > 0 else 0); rod(name + '_Blades', (0, .24 * math.cos(a), .24 * math.sin(a)), (0, .34 * math.cos(a), .34 * math.sin(a)), .085, .07, 16, slot='Rubber', base=(28, 28, 30))

# ---------------------------------------------------------------- LANDING GEAR (origins at the leg pivots)
GROUND = -2.56
def wheel(obj, c, R, w):
    t = [(-.5, .56), (-.52, .70), (-.50, .86), (-.42, .955), (-.30, .99), (-.17, 1), (-.165, .975), (-.145, .975), (-.14, 1), (0, 1.003), (.14, 1), (.145, .975), (.165, .975), (.17, 1), (.30, .99), (.42, .955), (.50, .86), (.52, .70), (.5, .56)]
    lathe(obj, [(x * w, r * R) for x, r in t], c, (0, 0, 1), 44, slot='Rubber', base=(30, 30, 31))
    h = [(-.46, .57), (-.44, .52), (-.30, .47), (-.22, .30), (-.30, .20), (-.40, .14), (-.40, 0)]
    for sg in (1, -1): lathe(obj, [(sg * x * w * -1, r * R) for x, r in h], c, (0, 0, 1), 36, slot='Metal', base=(196, 198, 201))
    lathe(obj, [(-.4 * w, .5 * R), (.4 * w, .5 * R)], c, (0, 0, 1), 30, slot='Metal', base=(80, 82, 86))
def plate(d):
    def f(p):
        t = ImageFont.truetype(TITLE, 200); im = Image.new('L', (520, 200), 0); ImageDraw.Draw(im).text((260, 100), 'AMF', 255, font=t, anchor='mm'); im = im.resize((round(.50 * p.k), round(.19 * p.k)), Image.LANCZOS).transpose(Image.FLIP_TOP_BOTTOM)
        if d > 0: im = im.transpose(Image.FLIP_LEFT_RIGHT)
        x, y = p.px((p.W / 2, p.H / 2)); p.img.paste(Image.new('RGB', im.size, (18, 20, 26)), (round(x - im.width / 2), round(y - im.height / 2)), im)
    return f
PIV = {'Gear_Front': (X(2.25), -1.12, 0), 'Gear_Left': (X(12.95), -1.18, -1.35), 'Gear_Right': (X(12.95), -1.18, 1.35)}
def L(n, p): return tuple(np.asarray(p, float) - np.asarray(PIV[n]))
n = 'Gear_Front'; ax = (X(2.13), GROUND + .225, 0)
rod(n, L(n, PIV[n]), L(n, (X(2.18), -1.95, 0)), .066, n=20, slot='Paint', base=(214, 217, 220)); rod(n, L(n, (X(2.18), -1.93, 0)), L(n, (X(2.13), ax[1] + .05, 0)), .043, n=20, slot='Chrome', base=(205, 207, 210))
rod(n, L(n, (ax[0], ax[1], -.2)), L(n, (ax[0], ax[1], .2)), .035, slot='Metal', base=(150, 152, 156)); rod(n, L(n, (X(3.0), -1.25, 0)), L(n, (X(2.2), -1.72, 0)), .032, slot='Metal', base=(190, 192, 196))
for a, b in (((X(2.27), -1.92, 0), (X(2.42), -2.06, 0)), ((X(2.42), -2.06, 0), (X(2.2), -2.24, 0))): rod(n, L(n, a), L(n, b), .022, n=8, slot='Metal', base=(190, 192, 196))
for z in (-.155, .155): wheel(n, L(n, (ax[0], ax[1], z)), .225, .17)
for z in (-.12, .12): lathe(n, [(-.05, 0), (-.05, .05), (0, .075), (.012, .07)], L(n, (X(2.02), -1.62, z)), (1, 0, 0), 20, slot='Paint', base=(60, 62, 66)); ball('Gear_Front', L(n, (X(2.005), -1.62, z)), (.015, .066, .066), 16, 8, slot='Lamp', base=(235, 238, 240))
for d in (1, -1): P = [[(X(1.75 + .95 * u), -1.20 - .27 * v * (1 - .5 * max(0, abs(u - .5) * 2) ** 3), d * (.24 + .05 * v)) for v in np.linspace(0, 1, 3)] for u in np.linspace(0, 1, 13)]; sheet(n, [[L(n, q) for q in r] for r in P], flip=d > 0); sheet(n, [[L(n, (q[0], q[1], q[2] + d * .012)) for q in r] for r in P], flip=d < 0, paint=plate(d))
for n, d in (('Gear_Left', -1), ('Gear_Right', 1)):
    ax = np.array([X(12.98), GROUND + .43, d * 2.05]); kn = np.array([X(12.62), -1.62, d * 1.78])
    rod(n, L(n, (X(12.62), -1.05, d * 1.42)), L(n, kn), .105, .095, 22, slot='Paint', base=(214, 217, 220)); rod(n, L(n, kn), L(n, ax), .088, .075, 20, slot='Paint', base=(214, 217, 220))
    rod(n, L(n, (X(13.35), -1.12, d * 1.46)), L(n, (X(13.22), -1.62, d * 1.80)), .068, n=20, slot='Paint', base=(206, 209, 212)); rod(n, L(n, (X(13.23), -1.58, d * 1.77)), L(n, (X(13.04), -2.02, d * 2.0)), .044, n=20, slot='Chrome', base=(205, 207, 210))
    rod(n, L(n, ax - [0, 0, .30]), L(n, ax + [0, 0, .30]), .05, slot='Metal', base=(150, 152, 156))
    rod(n, L(n, (X(12.7), -1.3, d * 1.5)), L(n, (X(13.0), -2.0, d * 1.95)), .014, n=6, slot='Rubber', base=(18, 18, 18))
    for o in (-.205, .205): wheel(n, L(n, ax + [0, 0, o]), .43, .25)

# ---------------------------------------------------------------- LIGHTS
LIGHT = {'Nav_Red': (X(11.62), 1.72, -13.44), 'Nav_Green': (X(11.62), 1.72, 13.44), 'Beacon': (X(15.2), 1.41, 0), 'Beacon_Belly': (X(15.6), -1.62, 0), 'Strobe_Tail': (X(27.19), .95, 0)}
for n, c in LIGHT.items():
    lathe(n, [(-.03, .075), (0, .075), (.05, .066), (.085, .04), (.1, 0)] if 'Beacon' in n else [(-.02, .05), (.03, .046), (.06, .03), (.072, 0)], (0, 0, 0), {'Beacon': (0, 1, 0), 'Beacon_Belly': (0, -1, 0), 'Nav_Red': (.5, 0, -.86), 'Nav_Green': (.5, 0, .86), 'Strobe_Tail': (-1, 0, 0)}[n], 18, slot=n, base=(200, 40, 30) if ('Red' in n or 'Beacon' in n) else (40, 190, 90) if 'Green' in n else (235, 238, 240))

# ================================================================ ATLAS: shelf-pack islands in metres
M = .05; SIDE = 27.45
while True:
    order = sorted(range(len(ISL)), key=lambda i: (-min(ISL[i]['h'], ISL[i]['w']) if ISL[i]['w'] < SIDE * .95 else -99, -ISL[i]['w'])); x = y = M; row = 0; ok = True
    for i in order:
        q = ISL[i]; q['rot'] = q['h'] > q['w']; w, h = (q['h'], q['w']) if q['rot'] else (q['w'], q['h'])
        if x + w + M > SIDE: x = M; y += row + M; row = 0
        if y + h + M > SIDE: ok = False; break
        q['x'], q['y'] = x, y; x += w + M; row = max(row, h)
    if ok: break
    SIDE *= 1.01
print('ATLAS side %.2f m, %.0f px per metre at %d, used %.0f%%' % (SIDE, RES / SIDE, RES, 100 * sum(q['w'] * q['h'] for q in ISL) / SIDE ** 2))
ppm = RES / SIDE; col = Image.new('RGB', (RES, RES), (128, 130, 134)); hgt = Image.new('L', (RES, RES), 128)
for q in ISL:
    w, h = q['w'], q['h']; cw, ch = max(2, round(w * ppm)), max(2, round(h * ppm)); pad = round(M * ppm / 2)
    rw, rh = (ch, cw) if q['rot'] else (cw, ch); X1, Y1 = q['x'] * ppm, RES - q['y'] * ppm - rh
    ImageDraw.Draw(col).rectangle([X1 - pad, Y1 - pad, X1 + rw + pad, Y1 + rh + pad], fill=q['base'])
    if q['paint']:
        ci = Image.new('RGB', (cw, ch), q['base']); hi = Image.new('L', (cw, ch), 128); R0, RES = RES, ch
        q['paint'](Pen(ci, hi, 0, 0, ppm, w, h)); RES = R0
        if q['rot']: ci, hi = ci.transpose(Image.ROTATE_90), hi.transpose(Image.ROTATE_90)
        big = Image.new('RGB', (rw + 2 * pad, rh + 2 * pad)); big.paste(ci.resize(big.size), (0, 0)); big.paste(ci, (pad, pad)); col.paste(big, (round(X1) - pad, round(Y1) - pad)); hgt.paste(hi, (round(X1), round(Y1)))
def uvmap(i, u, v):
    q = ISL[i]; a, b = u * q['w'], v * q['h']
    if q['rot']: a, b = q['h'] - b, a
    return ((q['x'] + a) / SIDE, (q['y'] + b) / SIDE)
col.save(os.path.join(TEX, 'atr72_livery.png')); hgt.filter(ImageFilter.GaussianBlur(.8)).save(os.path.join(TEX, 'atr72_relief.png'))

# ================================================================ BLENDER OBJECTS
bpy.ops.wm.read_factory_settings(use_empty=True)
import bmesh
names = {'Paint': 'Mat_Livery_Paint', 'DeIce': 'Mat_DeIce_Boot', 'Soot': 'Mat_Exhaust_Soot', 'Glass': 'Mat_Cabin_Glass', 'Chrome': 'Mat_Chrome_Strut', 'Metal': 'Mat_Gear_Metal', 'Rubber': 'Mat_Rubber', 'Blade': 'Mat_Prop_Blade', 'Lamp': 'Mat_Lamp', **{k: 'Mat_' + k for k in LIGHT}}
root = bpy.data.objects.new('ATR72', None); bpy.context.collection.objects.link(root)
org = {**{k + '_Blades': v for k, v in HUB.items()}, **PIV, **LIGHT}
B = lambda p: (p[0], -p[2], p[1])
for name in dict.fromkeys(p['obj'] for p in PARTS):
    vs, fs, uv, sl = [], [], [], []
    for p in PARTS:
        if p['obj'] != name: continue
        o = len(vs); vs += [B(v) for v in p['v']]; fs += [[i + o for i in f] for f in p['f']]; uv += p['uv']; sl += p['s']
    me = bpy.data.meshes.new(name); me.from_pydata(vs, [], fs); slots = list(dict.fromkeys(sl))
    for s in slots: me.materials.append(bpy.data.materials.get(names[s]) or bpy.data.materials.new(names[s]))
    me.polygons.foreach_set('material_index', [slots.index(s) for s in sl]); lay = me.uv_layers.new(name='UVMap')
    lay.data.foreach_set('uv', [c for f in uv for (i, u, v) in f for c in uvmap(i, u, v)])
    # soot falls behind the exhausts: a painted mask the shader can read
    at = me.color_attributes.new('Soot', 'FLOAT_COLOR', 'POINT'); buf = []
    for v in vs:
        jx, jy, jz = v[0], v[2], -v[1]; m = 0
        if name in ('Nacelle', 'Wing'):
            dz = abs(abs(jz) - 4.05) - (.42 if name == 'Nacelle' else .3); back = (X(12.6) - jx); out = 1 if abs(jz) > 4.2 else .25
            m = max(0, min(1, back / .5 + .5)) * math.exp(-max(0, back) * .55) * math.exp(-(dz * 2.6) ** 2) * out * (1 if name == 'Nacelle' else .75 if jy < 1.66 else .2)
        buf += [m, m, m, 1]
    at.data.foreach_set('color', buf)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5); bm.to_mesh(me); bm.free()
    me.validate(); me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(40))
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); ob.parent = root; ob.location = B(org.get(name, (0, 0, 0)))
# motion-blur discs
for n, c in HUB.items():
    bpy.ops.mesh.primitive_circle_add(vertices=72, radius=1.985, fill_type='TRIFAN', location=B(c), rotation=(0, math.pi / 2, 0)); o = bpy.context.object; o.name = o.data.name = n + '_Blur'; o.parent = root; o.data.materials.append(bpy.data.materials.get('Mat_Prop_Blur') or bpy.data.materials.new('Mat_Prop_Blur'))
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    for l in o.data.loops: v = o.data.vertices[l.vertex_index].co; o.data.uv_layers.active.data[l.index].uv = (.5 + v.y / 3.97, .5 + v.z / 3.97)
root['ground_z'] = GROUND
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'atr72_source.blend'), compress=True)
print('OBJECTS', {o.name: len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'})
