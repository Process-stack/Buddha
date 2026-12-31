"""build_cabin.py: the ATR 72 cabin, lit by a low sun through the right-hand windows and baked for the web.

    blender -b -P build_cabin.py -- [--render out.png] [--view aisle|across] [--bake 4096] [--samples 48]

Model space matches the aircraft: nose +x, left +y, up +z, metres. Window openings are real holes, so the site
shows its live mountains through them. Writes ../public/models/cabin.glb (one unlit light map) when baking."""
import bpy, bmesh, json, math, os, sys, time
import numpy as np
from mathutils import Vector, Matrix
A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
arg = lambda k, d=None: (type(d)(A[A.index(k) + 1]) if d is not None else A[A.index(k) + 1]) if k in A else d
HERE = os.path.dirname(os.path.abspath(__file__)); PUB = os.path.join(HERE, '..', 'public')
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; COL = S.collection
FLOOR, PITCH, ROWS = -.75, .765, 13
WINX = [12.2 - (4.92 + i * PITCH) for i in range(ROWS)]; X1, X0 = WINX[0] + PITCH / 2, WINX[-1] - PITCH / 2
wide = lambda z: 1.35 * math.sqrt(max(0, 1 - ((z - .01) / 1.31) ** 2))  # half width of the lining at a height

def rgb(h): c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]; return tuple(v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in c) + (1,)
def mat(name, colour, rough=.6, emit=0, noise=0, scale=60, metal=0):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = rgb(colour); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit: b.inputs['Emission Color'].default_value = rgb(colour); b.inputs['Emission Strength'].default_value = emit
    if noise:
        g = t.nodes.new('ShaderNodeTexCoord'); n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 6; r = t.nodes.new('ShaderNodeMapRange'); r.inputs['From Min'].default_value = .3; r.inputs['From Max'].default_value = .7; r.inputs['To Min'].default_value = 1 - noise; r.inputs['To Max'].default_value = 1 + noise
        x = t.nodes.new('ShaderNodeVectorMath'); x.operation = 'SCALE'; x.inputs[0].default_value = rgb(colour)[:3]; t.links.new(g.outputs['Object'], n.inputs[0]); t.links.new(n.outputs[0], r.inputs[0]); t.links.new(r.outputs[0], x.inputs['Scale']); t.links.new(x.outputs[0], b.inputs['Base Color'])
    return m
M = dict(lining=mat('lining', '#e9e4da', .55, noise=.02, scale=300), bin=mat('bin', '#f0ede6', .35), panel=mat('panel', '#d9d4ca', .5), carpet=mat('carpet', '#1d2a4d', .95, noise=.35, scale=240), aisle=mat('aisle', '#27345a', .95, noise=.3, scale=200), leather=mat('leather', '#1b3473', .42, noise=.10, scale=70), seam=mat('seam', '#0f1f49', .5), cloth=mat('cloth', '#e7a22c', .8, noise=.08, scale=220), shell=mat('shell', '#b9b6b0', .45), dark=mat('dark', '#1a1b1f', .6), metal=mat('metal', '#a9adb3', .3, metal=1), cove=mat('cove', '#ffd9a8', .5, emit=7), lamp=mat('lamp', '#ffe3bd', .5, emit=10), path=mat('path', '#bfe0ff', .5, emit=1.2), paper=mat('paper', '#e9e6df', .7), wood=mat('wood', '#5c3b25', .35, noise=.25, scale=14))

OBS = []
def obj(name, verts, faces, mats, idx=None, smooth=True, angle=35):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces)
    for m in mats: me.materials.append(M[m])
    if idx: me.polygons.foreach_set('material_index', idx)
    me.validate()
    if smooth: me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(angle))
    o = bpy.data.objects.new(name, me); COL.objects.link(o); OBS.append(o); return o
def grid(name, P, m, flip=False):
    """A sheet of quads that always faces into the cabin, whatever order its points came in."""
    P = np.asarray(P, float); R, C = P.shape[:2]; f = [[i * C + j, (i + 1) * C + j, (i + 1) * C + j + 1, i * C + j + 1] for i in range(R - 1) for j in range(C - 1)]
    a, b_, d = P[:-1, :-1], P[1:, :-1], P[:-1, 1:]; n = np.cross(b_ - a, d - a); mid = (a + P[1:, 1:]) / 2; to = np.zeros_like(mid); to[..., 2] = .15; to[..., 0] = 2.7 if name in ('bulk', 'lintel', 'vestend') else mid[..., 0]
    if (n * (to - mid)).sum() < 0: f = [q[::-1] for q in f]
    return obj(name, P.reshape(-1, 3), f, [m])
def box(size, at, m, bevel=.01, seg=2, rot=(0, 0, 0), bulge=0, name='box', cuts=0):
    """A soft-edged block. bulge pushes the faces out like upholstery."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, verts=bm.verts, vec=size)
    if cuts: bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=cuts, use_grid_fill=True)
    if bulge:
        for v in bm.verts: k = [1 - (abs(v.co[i]) / (size[i] / 2)) ** 2 for i in range(3)]; a = min(range(3), key=lambda i: size[i]); v.co[a] += math.copysign(bulge * max(0, np.prod([k[i] for i in range(3) if i != a])) ** .6 if abs(v.co[a]) > size[a] * .49 else 0, v.co[a])
    if bevel: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.calc_face_angle(0) > .8], offset=bevel, segments=seg, profile=.6, affect='EDGES')
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(M[m]); me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(50)); o = bpy.data.objects.new(name, me); COL.objects.link(o); o.rotation_euler = rot; o.location = at; return o
def join(obs, name):
    for o in bpy.data.objects: o.select_set(False)
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); len(obs) > 1 and bpy.ops.object.join(); obs[0].name = name; return obs[0]

# ---------------------------------------------------------------- side walls with real window openings
def rr(w, h, r, n):  # rounded rectangle sampled by angle
    out = []
    for i in range(n):
        a = 2 * math.pi * (i + .5) / n; c, s = math.cos(a), math.sin(a); lo, hi = 0, 2
        for _ in range(40):
            t = (lo + hi) / 2; x, y = abs(c * t), abs(s * t); qx, qy = max(x - (w / 2 - r), 0), max(y - (h / 2 - r), 0); ins = math.hypot(qx, qy) <= r and x <= w / 2 and y <= h / 2; lo, hi = (t, hi) if ins else (lo, t)
        out.append((c * lo, s * lo))
    return out
WZ, TOP, N = .28, .70, 56
def rect_ring(n):
    out = []
    for i in range(n):
        a = 2 * math.pi * (i + .5) / n; c, s = math.cos(a), math.sin(a); t = min((PITCH / 2) / max(1e-6, abs(c)), ((TOP - WZ) if s > 0 else (WZ - FLOOR)) / max(1e-6, abs(s))); out.append((c * t, s * t))
    for cx in (-1, 1):
        for cz in (FLOOR - WZ, TOP - WZ): j = min(range(n), key=lambda k: math.hypot(out[k][0] - cx * PITCH / 2, out[k][1] - cz)); out[j] = (cx * PITCH / 2, cz)
    return out
O, I, G = rect_ring(N), rr(.35, .47, .155, N), rr(.262, .385, .12, N)
for sg in (1, -1):
    for x in WINX:
        rows = [[(x + a[0] * (1 - k) + b[0] * k, sg * (wide(WZ + a[1] * (1 - k) + b[1] * k)), WZ + a[1] * (1 - k) + b[1] * k) for a, b in zip(O, I)] for k in np.linspace(0, 1, 7)]
        rows += [[(x + a[0] * (1 - k) + b[0] * k, sg * (wide(WZ + (a[1] * (1 - k) + b[1] * k)) + .075 * k ** .7), WZ + a[1] * (1 - k) + b[1] * k) for a, b in zip(I, G)] for k in (.12, .35, .65, 1)]
        rows += [[(x + b[0] * .985, sg * (wide(WZ + b[1]) + .10), WZ + b[1] * .985) for b in G]]
        P = [r + r[:1] for r in rows]; grid('wall', P, 'lining', flip=sg < 0)
        # blind rail and a pulled-down edge on a few windows
        if (round(x * 10) + (sg > 0)) % 5 == 0: b = box((.25, .006, .10), (x, sg * (wide(.42) + .082), .425), 'panel', .002, 1); OBS.append(b)
    grid('skirt', [[(x, sg * wide(z) * .985, z) for z in np.linspace(FLOOR, FLOOR + .2, 4)] for x in np.linspace(X0, X1, 3)], 'panel', flip=sg > 0)

# ---------------------------------------------------------------- service panel, lockers, ceiling
prof = [(wide(TOP), TOP, 'panel'), (1.10, .735, 'panel'), (.84, .725, 'panel'), (.66, .70, 'panel'), (.60, .705, 'bin'), (.545, .75, 'bin'), (.50, .83, 'bin'), (.465, .93, 'bin'), (.45, 1.02, 'bin'), (.47, 1.055, 'cove'), (.435, 1.075, 'cove'), (.40, 1.07, 'lining'), (.30, 1.105, 'lining'), (.15, 1.125, 'lining'), (0, 1.13, 'lining')]
xs = np.linspace(X0, X1, 40)
for sg in (1, -1):
    k = 0
    while k < len(prof) - 1:
        j = k + 1; m = prof[j][2]
        while j + 1 < len(prof) and prof[j + 1][2] == m: j += 1
        grid('sweep', [[(x, sg * p[0], p[1]) for p in prof[k:j + 1]] for x in xs], m, flip=sg > 0); k = j
    for x in np.arange(X0 + .75, X1, PITCH * 2):  # locker gaps and latches
        g = [(p[0] - .001 - .002, p[1]) for p in prof[4:9]]; grid('gap', [[(x + d, sg * (p[0]), p[1]) for p in g] for d in (-.004, .004)], 'dark', flip=sg > 0)
        OBS.append(box((.10, .012, .022), (x + PITCH, sg * .575, .716), 'metal', .004))
    for x in WINX:  # reading lights and air vents over each row
        for y in (.74, .92): OBS.append(box((.034, .034, .012), (x + .06, sg * y, .717), 'lamp', .006)); OBS.append(box((.045, .045, .02), (x - .06, sg * y, .717), 'dark', .012))
        OBS.append(box((.16, .30, .008), (x, sg * .83, .721), 'shell', .004))

# ---------------------------------------------------------------- floor, aisle, ends
grid('floor', [[(x, y, FLOOR) for y in np.linspace(-1.12, 1.12, 9)] for x in np.linspace(X0 - .2, X1 + 1.4, 20)], 'carpet')
grid('aisle', [[(x, y, FLOOR + .003) for y in (-.2, .2)] for x in np.linspace(X0, X1 + 1.4, 20)], 'aisle')
for sg in (1, -1):
    grid('strip', [[(x, sg * y, FLOOR + .008) for y in (.212, .222)] for x in np.linspace(X0, X1, 20)], 'path', flip=sg < 0)
for x, d in ((X1, 1), (X0, -1)):  # bulkheads with a doorway
    zs = np.linspace(FLOOR, 1.13, 16)
    for sg in (1, -1): grid('bulk', [[(x, sg * y, z) for y in np.linspace(.27, max(.28, min(wide(z), 1.32) if z < TOP else 1.2), 6)] for z in zs], 'lining' if d < 0 else 'wood', flip=(sg > 0) == (d > 0))
    grid('lintel', [[(x, y, z) for y in (-.27, .27)] for z in (1.02, 1.13)], 'lining', flip=d < 0)
    for sg in (1, -1): OBS.append(box((.05, .03, 1.80), (x - d * .01, sg * .275, FLOOR + .9), 'metal', .01))
for sg in (1, -1): grid('vest', [[(x, sg * .62, z) for z in (FLOOR, 1.1)] for x in (X1, X1 + 1.4)], 'panel', flip=sg > 0)
grid('vestend', [[(X1 + 1.4, y, z) for y in (-.62, .62)] for z in (FLOOR, 1.1)], 'shell', flip=True); grid('vesttop', [[(x, y, 1.1) for y in (-.62, .62)] for x in (X1, X1 + 1.4)], 'lining', flip=True)
OBS.append(box((.03, .60, 1.72), (X1 + 1.37, 0, FLOOR + .88), 'bin', .02)); OBS.append(box((.02, .04, .16), (X1 + 1.34, .22, FLOOR + .95), 'metal', .01)); OBS.append(box((.5, .5, .01), (X1 + .7, 0, 1.09), 'lamp', .004))

# ---------------------------------------------------------------- one seat, then every seat
def seat():
    t = math.radians(-13); p = []
    p += [box((.47, .43, .13), (.02, 0, .40), 'leather', .035, 3, (0, math.radians(-4), 0), .022, cuts=3)]
    p += [box((.095, .43, .50), (-.245, 0, .70), 'leather', .035, 3, (0, t, 0), .022, cuts=3), box((.085, .40, .20), (-.332, 0, 1.055), 'leather', .035, 3, (0, t * .6, 0), .016, cuts=3)]
    p += [box((.014, .31, .17), (-.258, 0, 1.075), 'cloth', .005, 2, (0, t * .6, 0), .006, cuts=3), box((.075, .31, .012), (-.312, 0, 1.166), 'cloth', .005, 2)]
    p += [box((.035, .41, .60), (-.315, 0, .69), 'shell', .015, 2, (0, t, 0)), box((.018, .37, .235), (-.376, 0, .80), 'panel', .008, 2, (0, t, 0)), box((.02, .34, .20), (-.352, 0, .52), 'seam', .008, 1, (0, t, 0)), box((.006, .20, .16), (-.372, .04, .585), 'paper', .001, 1, (0, t * 1.15, 0))]
    p += [box((.008, .006, .46), (-.194, y, .70), 'seam', .002, 1, (0, t, 0)) for y in (-.10, .10)] + [box((.42, .006, .006), (.03, y, .478), 'seam', .002, 1, (0, math.radians(-4), 0)) for y in (-.10, .10)]
    p += [box((.05, .40, .05), (-.02, 0, .29), 'metal', .012), box((.035, .035, .30), (.14, .16, .145), 'metal', .01), box((.035, .035, .30), (-.18, .16, .145), 'metal', .01, rot=(0, .2, 0)), box((.44, .04, .02), (-.02, .16, .012), 'metal', .006)]
    p += [box((.02, .05, .012), (.05, 0, .487), 'metal', .004, 1), box((.02, .34, .03), (.06, 0, .478), 'dark', .006, 1)]
    return join(p, 'seat')
def arm(): return join([box((.36, .052, .038), (-.06, 0, .60), 'dark', .014, 3), box((.05, .035, .24), (-.20, 0, .49), 'shell', .012)], 'arm')
s0, a0 = seat(), arm(); seats = []
for i, x in enumerate(WINX[:-1]):
    for sg in (1, -1):
        for y in (.475, .925): o = s0.copy(); o.data = s0.data.copy(); o.location = (x + .08, sg * y, FLOOR); o.data.transform(Matrix.Diagonal((1, sg, 1, 1))); sg < 0 and o.data.flip_normals(); COL.objects.link(o); seats.append(o)  # mirrored in the mesh, so light lands on the right side of every face
        for y in (.245, .70, 1.155): o = a0.copy(); o.data = a0.data.copy(); o.location = (x + .08, sg * y, FLOOR); COL.objects.link(o); seats.append(o)
bpy.data.objects.remove(s0); bpy.data.objects.remove(a0)
cabin = join(OBS + seats, 'Cabin'); bm = bmesh.new(); bm.from_mesh(cabin.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bm.to_mesh(cabin.data); bm.free()
print('cabin triangles', sum(len(p.vertices) - 2 for p in cabin.data.polygons))

# ---------------------------------------------------------------- low sun through the right-hand windows
S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.use_denoising = True; S.cycles.max_bounces = 6; S.cycles.sample_clamp_indirect = 8
w = bpy.data.worlds.new('W'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.42, .60, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 7
_t = w.node_tree; _g = _t.nodes.new('ShaderNodeTexCoord'); _s = _t.nodes.new('ShaderNodeSeparateXYZ'); _r = _t.nodes.new('ShaderNodeValToRGB'); _t.links.new(_g.outputs['Generated'], _s.inputs[0]); _m = _t.nodes.new('ShaderNodeMapRange'); _m.inputs['From Min'].default_value = -1; _t.links.new(_s.outputs[1], _m.inputs[0]); _t.links.new(_m.outputs[0], _r.inputs[0]); _t.links.new(_r.outputs[0], _t.nodes['Background'].inputs[0])
_r.color_ramp.elements[0].color, _r.color_ramp.elements[1].color = (1, .50, .20, 1), (.40, .60, 1, 1); _r.color_ramp.elements[0].position, _r.color_ramp.elements[1].position = .1, .62  # sunrise glow to the south, cool sky to the north
d = bpy.data.lights.new('Sun', 'SUN'); d.energy = 120; d.color = (1, .66, .36); d.angle = .012; sun = bpy.data.objects.new('Sun', d); COL.objects.link(sun); az, el = .50, .02; sun.rotation_euler = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el))).to_track_quat('Z', 'Y').to_euler()
# outer skin keeps daylight from leaking round the lining
sk = grid('skin', [[(x, 1.47 * math.cos(t), .01 + 1.42 * math.sin(t)) for t in np.linspace(-math.pi, math.pi, 49)] for x in (X0 - .3, X1 + 1.6)], 'dark')
bm = bmesh.new(); bm.from_mesh(sk.data); bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.x - e.verts[1].co.x) > 1], cuts=159); kill = [f for f in bm.faces if abs(f.calc_center_median().z - WZ) < .26 and any(abs(f.calc_center_median().x - x) < .24 for x in WINX)]; bmesh.ops.delete(bm, geom=kill, context='FACES'); bm.to_mesh(sk.data); bm.free()

if arg('--render'):
    c = bpy.data.cameras.new('C'); o = bpy.data.objects.new('C', c); COL.objects.link(o); S.camera = o; c.clip_start = .02
    a, b, f = {'aisle': ((-1.55, -.05, .62), (7.5, .5, .22), 20), 'across': ((1.6, -.75, .60), (3.4, 1.4, .24), 20)}[arg('--view', 'aisle')]; o.location = a; o.rotation_euler = (Vector(b) - Vector(a)).to_track_quat('-Z', 'Y').to_euler(); c.lens = f
    S.view_settings.view_transform = 'AgX'; S.view_settings.look = 'AgX - Medium High Contrast'; S.view_settings.exposure = -.6; S.cycles.samples = arg('--samples', 48); S.render.resolution_x, S.render.resolution_y = 960, 540; S.render.filepath = os.path.abspath(arg('--render')); bpy.ops.render.render(write_still=True)

if '--bake' in A:
    size = arg('--bake', 4096); me = cabin.data; bpy.context.view_layer.objects.active = cabin
    for q in bpy.data.objects: q.select_set(q is cabin)
    me.uv_layers.new(name='Light'); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); t = time.time(); bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=.0006, rotate=True); bpy.ops.object.mode_set(mode='OBJECT'); print('unwrapped %.0fs' % (time.time() - t), flush=True)
    im = bpy.data.images.new('cabin_light', size, size, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
    for m in me.materials: n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = im; m.node_tree.nodes.active = n
    S.cycles.samples = arg('--samples', 48); S.cycles.use_denoising = False; t = time.time(); bpy.ops.object.bake(type='COMBINED', pass_filter={'DIRECT', 'INDIRECT', 'DIFFUSE', 'EMIT'}, margin=6, use_clear=True); print('baked %.0fs' % (time.time() - t), flush=True)
    p = np.empty(size * size * 4, np.float32); im.pixels.foreach_get(p); np.save('/tmp/cabin_light.npy' if os.name != 'nt' else os.path.join(HERE, 'cabin_light.npy'), p.reshape(size, size, 4)[..., :3].astype(np.float16))
    bpy.data.objects.remove(sk); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'cabin_baked.blend'), compress=True)
