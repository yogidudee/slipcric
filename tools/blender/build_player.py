"""
Builds the cricketer used by every character in the game and exports it as a skinned GLB.

Run with Blender's Python module (pip install bpy) and the MPFB2 extension (MakeHuman for
Blender, https://github.com/makehumancommunity/mpfb2) installed as a user extension:

    python tools/blender/build_player.py public/models/player.glb

Source of the human: the MakeHuman base mesh, morph targets and "game_engine" rig that ship
with MPFB2 (assets CC0). Everything else - clothing shells, boots, pads, gloves, helmet,
cap, hat - is modelled procedurally here.

The export holds one armature and one mesh per part, so the game can recolour a kit and
show or hide equipment per character:
    skin, hands, eyes, jersey, trousers, shoes, pads, gloves, helmet, grille, cap, hat
"""
import math
import sys

import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

OUT = sys.argv[-1] if sys.argv[-1].endswith('.glb') else 'player.glb'
PREVIEW = None
for a in sys.argv:
    if a.startswith('--preview='):
        PREVIEW = a.split('=', 1)[1]

bpy.ops.preferences.addon_enable(module='bl_ext.user_default.mpfb')
from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.preferences.addon_enable(module='bl_ext.user_default.mpfb')

# ----------------------------------------------------------------------------- human
macro = {
    'gender': 1.0, 'age': 0.5, 'muscle': 0.72, 'weight': 0.48, 'proportions': 0.55, 'height': 0.6,
    'cupsize': 0.5, 'firmness': 0.5, 'race': {'asian': 0.55, 'caucasian': 0.3, 'african': 0.15},
}
body = HumanService.create_human(scale=0.1, macro_detail_dict=macro)
rig = HumanService.add_builtin_rig(body, 'game_engine')
body.name = 'skin'

def select_only(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o

# keep the body and the eyeballs, drop every other helper
keep = body.vertex_groups.new(name='keep')
gi = {g.name: g.index for g in body.vertex_groups}
wanted = {gi['body'], gi['helper-l-eye'], gi['helper-r-eye']}
keep.add([v.index for v in body.data.vertices if any(g.group in wanted and g.weight > 0.5 for g in v.groups)], 1.0, 'REPLACE')
select_only(body)
if body.data.shape_keys:
    bpy.ops.object.shape_key_remove(all=True, apply_mix=True)  # bake the morphs in
for m in list(body.modifiers):
    if m.type == 'MASK':
        m.vertex_group = 'keep'
        bpy.ops.object.modifier_apply(modifier=m.name)

BONES = [b.name for b in rig.data.bones]
gi = {g.name: g.index for g in body.vertex_groups}
bone_gi = {gi[b]: b for b in BONES if b in gi}
eye_gi = {gi['helper-l-eye'], gi['helper-r-eye']}

def dominant(v):
    best, bw = None, 0.0
    for g in v.groups:
        if g.group in bone_gi and g.weight > bw:
            best, bw = bone_gi[g.group], g.weight
    return best

def bone_t(name, p):
    b = rig.data.bones[name]
    h, t = b.head_local, b.tail_local
    d = t - h
    return (p - h).dot(d) / d.length_squared

FINGER = ('index', 'middle', 'ring', 'pinky', 'thumb')

def bone_len(name):
    b = rig.data.bones[name]
    return (b.tail_local - b.head_local).length

def bone_axis(name):
    b = rig.data.bones[name]
    return (b.tail_local - b.head_local).normalized()

DOM = [dominant(v) or 'head' for v in body.data.vertices]
IS_EYE = [any(g.group in eye_gi and g.weight > 0.5 for g in v.groups) for v in body.data.vertices]
UP = Vector((0, 0, 1))
COLLAR_N = Vector((0, -0.8, 1)).normalized()   # neckline: lower at the front than the back
COLLAR_P = Vector((0, 0, 1.512))
ARM = ('upperarm', 'lowerarm', 'hand') + FINGER
LEG = ('thigh', 'calf', 'foot', 'ball')

def side_of(d):
    return d[-1]

# Each garment is a signed distance (metres inside the garment, gradient pointing inwards).
# Faces that touch the inside are kept and their outside vertices are slid back onto the
# boundary, which gives clean hems instead of a jagged triangle edge.
def d_jersey(i, co):
    d = DOM[i]
    if d.startswith(ARM):
        up = 'upperarm_' + side_of(d)
        return (0.6 - bone_t(up, co)) * bone_len(up), -bone_axis(up)
    if d.startswith(LEG):
        return co.z - 0.87, UP
    hem = co.z - 0.87
    col = -(co - COLLAR_P).dot(COLLAR_N)
    return (hem, UP) if hem < col else (col, -COLLAR_N)

def d_trousers(i, co):
    d = DOM[i]
    if d.startswith(ARM):
        return -1.0, UP
    top = 0.94 - co.z  # ends just under the shirt hem (0.87), so the two shells never fight
    bot = co.z - 0.085
    return (top, -UP) if top < bot else (bot, UP)

def d_skin(i, co):
    d = DOM[i]
    if IS_EYE[i]:
        return -1.0, UP
    if d.startswith(ARM):
        s_ = side_of(d)
        up, lo = 'upperarm_' + s_, 'lowerarm_' + s_
        a = (bone_t(up, co) - 0.5) * bone_len(up)
        w = (0.97 - bone_t(lo, co)) * bone_len(lo)
        return (a, bone_axis(up)) if a < w else (w, -bone_axis(lo))
    if d.startswith(LEG):
        return -1.0, UP
    return (co - COLLAR_P).dot(COLLAR_N) + 0.035, COLLAR_N

def d_hands(i, co):
    d = DOM[i]
    if d.startswith(ARM):
        lo = 'lowerarm_' + side_of(d)
        return (bone_t(lo, co) - 0.9) * bone_len(lo), bone_axis(lo)
    return -1.0, UP

def d_eyes(i, co):
    return (1.0, UP) if IS_EYE[i] else (-1.0, UP)

def d_feet(i, co):
    d = DOM[i]
    return (0.115 - co.z, -UP) if d.startswith(LEG) else (-1.0, UP)

def split(name, dist):
    select_only(body)
    bpy.ops.object.duplicate()
    o = bpy.context.view_layer.objects.active
    o.name = name
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    info = {v: dist(v.index, v.co) for v in bm.verts}
    dead = [f for f in bm.faces if not any(info[v][0] > 0 for v in f.verts) or any(info[v][0] < -0.11 for v in f.verts)]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    for v in bm.verts:
        d, g = info[v]
        if d < 0:
            v.co += g * (-d)
    bm.to_mesh(o.data)
    bm.free()
    return o

def shell(o, inflate, smooth_iters, smooth_fac=0.5, wrinkle=0.0, scale=lambda co: 1.0, iron=None):
    """Turn a copy of the skin into clothing: push it off the body, iron out the anatomy."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * inflate * scale(v.co)
    inner = [v for v in bm.verts if not v.is_boundary]
    for _ in range(smooth_iters):
        bmesh.ops.smooth_vert(bm, verts=inner, factor=smooth_fac, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bm.normal_update()
        for v in inner:
            v.co += v.normal * (inflate * 0.16 * scale(v.co))  # smoothing shrinks; give the volume back
    if iron:
        # cloth hangs straight across hollows: iron out what is left of the body underneath
        sub = [v for v in inner if iron(v.co)]
        for _ in range(16):
            bmesh.ops.smooth_vert(bm, verts=sub, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=False)
            bm.normal_update()
            for v in sub:
                v.co += v.normal * 0.0003
    if wrinkle:
        # soft drape folds: low-frequency ripples that follow the cloth, not the muscles
        for v in inner:
            p = v.co
            n = math.sin(p.z * 37 + p.x * 21) * math.sin(p.x * 29 - p.y * 17 + p.z * 9) + 0.5 * math.sin(p.z * 71 + p.y * 43)
            v.co += v.normal * (n * wrinkle)
    bm.normal_update()
    bm.to_mesh(o.data)
    bm.free()

jersey = split('jersey', d_jersey)
trousers = split('trousers', d_trousers)
hands = split('hands', d_hands)
eyes = split('eyes', d_eyes)
feet = split('feet_src', d_feet)
skin_new = split('skin_new', d_skin)
shell(jersey, 0.017, 10, 0.5, wrinkle=0.0045, iron=lambda co: co.z < 1.2 and abs(co.x) < 0.25)
# loose over the seat and thigh, closer below the knee where the pads strap on
shell(trousers, 0.02, 12, 0.5, wrinkle=0.004, scale=lambda co: min(1.0, 0.45 + max(0.0, co.z - 0.48) / 0.14 * 0.55) * (0.35 if co.z > 0.84 else 1.0), iron=lambda co: 0.72 < co.z < 0.84)

# an untucked shirt hangs clear of the hips instead of clinging to them
bmj = bmesh.new()
bmj.from_mesh(jersey.data)
for v in bmj.verts:
    k = max(0.0, min(1.0, (1.12 - v.co.z) / 0.22))
    if k > 0 and abs(v.co.x) < 0.3:
        r = Vector((v.co.x, v.co.y - 0.01, 0))
        if r.length > 1e-4:
            v.co += r.normalized() * (0.022 * k)
bmj.to_mesh(jersey.data)
bmj.free()

def planar_uv(o, z0, z1):
    """front of the garment on the left half of the texture, back on the right half"""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    uv = bm.loops.layers.uv.verify()
    bm.normal_update()
    for f in bm.faces:
        back = f.normal.y > 0
        for l in f.loops:
            x, z = l.vert.co.x, l.vert.co.z
            u = (0.75 - x * 0.5) if back else (0.25 + x * 0.5)
            l[uv].uv = (min(max(u, 0.5 if back else 0.0) , 1.0 if back else 0.5), (z - z0) / (z1 - z0))
    bm.to_mesh(o.data)
    bm.free()

planar_uv(jersey, 0.85, 1.6)
def tube(bm, pts, r, seg=6):
    """sweep a small circle along a polyline"""
    rings = []
    for i, p in enumerate(pts):
        a = pts[max(0, i - 1)]
        b = pts[min(len(pts) - 1, i + 1)]
        t = (b - a).normalized()
        up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
        u = t.cross(up).normalized()
        w = t.cross(u).normalized()
        rings.append([bm.verts.new(p + (u * math.cos(k * 2 * math.pi / seg) + w * math.sin(k * 2 * math.pi / seg)) * r) for k in range(seg)])
    for i in range(len(rings) - 1):
        for k in range(seg):
            bm.faces.new((rings[i][k], rings[i][(k + 1) % seg], rings[i + 1][(k + 1) % seg], rings[i + 1][k]))

# ribbed collar: a soft ring round the neckline that also hides the cut edge
bmj = bmesh.new()
bmj.from_mesh(jersey.data)
ring = [v.co.copy() for v in bmj.verts if v.is_boundary and v.co.z > 1.4 and abs(v.co.x) < 0.14]
cen = sum(ring, Vector()) / len(ring)
ring.sort(key=lambda p: math.atan2(p.y - cen.y, p.x - cen.x))
N = 28
pts = []
for k in range(N):
    a = -math.pi + 2 * math.pi * k / N
    near = [p for p in ring if abs((math.atan2(p.y - cen.y, p.x - cen.x) - a + math.pi) % (2 * math.pi) - math.pi) < 0.32] or ring
    r = sum(math.hypot(p.x - cen.x, p.y - cen.y) for p in near) / len(near)
    z = sum(p.z for p in near) / len(near)
    pts.append(Vector((cen.x + math.cos(a) * r, cen.y + math.sin(a) * r, z)))
pts = [(pts[k - 1] + pts[k] * 2 + pts[(k + 1) % N]) / 4 for k in range(N)]
pts.append(pts[0]); pts.append(pts[1])
tube(bmj, pts, 0.016, 8)
bmesh.ops.recalc_face_normals(bmj, faces=bmj.faces)
nb = len(jersey.data.vertices)
bmj.to_mesh(jersey.data)
bmj.free()
for v in jersey.data.vertices[nb:]:
    jersey.vertex_groups['spine_03'].add([v.index], 0.7, 'REPLACE')
    jersey.vertex_groups['neck_01'].add([v.index], 0.3, 'REPLACE')

def strip_weights(o, prefixes, fallback):
    """Hem vertices were slid in from outside the garment and still carry the weights of where
    they came from (a collar that follows the head, a trouser cuff that follows the toes)."""
    bad = [g for g in o.vertex_groups if g.name.startswith(prefixes)]
    bones = {g.index for g in o.vertex_groups if g.name in BONES}
    badi = {g.index for g in bad}
    for v in o.data.vertices:
        left = sum(g.weight for g in v.groups if g.group in bones and g.group not in badi)
        for g in bad:
            g.remove([v.index])
        if left < 0.6:
            # top the vertex up with a sensible owner, or a stray 5% weight would own it outright
            o.vertex_groups[fallback(v.co) if callable(fallback) else fallback].add([v.index], 1.0 - left, 'ADD')

strip_weights(jersey, ('neck', 'head', 'lowerarm', 'hand', 'thigh', 'calf') + FINGER, lambda co: 'pelvis' if co.z < 1.05 else ('spine_01' if co.z < 1.2 else 'spine_03'))
strip_weights(trousers, ('foot', 'ball', 'spine_02', 'spine_03'), 'pelvis')

bpy.data.objects.remove(body)
body = skin_new
body.name = 'skin'
gi = {g.name: g.index for g in body.vertex_groups}
bone_gi = {gi[b]: b for b in BONES if b in gi}

# ----------------------------------------------------------------------------- helpers
def new_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o

def bind(o, weights):
    """weights: function(co) -> {bone: w} or a bone name for rigid parts"""
    for b in BONES:
        if b not in o.vertex_groups:
            o.vertex_groups.new(name=b)
    for v in o.data.vertices:
        w = {weights: 1.0} if isinstance(weights, str) else weights(v.co)
        for b, x in w.items():
            o.vertex_groups[b].add([v.index], x, 'REPLACE')
    m = o.modifiers.new('Armature', 'ARMATURE')
    m.object = rig
    o.parent = rig

def smooth_shade(o, angle=None):
    for p in o.data.polygons:
        p.use_smooth = True

def hull_of(points, scale=1.0, subdiv=2, smooth=3):
    bm = bmesh.new()
    for p in points:
        bm.verts.new(p)
    res = bmesh.ops.convex_hull(bm, input=bm.verts)
    junk = list({e for e in res.get('geom_unused', []) + res.get('geom_interior', []) if isinstance(e, bmesh.types.BMVert)})
    bmesh.ops.delete(bm, geom=junk, context='VERTS')
    c = sum((v.co for v in bm.verts), Vector()) / max(1, len(bm.verts))
    for v in bm.verts:
        v.co = c + (v.co - c) * scale
    bmesh.ops.triangulate(bm, faces=bm.faces)
    for _ in range(subdiv):
        bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=1, use_grid_fill=True)
    for _ in range(smooth):
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm

def remesh(o, voxel, smooth=2):
    """Even out a rough solid (hulls, unions) into clean, shadeable geometry."""
    select_only(o)
    m = o.modifiers.new('rm', 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    m.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier='rm')
    if smooth:
        s = o.modifiers.new('sm', 'SMOOTH')
        s.iterations = smooth
        s.factor = 0.6
        bpy.ops.object.modifier_apply(modifier='sm')

# ----------------------------------------------------------------------------- boots
def foot_weights(side):
    ball = rig.data.bones['ball_' + side].head_local
    def w(co):
        k = min(1.0, max(0.0, (ball.y - co.y) / 0.035 + 0.5))  # toes follow the ball joint
        return {'foot_' + side: 1 - k, 'ball_' + side: k} if 0 < k < 1 else ({'ball_' + side: 1.0} if k >= 1 else {'foot_' + side: 1.0})
    return w

shoe_objs = []
for side, sgn in (('l', 1), ('r', -1)):
    pts = [v.co.copy() for v in feet.data.vertices if v.co.x * sgn > 0]
    upper = new_obj('shoe_' + side, hull_of(pts, 1.07, 1, 1))
    remesh(upper, 0.009, 3)
    # flat sole on the ground, slightly proud of the upper
    for v in upper.data.vertices:
        if v.co.z < 0.022:
            v.co.z = max(-0.004, v.co.z * 0.25 - 0.004)
            c = Vector((0.2 * sgn, -0.07, 0))
            v.co.x = c.x + (v.co.x - c.x) * 1.035
            v.co.y = c.y + (v.co.y - c.y) * 1.02
    bind(upper, foot_weights(side))
    shoe_objs.append(upper)
bpy.data.objects.remove(feet)
select_only(shoe_objs[0])
shoe_objs[1].select_set(True)
bpy.ops.object.join()
shoes = bpy.context.view_layer.objects.active
shoes.name = 'shoes'

# ----------------------------------------------------------------------------- batting gloves
def posed_hand_points(side, curl):
    """hand vertices with the fingers curled round a handle, still in bind space of the hand bone"""
    select_only(rig)
    bpy.ops.object.mode_set(mode='POSE')
    for pb in rig.pose.bones:
        pb.rotation_mode = 'XYZ'
        pb.rotation_euler = (0, 0, 0)
        if pb.name.endswith('_' + side) and pb.name.startswith(FINGER):
            thumb = pb.name.startswith('thumb')
            first = '_01_' in pb.name
            pb.rotation_euler = (curl * (0.35 if thumb else (0.9 if first else 1.0)), 0, 0)
    bpy.ops.object.mode_set(mode='OBJECT')
    dg = bpy.context.evaluated_depsgraph_get()
    ev = hands.evaluated_get(dg)
    sgn = 1 if side == 'l' else -1
    pts = [(ev.matrix_world @ v.co).copy() for v in ev.data.vertices if v.co.x * sgn > 0]
    return pts

def reset_pose():
    for pb in rig.pose.bones:
        pb.rotation_euler = (0, 0, 0)

def curl_sign():
    """which way round bone X closes the hand: the fingertips must end up nearer the wrist"""
    wrist = rig.data.bones['hand_l'].head_local
    best = None
    for s in (1.0, -1.0):
        pts = posed_hand_points('l', s * 1.2)
        d = sum((p - wrist).length for p in pts) / len(pts)
        if best is None or d < best[0]:
            best = (d, s)
    reset_pose()
    return best[1]

CURL = curl_sign()
print('CURL_SIGN', CURL)
# batting gloves follow the real hand, finger by finger: a padded skin over the hand mesh
select_only(hands)
bpy.ops.object.duplicate()
gl = bpy.context.view_layer.objects.active
gl.name = 'glove_hands'
ggi = {g.index: g.name for g in gl.vertex_groups}
bmg = bmesh.new()
bmg.from_mesh(gl.data)
dl = bmg.verts.layers.deform.verify()
bmg.normal_update()
for v in bmg.verts:
    best, bw = None, 0.0
    for gidx, w in v[dl].items():
        if ggi.get(gidx) in BONES and w > bw:
            best, bw = ggi[gidx], w
    pad = 0.006
    if best and best.startswith(FINGER):
        # sausage-roll padding: three bolsters along each finger
        t = bone_t(best, v.co)
        pad = 0.0055 + 0.0035 * (0.5 + 0.5 * math.cos((t - 0.5) * 2 * math.pi))
    elif best and best.startswith('hand'):
        t = bone_t(best, v.co)
        pad = 0.007 + 0.003 * (0.5 + 0.5 * math.sin(t * 9))
    v.co += v.normal * pad
bmg.to_mesh(gl.data)
bmg.free()
glove_objs = [gl]
for side in ('l', 'r'):
    hb = rig.data.bones['hand_' + side]
    # cuff up the wrist
    fb = rig.data.bones['lowerarm_' + side]
    fa = (fb.tail_local - fb.head_local).normalized()
    bmc = bmesh.new()
    p0 = fb.tail_local - fa * 0.085
    p1 = fb.tail_local + fa * 0.012
    seg = 16
    u = fa.cross(Vector((0, 0, 1))).normalized()
    w = fa.cross(u).normalized()
    rings = []
    for p, r in ((p0, 0.046), (p0 + fa * 0.03, 0.047), (p1, 0.043)):
        rings.append([bmc.verts.new(p + (u * math.cos(k * 2 * math.pi / seg) * r * 1.12 + w * math.sin(k * 2 * math.pi / seg) * r * 0.9)) for k in range(seg)])
    for i in range(2):
        for k in range(seg):
            bmc.faces.new((rings[i][k], rings[i][(k + 1) % seg], rings[i + 1][(k + 1) % seg], rings[i + 1][k]))
    bmc.faces.new(rings[0][::-1])
    bmesh.ops.recalc_face_normals(bmc, faces=bmc.faces)
    cuff = new_obj('cuff_' + side, bmc)
    bind(cuff, 'lowerarm_' + side)
    glove_objs += [cuff]
select_only(glove_objs[0])
for o in glove_objs[1:]:
    o.select_set(True)
bpy.ops.object.join()
gloves = bpy.context.view_layer.objects.active
gloves.name = 'gloves'

# ----------------------------------------------------------------------------- pads
def pad(side, sgn):
    """wrap-around batting pad: shin shell with cane ribs, knee roll, top hat and straps"""
    calf = rig.data.bones['calf_' + side]
    thigh = rig.data.bones['thigh_' + side]
    knee, ankle = calf.head_local, calf.tail_local
    down = (ankle - knee).normalized()
    fwd = Vector((0, -1, 0))
    fwd = (fwd - down * fwd.dot(down)).normalized()
    out = down.cross(fwd).normalized()
    bm = bmesh.new()
    rows, cols = 26, 15
    top = knee - down * 0.17   # the top hat reaches above the knee
    length = (ankle - top).length - 0.035
    grid = []
    for i in range(rows + 1):
        s = i / rows
        c = top + down * (s * length)
        # width and depth profile down the pad
        wdt = 0.106 + 0.012 * math.sin(s * math.pi) - 0.014 * s
        if s < 0.26:
            wdt += 0.008
        row = []
        for j in range(cols + 1):
            a = (j / cols - 0.5) * math.pi * 1.12   # wraps a little more than half way round
            depth = 0.092 + (0.02 if 0.2 < s < 0.34 else 0.0) + (0.024 if s <= 0.2 else 0.0)
            rib = 0.0045 * abs(math.sin((j / cols) * math.pi * 7)) if s > 0.36 else 0.0
            roll = 0.006 * abs(math.sin(s * math.pi * 14)) if 0.2 < s < 0.36 else 0.0
            p = c + out * (math.sin(a) * wdt) + fwd * (math.cos(a) * (depth + rib + roll) - 0.012)
            row.append(bm.verts.new(p))
        grid.append(row)
    for i in range(rows):
        for j in range(cols):
            bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
    # give the shell thickness
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    c0 = knee + down * 0.2
    if sum((f.normal.dot(f.calc_center_median() - c0) for f in bm.faces)) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=-0.012)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = new_obj('pad_' + side, bm)
    kz = knee.z
    def w(co):
        k = min(1.0, max(0.0, (co.z - (kz + 0.02)) / 0.1))
        return {'calf_' + side: 1 - k * 0.55, 'thigh_' + side: k * 0.55} if k > 0 else {'calf_' + side: 1.0}
    bind(o, w)
    # three straps round the back of the leg
    bs = bmesh.new()
    for s in (0.3, 0.55, 0.86):
        c = top + down * (s * length)
        pts = []
        for k in range(13):
            a = math.pi * 0.5 + (k / 12) * math.pi
            pts.append(c + out * (math.sin(a) * 0.088) + fwd * (math.cos(a) * 0.074 - 0.012))
        rings = []
        for p in pts:
            rings.append([bs.verts.new(p + down * 0.016), bs.verts.new(p - down * 0.016)])
        for k in range(len(rings) - 1):
            bs.faces.new((rings[k][0], rings[k + 1][0], rings[k + 1][1], rings[k][1]))
    res = bmesh.ops.solidify(bs, geom=bs.faces[:], thickness=0.004)
    bmesh.ops.recalc_face_normals(bs, faces=bs.faces)
    st = new_obj('strap_' + side, bs)
    bind(st, 'calf_' + side)
    return o, st

pl, sl = pad('l', 1)
pr, sr = pad('r', -1)
select_only(pl); pr.select_set(True); bpy.ops.object.join(); pads = bpy.context.view_layer.objects.active; pads.name = 'pads'
select_only(sl); sr.select_set(True); bpy.ops.object.join(); straps = bpy.context.view_layer.objects.active; straps.name = 'straps'

# buckles where each strap meets the outside edge of the pad
bm = bmesh.new()
for o_ in (straps,):
    pass
for side, sgn in (('l', 1), ('r', -1)):
    calf = rig.data.bones['calf_' + side]
    knee, ankle = calf.head_local, calf.tail_local
    down = (ankle - knee).normalized()
    fwd = Vector((0, -1, 0)); fwd = (fwd - down * fwd.dot(down)).normalized()
    out = down.cross(fwd).normalized()
    top = knee - down * 0.17
    length = (ankle - top).length - 0.035
    for s_ in (0.3, 0.55, 0.86):
        for e in (1, -1):
            c = top + down * (s_ * length) + out * (e * 0.098) + fwd * (-0.012)
            m = bmesh.ops.create_cube(bm, size=1.0)
            for v in m['verts']:
                v.co = c + out * (v.co.x * 0.008) + down * (v.co.z * 0.026) + fwd * (v.co.y * 0.022)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
buckles = new_obj('buckles', bm)
def buckle_w(co):
    return {'calf_l': 1.0} if co.x > 0 else {'calf_r': 1.0}
bind(buckles, buckle_w)

# boot soles with studs
bm = bmesh.new()
for side, sgn in (('l', 1), ('r', -1)):
    pts = [v.co.copy() for v in shoes.data.vertices if v.co.x * sgn > 0 and v.co.z < 0.012]
    hull = hull_of([Vector((p.x, p.y, z)) for p in pts for z in (-0.016, -0.002)], 1.03, 0, 0)
    off = len(bm.verts)
    vmap = [bm.verts.new(v.co) for v in hull.verts]
    for f in hull.faces:
        bm.faces.new([vmap[v.index] for v in f.verts])
    hull.free()
    xs = [p.x for p in pts]; ys = [p.y for p in pts]
    cx = (min(xs) + max(xs)) / 2
    for fy, fx in ((0.12, 0.55), (0.12, -0.55), (0.3, 0.6), (0.3, -0.6), (0.82, 0.45), (0.82, -0.45), (0.95, 0.0)):
        y = max(ys) - (max(ys) - min(ys)) * fy
        x = cx + (max(xs) - min(xs)) / 2 * fx * 0.7
        m = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.004, radius2=0.0015, depth=0.012)
        for v in m['verts']:
            v.co = Vector((x + v.co.x, y + v.co.y, -0.022 - v.co.z))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
soles = new_obj('soles', bm)
ball_y = {sd: rig.data.bones['ball_' + sd].head_local.y for sd in ('l', 'r')}
def sole_w(co):
    sd = 'l' if co.x > 0 else 'r'
    return {'ball_' + sd: 1.0} if co.y < ball_y[sd] else {'foot_' + sd: 1.0}
bind(soles, sole_w)

# ----------------------------------------------------------------------------- headgear
head_pts = [v.co.copy() for v in body.data.vertices if dominant(v) == 'head' and v.co.z > 1.66]
hx = [p.x for p in head_pts]; hy = [p.y for p in head_pts]; hz = [p.z for p in head_pts]
HC = Vector((0, (min(hy) + max(hy)) / 2, (min(hz) + max(hz)) / 2))
HR = Vector(((max(hx) - min(hx)) / 2, (max(hy) - min(hy)) / 2, (max(hz) - min(hz)) / 2))
CROWN = max(hz)

def dome(name, grow, cut_z, face_cut=None, thickness=0.006, back_drop=0.0):
    """a shell fitted round the skull, open below cut_z (and at the face when asked)"""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=18, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * (HR.x + grow), v.co.y * (HR.y + grow), v.co.z * (HR.z + grow))) + HC + Vector((0, 0.004, 0.01))
    def below(c):
        return c.z < cut_z - back_drop * max(0.0, (c.y - HC.y) / HR.y) * HR.z
    dead = [f for f in bm.faces if below(f.calc_center_median()) or (face_cut and face_cut(f.calc_center_median()))]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=thickness)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm

def brim(bm, z, depth, width, droop, front=True, ring=False, thick=0.006):
    """peak (front arc) or full ring brim"""
    seg = 24
    a0, a1 = (0, 2 * math.pi) if ring else (math.pi * 1.5 - 1.05, math.pi * 1.5 + 1.05)
    inner, outer = [], []
    for k in range(seg + 1):
        a = a0 + (a1 - a0) * k / seg
        ca, sa = math.cos(a), math.sin(a)
        edge = 1.0 if ring else math.sin(math.pi * k / seg) ** 0.6
        pi = Vector((ca * (HR.x + 0.012), sa * (HR.y + 0.012), 0)) + Vector((HC.x, HC.y + 0.004, z))
        po = Vector((ca * (HR.x + 0.012 + width * edge), sa * (HR.y + 0.012 + depth * edge), -droop * edge)) + Vector((HC.x, HC.y + 0.004, z))
        inner.append(bm.verts.new(pi)); outer.append(bm.verts.new(po))
    fs = []
    for k in range(seg):
        fs.append(bm.faces.new((inner[k], inner[k + 1], outer[k + 1], outer[k])))
    bmesh.ops.solidify(bm, geom=fs, thickness=thick)

# helmet: shell to below the ears, open face, peak and a steel grille
face_open = lambda c: c.y < HC.y - HR.y * 0.28 and c.z < HC.z + HR.z * 0.34
bm = dome('helmet', 0.024, HC.z - HR.z * 0.62, face_open, 0.008, back_drop=0.95)
brim(bm, HC.z + HR.z * 0.36, 0.07, 0.012, 0.012)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
helmet = new_obj('helmet', bm)
bind(helmet, 'head')
bm = bmesh.new()
gy = HC.y - HR.y - 0.062
for zz, bulge in ((HC.z + HR.z * 0.12, 0.0), (HC.z - HR.z * 0.1, 0.012), (HC.z - HR.z * 0.32, 0.018), (HC.z - HR.z * 0.54, 0.014), (HC.z - HR.z * 0.74, 0.0)):
    pts = []
    for k in range(17):
        a = -1.05 + 2.1 * k / 16
        pts.append(Vector((math.sin(a) * (HR.x + 0.022), HC.y - math.cos(a) * (HR.y + 0.07 + bulge), zz)))
    tube(bm, pts, 0.0032)
for xx in (-0.045, 0.0, 0.045):
    pts = [Vector((xx, HC.y - math.sqrt(max(0.0, 1 - (xx / (HR.x + 0.022)) ** 2)) * (HR.y + 0.072 + 0.016 * math.sin(k / 8 * math.pi)), HC.z + HR.z * 0.12 - k / 8 * HR.z * 0.86)) for k in range(9)]
    tube(bm, pts, 0.0032)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
grille = new_obj('grille', bm)
bind(grille, 'head')

# ventilation slots: dark insets across the crown of the shell
bm = bmesh.new()
for ix in (-1, 0, 1):
    for iy in (-1, 0, 1):
        cx, cy = ix * 0.045, HC.y + 0.004 + iy * 0.05
        nx, ny = cx / (HR.x + 0.024), (cy - HC.y - 0.004) / (HR.y + 0.024)
        nz = math.sqrt(max(0.05, 1 - nx * nx - ny * ny))
        c = Vector((cx, cy, HC.z + 0.01 + nz * (HR.z + 0.0255)))
        n = Vector((nx / (HR.x + 0.024), ny / (HR.y + 0.024), nz / (HR.z + 0.024))).normalized()
        t1 = n.cross(Vector((1, 0, 0))).normalized()
        t2 = n.cross(t1)
        vs = [bm.verts.new(c + t1 * (math.cos(k * math.pi / 4) * 0.016) + t2 * (math.sin(k * math.pi / 4) * 0.005)) for k in range(8)]
        bm.faces.new(vs)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
vents = new_obj('vents', bm)
for f in vents.data.polygons:
    if f.normal.z < 0:
        f.flip()
bind(vents, 'head')

# cap for the fielders
bm = dome('cap', 0.008, HC.z + HR.z * 0.1, None, 0.004)
brim(bm, HC.z + HR.z * 0.12, 0.085, 0.01, 0.014)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
cap = new_obj('cap', bm)
bind(cap, 'head')

# wide-brimmed hat for the umpire
bm = dome('hat', 0.01, HC.z + HR.z * 0.16, None, 0.004)
brim(bm, HC.z + HR.z * 0.18, 0.075, 0.075, 0.012, ring=True)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
hat = new_obj('hat', bm)
bind(hat, 'head')

# hair: a close crop sitting on the scalp (hidden under headgear by the game when needed)
bm = dome('hair', 0.005, HC.z - HR.z * 0.42, lambda c: c.y < HC.y + HR.y * 0.05 and c.z < HC.z + HR.z * (0.5 + 0.25 * min(1.0, abs(c.x) / HR.x)) , 0.003)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
hair = new_obj('hair', bm)
bind(hair, 'head')

# ----------------------------------------------------------------------------- materials
def mat(name, color, rough, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m

PARTS = {
    'skin': (body, mat('skin', (0.62, 0.42, 0.28), 0.58)),
    'hands': (hands, mat('hands', (0.62, 0.42, 0.28), 0.58)),
    'eyes': (eyes, mat('eyes', (0.05, 0.035, 0.03), 0.25)),
    'jersey': (jersey, mat('jersey', (0.7, 0.35, 0.05), 0.86)),
    'trousers': (trousers, mat('trousers', (0.65, 0.3, 0.04), 0.88)),
    'shoes': (shoes, mat('shoes', (0.9, 0.9, 0.9), 0.6)),
    'pads': (pads, mat('pads', (0.93, 0.92, 0.88), 0.7)),
    'straps': (straps, mat('straps', (0.8, 0.79, 0.74), 0.8)),
    'gloves': (gloves, mat('gloves', (0.93, 0.92, 0.9), 0.72)),
    'helmet': (helmet, mat('helmet', (0.3, 0.14, 0.02), 0.32)),
    'grille': (grille, mat('grille', (0.75, 0.76, 0.78), 0.3, 1.0)),
    'cap': (cap, mat('cap', (0.05, 0.12, 0.25), 0.9)),
    'hat': (hat, mat('hat', (0.92, 0.9, 0.84), 0.9)),
    'hair': (hair, mat('hair', (0.06, 0.045, 0.035), 0.75)),
    'vents': (vents, mat('vents', (0.02, 0.02, 0.02), 0.9)),
    'buckles': (buckles, mat('buckles', (0.8, 0.8, 0.82), 0.3, 1.0)),
    'soles': (soles, mat('soles', (0.05, 0.05, 0.06), 0.8)),
}
for name, (o, m) in PARTS.items():
    o.name = name
    o.data.name = name
    o.data.materials.clear()
    o.data.materials.append(m)
    smooth_shade(o)
    # drop every non-bone vertex group so the export carries skin weights only
    for g in list(o.vertex_groups):
        if g.name not in BONES and g.name != 'lips':
            o.vertex_groups.remove(g)

# ----------------------------------------------------------------------------- ambient occlusion -> vertex colours
LIPS_NEW = {v.index for v in body.data.vertices if any(body.vertex_groups[g.group].name == 'lips' and g.weight > 0.5 for g in v.groups)} if 'lips' in body.vertex_groups else set()
_el = [v.co for v in eyes.data.vertices if v.co.x > 0]
_er = [v.co for v in eyes.data.vertices if v.co.x <= 0]
EYE_C = (sum(_el, Vector()) / len(_el), sum(_er, Vector()) / len(_er))

def bake_ao():
    """Per-vertex ambient occlusion from the assembled figure (armpits, under the chin, inside the helmet...)."""
    dg = bpy.context.evaluated_depsgraph_get()
    verts, polys = [], []
    for name, (o, _) in PARTS.items():
        if name in ('cap', 'hat', 'hair', 'hands', 'pads', 'straps', 'gloves', 'helmet', 'grille', 'vents', 'buckles', 'soles'):
            continue  # optional equipment must not darken a character who is not wearing it
        base = len(verts)
        verts += [o.matrix_world @ v.co for v in o.data.vertices]
        polys += [[base + i for i in p.vertices] for p in o.data.polygons]
    tree = BVHTree.FromPolygons(verts, polys)
    dirs = []
    n = 48
    for i in range(n):
        z = 1 - (i + 0.5) / n
        r = math.sqrt(1 - z * z)
        a = i * 2.399963
        dirs.append(Vector((r * math.cos(a), r * math.sin(a), z)))
    for name, (o, _) in PARTS.items():
        col = o.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        o.data.calc_loop_triangles()
        nrm = [Vector() for _ in o.data.vertices]
        for p in o.data.polygons:
            for i in p.vertices:
                nrm[i] += p.normal
        for v in o.data.vertices:
            nn = nrm[v.index].normalized() if nrm[v.index].length > 0 else Vector((0, 0, 1))
            p = o.matrix_world @ v.co + nn * 0.014
            t = nn.cross(Vector((0.31, 0.57, 0.76))).normalized()
            b = nn.cross(t)
            hit = 0.0
            for d in dirs:
                w = t * d.x + b * d.y + nn * d.z
                h = tree.ray_cast(p, w, 0.22)
                if h[0] is not None:
                    hit += 1 - h[3] / 0.22
            ao = 1 - 0.9 * hit / n
            ao = 0.28 + 0.72 * max(0.0, min(1.0, ao)) ** 1.25
            tint = (1.0, 1.0, 1.0)
            if name == 'jersey' and v.co.z > 1.38 and abs(v.co.x) < 0.24:
                ao = max(ao, 0.85)  # no dark sliver where the cloth meets the collar rib
            if name == 'skin' and v.index in LIPS_NEW:
                tint = (0.78, 0.52, 0.5)
            if name == 'eyes':
                # white of the eye with a dark iris facing forwards
                c = EYE_C[0] if v.co.x > 0 else EYE_C[1]
                d = (v.co - c)
                front = -d.y / max(1e-6, d.length)
                tint = (0.06, 0.04, 0.03) if front > 0.86 else ((0.35, 0.22, 0.12) if front > 0.72 else (9.0, 9.0, 9.0))
            col.data[v.index].color = (min(1.0, ao * tint[0]), min(1.0, ao * tint[1]), min(1.0, ao * tint[2]), 1)
        o.data.color_attributes.active_color = col
        o.data.color_attributes.render_color_index = 0

bake_ao()

# ----------------------------------------------------------------------------- optional preview render
if PREVIEW:
    import os
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 24
    sc.cycles.device = 'CPU'
    sc.render.resolution_x = 900
    sc.render.resolution_y = 1100
    w = bpy.data.worlds.new('w'); w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.8, 0.9, 1)
    sc.world = w
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.2
    sun.rotation_euler = (0.9, 0.1, 0.7); sc.collection.objects.link(sun)
    for name, (o, m) in PARTS.items():
        nt = m.node_tree
        vc = nt.nodes.new('ShaderNodeVertexColor'); mix = nt.nodes.new('ShaderNodeMixRGB'); mix.blend_type = 'MULTIPLY'; mix.inputs[0].default_value = 1
        b = nt.nodes['Principled BSDF']
        mix.inputs[1].default_value = b.inputs['Base Color'].default_value
        nt.links.new(vc.outputs['Color'], mix.inputs[2]); nt.links.new(mix.outputs[0], b.inputs['Base Color'])
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.lens = 60
    views = {'front': ((0.9, -3.6, 1.25), (0, 0, 0.92)), 'back': ((-1.0, 3.6, 1.3), (0, 0, 0.92)), 'head': ((0.45, -0.95, 1.72), (0, 0, 1.68))}
    variants = {'bat': ('cap', 'hat', 'hands', 'hair'), 'field': ('helmet', 'grille', 'vents', 'buckles', 'pads', 'straps', 'gloves', 'hat', 'hair')}
    for vn, hidden in variants.items():
        for name, (o, _) in PARTS.items():
            o.hide_render = name in hidden
        for view, (pos, tgt) in views.items():
            cam.location = pos
            d = Vector(tgt) - Vector(pos)
            cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
            sc.render.filepath = os.path.join(PREVIEW, f'{vn}_{view}.png')
            bpy.ops.render.render(write_still=True)
    for name, (o, _) in PARTS.items():
        o.hide_render = False

# ----------------------------------------------------------------------------- export
bpy.ops.object.select_all(action='DESELECT')
for name, (o, _) in PARTS.items():
    o.select_set(True)
rig.select_set(True)
rig.name = 'Armature'
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', use_selection=True, export_skins=True, export_animations=False,
    export_yup=True, export_apply=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False,
    export_texcoords=True, export_normals=True, export_morph=False, export_all_influences=False,
)
print('FULL vertices', sum(len(o.data.vertices) for o, _ in PARTS.values()))
# second, lighter copy for characters that are never seen close up
RATIO = {'vents': 1.0, 'buckles': 1.0, 'soles': 1.0, 'skin': 0.2, 'hands': 0.1, 'shoes': 0.08, 'gloves': 0.12, 'jersey': 0.85, 'trousers': 0.35, 'pads': 0.2, 'grille': 0.5, 'helmet': 0.35, 'cap': 0.35, 'hat': 0.35, 'hair': 0.35, 'straps': 1.0, 'eyes': 0.4}
for name, (o, _) in PARTS.items():
    r = RATIO.get(name, 0.5)
    if r >= 1:
        continue
    select_only(o)
    d = o.modifiers.new('dec', 'DECIMATE')
    d.ratio = r
    bpy.ops.object.modifier_apply(modifier='dec')
bpy.ops.object.select_all(action='DESELECT')
for name, (o, _) in PARTS.items():
    o.select_set(True)
rig.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=OUT.replace('.glb', '_lod.glb'), export_format='GLB', use_selection=True, export_skins=True, export_animations=False,
    export_yup=True, export_apply=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False,
    export_texcoords=True, export_normals=True, export_morph=False, export_all_influences=False,
)
print('LOD vertices', sum(len(o.data.vertices) for o, _ in PARTS.values()))
tot = 0
print('EXPORTED', OUT)
