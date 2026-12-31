"""Reads public/terrain/*.bin (Copernicus elevation) and builds Blender meshes. 1 unit = 1 km, x east, y north."""
import bpy, gzip, json, math, os
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); DATA = os.path.join(HERE, '..', 'public', 'terrain')
LON0, LAT0, KX, KY = 85.36, 27.7, 98.29, 110.85
META = json.load(open(os.path.join(DATA, 'meta.json')))
def grid(name):
    m = META[name]; w, h = m['w'], m['h']; b = np.frombuffer(gzip.decompress(open(os.path.join(DATA, name + '.bin'), 'rb').read()), np.uint8); n = w * h
    z = b[:n].astype(np.int32) | b[n:].astype(np.int32) << 8; d = (z >> 1) ^ -(z & 1)
    return np.cumsum(np.cumsum(d.reshape(h, w), 0), 1).astype(np.float32) * m['step'] + m['min']          # metres, row 0 = north
def mesh(name, exag=1.0, step=1, drop=0.0, hole=None):
    """hole: (west, south, east, north) to leave out, where a finer block takes over"""
    m = META[name]; a = grid(name)[::step, ::step] / 1000 * exag - drop; h, w = a.shape; W, S, E, N = m['bbox']
    X, Y = np.meshgrid((np.linspace(W, E, w) - LON0) * KX, (np.linspace(N, S, h) - LAT0) * KY); co = np.stack([X, Y, a], -1).reshape(-1, 3)
    i = np.arange(w * h).reshape(h, w); q = np.stack([i[1:, :-1], i[1:, 1:], i[:-1, 1:], i[:-1, :-1]], -1).reshape(-1, 4)
    if hole:
        cx, cy = X.ravel()[q].mean(1) / KX + LON0, Y.ravel()[q].mean(1) / KY + LAT0; q = q[~((cx > hole[0]) & (cx < hole[2]) & (cy > hole[1]) & (cy < hole[3]))]
    me = bpy.data.meshes.new('Terrain_' + name); me.vertices.add(len(co)); me.vertices.foreach_set('co', co.ravel()); me.loops.add(q.size); me.loops.foreach_set('vertex_index', q.ravel()); me.polygons.add(len(q)); me.polygons.foreach_set('loop_start', np.arange(0, q.size, 4)); me.update(calc_edges=True)
    uv = np.stack(np.meshgrid(np.linspace(0, 1, w), np.linspace(1, 0, h)), -1).reshape(-1, 2)[q.ravel()]; me.uv_layers.new(name='UVMap').data.foreach_set('uv', uv.ravel().astype(np.float32)); me.shade_smooth()
    o = bpy.data.objects.new('Terrain_' + name, me); bpy.context.scene.collection.objects.link(o); return o
def at(lat, lon): return (lon - LON0) * KX, (lat - LAT0) * KY
# sunlight used on the site: azimuth from south towards east, elevation (radians)
SUNS = {'golden': (1.0, .24), 'morning': (1.3, .36)}
def sun_dir(k): a, e = SUNS[k]; return (math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))
