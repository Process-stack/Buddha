"""render_sky_hdr.py: a 360 degree golden-hour view from the apron at Pokhara airport, for reflections and fill light.

    blender -b -P render_sky_hdr.py -- [--width 1024] [--samples 64]

Writes ../public/hdri/himalaya_golden.hdr. The image centre faces east, which is how three.js reads it.
The sun disc is left out because the site adds the sun as its own light."""
import bpy, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import nepal_terrain as nt
A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; arg = lambda k, d: type(d)(A[A.index(k) + 1]) if k in A else d
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; S.render.engine = 'CYCLES'; S.cycles.samples = arg('--samples', 64); S.cycles.use_denoising = True
az, el = nt.SUNS['golden']; EX = 1.15
CAP = 2.6  # holds back the glare around the sun, so glossy paint keeps its colour
w = bpy.data.worlds.new('W'); S.world = w; w.use_nodes = True; t = w.node_tree; bg = t.nodes['Background']; sky = t.nodes.new('ShaderNodeTexSky'); sky.sky_type = 'NISHITA'; sky.sun_disc = False; sky.sun_elevation = el; d = nt.sun_dir('golden'); sky.sun_rotation = math.atan2(d[0], d[1]); sky.altitude = 900; sky.dust_density = 1.6; sky.ozone_density = 1.6; cap = t.nodes.new('ShaderNodeVectorMath'); cap.operation = 'MINIMUM'; cap.inputs[1].default_value = (CAP, CAP * .86, CAP * .70); t.links.new(sky.outputs[0], cap.inputs[0]); t.links.new(cap.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = .30
sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN')); S.collection.objects.link(sun); from mathutils import Vector; sun.rotation_euler = Vector(d).to_track_quat('Z', 'Y').to_euler(); sun.data.energy = 3.0; sun.data.color = (1, .62, .34); sun.data.angle = .012
m = bpy.data.materials.new('Land'); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = .9; g = t.nodes.new('ShaderNodeNewGeometry'); s = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(g.outputs['Position'], s.inputs[0]); n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 1.5; n.inputs['Detail'].default_value = 8; t.links.new(g.outputs['Position'], n.inputs['Vector'])
add = t.nodes.new('ShaderNodeMath'); add.operation = 'MULTIPLY_ADD'; t.links.new(n.outputs[0], add.inputs[0]); add.inputs[1].default_value = 1.4; t.links.new(s.outputs[2], add.inputs[2]); div = t.nodes.new('ShaderNodeMath'); div.operation = 'DIVIDE'; t.links.new(add.outputs[0], div.inputs[0]); div.inputs[1].default_value = 10; r = t.nodes.new('ShaderNodeValToRGB'); t.links.new(div.outputs[0], r.inputs[0]); t.links.new(r.outputs[0], b.inputs['Base Color'])
e = r.color_ramp.elements; e[0].position, e[0].color = .15, (.05, .075, .035, 1); e[1].position, e[1].color = .66, (.8, .84, .9, 1); q = e.new(.45); q.color = (.10, .10, .06, 1); q = e.new(.6); q.color = (.16, .14, .13, 1)
B0 = nt.META['annapurna']['bbox']
for name, step, hole in (('nepal', 2, (B0[0] + .01, B0[1] + .01, B0[2] - .01, B0[3] - .01)), ('annapurna', 2, None)): o = nt.mesh(name, EX, step, 0, hole); o.data.materials.append(m)
x, y = nt.at(28.1848, 84.0144); G = nt.grid('annapurna'); M = nt.META['annapurna']; B = M['bbox']; z = float(G[int((B[3] - 28.1848) / (B[3] - B[1]) * M['h']), int((84.0144 - B[0]) / (B[2] - B[0]) * M['w'])]) / 1000 * EX
bpy.ops.mesh.primitive_circle_add(vertices=96, radius=1.4, fill_type='NGON', location=(x, y, z + .035)); a = bpy.data.materials.new('Apron'); a.use_nodes = True; a.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.11, .11, .115, 1); a.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .8; bpy.context.object.data.materials.append(a)
c = bpy.data.cameras.new('C'); c.type = 'PANO'; c.panorama_type = 'EQUIRECTANGULAR'; c.clip_start = .0001; c.clip_end = 5000; o = bpy.data.objects.new('C', c); S.collection.objects.link(o); o.location = (x, y, z + .039); o.rotation_euler = (math.pi / 2, 0, -math.pi / 2); S.camera = o
W = arg('--width', 1024); S.render.resolution_x, S.render.resolution_y = W, W // 2; S.render.image_settings.file_format = 'HDR'; S.render.image_settings.color_mode = 'RGB'; S.view_settings.view_transform = 'Standard'; S.render.filepath = os.path.join(nt.HERE, '..', 'public', 'hdri', 'himalaya_golden.hdr'); bpy.ops.render.render(write_still=True)
if '--preview' in A: S.render.image_settings.file_format = 'PNG'; S.view_settings.view_transform = 'AgX'; bpy.data.images['Render Result'].save_render(A[A.index('--preview') + 1])
