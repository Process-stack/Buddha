"""realistic_atr_shaders.py: photoreal lookdev for an ATR 72-600 in Cycles (Blender 4.x).

Run it as often as you like. Everything it makes is named Mat_*, ATR_* or RIG_* and is
rebuilt in place, so nothing is duplicated and your own objects are left alone.

In Blender:   Scripting tab > Open > Run Script
Command line: blender -b atr72_source.blend -P realistic_atr_shaders.py -- [--save out.blend]
              [--render out.png] [--samples 96] [--cam hero|tail|gear|top] [--no-haze] [--apron] [--power]
"""
import bpy, json, math, os, re, sys

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(k, d=None): return ARGS[ARGS.index(k) + 1] if k in ARGS else d
HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() and os.path.exists(__file__) else bpy.path.abspath('//')

ALBEDO = os.path.join(HERE, 'textures', 'atr72_livery.png')   # sRGB, UVMap
RELIEF = os.path.join(HERE, 'textures', 'atr72_relief.png')   # height: 128 is flush, darker is recessed

# When the mesh comes from elsewhere, faces keep a Mat_* slot they already have;
# otherwise the first pattern that matches the slot name, then the object name, wins.
RULES = [
    (r'exhaust|soot|stack|jetpipe', 'Mat_Exhaust_Soot'), (r'de.?ice|boot|leading.?edge', 'Mat_DeIce_Boot'),
    (r'chrome|oleo|strut|piston', 'Mat_Chrome_Strut'), (r'glass|window|windshield|windscreen', 'Mat_Cabin_Glass'),
    (r'tyre|tire|rubber|hose|wiper', 'Mat_Rubber'), (r'gear|wheel|hub|metal|pitot', 'Mat_Gear_Metal'),
    (r'blur', 'Mat_Prop_Blur'), (r'blade|prop', 'Mat_Prop_Blade'), (r'.*', 'Mat_Livery_Paint'),
]

# ---------------------------------------------------------------- node helpers
class Tree:
    def __init__(s, owner):
        owner.use_nodes = True; s.t = owner.node_tree; s.t.nodes.clear(); s.x = 0
    def add(s, kind, name=None, **props):
        n = s.t.nodes.new(kind); n.location = (s.x, 0); s.x += 190
        if name: n.name = n.label = name
        vals = props.pop('inputs', {})
        for k, v in props.items(): setattr(n, k, v)
        for k, v in vals.items(): s.set(n.inputs[k], v)
        return n
    def set(s, sock, v): s.t.links.new(v, sock) if isinstance(v, bpy.types.NodeSocket) else setattr(sock, 'default_value', v)
    def math(s, op, a, b=0.0, clamp=False): return s.add('ShaderNodeMath', operation=op, use_clamp=clamp, inputs={0: a, 1: b}).outputs[0]
    def ramp(s, v, a, b, lo=0.0, hi=1.0): return s.add('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP', inputs={'Value': v, 'From Min': a, 'From Max': b, 'To Min': lo, 'To Max': hi}).outputs['Result']
    def noise(s, vec, scale, detail=5.0, rough=.55): return s.add('ShaderNodeTexNoise', inputs={'Vector': vec, 'Scale': scale, 'Detail': detail, 'Roughness': rough}).outputs[0]
    def mix(s, f, a, b, mode='MIX'):
        n = s.add('ShaderNodeMix', data_type='RGBA', blend_type=mode); s.set(n.inputs[0], f); s.set(n.inputs[6], a); s.set(n.inputs[7], b); return n.outputs[2]
    def bsdf(s, **inputs):
        n = s.add('ShaderNodeBsdfPrincipled', 'Principled BSDF')
        for k, v in inputs.items():
            k = k.replace('_', ' ')
            if k in n.inputs: s.set(n.inputs[k], v)
        o = s.add('ShaderNodeOutputMaterial', 'Material Output'); s.t.links.new(n.outputs[0], o.inputs['Surface']); return n

def rgb(h, a=1.0):  # hex sRGB -> linear
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in c) + (a,)
def material(name): m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_fake_user = True; return m
def image(path, space):
    if not os.path.exists(path): return None
    i = bpy.data.images.load(path, check_existing=True); i.colorspace_settings.name = space; return i

# ---------------------------------------------------------------- shared surface inputs
def albedo(t, slot='ATR_Albedo'):
    uv = t.add('ShaderNodeUVMap', uv_map='UVMap').outputs[0]
    n = t.add('ShaderNodeTexImage', slot, interpolation='Cubic', image=image(ALBEDO, 'sRGB')); t.set(n.inputs[0], uv)
    if n.image: return n.outputs[0], uv
    return t.add('ShaderNodeRGB', 'ATR_Albedo_Fallback').outputs[0], uv
def relief(t, uv, strength, extra=None, extra_d=.0004):
    nrm = None; im = image(RELIEF, 'Non-Color')
    if im:
        h = t.add('ShaderNodeTexImage', 'ATR_Relief', interpolation='Cubic', image=im); t.set(h.inputs[0], uv)
        nrm = t.add('ShaderNodeBump', inputs={'Strength': strength, 'Distance': .02, 'Height': h.outputs[0]}).outputs[0]
    if extra is not None:
        b = t.add('ShaderNodeBump', inputs={'Strength': .5, 'Distance': extra_d, 'Height': extra})
        if nrm: t.set(b.inputs['Normal'], nrm)
        nrm = b.outputs[0]
    return nrm

def paint():
    m = material('Mat_Livery_Paint'); t = Tree(m); base, uv = albedo(t)
    pos = t.add('ShaderNodeTexCoord').outputs['Object']
    # roughness wanders a little, between 0.20 and 0.27
    n = t.math('ADD', t.math('MULTIPLY', t.noise(pos, 2.1), .6), t.math('MULTIPLY', t.noise(pos, 23.0), .4))
    rough = t.ramp(n, .30, .70, .20, .27)
    # dirt drags aft and collects in the crevices
    streak = t.add('ShaderNodeMapping', inputs={'Vector': pos, 'Scale': (.35, 5.5, 5.5)}).outputs[0]
    dirt = t.ramp(t.noise(streak, 1.7, 7.0, .62), .50, .82)
    ao = t.add('ShaderNodeAmbientOcclusion', 'ATR_Crevice_AO', samples=8, inputs={'Distance': .30}).outputs['AO']
    crevice = t.ramp(ao, .30, .92, 1.0, 0.0)
    low = t.ramp(t.add('ShaderNodeSeparateXYZ', inputs={0: t.add('ShaderNodeNewGeometry').outputs['Normal']}).outputs[2], .1, -.9)
    grime = t.math('ADD', t.math('MULTIPLY', crevice, .42), t.math('MULTIPLY', dirt, t.math('ADD', .07, t.math('MULTIPLY', low, .22))), clamp=True)
    if image(RELIEF, 'Non-Color'):  # dirt sits in the panel gaps
        gap = t.add('ShaderNodeTexImage', 'ATR_Gap', interpolation='Cubic', image=image(RELIEF, 'Non-Color')); t.set(gap.inputs[0], uv)
        grime = t.math('ADD', grime, t.math('MULTIPLY', t.ramp(gap.outputs[0], .47, .22), .5), clamp=True)
    col = t.mix(grime, base, t.mix(1.0, base, rgb('#6f6459'), 'MULTIPLY'))
    # oily film behind the exhausts, from the painted mask if the mesh has one
    soot = t.math('MULTIPLY', t.add('ShaderNodeAttribute', 'ATR_Soot', attribute_name='Soot').outputs['Fac'], t.ramp(t.noise(streak, 3.1, 6.0), .22, .62, .45, 1.0), clamp=True)
    col = t.mix(t.math('MULTIPLY', soot, .86), col, rgb('#2a2521'))
    rough = t.math('ADD', rough, t.math('ADD', t.math('MULTIPLY', grime, .22), t.math('MULTIPLY', soot, .42)), clamp=True)
    # rivets, laps and a trace of orange peel
    nrm = relief(t, uv, .8, t.noise(pos, 340.0, 2.0), .00012)
    b = t.bsdf(Base_Color=col, Roughness=rough, Metallic=0.0, IOR=1.5, Coat_Weight=.65, Coat_Roughness=.08, Coat_IOR=1.5)
    if nrm: t.set(b.inputs['Normal'], nrm)
    t.set(b.inputs['Coat Weight'], t.math('MULTIPLY', .65, t.math('SUBTRACT', 1.0, soot)))

def simple(name, colour, rough, metal=0.0, noise=30.0, vary=.25, use_albedo=False, bump=.0003, **kw):
    m = material(name); t = Tree(m); pos = t.add('ShaderNodeTexCoord').outputs['Object']; n = t.noise(pos, noise)
    if use_albedo: base, uv = albedo(t)
    else: base = colour
    c = t.mix(t.ramp(n, .3, .75, 0, vary), base, t.mix(1.0, base, (.42, .38, .34, 1), 'MULTIPLY'))
    b = t.bsdf(Base_Color=c, Roughness=t.ramp(n, .3, .7, *rough) if isinstance(rough, tuple) else rough, Metallic=metal, **kw)
    if bump: t.set(b.inputs['Normal'], t.add('ShaderNodeBump', inputs={'Strength': .4, 'Distance': bump, 'Height': t.noise(pos, noise * 7, 3.0)}).outputs[0])
    return m, t, b

def glass():
    """Dark tinted glass. With an object called *Interior* behind it the glass turns see-through;
    without one a faint cabin light is painted into the pane."""
    has = any(re.search('interior', o.name, re.I) and o.type == 'MESH' for o in bpy.data.objects)
    m = material('Mat_Cabin_Glass'); t = Tree(m); g = t.add('ShaderNodeTexCoord').outputs['Object']; sep = t.add('ShaderNodeSeparateXYZ', inputs={0: g})
    per = t.math('FRACT', t.math('MULTIPLY', t.math('FLOOR', t.math('DIVIDE', sep.outputs[0], .5444)), .618))
    glow = t.math('MULTIPLY', t.ramp(sep.outputs[2], .12, .44), t.ramp(per, .2, .9, .25, 1.0))
    ahead = t.ramp(sep.outputs[0], 8.2, 8.0)  # none on the flight deck
    t.bsdf(Base_Color=rgb('#15191f'), Roughness=.045, IOR=1.52, Transmission_Weight=.92 if has else 0.0, Coat_Weight=.0, Emission_Color=rgb('#ffdcb4'), Emission_Strength=0.0 if has else t.math('MULTIPLY', t.math('MULTIPLY', glow, ahead), .05))
    mi = material('Mat_Cabin_Interior'); ti = Tree(mi); ti.bsdf(Base_Color=rgb('#c9a988'), Roughness=.9, Emission_Color=rgb('#ffbf80'), Emission_Strength=.8)
    for o in bpy.data.objects:
        if o.type == 'MESH' and re.search('interior', o.name, re.I): o.data.materials.clear(); o.data.materials.append(mi)

def lamp(name, colour, strength):
    t = Tree(material(name)); t.bsdf(Base_Color=rgb(colour), Roughness=.12, Emission_Color=rgb(colour), Emission_Strength=strength, Coat_Weight=.4)

def blur():
    m = material('Mat_Prop_Blur'); t = Tree(m); uv = t.add('ShaderNodeVectorMath', operation='SUBTRACT', inputs={0: t.add('ShaderNodeUVMap', uv_map='UVMap').outputs[0], 1: (.5, .5, 0)}).outputs[0]
    r = t.math('MULTIPLY', t.add('ShaderNodeVectorMath', operation='LENGTH', inputs={0: uv}).outputs['Value'], 2.0); s = t.add('ShaderNodeSeparateXYZ', inputs={0: uv})
    lobes = t.ramp(t.math('COSINE', t.math('MULTIPLY', t.math('ARCTAN2', s.outputs[1], s.outputs[0]), 6.0)), -.6, 1.0, .35, 1.0)
    a = t.math('MULTIPLY', t.math('MULTIPLY', t.ramp(r, .14, .3), t.ramp(r, 1.0, .975)), t.math('MULTIPLY', lobes, .30))
    tip = t.math('MULTIPLY', t.ramp(r, .925, .94), t.ramp(r, 1.0, .985))
    t.bsdf(Base_Color=t.mix(tip, rgb('#1d1f24'), rgb('#e8b020')), Roughness=.6, Alpha=a); m.blend_method = 'BLEND'

def build_materials():
    paint()
    simple('Mat_Exhaust_Soot', rgb('#1b1816'), (.78, .92), .15, 14.0, .5, use_albedo=True, bump=.0012)
    simple('Mat_DeIce_Boot', rgb('#17181b'), .55, 0.0, 9.0, .3, bump=.0005, Sheen_Weight=.08)
    simple('Mat_Chrome_Strut', rgb('#d6d8dc'), .14, 1.0, 40.0, .06, bump=0)
    simple('Mat_Gear_Metal', rgb('#b9bcc1'), (.32, .5), .75, 26.0, .55, use_albedo=True)
    simple('Mat_Rubber', rgb('#1c1c1d'), (.74, .9), 0.0, 18.0, .4, bump=.0006)
    simple('Mat_Prop_Blade', rgb('#202227'), (.34, .5), 0.0, 20.0, .3, use_albedo=True, Coat_Weight=.15)
    glass(); blur()
    lamp('Mat_Lamp', '#fff2da', 3.0); lamp('Mat_Nav_Red', '#ff2418', 14.0); lamp('Mat_Nav_Green', '#18ff6a', 12.0)
    lamp('Mat_Beacon', '#ff1c10', 10.0); lamp('Mat_Beacon_Belly', '#ff1c10', 10.0); lamp('Mat_Strobe_Tail', '#ffffff', 5.0)

def assign():
    known = {m.name for m in bpy.data.materials if m.name.startswith('Mat_')}; n = 0
    pick = lambda *names: next(mat for rx, mat in RULES if any(re.search(rx, s, re.I) for s in names if s))
    for o in bpy.data.objects:
        if o.type != 'MESH' or o.name.startswith('RIG_'): continue
        if not o.data.materials: o.data.materials.append(None)
        for i, m in enumerate(o.data.materials):
            if m and m.name in known: continue
            o.data.materials[i] = material(pick(m.name if m else '', o.name)); n += 1
    return n

# ---------------------------------------------------------------- light
def collection(name):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(c)
    for o in list(c.objects): bpy.data.objects.remove(o, do_unlink=True)
    return c
def ground_z():
    r = next((o for o in bpy.data.objects if 'ground_z' in o), None)
    if r: return r['ground_z']
    z = [(o.matrix_world @ v.co).z for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith('RIG_') for v in o.data.vertices]; return min(z) if z else 0
SUN_EL, SUN_AZ = math.radians(8.5), math.radians(-128)  # low and ahead of the left wing
def rig(haze=True, apron=False):
    c = collection('RIG_GoldenHour'); s = bpy.context.scene
    def light(name, kind, loc, aim, colour, energy, **k):
        d = bpy.data.lights.get(name) or bpy.data.lights.new(name, kind); d.color = rgb(colour)[:3]; d.energy = energy
        for a, v in k.items(): setattr(d, a, v)
        o = bpy.data.objects.new(name, d); c.objects.link(o); o.location = loc; from mathutils import Vector; o.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o
    d = (math.cos(SUN_AZ) * math.cos(SUN_EL) * -60, math.sin(SUN_AZ) * math.cos(SUN_EL) * 60, math.sin(SUN_EL) * 60)
    d = (abs(d[0]), d[1], d[2])
    light('RIG_Sun_Key', 'SUN', d, (0, 0, 0), '#ffb56b', 5.2, angle=math.radians(.9))
    light('RIG_Sky_Fill', 'AREA', (-8, 26, 22), (0, 0, 0), '#9dc3ff', 700, size=30).visible_glossy = False
    light('RIG_Rim', 'AREA', (-26, -14, 9), (-6, 0, 2), '#ffc890', 500, size=10).visible_glossy = False  # shapes the tail without a hot reflection
    w = bpy.data.worlds.get('RIG_World') or bpy.data.worlds.new('RIG_World'); s.world = w; t = Tree(w)
    sky = t.add('ShaderNodeTexSky', 'RIG_Sky', sky_type='NISHITA', sun_disc=False, sun_elevation=SUN_EL, sun_rotation=math.atan2(d[0], d[1]), altitude=1400, air_density=1.1, dust_density=1.6, ozone_density=1.8)
    bg = t.add('ShaderNodeBackground', inputs={'Color': sky.outputs[0], 'Strength': .42}); o = t.add('ShaderNodeOutputWorld'); t.t.links.new(bg.outputs[0], o.inputs['Surface'])
    def box(name, size, loc, mat):
        bpy.ops.mesh.primitive_cube_add(size=1, location=loc); o = bpy.context.object; o.name = o.data.name = name; o.scale = size
        for q in list(o.users_collection): q.objects.unlink(o)
        c.objects.link(o); o.data.materials.append(mat); return o
    g = ground_z()
    if haze:  # thin valley haze so the low sun reads in the air
        m = material('RIG_Haze'); t = Tree(m); v = t.add('ShaderNodeVolumePrincipled', inputs={'Color': rgb('#ffe2c4'), 'Density': .0016, 'Anisotropy': .55}); o = t.add('ShaderNodeOutputMaterial'); t.t.links.new(v.outputs[0], o.inputs['Volume']); h = box('RIG_Haze', (220, 220, 24), (0, 0, g + 12.02), m); h.display_type = 'WIRE'
    if apron:
        m = material('RIG_Apron'); t = Tree(m); p = t.add('ShaderNodeTexCoord').outputs['Object']; p = t.add('ShaderNodeMapping', inputs={'Vector': p, 'Scale': (400, 400, 1)}).outputs[0]
        n1, n2, n3 = t.noise(p, .16), t.noise(p, 1.3, 8), t.noise(p, 60.0, 3)
        col = t.mix(t.ramp(n3, .35, .7), rgb('#4a4a4b'), rgb('#7b7975')); col = t.mix(t.ramp(n1, .4, .65, 0, .55), col, rgb('#38383a')); wet = t.math('MULTIPLY', t.ramp(n2, .5, .72), t.ramp(n1, .45, .7))
        b = t.bsdf(Base_Color=t.mix(t.math('MULTIPLY', wet, .55), col, rgb('#232427')), Roughness=t.ramp(wet, 0, 1, .82, .26)); t.set(b.inputs['Normal'], t.add('ShaderNodeBump', inputs={'Strength': .35, 'Distance': .004, 'Height': n3}).outputs[0]); box('RIG_Apron', (400, 400, .1), (0, 0, g - .05), m)

def cycles(samples=96):
    s = bpy.context.scene; s.render.engine = 'CYCLES'; c = s.cycles; gpu = None
    try:
        p = bpy.context.preferences.addons['cycles'].preferences
        for kind in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
            try: p.compute_device_type = kind
            except TypeError: continue
            p.get_devices(); on = [d for d in p.devices if d.type == kind]
            if on:
                for d in p.devices: d.use = d.type == kind
                gpu = kind + ': ' + ', '.join(d.name for d in on); break
    except KeyError: pass
    c.device = 'GPU' if gpu else 'CPU'
    c.samples, c.use_adaptive_sampling, c.adaptive_threshold, c.use_denoising = samples, True, .02, True
    c.max_bounces, c.glossy_bounces, c.transmission_bounces, c.volume_bounces, c.sample_clamp_indirect, c.blur_glossy = 8, 4, 6, 1, 6.0, .6
    v = s.view_settings; s.display_settings.display_device = 'sRGB'; v.view_transform = 'AgX'
    for look in ('AgX - Medium High Contrast', 'Medium High Contrast'):
        try: v.look = look; break
        except TypeError: pass
    v.exposure, v.gamma = 0.0, 1.0
    return gpu or 'CPU (no supported GPU found)', v.look

CAMS = {'hero': ((23, -21, -.9), (1.6, 0, .35), 42), 'tail': ((-29, -15, 3.5), (-7, 0, 1.6), 50), 'gear': ((6.5, -7.5, -1.7), (.6, -1.4, -1.0), 40), 'top': ((14, -20, 15), (0, 0, 0), 40), 'nose': ((17.5, -6.0, .3), (9.0, -.3, .2), 55), 'side': ((0, -46, .6), (-1, 0, 1.0), 60)}
def camera(name):
    from mathutils import Vector
    d = bpy.data.cameras.get('RIG_Camera') or bpy.data.cameras.new('RIG_Camera'); o = bpy.data.objects.get('RIG_Camera') or bpy.data.objects.new('RIG_Camera', d)
    if o.name not in bpy.data.collections['RIG_GoldenHour'].objects: bpy.data.collections['RIG_GoldenHour'].objects.link(o)
    a, b, f = CAMS[name]; o.location = a; o.rotation_euler = (Vector(b) - Vector(a)).to_track_quat('-Z', 'Y').to_euler(); d.lens = f; d.clip_end = 5000; d.dof.use_dof = False; bpy.context.scene.camera = o

def blades(idle=True):
    """Show crisp blades at idle, the blur discs at power."""
    for o in bpy.data.objects:
        if re.fullmatch(r'Prop_(Left|Right)_Blur', o.name): o.hide_render = o.hide_viewport = idle
        if re.fullmatch(r'Prop_(Left|Right)_Blades', o.name): o.hide_render = o.hide_viewport = not idle

def validate():
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith('RIG_')]
    r = {'meshes': len(meshes), 'uv_maps': {o.name: [u.name for u in o.data.uv_layers] for o in meshes}, 'no_uv': [o.name for o in meshes if not o.data.uv_layers], 'materials': {o.name: [m.name if m else None for m in o.data.materials] for o in meshes},
         'missing_images': [bpy.path.abspath(i.filepath) for i in bpy.data.images if i.source == 'FILE' and not i.packed_file and not os.path.exists(bpy.path.abspath(i.filepath))] + [p for p in (ALBEDO, RELIEF) if not os.path.exists(p)],
         'triangles': sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)}
    print('\n==== ATR 72-600 lookdev report ====')
    print('Meshes: %d   Triangles: %s' % (r['meshes'], format(r['triangles'], ',')))
    for n, u in r['uv_maps'].items(): print('  %-20s UV: %-18s %s' % (n, ', '.join(u) or 'NONE', ', '.join(map(str, r['materials'][n]))))
    print('Meshes without UVs:', ', '.join(r['no_uv']) or 'none'); print('Missing images:', *(r['missing_images'] or ['none'])); print('===================================\n'); return r

def main():
    build_materials(); n = assign(); rig('--no-haze' not in ARGS, '--apron' in ARGS); dev, look = cycles(int(arg('--samples', 96))); camera(arg('--cam', 'hero')); blades('--power' not in ARGS); r = validate()
    print('Slots newly assigned:', n, '| Cycles device:', dev, '| View: AgX,', look)
    if arg('--save'): bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(arg('--save')), compress=True)
    if arg('--render'):
        s = bpy.context.scene; s.render.resolution_x, s.render.resolution_y = (int(v) for v in arg('--size', '1600x900').split('x')); s.render.filepath = os.path.abspath(arg('--render')); bpy.ops.render.render(write_still=True)
    return r
if __name__ == '__main__': main()
