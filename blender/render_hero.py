"""render_hero.py: the aircraft for the opening film. The ATR 72-600 climbing past soft white cloud on a pale sky.

    blender -b atr72_lookdev.blend -P render_hero.py -- [--samples 40]
Then:  python compose_hero.py     (numpy, Pillow, scipy, ffmpeg)"""
import bpy, bmesh, math, os, random, sys
from mathutils import Vector, noise
A = sys.argv[sys.argv.index('--') + 1:]; HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'hero'); os.makedirs(OUT, exist_ok=True); SPP = int(A[A.index('--samples') + 1]) if '--samples' in A else 32
S = bpy.context.scene; S.render.engine = 'CYCLES'; S.cycles.samples = SPP; S.cycles.use_denoising = True; S.cycles.use_adaptive_sampling = True; S.cycles.adaptive_threshold = .03; S.render.film_transparent = True; S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA'; S.view_settings.view_transform = 'AgX'; S.view_settings.look = 'AgX - Medium High Contrast'; S.cycles.max_bounces = 6
for o in list(bpy.data.objects):
    if o.name.startswith('RIG_'): bpy.data.objects.remove(o)
w = bpy.data.worlds.new('Pale'); S.world = w; w.use_nodes = True; t = w.node_tree; bg = t.nodes['Background']; bg.inputs[1].default_value = 1.15; g = t.nodes.new('ShaderNodeTexCoord'); s = t.nodes.new('ShaderNodeSeparateXYZ'); r = t.nodes.new('ShaderNodeValToRGB'); t.links.new(g.outputs['Generated'], s.inputs[0]); m = t.nodes.new('ShaderNodeMapRange'); m.inputs['From Min'].default_value = -1; t.links.new(s.outputs[2], m.inputs[0]); t.links.new(m.outputs[0], r.inputs[0]); t.links.new(r.outputs[0], bg.inputs[0]); e = r.color_ramp.elements; e[0].color, e[0].position = (.42, .45, .52, 1), .25; e[1].color, e[1].position = (.95, .96, 1, 1), .75
def light(kind, energy, loc, aim, col=(1, 1, 1), **k):
    d = bpy.data.lights.new('L', kind); d.energy = energy; d.color = col; [setattr(d, a, v) for a, v in k.items()]; o = bpy.data.objects.new('L', d); S.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); S.collection.objects.link(cam); S.camera = cam; cam.data.clip_end = 2000
def look(a, b, lens): cam.location = a; cam.rotation_euler = (Vector(b) - Vector(a)).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = lens
S.view_settings.exposure = .25; light('SUN', 3.6, (10, -30, 34), (0, 0, 0), (1, .95, .88), angle=.03); light('AREA', 2600, (-6, -26, -16), (0, 0, 0), (.80, .88, 1), size=26)
for n in ('Gear_Front', 'Gear_Left', 'Gear_Right', 'Prop_Left_Blur', 'Prop_Right_Blur'): bpy.data.objects[n].hide_render = True
root = bpy.data.objects['ATR72']; root.rotation_euler = (math.radians(4), math.radians(-11), 0); look((9.5, -44, -4.5), (.2, 0, .9), 50); S.render.resolution_x, S.render.resolution_y = 1920, 760
# real motion blur on real blades: 45 degrees a frame, so the pattern repeats every four frames
S.render.use_motion_blur = True; S.render.motion_blur_shutter = .95; S.frame_start = 1; N = 4
for n in ('Prop_Left_Blades', 'Prop_Right_Blades'):
    o = bpy.data.objects[n]; o.hide_render = o.hide_viewport = False; o.rotation_mode = 'XYZ'
    for f in (0, 24): o.rotation_euler.x = math.radians(-45 * f); o.keyframe_insert('rotation_euler', index=0, frame=f)
    for c in o.animation_data.action.fcurves:
        c.extrapolation = 'LINEAR'
        for k in c.keyframe_points: k.interpolation = 'LINEAR'
    o.cycles.use_deform_motion = True; o.cycles.motion_steps = 7
for f in range(1, N + 1):
    S.frame_set(f); S.render.use_border = f > 1; S.render.use_crop_to_border = False  # only the propellers change after the first frame
    S.render.border_min_x, S.render.border_max_x, S.render.border_min_y, S.render.border_max_y = .54, .70, .34, 1.0
    S.render.filepath = os.path.join(OUT, 'plane_%02d.png' % f); bpy.ops.render.render(write_still=True)
