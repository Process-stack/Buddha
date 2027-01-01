"""render_hero.py: the aircraft for the opening film. Golden hour, seen from ahead of the left wing, banking gently.

    blender -b atr72_lookdev.blend -P render_hero.py -- [--samples 64] [--width 2400]
Then:  python compose_hero.py     (numpy, Pillow, scipy, ffmpeg)"""
import bpy, math, os, sys
from mathutils import Vector
A = sys.argv[sys.argv.index('--') + 1:]; arg = lambda k, d: type(d)(A[A.index(k) + 1]) if k in A else d; HERE = os.path.dirname(os.path.abspath(__file__)); OUT = arg('--out', os.path.join(HERE, 'hero')); os.makedirs(OUT, exist_ok=True)
S = bpy.context.scene; S.render.engine = 'CYCLES'; c = S.cycles; c.samples = arg('--samples', 64); c.use_denoising = True; c.use_adaptive_sampling = True; c.adaptive_threshold = .02; c.max_bounces = 6; S.render.film_transparent = True; c.film_transparent_glass = False
i = S.render.image_settings; i.file_format = 'OPEN_EXR'; i.color_mode = 'RGBA'; i.color_depth = '16'; S.view_settings.view_transform = 'Raw'; S.view_settings.look = 'None'; S.view_settings.exposure = 0
for o in list(bpy.data.objects):
    if o.name.startswith('RIG_') or o.type in ('LIGHT', 'CAMERA'): bpy.data.objects.remove(o)
lin = lambda h: [((v / 255 + .055) / 1.055) ** 2.4 for v in bytes.fromhex(h)]
SUN = Vector((-.62, .74, .25)).normalized()   # behind the tail on the right of the picture, far enough round to rake along the cabin side
w = bpy.data.worlds.new('Golden'); S.world = w; w.use_nodes = True; n, l = w.node_tree.nodes, w.node_tree.links; bg = n['Background']; tc = n.new('ShaderNodeTexCoord'); sep = n.new('ShaderNodeSeparateXYZ'); l.new(tc.outputs['Generated'], sep.inputs[0]); mp = n.new('ShaderNodeMapRange'); mp.inputs['From Min'].default_value = -1; l.new(sep.outputs[2], mp.inputs[0]); r = n.new('ShaderNodeValToRGB'); l.new(mp.outputs[0], r.inputs[0])
e = r.color_ramp.elements; stops = ((0, 'a98f86', .30), (.40, 'd9b394', .42), (.497, 'f0c592', .62), (.52, 'ffd59a', .80), (.62, 'cdbfb6', .52), (1, '6f88b4', .34)); e[0].position = 0; e[1].position = 1
while len(e) < len(stops): e.new(.5)
for q, (p, h, k) in zip(e, stops): q.position = p; q.color = (*[v * k for v in lin(h)], 1)
dot = n.new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'; dot.inputs[1].default_value = SUN; nm = n.new('ShaderNodeVectorMath'); nm.operation = 'NORMALIZE'; l.new(tc.outputs['Generated'], nm.inputs[0]); l.new(nm.outputs[0], dot.inputs[0]); mx = n.new('ShaderNodeMath'); mx.operation = 'MAXIMUM'; mx.inputs[1].default_value = 0; l.new(dot.outputs['Value'], mx.inputs[0]); pw = n.new('ShaderNodeMath'); pw.operation = 'POWER'; pw.inputs[1].default_value = 7; l.new(mx.outputs[0], pw.inputs[0])
gl = n.new('ShaderNodeVectorMath'); gl.operation = 'SCALE'; gl.inputs[0].default_value = [v * 1.5 for v in lin('ffb566')]; l.new(pw.outputs[0], gl.inputs['Scale']); ad = n.new('ShaderNodeVectorMath'); ad.operation = 'ADD'; l.new(r.outputs[0], ad.inputs[0]); l.new(gl.outputs[0], ad.inputs[1]); l.new(ad.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 1
def sun(d, col, power, angle): L = bpy.data.lights.new('Sun', 'SUN'); L.energy = power; L.color = lin(col); L.angle = angle; o = bpy.data.objects.new('Sun', L); S.collection.objects.link(o); o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
sun(SUN, 'ffbe78', 5.2, .03); sun(Vector((.55, .75, .55)), 'dfe6f5', .55, 1.2)   # low sun, and the soft light of the open sky behind the camera
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); S.collection.objects.link(cam); S.camera = cam; cam.data.clip_end = 2000
for q in ('Gear_Front', 'Gear_Left', 'Gear_Right', 'Prop_Left_Blur', 'Prop_Right_Blur'): bpy.data.objects[q].hide_render = True
root = bpy.data.objects['ATR72']; root.rotation_mode = 'XYZ'; root.rotation_euler = (math.radians(arg('--roll', -2.5)), math.radians(-1.5), 0)
a, b = Vector((27, 38.5, 4.9)), Vector((-.4, 0, .9)); cam.location = a; cam.rotation_euler = (b - a).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = 53; W = arg('--width', 2400); S.render.resolution_x, S.render.resolution_y = W, round(W * .46)
for m in bpy.data.materials:   # cabin lamps are lit, but this is daylight
    if m.name == 'Mat_Cabin_Glass' and m.use_nodes:
        for q in m.node_tree.nodes:
            if q.type == 'BSDF_PRINCIPLED' and not q.inputs['Emission Strength'].is_linked: q.inputs['Emission Strength'].default_value *= .25
# real motion blur on real blades: 45 degrees a frame, so the pattern repeats every four frames
S.render.use_motion_blur = True; S.render.motion_blur_shutter = arg('--shutter', .5); S.frame_start = 1; N = arg('--frames', 4)
for q in ('Prop_Left_Blades', 'Prop_Right_Blades'):
    o = bpy.data.objects[q]; o.hide_render = o.hide_viewport = False; o.rotation_mode = 'XYZ'
    for f in (0, 24): o.rotation_euler.x = math.radians(-45 * f + (20 if 'Left' in q else 0)); o.keyframe_insert('rotation_euler', index=0, frame=f)
    for v in o.animation_data.action.fcurves:
        v.extrapolation = 'LINEAR'
        for k in v.keyframe_points: k.interpolation = 'LINEAR'
    o.cycles.use_deform_motion = True; o.cycles.motion_steps = 7
bpy.context.view_layer.update()
from bpy_extras.object_utils import world_to_camera_view as W2C
import json
S.frame_set(1); boxes = []
for q in ('Prop_Left_Blades', 'Prop_Right_Blades'): c0 = bpy.data.objects[q].matrix_world.translation; p = [W2C(S, cam, c0 + root.matrix_world.to_3x3() @ Vector((x, 2.05 * math.cos(t), 2.05 * math.sin(t)))) for t in [k * .4 for k in range(16)] for x in (-.5, .9)]; boxes.append([min(v.x for v in p) - .004, max(v.x for v in p) + .004, min(v.y for v in p) - .008, max(v.y for v in p) + .008])
json.dump(boxes, open(os.path.join(OUT, 'props.json'), 'w'))
for f in range(1, N + 1):
    S.frame_set(f)
    for j, bx in enumerate([None] if f == 1 else boxes):   # only the propellers change after the first frame
        S.render.use_border = bx is not None; S.render.use_crop_to_border = False
        if bx: S.render.border_min_x, S.render.border_max_x, S.render.border_min_y, S.render.border_max_y = bx
        S.render.filepath = os.path.join(OUT, 'plane_%02d%s.exr' % (f, '' if bx is None else '_%d' % j)); bpy.ops.render.render(write_still=True)
