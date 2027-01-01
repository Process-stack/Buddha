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
WHITE, BLUE, GOLD = (240, 241, 240), (17, 33, 100), (246, 186, 30)   # measured from photos of the real fleet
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
# Outline of the real aircraft, measured every quarter metre on a near-perfect side photograph (station from the nose, metres).
ST = [0, .05, .1, .2, .35, .5, .75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.25, 2.5, 3.0, 3.6, 18.2, 19.2, 20, 21, 22, 23, 24, 25, 26, 26.7, 27.05, 27.14, 27.17]
HW = pchip(ST, [0, .22, .31, .44, .58, .70, .86, .98, 1.08, 1.16, 1.23, 1.285, 1.33, 1.365, 1.41, 1.432, 1.432, 1.42, 1.37, 1.26, 1.12, .96, .79, .61, .44, .32, .24, .15, 0])
TP = pchip(ST, [-.42, -.27, -.19, -.10, .0, .10, .24, .36, .51, .71, .94, 1.095, 1.20, 1.255, 1.30, 1.305, 1.305, 1.30, 1.29, 1.26, 1.20, 1.12, 1.03, .94, .85, .79, .74, .68, .53])
BT = pchip(ST, [-.42, -.57, -.62, -.70, -.80, -.88, -.98, -1.06, -1.12, -1.17, -1.215, -1.245, -1.27, -1.285, -1.30, -1.305, -1.305, -1.285, -1.24, -1.03, -.81, -.60, -.37, -.15, .07, .22, .31, .38, .53])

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
RIBBON = curve([(5.7, 1.5), (5.05, 1.20), (4.48, .84), (4.13, .40), (3.94, -.02), (3.90, -.42), (4.10, -.74), (4.62, -.95), (5.6, -1.06), (7.2, -1.10), (9.4, -1.11), (10.4, -1.5)])      # front and lower edge of the blue
LEAD = curve([(4.13, .40), (3.80, -.04), (3.60, -.46), (3.72, -.86), (4.25, -1.06), (5.4, -1.14), (7.2, -1.165), (9.4, -1.165), (10.4, -1.5)])                                         # yellow ahead of it: a point at the window line, widest at the turn, a thin line along the belly
SWEEP = curve([(6.1, 1.5), (5.62, 1.18), (5.10, .66), (4.90, .10), (5.02, -.40), (5.55, -.72), (6.6, -.79), (8.0, -.77), (9.6, -.70), (11.0, -.54), (12.5, -.40), (14.0, -.22), (15.0, -.05), (16.0, .18), (17.0, .50), (18.0, .85), (19.6, 1.5)])
CABIN = curve([(6.2, 1.5), (5.74, 1.18), (5.22, .66), (5.02, .10), (5.14, -.34), (5.62, -.62), (6.6, -.69), (8.0, -.67), (9.6, -.60), (11.0, -.43), (12.5, -.26), (14.0, -.04), (15.0, .17), (16.0, .44), (17.0, .80), (17.9, 1.13), (18.7, 1.5)])
REAR = curve([(17.9, -1.6), (18.6, -1.30), (19.4, -1.00), (20.4, -.62), (21.4, -.25), (22.4, .09), (23.6, .44), (24.9, .78), (26.0, 1.5)]); CONE = curve([(18.5, -1.6), (19.2, -1.22), (20.2, -.87), (21.2, -.56), (22.4, -.21), (23.6, .10), (24.8, .44), (25.8, .80), (26.3, 1.5)])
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
        fill(RIBBON, REAR[::-1], BLUE); fill(RIBBON[41:], LEAD, GOLD); fill(SWEEP[:1], SWEEP, GOLD); p.poly([P(*q) for q in SWEEP], GOLD); p.poly([P(*q) for q in CABIN], WHITE)
        fill(REAR, CONE, GOLD); p.poly([P(*q) for q in CONE] + [(p.W, HB), (p.W, 0)], WHITE)
        # skins, laps and rivets
        for s in [.86, 3.42, 4.75, 6.3, 7.9, 9.5, 11.0, 12.6, 14.2, 15.8, 17.4, 19.0, 20.3, 21.6, 22.9, 24.2, 25.4]:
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
            p.poly(rr(s, WY, .335, .42, .125), (150, 155, 164), 118); p.poly(rr(s, WY, .318, .403, .118), (214, 218, 224), 126); p.poly(rr(s, WY, .272, .352, .10), (34, 36, 41), 60)
        def door(s, y, w, h, handle=1):
            o = rr(s, y, w, h, .11); q = o + o[:1]; dark = s > 19; p.line(q, .034 if dark else .016, 40, (236, 238, 240) if dark else (150, 154, 162)); p.line([(a, b) for a, b in rr(s, y, w - .07, h - .07, .09)] , .004, 100)
            c = P(s - w * .28, y + .05); p.poly([(c[0] - .09, c[1] - .03), (c[0] + .09, c[1] - .03), (c[0] + .09, c[1] + .03), (c[0] - .09, c[1] + .03)], (120, 124, 130), 70)
        if side < 0: door(4.28, .04, 1.27, 1.50); door(19.9, -.16, .75, 1.72)
        else: door(19.86, -.22, .64, 1.25)
        for w, h, lw, c in ((.56, .96, .030, (168, 172, 179)), (.47, .87, .010, (198, 201, 206))): q = rr(WIN(1), WY - .08, w, h, .13); p.line(q + q[:1], lw, 60, c)   # emergency exit round the second window
        for dy in (.35, -.39): p.poly(rr(WIN(1), WY - .08 + dy, .12, .035, .015), (205, 60, 62))
        for (s, y, w, h) in ((6.1, -1.0, .5, .24), (16.9, -.95, .62, .30), (5.4, -.95, .22, .22)): q = rr(s, y, w, h, .03); p.line(q + q[:1], .007, 60)
        # what you notice up close: seams, static ports, service hatches, rescue arrows, drains. Colour follows the paint under it.
        def tint(q, k=.80):
            c = p.img.getpixel((min(p.img.width - 1, max(0, int(q[0]))), min(p.img.height - 1, max(0, int(q[1]))))); return tuple(int(v * k) for v in c) if sum(c) > 260 else tuple(int(v + (255 - v) * .16) for v in c)
        def seam(pts, w=.006, k=.80):
            q = [p.px(a) for a in pts]; W = max(2, round(w * p.k))
            for a, b in zip(q[:-1], q[1:]): p.c.line([a, b], fill=tint(((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), k), width=W)
        ring = lambda s, y, r, n=28: [P(s + r * math.cos(t), y + r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, n)]
        for s in (3.42, 4.75, 6.3, 7.9, 9.5, 11.0, 12.6, 14.2, 15.8, 17.4, 19.0, 20.3, 21.6, 22.9, 24.2): seam([A(s, d) for d in np.arange(0, 180.1, .8)])
        for d in (28, 62, 104, 141): seam([A(s, d) for s in np.arange(3, 24.9, .04)], .005, .86)
        seam([A(.86, d) for d in range(0, 181)], .012, .66)                                                          # radome joint
        for d in (55, 80, 105, 130): seam([A(s, d) for s in np.linspace(.22, .82, 8)], .008, .74)                          # lightning strips on the radome
        def hatch(s, y, w, h, label=True):
            q = rr(s, y, w, h, min(w, h) * .18); seam(q + q[:1], .009, .60)
            for dx in (-.36, .36): p.poly(ring(s + dx * w, y + h * .36, .014, 10), tint(p.px(P(s, y)), .5), 70)
            if label: p.poly([P(s - w * .3, y - h / 2 - .035), P(s + w * .3, y - h / 2 - .035), P(s + w * .3, y - h / 2 - .060), P(s - w * .3, y - h / 2 - .060)], tint(p.px(P(s, y - h / 2 - .05)), .45))
        for h in ((5.3, -.98, .34, .22), (6.6, -1.02, .52, .22), (7.7, -1.03, .30, .20), (16.95, -.98, .62, .26), (18.1, -.95, .34, .22), (22.3, -.30, .46, .26), (23.9, .22, .36, .22)): hatch(*h)
        q = rr(1.44, -.07, .62, .52, .07); p.line(q + q[:1], .016, 70, (198, 62, 70))                                         # probe panel: two heated plates inside a red keep-clear line
        for s, y, w, h in ((1.47, .07, .25, .135), (1.27, -.13, .17, .165)):
            p.poly(rr(s, y, w, h, min(w, h) * .48), (128, 132, 139), 104); p.poly(rr(s, y, w - .03, h - .03, min(w, h) * .38), (176, 180, 186), 112)
            for dx in ((-.05, .05) if w > .2 else (0,)): p.poly(ring(s + dx, y, .016, 10), (44, 46, 50), 50)
        for i in range(3): p.poly([P(1.52, -.215 - i * .022), P(1.70, -.215 - i * .022), P(1.70, -.226 - i * .022), P(1.52, -.226 - i * .022)], (206, 104, 110))
        def arrow(s, y, l, col): p.poly([P(s, y + .018), P(s + l * .6, y + .018), P(s + l * .6, y + .045), P(s + l, y), P(s + l * .6, y - .045), P(s + l * .6, y - .018), P(s, y - .018)], col)
        for s in ((19.44,) if side < 0 else (19.46,)): arrow(s, .20, .15 if s > 9 else .13, (206, 34, 36) if s < 9 else (240, 241, 242))   # which way the handle turns
        for s, h in ((4.28, 1.50), (19.9, 1.72)) if side < 0 else ((19.86, 1.25),):                          # hinges and sill plate
            for dy in (-.3, .3): w = (1.27 if s < 9 and side < 0 else .56 if s < 9 else .75 if side < 0 else .66) / 2; p.poly([P(s + w + .015, dy * h + .05), P(s + w + .05, dy * h + .05), P(s + w + .05, dy * h - .05), P(s + w + .015, dy * h - .05)], (176, 180, 186), 150)
            p.poly([P(s - .28, -h / 2 - .02), P(s + .28, -h / 2 - .02), P(s + .28, -h / 2 - .055), P(s - .28, -h / 2 - .055)], (186, 190, 196), 150)
        for s in (5.6, 8.1, 16.6, 17.9): p.poly(ring(s, -1.24, .028, 12), (40, 42, 48), 40)                                 # drains
        # flight deck surround
        for m, col, hg in ((.036, (176, 180, 187), 122), (.024, (58, 61, 68), 96)):
            for q in GLASS: p.poly([(s / LEN * p.W, (1 - d / 180) * HB) for s, d in grow(q, m)], col, hg)
        # titles
        def text(t, s0, y0, size, col, font=TITLE):
            f = ImageFont.truetype(font, 400); x0, y0_, x1, y1 = f.getbbox(t); im = Image.new('L', (x1 + 20, 560), 0); ImageDraw.Draw(im).text((0, 60), t, 255, font=f)
            asc = 60 + f.getmetrics()[0]; m = size / 400; Wm = im.width * m; Hm = im.height * m
            # canvas is drawn as seen from outside; nose is at small u
            im = im if side < 0 else im.transpose(Image.FLIP_LEFT_RIGHT)
            a = P(s0, y0); wpx = round(Wm * p.k); hpx = round(Hm * p.k); im = im.resize((wpx, hpx), Image.LANCZOS)
            x, yb = p.px(a); left = x if side < 0 else x - wpx; p.img.paste(Image.new('RGB', im.size, col), (round(left), round(yb - asc * m * p.k)), im)
        text('Buddha Air', 16.05 if side < 0 else 19.25, -.42, .51, (246, 247, 248))
        text('9N-AMF', 20.42 if side < 0 else 21.92, -.06, .32, (246, 247, 248))
        flag(p, lambda x, y: P(2.90 + x, .33 + y), .41)
    f.us = [s / LEN for s in STATIONS]; return f
TITLE = os.path.join(HERE, 'data', 'AnekLatin-ExpandedBold.ttf')
STATIONS = [4.1 * (i / 46) ** 1.9 for i in range(47)] + [4.1 + 14.1 * i / 26 for i in range(1, 27)] + [18.2 + (LEN - 18.2) * i / 40 for i in range(1, 41)]
WIN = lambda i: 5.26 + i * .5444
WY = .18
NWIN = 26
def level(y, s=None, d=None):
    """The point on the skin at height y, given its station, or its angle down from the crown."""
    if d is None: c, h = (TP(s) + BT(s)) / 2, (TP(s) - BT(s)) / 2; return s, math.degrees(math.acos(max(-1, min(1, (y - c) / h))))
    lo, hi = .5, 2.6
    for _ in range(40):
        m = (lo + hi) / 2; yy = (TP(m) + BT(m)) / 2 + (TP(m) - BT(m)) / 2 * math.cos(math.radians(d)); lo, hi = (m, hi) if yy < y else (lo, m)
    return lo, d
N = 13; mix = lambda a, b: [a + (b - a) * i / (N - 1) for i in range(N)]
# each pane is its bottom edge and its top edge, front to back: windscreen, then the two side windows
GLASS = [([level(y, d=d) for d, y in zip(mix(3.4, 56.5), mix(.455, .380))], [level(y, d=d) for d, y in zip(mix(2.8, 36.5), mix(.925, .830))]),
         ([level(y, s=q) for q, y in zip(mix(1.70, 2.19), mix(.355, .325))], [level(y, s=q) for q, y in zip(mix(1.98, 2.21), mix(.785, .775))]),
         ([level(y, s=q) for q, y in zip(mix(2.285, 2.68), mix(.325, .395))], [level(y, s=q) for q, y in zip(mix(2.285, 2.53), mix(.780, .755))])]
outline = lambda g: g[0] + [tuple(np.array(g[0][-1]) * (1 - t) + np.array(g[1][-1]) * t) for t in (.25, .5, .75)] + g[1][::-1] + [tuple(np.array(g[1][0]) * (1 - t) + np.array(g[0][0]) * t) for t in (.25, .5, .75)]
def grow(g, m):
    """The pane's outline, moved outwards by m metres on the skin."""
    q = outline(g); flat = np.array([(a, HW(a) * math.radians(d)) for a, d in q]); n = len(q); out = []
    area = sum(flat[i][0] * flat[(i + 1) % n][1] - flat[(i + 1) % n][0] * flat[i][1] for i in range(n)); sg = 1 if area > 0 else -1
    for i in range(n):
        a, b = flat[i] - flat[i - 1], flat[(i + 1) % n] - flat[i]; na, nb = [np.array([v[1], -v[0]]) / (np.linalg.norm(v) or 1) * sg for v in (a, b)]; v = na + nb; v = v / max(np.linalg.norm(v), 1e-6); v = flat[i] + v * m / max(.5, float(v @ na)); out.append((v[0], max(0, math.degrees(v[1] / HW(v[0])))))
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
    for i in range(NWIN): pane(WIN(i), WY, .25, .33, .092, side)
    for lo, hi in GLASS:
        g = [[body(s, math.pi - side * math.radians(d), .006 + .006 * (1 - abs(2 * k - 1) ** 4)) for k in np.linspace(0, 1, 9) for s, d in [tuple(np.array(A) * (1 - k) + np.array(B) * k)]] for A, B in zip(lo, hi)]
        sheet('Cabin_Glass', g, 'Glass', (10, 12, 16), close=(X(3), 0, 0), w=.9, h=.7)
    # wipers
    a = body(*[(lambda q: (q[0], math.pi - side * math.radians(q[1])))(level(.43, d=14))][0], .03); b = body(*[(lambda q: (q[0], math.pi - side * math.radians(q[1])))(level(.52, d=47))][0], .028); rod('Fuselage', a, b, .012, slot='Rubber', base=(20, 20, 22), n=6)
    # pitot probes
    p0 = body(1.75, ang(1.75, -.35, side), 0); p1 = body(1.75, ang(1.75, -.35, side), .13); rod('Fuselage', p0, p1, .018, n=8, slot='Metal', base=(150, 150, 150)); rod('Fuselage', p1, (p1[0] + .2, p1[1], p1[2]), .013, n=8, slot='Metal', base=(150, 150, 150))
# blade antennas
for s, up in ((3.5, 1), (16.2, 1), (8.4, -1), (17.6, -1)):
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
        sheet(obj, g, flip=bool((nn * want).sum() < 0), base=base, paint=paint_wing(rows, 0, te) if paint is True else paint, slotfn=sf if not vertical else None)

def tip(z, s, y, c, t, d=1, k=.32):  # rounded tip
    return [(z + d * k * math.sin(a) * .5, s + c * .5 * (1 - math.cos(a)) * .55, y, c * (1 - (1 - math.cos(a)) * .62), t * (.35 + .65 * math.cos(a))) for a in np.linspace(0, 1.45, 7)]
for d in (1, -1):
    r = [(0, 11.0, 1.58, 2.57, .18), (d * 1.2, 11.0, 1.585, 2.57, .18), (d * 3.0, 11.0, 1.59, 2.57, .175), (d * 4.92, 11.0, 1.6, 2.57, .17)]
    r += [(d * z, 11.0 + .45 * (z - 4.92) / 8.4, 1.6 + .12 * (z - 4.92) / 8.4, 2.57 - 1.0 * (z - 4.92) / 8.4, .17 - .04 * (z - 4.92) / 8.4) for z in (6.4, 8.0, 9.6, 11.2, 12.4)]
    r += tip(d * 13.3, 11.45, 1.72, 1.57, .13, d)
    lifting('Wing', r, (.30, .66, .72, .93), .715)
    for z, k in ((2.55, 1.0), (5.75, 1.0), (7.75, .88), (9.75, .76)):  # flap track fairings: a keel under the wing that runs out behind the flap
        P = []; y0 = 1.535 + .012 * max(0, z - 4.9)
        for t in np.linspace(0, 1, 16): a = math.sin(math.pi * min(1, t * .98 + .01)) ** .55; dp, wd = k * (.05 + .29 * math.sin(math.pi * t ** .8) ** 1.1), k * .075 * a; P.append([(X(11.98 + 1.55 * k ** .5 * t), y0 + .05 - (dp + .05) * math.sin(q) ** .8 * a, d * z + wd * math.cos(q)) for q in np.linspace(0, math.pi, 13)])
        sheet('Wing', P, close=(X(12.7), y0 + .05, d * z), base=(232, 234, 237), w=.7, h=.2)
    # static wicks
    for z in (11.0, 11.8, 12.6): rod('Wing', (X(12.98), 1.69, d * z), (X(13.2), 1.69, d * z), .006, .003, 5, slot='Rubber', base=(24, 24, 24))
    lifting('Tail', [(0, 24.80, 4.56, 1.96, .12), (d * 1.2, 24.97, 4.56, 1.72, .12), (d * 2.4, 25.14, 4.57, 1.48, .115)] + tip(d * 3.42, 25.29, 4.58, 1.28, .11, d, .24), (.05, .95), .68)
# wing to body fairing: a long flat-sided saddle, its lower edge just above the windows
FT = pchip([9.75, 10.2, 10.8, 11.3, 11.9, 12.6, 13.3, 13.9, 14.5, 15.25], [1.27, 1.345, 1.50, 1.68, 1.80, 1.79, 1.70, 1.52, 1.37, 1.27]); FL = pchip([9.75, 10.2, 10.8, 11.4, 12.0, 14.2, 14.8, 15.25], [1.18, .92, .69, .57, .53, .54, .76, 1.21])
def saddle(p):
    p.line([(0, .03), (p.W, .03)], .014, 40, (150, 154, 161)); p.line([(0, p.H - .03), (p.W, p.H - .03)], .014, 40, (150, 154, 161))
    for u in (.29, .44, .60, .745, .85): p.line([(u * p.W, .03), (u * p.W, p.H - .03)], .008, 84, (196, 199, 204)); p.rivets((u * p.W + .03, .1), (u * p.W + .03, p.H - .1))
P = []
for s_ in np.linspace(9.75, 15.25, 56):
    lo, tp = FL(s_), FT(s_); zb = HW(s_) * math.sqrt(max(0, 1 - ((lo - .0) / 1.305) ** 2)) + .035 * min(1, (s_ - 9.75) / .5, (15.25 - s_) / .25) - .012 * (s_ < 9.8 or s_ > 15.2); P.append([(X(s_), lo + (tp - lo) * max(0, math.sin(a)) ** .56, zb * math.copysign(abs(math.cos(a)) ** .36, math.cos(a))) for a in np.linspace(0, math.pi, 41)])
sheet('Wing', P, close=(X(12.5), .6, 0), paint=saddle)

FIN = [(.95, 21.0, 0, 4.84, .05), (1.55, 21.35, 0, 4.67, .055), (2.2, 22.25, 0, 3.97, .068), (2.72, 23.02, 0, 3.36, .082), (3.10, 23.52, 0, 2.97, .092), (3.42, 23.94, 0, 2.66, .10), (3.8, 24.19, 0, 2.53, .105), (4.3, 24.48, 0, 2.41, .108), (4.95, 24.86, 0, 2.25, .11)]   # leading and trailing edges read off the side photograph
def paint_fin(p):
    W, H = p.W, p.H; p.c.rectangle([p.px((0, H)), p.px((W, 0))], fill=BLUE)
    zz = [q[0] for q in FIN]; uu = np.r_[0, np.cumsum([np.mean([math.dist((a[0], a[1] + a[3] * x), (b[0], b[1] + b[3] * x)) for x in np.linspace(0, 1, 27)]) for a, b in zip(FIN[:-1], FIN[1:])])]; uu = uu / uu[-1]
    up = foil(1, .1)[0]; vx = [q[0] for q in up]; vv = np.r_[0, np.cumsum([math.dist(a, b) for a, b in zip(up[:-1], up[1:])])]; vv = vv / vv[-1]
    def at(s, z): le, c = np.interp(z, zz, [q[1] for q in FIN]), np.interp(z, zz, [q[3] for q in FIN]); return (W * (np.interp(z, zz, uu) if z <= zz[-1] else 1.02), H * (np.interp((s - le) / c, vx, vv) if 0 <= (s - le) / c <= 1 else (-.05 if s < le else 1.05)))
    clip = lambda pts: [at(*q) for q in pts]
    def dense(pts, col): q = pts + pts[:1]; p.poly(clip([(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for a, b in zip(q[:-1], q[1:]) for t in np.linspace(0, 1, 9)[:-1]]), col)
    ridge_art(dense, lambda x, y: (22.85 + x * 3.3 + y * .5, 2.02 + y * 2.75 + x * .12))
    dense([(24.9, .8), (25.95, .8), (26.02, 1.27)], GOLD)
    # rudder, its tab and hinges, and the seams of the fin, drawn over the art as they are on the real thing
    line = lambda pts, w, col, h=60: p.line(clip(pts), w, h, col); dark = (6, 20, 78); cut = lambda z, x: (np.interp(z, zz, [q[1] for q in FIN]) + np.interp(z, zz, [q[3] for q in FIN]) * x, z)
    line([cut(z, .66) for z in np.linspace(1, 4.95, 30)], .030, dark, 10); line([cut(z, .675) for z in np.linspace(1, 4.95, 30)], .008, (70, 92, 170), None)
    line([cut(z, .88) for z in np.linspace(1.35, 2.9, 12)], .016, dark, 20); line([cut(1.35, x) for x in np.linspace(.88, 1, 5)], .016, dark, 20); line([cut(2.9, x) for x in np.linspace(.88, 1, 5)], .016, dark, 20)
    for z in (1.5, 2.45, 3.4, 4.35): p.poly(clip([cut(z - .05, .625), cut(z - .05, .70), cut(z + .05, .70), cut(z + .05, .625)]), None, 170)
    for z in (1.75, 2.72, 3.42, 4.2): line([cut(z, x) for x in np.linspace(.05, .65, 24)], .006, (40, 60, 138), 84)
    line([(np.interp(z, zz, [q[1] + q[3] for q in FIN]) - 1.9, z) for z in np.linspace(1.1, 4.7, 30)], .006, (40, 60, 138), 84)
lifting('Tail', FIN + [(5.03, 24.95, 0, 2.14, .10), (5.085, 25.08, 0, 2.0, .075), (5.11, 25.3, 0, 1.75, .03)], (), .66, vertical=True, base=BLUE, paint=paint_fin)
for d in (1, -1):  # dorsal fillet
    P = []
    DT = pchip([18.3, 19.2, 20, 21, 21.6, 22.2, 23.0, 23.4], [1.29, 1.40, 1.55, 1.74, 1.92, 2.18, 2.72, 3.0])
    for s in np.linspace(18.3, 23.4, 30): top, w = float(DT(s)), .02 + .115 * min(1, (s - 18.3) / 4.2) ** .8; P.append([(X(s), 1.12 + (top - 1.12) * math.sin(q), d * w * max(0, math.cos(q)) ** .6) for q in np.linspace(0, math.pi / 2, 11)])
    def dorsal(p): p.poly([(0, 0), (p.W * .10, 0), (p.W * .50, p.H), (0, p.H)], GOLD)
    sheet('Tail', P, base=BLUE, paint=dorsal, close=(X(21.5), 1.3, 0))
ball('Tail', (X(25.85), 4.56, 0), (1.02, .17, .19), 24, 18, base=BLUE)
for z in (3.3, 3.9, 4.5): e = np.interp(z, [q[0] for q in FIN], [q[1] + q[3] for q in FIN]); rod('Tail', (X(e - .02), z, 0), (X(e + .2), z - .02, 0), .007, .003, 5, slot='Rubber', base=(24, 24, 24))
for d in (1, -1):
    for z in (1.7, 2.3, 2.9): rod('Tail', (X(26.60), 4.57, d * z), (X(26.82), 4.56, d * z), .006, .003, 5, slot='Rubber', base=(24, 24, 24))
    rod('Tail', (X(25.2), 3.36, d * .10), (X(25.27), 3.38, d * .55), .012, .008, 8, slot='Metal', base=(170, 172, 176))   # VOR aerial

# ---------------------------------------------------------------- NACELLES
NS = [9.00, 9.06, 9.25, 9.65, 10.15, 10.8, 11.6, 12.3, 12.9, 13.35]
NW = pchip(NS, [.33, .39, .45, .51, .53, .53, .51, .44, .30, .10]); NT = pchip(NS, [.32, .37, .43, .52, .58, .60, .57, .52, .48, .45]); NB = pchip(NS, [-.60, -.68, -.73, -.77, -.77, -.72, -.57, -.29, .07, .37])
HY = 1.02
def paint_nac(p):
    W, H = p.W, p.H
    q = max(W, H * 2.2); ridge_art(lambda pts, c: p.poly(pts, c), lambda x, y: (W * .105 + x * .96 + y * .10, H * .45 + y * .80), small=True)   # the tail emblem again, small
    p.poly([(W * .345, H * .27), (W * .367, H * .27), (W * .367, H), (W * .345, H)], (158, 164, 176))   # bare metal strap
    edge = (52, 76, 164)
    for u in (.085, .60): p.line([(u * W, 0), (u * W, H)], .010, 60, edge)
    for v in (.27, .70): p.line([(.09 * W, v * H), (.74 * W, v * H)], .010, 60, edge)
    for u in (.43, .50, .57): p.poly([(u * W, v * H) for u, v in ((u, .30), (u + .045, .30), (u + .045, .36), (u, .36))], None, 60); p.line([(a * W, b * H) for a, b in ((u, .30), (u + .045, .30), (u + .045, .36), (u, .36), (u, .30))], .008, 60, edge)   # oil, drain and borescope doors
    for u in (.30, .40, .52, .60):  # cowling latches
        for v in (.27, .70): p.poly([(u * W - .045, v * H - .014), (u * W + .045, v * H - .014), (u * W + .045, v * H + .014), (u * W - .045, v * H + .014)], (196, 199, 204), 50)
    for u in (.085, .47, .60, .78): p.line([(u * W, 0), (u * W, H)], .008, 60); p.rivets((u * W + .025, 0), (u * W + .025, H))
    for i in range(6): p.poly([(.43 * W + i * .05, .40 * H), (.43 * W + i * .05 + .025, .40 * H), (.43 * W + i * .05 + .025, .52 * H), (.43 * W + i * .05, .52 * H)], (38, 40, 44), 20)  # cooling louvres
for zc in (-4.05, 4.05):
    qs = [9.00 + 4.35 * (i / 46) ** 1.35 for i in range(47)]; L = []
    for side in (1, -1):
        P = []
        for q in qs:
            t, b, w = NT(q), NB(q), NW(q); c, h = (t + b) / 2, (t - b) / 2
            P.append([(X(q), HY + c - h * math.cos(a), zc + side * w * math.copysign(abs(math.sin(a)) ** .88, math.sin(a))) for a in np.linspace(0, math.pi, 25)])
        out = side * zc > 0
        sheet('Nacelle', P, close=(X(11), HY, zc), paint=paint_nac, base=BLUE, slotfn=(lambda u, v: 'Paint'))
    # face behind the spinner
    t, b, w = NT(9.0), NB(9.0), NW(9.0); ring = [(X(9.0), HY + (t + b) / 2 - (t - b) / 2 * math.cos(a), zc + w * math.copysign(abs(math.sin(a)) ** .88, math.sin(a))) for a in np.linspace(0, 2 * math.pi, 49)]
    sheet('Nacelle', [ring, [(X(8.99), HY, zc)] * 49], close=(X(9.4), HY, zc), base=BLUE)
    # chin intake: rolled lip and a dark throat
    cy, ry, rz = HY - .475, .135, .27; P = []
    for k in np.linspace(-1.6, 1.75, 15): r = .032; ox, rr = math.cos(k), math.sin(k); P.append([(X(9.00) + .02 + r * ox * 1.8, cy + (ry + r * rr) * math.cos(a), zc + (rz + r * rr) * math.copysign(abs(math.sin(a)) ** .8, math.sin(a))) for a in np.linspace(0, 2 * math.pi, 41)])
    sheet('Nacelle', P, 'DeIce', (26, 27, 30), flip=False)
    P = [[(X(9.00 + x), cy + ry * .97 * k * math.cos(a), zc + rz * .97 * k * math.copysign(abs(math.sin(a)) ** .8, math.sin(a))) for a in np.linspace(0, 2 * math.pi, 41)] for x, k in ((-.02, 1), (.012, .93), (.012, 0.0))]
    sheet('Nacelle', P, 'Soot', (9, 9, 10), flip=False)
    # exhaust stub on the outboard shoulder
    d = math.copysign(1, zc); at = np.array([X(12.15), HY + .22, zc + d * .40]); ax = np.array([-.93, .10, d * .36])
    lathe('Nacelle', [(-.35, .15), (.0, .165), (.24, .17), (.26, .163), (.24, .15), (.02, .14), (.02, 0)], at, ax, 28, (1, 1.35), slot='Soot', base=(46, 42, 39))
    ball('Nacelle', (X(12.05), HY + .17, zc + d * .36), (.62, .24, .19), 20, 14, base=BLUE)

# ---------------------------------------------------------------- GEAR FAIRINGS, LAMPS
# Wheel pods: one wide body wrapped under the belly, with a shelf on top, flat flanks and a blunt end.
PS = [9.1, 9.5, 10.0, 10.7, 11.5, 12.4, 13.4, 14.2, 14.8, 15.2, 15.42, 15.5]
PW, PD, PU = pchip(PS, [.72, 1.12, 1.38, 1.62, 1.77, 1.84, 1.84, 1.78, 1.67, 1.52, 1.34, 1.02]), pchip(PS, [.18, .31, .41, .49, .545, .565, .55, .51, .465, .42, .38, .32]), pchip(PS, [.10, .22, .34, .44, .50, .53, .53, .51, .48, .43, .37, .28])
def pod(s, a): w = PW(s); y = math.sin(a); return (X(s), -.95 + (PU(s) if y > 0 else PD(s)) * math.copysign(abs(y) ** .74, y), w * math.copysign(abs(math.cos(a)) ** .70, math.cos(a)))
def paint_pod(p):
    W, H = p.W, p.H; edge = (48, 68, 146); u = lambda s: W * (s - 9.1) / 6.4
    for s in (9.9, 11.2, 12.3, 14.05, 14.9): p.line([(u(s), 0), (u(s), H)], .010, 66, edge)
    for v in (.30, .70): p.line([(u(9.9), v * H), (u(14.9), v * H)], .010, 66, edge)
    for v in (.345, .655):   # the cut-outs the tyres sit in when the wheels are up, and their doors
        c = (u(12.95), v * H); p.poly([(c[0] + .47 * math.cos(a), c[1] + .30 * math.sin(a)) for a in np.linspace(0, 6.28, 40)], (20, 22, 28), 84); p.poly([(c[0] + .24 * math.cos(a), c[1] + .15 * math.sin(a)) for a in np.linspace(0, 6.28, 30)], (128, 131, 137), 110)
sheet('Fuselage', [[pod(s, -math.pi * (.10 - .10) + q) for q in np.linspace(math.pi * 2 + math.pi * .42, math.pi * .58, 61)] for s in np.r_[np.linspace(9.1, 14.8, 40), np.linspace(14.9, 15.5, 12)]] + [[(X(15.53), -.95 + (pod(15.5, q)[1] + .95) * .55, pod(15.5, q)[2] * .55) for q in np.linspace(math.pi * 2.42, math.pi * .58, 61)], [(X(15.53), -.95, 0)] * 61], base=BLUE, paint=paint_pod, close=(X(12.6), -.95, 0))
for d in (1, -1): q = pod(9.78, -.42); ball('Lamps', (q[0] + .02, q[1], d * (abs(q[2]) - .03)), (.10, .055, .10), 16, 8, slot='Lamp', base=(235, 238, 240))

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
    HUB[name] = (X(8.84), HY, zc)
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
PIV = {'Gear_Front': (X(1.95), -1.08, 0), 'Gear_Left': (X(12.95), -1.18, -1.35), 'Gear_Right': (X(12.95), -1.18, 1.35)}
def L(n, p): return tuple(np.asarray(p, float) - np.asarray(PIV[n]))
n = 'Gear_Front'; ax = (X(1.830), GROUND + .225, 0)
rod(n, L(n, PIV[n]), L(n, (X(1.880), -1.95, 0)), .066, n=20, slot='Paint', base=(214, 217, 220)); rod(n, L(n, (X(1.880), -1.93, 0)), L(n, (X(1.830), ax[1] + .05, 0)), .043, n=20, slot='Chrome', base=(205, 207, 210))
rod(n, L(n, (ax[0], ax[1], -.2)), L(n, (ax[0], ax[1], .2)), .035, slot='Metal', base=(150, 152, 156)); rod(n, L(n, (X(2.700), -1.25, 0)), L(n, (X(1.900), -1.72, 0)), .032, slot='Metal', base=(190, 192, 196))
for a, b in (((X(1.970), -1.92, 0), (X(2.120), -2.06, 0)), ((X(2.120), -2.06, 0), (X(1.900), -2.24, 0))): rod(n, L(n, a), L(n, b), .022, n=8, slot='Metal', base=(190, 192, 196))
for z in (-.155, .155): wheel(n, L(n, (ax[0], ax[1], z)), .225, .17)
for z in (-.12, .12): lathe(n, [(-.05, 0), (-.05, .05), (0, .075), (.012, .07)], L(n, (X(1.720), -1.62, z)), (1, 0, 0), 20, slot='Paint', base=(60, 62, 66)); ball('Gear_Front', L(n, (X(1.705), -1.62, z)), (.015, .066, .066), 16, 8, slot='Lamp', base=(235, 238, 240))
for d in (1, -1): P = [[(X(1.450 + .95 * u), -1.20 - .27 * v * (1 - .5 * max(0, abs(u - .5) * 2) ** 3), d * (.24 + .05 * v)) for v in np.linspace(0, 1, 3)] for u in np.linspace(0, 1, 13)]; sheet(n, [[L(n, q) for q in r] for r in P], flip=d > 0); sheet(n, [[L(n, (q[0], q[1], q[2] + d * .012)) for q in r] for r in P], flip=d < 0, paint=plate(d))
for n, d in (('Gear_Left', -1), ('Gear_Right', 1)):
    ax = np.array([X(12.98), GROUND + .43, d * 2.05]); kn = np.array([X(12.62), -1.62, d * 1.78])
    rod(n, L(n, (X(12.62), -1.05, d * 1.42)), L(n, kn), .105, .095, 22, slot='Paint', base=(214, 217, 220)); rod(n, L(n, kn), L(n, ax), .088, .075, 20, slot='Paint', base=(214, 217, 220))
    rod(n, L(n, (X(13.35), -1.12, d * 1.46)), L(n, (X(13.22), -1.62, d * 1.80)), .068, n=20, slot='Paint', base=(206, 209, 212)); rod(n, L(n, (X(13.23), -1.58, d * 1.77)), L(n, (X(13.04), -2.02, d * 2.0)), .044, n=20, slot='Chrome', base=(205, 207, 210))
    rod(n, L(n, ax - [0, 0, .30]), L(n, ax + [0, 0, .30]), .05, slot='Metal', base=(150, 152, 156))
    rod(n, L(n, (X(12.7), -1.3, d * 1.5)), L(n, (X(13.0), -2.0, d * 1.95)), .014, n=6, slot='Rubber', base=(18, 18, 18))
    for o in (-.205, .205): wheel(n, L(n, ax + [0, 0, o]), .43, .25)
    # the blue door that rides on the leg, curved over the tyres
    for r, k in ((.53, 1), (.505, -1)): sheet(n, [[L(n, ax + [-(r + .10 * max(0, a - 2.2) ** 2) * math.cos(a), (r + .05 * math.sin(a)) * math.sin(a), d * (-.30 + .68 * v) - 0]) for v in np.linspace(0, 1, 5)] for a in np.linspace(.35, 2.75, 22)], flip=(k * d < 0), base=BLUE)
    lip = [[L(n, ax + [-(r + .10 * max(0, a - 2.2) ** 2) * math.cos(a), (r + .05 * math.sin(a)) * math.sin(a), d * .38]) for r in (.505, .53)] for a in np.linspace(.35, 2.75, 22)]; sheet(n, lip, flip=d > 0, base=BLUE); sheet(n, lip, flip=d < 0, base=BLUE)

# ---------------------------------------------------------------- LIGHTS
LIGHT = {'Nav_Red': (X(11.62), 1.72, -13.44), 'Nav_Green': (X(11.62), 1.72, 13.44), 'Beacon': (X(15.9), 1.325, 0), 'Beacon_Belly': (X(16.1), -1.325, 0), 'Strobe_Tail': (X(27.15), .53, 0)}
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
