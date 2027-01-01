"""everest_views.py: Cycles renders of the Everest range from points along the flight.

    python everest_views.py --view 20 --part 0 [--ppd 40] [--samples 24]      (Python with bpy 4.5, or blender -b -P ... --)

Needs mesh_<view>_<part>.npz from everest_mesh.py (see make_everest.sh). Each picture is a piece of an equirectangular panorama facing north,
in scene light and without haze; pack_everest.py adds the same air as the site and saves it for the web."""
import bpy, math, os, sys, time
import numpy as np
A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
arg = lambda k, d: type(d)(A[A.index(k) + 1]) if k in A else d
TMP = arg('--tmp', '/tmp/everest'); v = arg('--view', 20); part = arg('--part', 0); PPD = arg('--ppd', 40.); SPP = arg('--samples', 24); m = np.load(f'{TMP}/mesh_{v}_{part}.npz'); t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene

def mesh(name, P, C, mat, cut=None):
    n, w = P.shape[:2]; me = bpy.data.meshes.new(name); i = np.arange(n * w, dtype=np.int32).reshape(n, w); q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    if cut is not None: q = q[~cut[:-1, :-1].ravel()]
    me.vertices.add(n * w); me.vertices.foreach_set('co', (P * .001).ravel().astype(np.float32)); me.loops.add(q.size); me.loops.foreach_set('vertex_index', q.ravel()); me.polygons.add(len(q)); me.polygons.foreach_set('loop_start', np.arange(0, q.size, 4, dtype=np.int32))
    me.update(calc_edges=False); a = me.attributes.new('Col', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', C.ravel().astype(np.float32)); me.shade_smooth() if hasattr(me, 'shade_smooth') else None; me.materials.append(mat); o = bpy.data.objects.new(name, me); S.collection.objects.link(o); return o

mat = bpy.data.materials.new('Mountain'); mat.use_nodes = True; N, L = mat.node_tree.nodes, mat.node_tree.links; N.clear(); out = N.new('ShaderNodeOutputMaterial'); at = N.new('ShaderNodeAttribute'); at.attribute_name = 'Col'
rock = N.new('ShaderNodeBsdfDiffuse'); rock.inputs['Roughness'].default_value = .6; snow = N.new('ShaderNodeBsdfPrincipled'); snow.inputs['Roughness'].default_value = .55; snow.inputs['Specular IOR Level'].default_value = .25; mix = N.new('ShaderNodeMixShader')
L.new(at.outputs['Color'], rock.inputs['Color']); L.new(at.outputs['Color'], snow.inputs['Base Color']); L.new(at.outputs['Alpha'], mix.inputs[0]); L.new(rock.outputs[0], mix.inputs[1]); L.new(snow.outputs[0], mix.inputs[2]); L.new(mix.outputs[0], out.inputs[0])
mesh('Fan', m['P'], m['C'], mat); lo0, lo1, la0, la1 = [float(x) for x in m['span']]; Q = m['Pw']; mid = (lo0 + lo1) / 2; a = (np.arctan2(Q[..., 0], Q[..., 1]) - mid + math.pi) % (2 * math.pi) - math.pi + mid; r_ = np.hypot(Q[..., 0], Q[..., 1])
mesh('Around', Q, m['Cw'], mat, (a > lo0 - 250 / np.maximum(r_, 400)) & (a < lo1 + 50 / np.maximum(r_, 400)) & (r_ > 900)); del m, Q     # everything out of sight: it only casts shadows and bounces light

# light: the site's morning, in the same units (sun colour x diffuse colour = radiance)
lin = lambda h: np.array([((c / 255 + .055) / 1.055) ** 2.4 if c > 10 else c / 255 / 12.92 for c in bytes.fromhex(h)]); K = .27
GOLD = '--golden' in A   # low evening sun for the opening picture (hero_range.py)
az, el = (1.42, .20) if GOLD else (1.3, .36); sun = bpy.data.lights.new('Sun', 'SUN'); c = (lin('ffb872') * 6.2 if GOLD else lin('ffeeda') * 3.8) * K; sun.color = c / c.max(); sun.energy = c.max() * math.pi; sun.angle = math.radians(.6); so = bpy.data.objects.new('Sun', sun); S.collection.objects.link(so)
from mathutils import Vector
so.rotation_euler = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el))).to_track_quat('Z', 'Y').to_euler()
w = bpy.data.worlds.new('Sky'); S.world = w; w.use_nodes = True; n, l = w.node_tree.nodes, w.node_tree.links; bg = n['Background']; geo = n.new('ShaderNodeNewGeometry'); sep = n.new('ShaderNodeSeparateXYZ'); ramp = n.new('ShaderNodeValToRGB'); l.new(geo.outputs['Incoming'], sep.inputs[0]); neg = n.new('ShaderNodeMath'); neg.operation = 'MULTIPLY'; neg.inputs[1].default_value = -1; l.new(sep.outputs['Z'], neg.inputs[0]); l.new(neg.outputs[0], ramp.inputs[0]); l.new(ramp.outputs[0], bg.inputs[0])
hor, zen = (lin('ffd9ac') * 1.15 * K, lin('6f8cc0') * 1.0 * K) if GOLD else (lin('cfe0f2') * 1.35 * K, lin('1c5fb8') * 1.15 * K); ramp.color_ramp.elements[0].color = (*(hor * .8), 1); ramp.color_ramp.elements[1].color = (*(zen * 1.1), 1); e = ramp.color_ramp.elements.new(.32); e.color = (*(hor * .35 + zen * .75), 1)

cam = bpy.data.cameras.new('Eye'); co = bpy.data.objects.new('Eye', cam); S.collection.objects.link(co); S.camera = co; co.rotation_euler = (math.pi / 2, 0, 0); cam.type = 'PANO'; cam.clip_start = .01; cam.clip_end = 1000
W = round(math.degrees(lo1 - lo0) * PPD); tgt = cam.cycles if hasattr(cam, 'cycles') and hasattr(cam.cycles, 'panorama_type') else cam
tgt.panorama_type = 'EQUIRECTANGULAR'; tgt.longitude_min, tgt.longitude_max, tgt.latitude_min, tgt.latitude_max = lo0, lo1, la0, la1
r = S.render; r.engine = 'CYCLES'; r.resolution_x = W; r.resolution_y = round(W * (la1 - la0) / (lo1 - lo0)); r.film_transparent = True; r.threads_mode = 'AUTO'; r.use_persistent_data = False
cy = S.cycles; cy.device = 'CPU'; cy.samples = SPP; cy.use_adaptive_sampling = True; cy.adaptive_threshold = .02; cy.max_bounces = 3; cy.diffuse_bounces = 2; cy.glossy_bounces = 1; cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'; cy.denoising_prefilter = arg('--prefilter', 'NONE'); cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; cy.debug_use_spatial_splits = False; cy.caustics_reflective = cy.caustics_refractive = False
S.view_layers[0].use_pass_z = True; S.view_settings.view_transform = 'Raw'; im = r.image_settings; im.file_format = 'OPEN_EXR_MULTILAYER'; im.color_depth = '16'; im.exr_codec = 'DWAA'; r.filepath = f'{TMP}/view_{v}_{part}.exr'

if '--border' in A: b = [float(x) for x in arg('--border', '').split(',')]; r.use_border = True; r.use_crop_to_border = True; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = b
if '--raw' in A: cy.use_denoising = False
if '--out' in A: r.filepath = arg('--out', '')
print('scene %.0fs' % (time.time() - t0), flush=True); bpy.ops.render.render(write_still=True); print('rendered %.0fs' % (time.time() - t0), r.resolution_x, r.resolution_y, flush=True)
