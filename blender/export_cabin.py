"""export_cabin.py: denoises the cabin light bake and writes ../public/models/cabin.glb (run after build_cabin.py --bake).

    blender -b cabin_baked.blend -P export_cabin.py -- [--light cabin_light.npy] [--size 4096]"""
import bpy, os, sys
import numpy as np
A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; arg = lambda k, d: type(d)(A[A.index(k) + 1]) if k in A else d
HERE = os.path.dirname(os.path.abspath(__file__)); L = np.load(arg('--light', '/tmp/cabin_light.npy' if os.name != 'nt' else os.path.join(HERE, 'cabin_light.npy'))).astype(np.float32); n = L.shape[0]
S = bpy.context.scene; lum = np.percentile(L[L.max(-1) > 0], [50, 90, 99]); print('light levels', lum)
# denoise with Open Image Denoise through the compositor
src = bpy.data.images.new('src', n, n, float_buffer=True); src.colorspace_settings.name = 'Non-Color'; p = np.ones((n, n, 4), np.float32); p[..., :3] = L; src.pixels.foreach_set(p.ravel()); src.update()
S.use_nodes = True; t = S.node_tree; t.nodes.clear(); a = t.nodes.new('CompositorNodeImage'); a.image = src; d = t.nodes.new('CompositorNodeDenoise'); d.use_hdr = True; o = t.nodes.new('CompositorNodeComposite'); t.links.new(a.outputs[0], d.inputs[0]); t.links.new(d.outputs[0], o.inputs[0])
S.render.resolution_x = S.render.resolution_y = n; S.render.resolution_percentage = 100; S.render.engine = 'BLENDER_WORKBENCH'; S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_depth = '16'; out = os.path.join(bpy.app.tempdir, 'dn.exr'); S.render.filepath = out
if not S.camera: c = bpy.data.objects.new('C', bpy.data.cameras.new('C')); S.collection.objects.link(c); S.camera = c
bpy.ops.render.render(write_still=True); r = bpy.data.images.load(out); q = np.empty(n * n * 4, np.float32); r.pixels.foreach_get(q); D = q.reshape(n, n, 4)[..., :3]
# hold highlights gently, store as sRGB
k = .62 / lum[1]; D = np.maximum(D * k, 0); g = D @ np.array([.2126, .7152, .0722], np.float32); D = np.maximum(g[..., None] + (D - g[..., None]) * .80, 0) ** .95;  # calmer colour, open shadows
D = np.maximum(D, 0); D = np.where(D > .6, .6 + .4 * (1 - np.exp(-(D - .6) / .5)), D); s = np.where(D <= .0031308, D * 12.92, 1.055 * np.power(np.maximum(D, 1e-6), 1 / 2.4) - .055)
im = bpy.data.images.new('cabin', n, n); im.colorspace_settings.name = 'sRGB'; p[..., :3] = s; im.pixels.foreach_set(p.ravel()); im.update(); im.filepath_raw = os.path.join(bpy.app.tempdir, 'cabin.png'); im.file_format = 'PNG'; im.save(); im.colorspace_settings.name = 'sRGB'
ob = bpy.data.objects['Cabin']; me = ob.data; m = bpy.data.materials.new('Cabin_Light'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); e = nt.nodes.new('ShaderNodeBsdfPrincipled'); ou = nt.nodes.new('ShaderNodeOutputMaterial'); x = nt.nodes.new('ShaderNodeTexImage'); x.image = im; nt.links.new(e.outputs[0], ou.inputs[0]); nt.links.new(x.outputs[0], e.inputs['Emission Color']); e.inputs['Emission Strength'].default_value = 1; e.inputs['Base Color'].default_value = (0, 0, 0, 1)
me.materials.clear(); me.materials.append(m); me.polygons.foreach_set('material_index', np.zeros(len(me.polygons), np.int32))
for u in [u.name for u in me.uv_layers if u.name != 'Light']: me.uv_layers.remove(me.uv_layers[u])
for z in bpy.data.objects: z.select_set(z is ob)
f = arg('--out', os.path.join(HERE, '..', 'public', 'models', 'cabin.glb')); bpy.ops.export_scene.gltf(filepath=f, export_format='GLB', use_selection=True, export_yup=True, export_image_format='WEBP', export_image_quality=88, export_draco_mesh_compression_enable=True, export_draco_position_quantization=14, export_draco_normal_quantization=8, export_draco_texcoord_quantization=14, export_animations=False)
print('cabin.glb %.2f MB' % (os.path.getsize(f) / 1e6))
