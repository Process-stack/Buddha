"""bake_for_web.py: turns the Cycles look into one glTF for the web (Blender 4.x).

blender -b atr72_lookdev.blend -P bake_for_web.py -- [--size 4096] [--orm-size 2048] [--samples 16]
                                                     [--ao-samples 64] [--terrain] [--only-terrain] [--only-contact]

Writes  exports/textures/atr72_basecolor.png (sRGB), atr72_normal.png, atr72_orm.png (Non-Color)
        exports/atr72_realistic.glb          (+Y up, tangents, Draco)  and a copy in ../public/models
        ../public/textures/contact.webp      (ground shadow under the parked aircraft)
        ../public/terrain/light_*.webp       (R sky occlusion, G golden sun, B morning sun) with --terrain
"""
import bpy, json, math, os, re, shutil, sys, time
import numpy as np
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
arg = lambda k, d: type(d)(ARGS[ARGS.index(k) + 1]) if k in ARGS else d
HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() and os.path.exists(__file__) else bpy.path.abspath('//')
OUT = os.path.join(HERE, 'exports'); TEX = os.path.join(OUT, 'textures'); PUB = os.path.join(HERE, '..', 'public')
SIZE, ORM, SPP, AOS = arg('--size', 4096), arg('--orm-size', 2048), arg('--samples', 16), arg('--ao-samples', 64)
for d in (TEX, os.path.join(PUB, 'models')): os.makedirs(d, exist_ok=True)
S = bpy.context.scene

# These stay separate so the site can move them or switch them on
HERO = ['Prop_Left_Blades', 'Prop_Left_Blur', 'Prop_Right_Blades', 'Prop_Right_Blur', 'Gear_Front', 'Gear_Left', 'Gear_Right', 'Nav_Red', 'Nav_Green', 'Beacon', 'Beacon_Belly', 'Strobe_Tail', 'Cabin_Glass', 'Lamps']
LIVE = r'Mat_(Cabin_Glass|Prop_Blur|Lamp|Nav_\w+|Beacon\w*|Strobe\w*)$'   # glass, lamps and discs keep plain materials
COATED = {'Mat_Livery_Paint'}

def target(name, size, space, fill):
    i = bpy.data.images.get(name)
    if i: bpy.data.images.remove(i)
    i = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False); i.colorspace_settings.name = space; i.generated_color = (*fill, 1); return i
def aircraft(): return [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith(('RIG_', 'Terrain_'))]
def baked_mats(): return {m for o in aircraft() for m in o.data.materials if m and not re.match(LIVE, m.name)}
def select(obs):
    for o in S.objects: o.select_set(False)
    for o in obs: o.hide_set(False); o.hide_viewport = False; o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]

def check_atlas(obs):
    """One UV set, everything inside 0-1, nothing overlapping. Repacks only if that is not already true."""
    N = 1024; hit = np.zeros((N, N), np.int32); bad = [o.name for o in obs if not o.data.uv_layers]
    if not bad:
        for o in obs:
            n = len(o.data.loops); uv = np.empty(n * 2, np.float32); o.data.uv_layers['UVMap' if 'UVMap' in o.data.uv_layers else 0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
            if uv.min() < -1e-4 or uv.max() > 1.0001: bad.append(o.name); continue
            for p in o.data.polygons:
                c = uv[p.loop_start:p.loop_start + p.loop_total].mean(0) * N; e = np.abs(uv[p.loop_start:p.loop_start + p.loop_total] * N - c).max()
                if e > 1.5: hit[min(N - 1, int(c[1])), min(N - 1, int(c[0]))] += 1
    over = float((hit > 3).mean()); print('Atlas: outside or missing UVs:', bad or 'none', '| crowded cells: %.3f%%' % (over * 100))
    if bad or over > .02:
        select(obs)
        for o in obs:
            if not o.data.uv_layers: o.data.uv_layers.new(name='UVMap')
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
        if bad: bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.002)
        bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=.0015, rotate=True); bpy.ops.object.mode_set(mode='OBJECT'); print('Atlas repacked')

class Emit:
    """Temporarily shows one Principled input as light, so it can be baked without shading."""
    def __init__(s, sock): s.sock = sock
    def __enter__(s):
        s.undo = []
        for m in baked_mats():
            t = m.node_tree; b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'); o = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL'); i = b.inputs[s.sock]; e = t.nodes.new('ShaderNodeEmission')
            if i.is_linked: t.links.new(i.links[0].from_socket, e.inputs[0])
            else: v = i.default_value; e.inputs[0].default_value = tuple(v) if hasattr(v, '__len__') else (v, v, v, 1)
            t.links.new(e.outputs[0], o.inputs['Surface']); s.undo.append((t, e, b, o))
    def __exit__(s, *a):
        for t, e, b, o in s.undo: t.links.new(b.outputs[0], o.inputs['Surface']); t.nodes.remove(e)

def bake(kind, img, obs, spp, clear=True, **kw):
    for m in {m for o in obs for m in o.data.materials if m}:
        n = m.node_tree.nodes.get('BAKE_TARGET') or m.node_tree.nodes.new('ShaderNodeTexImage'); n.name = 'BAKE_TARGET'; n.image = img; m.node_tree.nodes.active = n
        for q in m.node_tree.nodes: q.select = q is n
    S.cycles.samples = spp; S.cycles.use_denoising = False; S.cycles.use_adaptive_sampling = False; select(obs); t = time.time()
    bpy.ops.object.bake(type=kind, use_clear=clear, margin=10, margin_type='EXTEND', target='IMAGE_TEXTURES', **kw); print('baked %-9s %4dpx %3d samples %4.0fs' % (kind, img.size[0], spp, time.time() - t), flush=True)
def px(i): a = np.empty(i.size[0] * i.size[1] * 4, np.float32); i.pixels.foreach_get(a); return a.reshape(i.size[1], i.size[0], 4)
def save_webp(a, path, quality=88):
    """a: height x width x 3, 0-1, top row first"""
    h, w = a.shape[:2]; i = bpy.data.images.new('tmp_webp', w, h); i.colorspace_settings.name = 'Non-Color'; p = np.ones((h, w, 4), np.float32); p[..., :3] = np.clip(a[::-1], 0, 1); i.pixels.foreach_set(p.ravel()); i.file_format = 'WEBP'; i.save(filepath=path, quality=quality); bpy.data.images.remove(i)
def save(i, name): i.filepath_raw = os.path.join(TEX, name); i.file_format = 'PNG'; i.save(); return i

def bake_aircraft():
    obs = [o for o in aircraft() if any(m in baked_mats() for m in o.data.materials)]; check_atlas([o for o in aircraft() if 'Blur' not in o.name])
    for o in bpy.data.objects:
        if o.name.startswith(('RIG_', 'Terrain_')): o.hide_render = True
    for o in obs: o.hide_render = False
    col = target('atr72_basecolor', SIZE, 'sRGB', (.5, .5, .5)); nrm = target('atr72_normal', SIZE, 'Non-Color', (.5, .5, 1))
    ao, ro, me = (target('tmp_' + n, ORM, 'Non-Color', c) for n, c in (('ao', (1, 1, 1)), ('rough', (.5,) * 3), ('metal', (0, 0, 0))))
    with Emit('Base Color'): bake('EMIT', col, obs, SPP)
    with Emit('Roughness'): bake('EMIT', ro, obs, SPP)
    with Emit('Metallic'): bake('EMIT', me, obs, 1)
    bake('NORMAL', nrm, obs, 4, normal_space='TANGENT')
    props = [o for o in obs if 'Blades' in o.name]; rest = [o for o in obs if o not in props]   # spinning blades must not leave a fixed shadow
    w = S.world.light_settings; w.distance = 2.5
    for o in props: o.hide_render = True
    bake('AO', ao, rest, AOS)
    for o in props: o.hide_render = False
    for o in rest: o.hide_render = True
    bake('AO', ao, props, AOS, clear=False)
    for o in rest: o.hide_render = False
    orm = target('atr72_orm', ORM, 'Non-Color', (1, .5, 0)); p = np.ones((ORM, ORM, 4), np.float32); p[..., 0], p[..., 1], p[..., 2] = px(ao)[..., 0], px(ro)[..., 0], px(me)[..., 0]
    orm.pixels.foreach_set(p.ravel()); orm.update(); print('ORM means  AO %.2f  rough %.2f  metal %.3f' % tuple(p[..., :3].mean((0, 1))))
    for i in (ao, ro, me): bpy.data.images.remove(i)
    return save(col, 'atr72_basecolor.png'), save(nrm, 'atr72_normal.png'), save(orm, 'atr72_orm.png')

def bake_contact():
    """Sky light blocked by the parked aircraft, as a soft ground shadow: 44 x 36 m, white is clear."""
    z = next((o['ground_z'] for o in bpy.data.objects if 'ground_z' in o), -2.56); bpy.ops.mesh.primitive_plane_add(size=1, location=(-1, 0, z)); o = bpy.context.object; o.name = 'RIG_Contact'; o.scale = (44, 36, 1); bpy.ops.object.transform_apply(location=False, scale=True)
    m = bpy.data.materials.new('RIG_Contact'); m.use_nodes = True; o.data.materials.append(m); i = bpy.data.images.new('tmp_contact', 1024, 1024); i.colorspace_settings.name = 'Non-Color'; S.world.light_settings.distance = 9
    for q in bpy.data.objects:
        if 'Blur' in q.name: q.hide_render = True
    bake('AO', i, [o], 96); a = px(i)[::-1, :, 0]; save_webp(np.repeat(a[..., None], 3, 2), os.path.join(PUB, 'textures', 'contact.webp')); bpy.data.objects.remove(o); print('contact shadow, darkest %.2f' % a.min())

def gltf_group():
    g = bpy.data.node_groups.get('glTF Material Output') or bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
    if not any(i.name == 'Occlusion' for i in g.interface.items_tree): g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    return g
def web_material(name, imgs, coat):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); L = t.links.new; b = t.nodes.new('ShaderNodeBsdfPrincipled'); o = t.nodes.new('ShaderNodeOutputMaterial'); L(b.outputs[0], o.inputs[0]); T = []
    for i in imgs: n = t.nodes.new('ShaderNodeTexImage'); n.image = i; T.append(n)
    L(T[0].outputs[0], b.inputs['Base Color']); nm = t.nodes.new('ShaderNodeNormalMap'); L(T[1].outputs[0], nm.inputs['Color']); L(nm.outputs[0], b.inputs['Normal'])
    s = t.nodes.new('ShaderNodeSeparateColor'); L(T[2].outputs[0], s.inputs[0]); L(s.outputs[1], b.inputs['Roughness']); L(s.outputs[2], b.inputs['Metallic']); g = t.nodes.new('ShaderNodeGroup'); g.node_tree = gltf_group(); L(s.outputs[0], g.inputs['Occlusion'])
    if coat: b.inputs['Coat Weight'].default_value, b.inputs['Coat Roughness'].default_value = .65, .08
    return m
def plain(name, colour, rough, emit=None, strength=0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); b = t.nodes.new('ShaderNodeBsdfPrincipled'); o = t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(b.outputs[0], o.inputs[0])
    b.inputs['Base Color'].default_value = (*colour, 1); b.inputs['Roughness'].default_value = rough
    if emit: b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = strength
    if alpha < 1: b.inputs['Alpha'].default_value = alpha; m.surface_render_method = 'BLENDED'
    m.use_backface_culling = 'Blur' not in name; return m

def export(imgs):
    paint, parts = web_material('Atr_Paint', imgs, True), web_material('Atr_Parts', imgs, False)
    live = {'Mat_Cabin_Glass': plain('Atr_Glass', (.006, .008, .011), .05, (1, .55, .24), .25), 'Mat_Lamp': plain('Atr_Lamp', (.8, .8, .78), .1, (1, .87, .68), 1), 'Mat_Prop_Blur': plain('Atr_Blur', (.02, .02, .024), .6, alpha=.35),
            'Mat_Nav_Red': plain('Atr_Nav_Red', (.4, .01, .01), .15, (1, .04, .02), 1), 'Mat_Nav_Green': plain('Atr_Nav_Green', (.01, .35, .08), .15, (.03, 1, .22), 1), 'Mat_Beacon': plain('Atr_Beacon', (.4, .01, .01), .15, (1, .03, .015), 1), 'Mat_Strobe_Tail': plain('Atr_Strobe', (.8, .8, .8), .1, (1, 1, 1), 1)}
    live['Mat_Beacon_Belly'] = live['Mat_Beacon']
    for o in aircraft():
        o.hide_render = False; me = o.data; new = []
        for m in me.materials: new.append(live.get(m.name) or (paint if m.name in COATED else parts))
        idx = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('material_index', idx); uniq = list(dict.fromkeys(new)); idx = np.array([uniq.index(n) for n in new], np.int32)[idx]; me.materials.clear()
        for m in uniq: me.materials.append(m)
        me.polygons.foreach_set('material_index', idx)
        for a in list(me.color_attributes): me.color_attributes.remove(a)
    body = [o for o in aircraft() if o.name not in HERO]; select(body); bpy.context.view_layer.objects.active = body[0]
    if len(body) > 1: bpy.ops.object.join()
    body[0].name = body[0].data.name = 'Airframe'
    missing = [n for n in HERO if n not in bpy.data.objects]; print('Separate meshes missing:', missing or 'none')
    obs = aircraft(); tris = sum(len(p.vertices) - 2 for o in obs for p in o.data.polygons); select(obs + [o for o in bpy.data.objects if o.name == 'ATR72']); path = os.path.join(OUT, 'atr72_realistic.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True, export_tangents=True, export_normals=True, export_texcoords=True, export_image_format='WEBP', export_image_quality=90, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6, export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_texcoord_quantization=14, export_animations=False, export_cameras=False, export_lights=False, export_extras=True)
    shutil.copy(path, os.path.join(PUB, 'models', 'atr72_realistic.glb')); info = {'triangles': tris, 'megabytes': round(os.path.getsize(path) / 1e6, 2), 'meshes': sorted(o.name for o in obs)}
    json.dump(info, open(os.path.join(OUT, 'atr72_realistic.json'), 'w'), indent=1); print('\n==== EXPORT ====\n%s\nTriangles: %s\nFile size: %.2f MB\n================' % (path, format(tris, ','), info['megabytes']))

def bake_terrain(exag=1.3):
    """Ray-traced sky occlusion and mountain shadows for the terrain. The site shades the ground live and multiplies this in."""
    sys.path.insert(0, HERE); import nepal_terrain as nt; from mathutils import Vector
    for o in bpy.data.objects: o.hide_render = True
    mat = bpy.data.materials.get('Mat_TerrainBake') or bpy.data.materials.new('Mat_TerrainBake'); mat.use_nodes = True
    if not S.world: S.world = bpy.data.worlds.new('W')
    S.world.light_settings.distance = 14; sun = bpy.data.objects.new('RIG_TerrainSun', bpy.data.lights.new('RIG_TerrainSun', 'SUN')); S.collection.objects.link(sun); sun.data.angle = math.radians(1.6); sun.data.energy = math.pi
    for name in ('annapurna', 'range'):
        m = nt.META[name]; W0, S0, E0, N0 = m['bbox']; wide = nt.mesh('nepal', exag, 2, 0, (W0 + .01, S0 + .01, E0 - .01, N0 - .01)); wide.data.materials.append(mat); o = nt.mesh(name, exag); o.data.materials.append(mat); w, h = m['w'], m['h']; n = mat.node_tree.nodes.get('BAKE_TARGET') or mat.node_tree.nodes.new('ShaderNodeTexImage'); n.name = 'BAKE_TARGET'; mat.node_tree.nodes.active = n; out = np.ones((h, w, 3), np.float32)
        def run(kind, spp, **k):
            i = bpy.data.images.get('tmp_t'); i and bpy.data.images.remove(i); i = bpy.data.images.new('tmp_t', w, h, float_buffer=True); i.colorspace_settings.name = 'Non-Color'; n.image = i; S.cycles.samples = spp; S.cycles.use_adaptive_sampling = False; select([o]); t = time.time(); bpy.ops.object.bake(type=kind, use_clear=True, margin=0, **k); print('terrain', name, kind, '%.0fs' % (time.time() - t), flush=True); return px(i)[..., 0].copy()
        sun.hide_render = True; out[..., 0] = run('AO', 48); sun.hide_render = False; nz = None
        for c, k in ((1, 'golden'), (2, 'morning')):
            d = Vector(nt.sun_dir(k)); sun.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); lit = run('DIFFUSE', 6, pass_filter={'DIRECT'})
            a = nt.grid(name) / 1000 * exag; b = m['bbox']; gy, gx = np.gradient(a, (b[3] - b[1]) * nt.KY / h, (b[2] - b[0]) * nt.KX / w); nx, ny, nzv = -gx, gy, np.ones_like(a); L = np.sqrt(nx * nx + ny * ny + 1); ndl = np.clip((nx * d.x + ny * d.y + nzv * d.z) / L, 0, 1)[::-1]
            out[..., c] = np.where(ndl > .03, np.clip(lit / .8 / np.maximum(ndl, .03), 0, 1), .5)   # keep only the cast shadow; the slope shading is live
        save_webp(out[::-1], os.path.join(PUB, 'terrain', 'light_%s.webp' % name), 84); bpy.data.objects.remove(o); bpy.data.objects.remove(wide)
    bpy.data.objects.remove(sun)

def main():
    S.render.engine = 'CYCLES'
    if '--only-terrain' not in ARGS:
        if 'Mat_Exhaust_Soot' not in bpy.data.materials or not bpy.data.materials['Mat_Livery_Paint'].use_nodes: raise SystemExit('Run realistic_atr_shaders.py first')
        if '--only-contact' in ARGS: bake_contact(); return
        imgs = bake_aircraft(); bake_contact(); export(imgs)
    if '--terrain' in ARGS or '--only-terrain' in ARGS: bake_terrain()
if __name__ == '__main__': main()
