"""A compact hatchback for the Atlas. Original unbranded body, metres.
Box, paint and axle helpers adapted from this project’s street_models.py.
blender -b --factory-startup --python-exit-code 1 -P scripts/hatch.py -- OUT
"""

import sys
from math import sqrt
from pathlib import Path
from math import pi, sin, cos
import bpy
from mathutils import Vector

B = bpy.ops
out = Path(sys.argv[sys.argv.index("--") + 1])
out.mkdir(exist_ok=True)


def paint(name, hexcolor, metal=0.0, rough=0.4):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bs = m.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = [
        ((hexcolor >> i & 255) / 255) ** 2.2 for i in (16, 8, 0)
    ] + [1]
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal
    return m


def finish(mat, r=0):
    o = bpy.context.object
    o.data.materials.append(mat)
    if r:
        m = o.modifiers.new("Radiused edges", "BEVEL")
        m.segments = 2 if r > 0.019 else 1
        m.width = r
        B.object.modifier_apply(modifier=m.name)
        m = o.modifiers.new("Panel normals", "WEIGHTED_NORMAL")
        B.object.modifier_apply(modifier=m.name)
    return o


def box(mat, xyz, dims, r=0.01, angle=0):
    B.mesh.primitive_cube_add(size=1, location=xyz)
    bpy.context.object.dimensions = dims
    B.object.transform_apply(location=False, rotation=False, scale=True)
    ob = finish(mat, r)
    ob.rotation_euler.x = angle
    return ob


def disk(mat, xyz, r, thickness):
    B.mesh.primitive_cylinder_add(
        vertices=24, radius=r, depth=thickness, rotation=(0, pi / 2, 0), location=xyz
    )
    return finish(mat, 0.008)


B.object.select_all(action="SELECT")
B.object.delete()
body = paint("Paint", 0xFAF9F6, 0.31, 0.22)
rubber = paint("Tyre", 0x1B1D21, 0.04, 0.68)
glass = paint("Smoked glass", 0x233342, 0.52, 0.11)
chrome = paint("Trim", 0xAFBAC0, 0.77, 0.24)
lens = paint("Headlight", 0xE9F6FB, 0.12, 0.16)
rear = paint("Tail", 0xB31714, 0.21, 0.18)
amber = paint("Amber", 0xFC952E)
# Axle centres, bumper stations, half-width and roof.
rear_y, front_y = -1.247, 1.295
arches = (rear_y, front_y)
profile = [
    # y, width, shoulder z, roof z at centreline
    (-2.025, 0.585, 0.781, 0.855),
    (-1.982, 0.706, 0.870, 0.922),
    (-1.899, 0.794, 0.945, 0.999),
    (-1.875, 0.799, 0.961, 1.027),
    (-1.693, 0.838, 0.954, 1.301),
    (-1.550, 0.856, 0.932, 1.438),
    (-1.395, 0.863, 0.928, 1.480),
    (-1.180, 0.861, 0.918, 1.504),
    (-0.85, 0.855, 0.909, 1.532),
    (-0.450, 0.848, 0.894, 1.539),
    (-0.18, 0.846, 0.879, 1.536),
    (0.075, 0.846, 0.864, 1.512),
    (0.24, 0.847, 0.858, 1.479),
    (0.339, 0.850, 0.852, 1.426),
    (0.47, 0.852, 0.847, 1.35),
    (0.76, 0.858, 0.842, 1.16),
    (1.033, 0.864, 0.832, 0.971),
    (1.097, 0.866, 0.826, 0.914),
    (1.255, 0.868, 0.813, 0.884),
    (1.530, 0.849, 0.785, 0.851),
    (1.750, 0.822, 0.756, 0.812),
    (1.865, 0.798, 0.734, 0.78),
    (1.946, 0.744, 0.700, 0.745),
    (2.014, 0.646, 0.640, 0.698),
    (2.048, 0.511, 0.579, 0.641),
]


def shape(y):
    for (a, *r), (b, *s) in zip(profile, profile[1:]):
        if y <= b:
            t = (y - a) / (b - a)
            return [i + (j - i) * t for i, j in zip(r, s)]
    return profile[-1][1:]


def part(materials, v, faces, kinds=None, smooth=False):
    me = bpy.data.meshes.new("Skin")
    me.from_pydata(v, [], faces)
    for mat in materials:
        me.materials.append(mat)
    for i, f in enumerate(me.polygons):
        if kinds:
            f.material_index = kinds[i]
        f.use_smooth = smooth
    me.update()
    ob = bpy.data.objects.new("Hatch", me)
    bpy.context.collection.objects.link(ob)
    return ob


def strip(mat, profile, radius=0.005):
    c = bpy.data.curves.new("Panel joint", "CURVE")
    c.dimensions = "3D"
    points = c.splines.new("POLY")
    points.points.add(len(profile) - 1)
    for p, q in zip(points.points, profile):
        p.co = (*q, 1)
    c.bevel_depth = radius
    c.bevel_resolution = 0
    c.materials.append(mat)
    ob = bpy.data.objects.new("Seal", c)
    bpy.context.collection.objects.link(ob)
    return ob


def bar(mat, a, b, width, thickness):
    d = Vector(b) - Vector(a)
    ob = box(mat, (Vector(a) + Vector(b)) * 0.5, (width, thickness, d.length), 0.002)
    ob.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    return ob


def skin(y):
    w, b, h = shape(y)
    # Recess the lower body behind the two open, rolled wheel arches.
    dist = min(abs(y - a) for a in arches)
    floor = 0.178 + max(0, abs(y) - 1.61) * 0.18
    lip = 0.31 + sqrt(max(0, 0.352**2 - dist**2)) if dist <= 0.3521 else floor
    arch = max(0, min(1, (0.49 - dist) / 0.12))
    shin = lip + (b - lip) * 0.175
    inset = 0.165 * min(1, (h - b) / 0.55)
    return [
        (0.483, max(0.15, lip - 0.052)),
        (w - 0.058, lip + 0.006),
        (w - 0.039 + 0.043 * arch, lip + 0.005),
        (w - 0.026 + 0.034 * arch, shin),
        (w - 0.011 + 0.021 * arch, lip * 0.42 + b * 0.58),
        (w - 0.006, lip * 0.21 + b * 0.79),
        (w - 0.002, lip * 0.132 + b * 0.868),
        (w - 0.011, lip * 0.113 + b * 0.887),
        (w - 0.024, b),
        (w - 0.047, b + (h - b) * 0.061),
        (w - 0.053 - inset * 0.10, b + (h - b) * 0.097),
        (w - 0.043 - inset * 0.88, b + (h - b) * 0.792),
        (w - 0.034 - inset * 0.99, b + (h - b) * 0.852),
        (w - 0.074 - inset, b + (h - b) * 0.926),
        (w - 0.146 - inset, b + (h - b) * 0.97),
        ((w - 0.134 - inset) * 0.57, h - 0.004),
        (0, h),
    ]


stations = sorted(
    {y for y, *_ in profile}
    | {
        a + d
        for a in arches
        for d in [
            -0.375,
            -0.353,
            -0.352,
            -0.344,
            -0.313,
            -0.266,
            -0.192,
            -0.104,
            0,
            0.104,
            0.192,
            0.266,
            0.313,
            0.344,
            0.352,
            0.353,
            0.375,
        ]
    }
    | {-0.176, -0.081, -1.406, 0.991}
)
v, faces, kinds = [], [], []
for side in (1, -1):
    n = len(skin(0))
    start = len(v)
    for i, y in enumerate(stations):
        for j, (x, z) in enumerate(skin(y)):
            v.append((x * side, y, z))
            if i == 0 or j == 0:
                continue
            k = len(v) - 1
            face = (k - n - 1, k - 1, k, k - n)
            faces.append(face if side > 0 else face[::-1])
            m = (y + stations[i - 1]) / 2
            window = -1.405 < m < -0.176 or -0.081 < m < 1.0
            screen = 0.342 < m < 1.046 or -1.876 < m < -1.551
            kind = 0
            if j == 11 and window:
                kind = 1
            if j == 11 and -0.176 < m < -0.08:
                kind = 2
            if j in (10, 12) and -1.408 < m < 0.992:
                kind = 2
            if j >= 14 and screen:
                kind = 1
            if j == 1:
                kind = 2
            kinds.append(kind)
    for i, flip in [(0, True), (len(stations) - 1, False)]:
        b = start + i * n
        face = [b + j for j in range(n)]
        v.append((0, stations[i], v[b][2]))
        face.append(len(v) - 1)
        faces.append(tuple(face) if flip == (side == 1) else tuple(reversed(face)))
        kinds.append(0)
part([body, glass, rubber], v, faces, kinds, True)
box(rubber, (0, 0, 0.187), (1.21, 3.62, 0.064), 0.02)


# Frame seals, roof channels, wheel arch mouldings and panel gaps.
for side in (-1, 1):
    for a in arches:
        pts = [(0.862 * side, a - 0.352, 0.225)]
        for k in range(19):
            angle = k * pi / 18
            y = a - 0.352 * cos(angle)
            pts.append(((shape(y)[0] - 0.010) * side, y, 0.303 + 0.352 * sin(angle)))
        pts.append((0.862 * side, a + 0.352, 0.225))
        strip(rubber, pts, 0.017)
    for a, b, j in [(-1.41, 0.993, 10), (-1.41, 0.93, 12), (-1.51, 0.327, 14)]:
        strip(
            chrome if j == 10 else rubber,
            [
                ((skin(y)[j][0] + 0.005) * side, y, skin(y)[j][1])
                for y in stations
                if a <= y <= b
            ],
            0.006,
        )
    for y in [-1.40, -0.17, 0.991]:
        strip(rubber, [(side * (x + 0.008), y, z) for x, z in skin(y)[2:12]], 0.0042)
    for y in [-0.78, 0.14]:
        z = shape(y)[1] - 0.095
        box(rubber, (0.846 * side, y, z), (0.026, 0.179, 0.036), 0.017)
        box(body, (0.859 * side, y, z + 0.006), (0.039, 0.159, 0.027), 0.011)
    bar(rubber, (0.755 * side, 0.727, 0.91), (0.894 * side, 0.687, 0.978), 0.058, 0.057)
    box(rubber, (0.94 * side, 0.684, 0.972), (0.202, 0.132, 0.116), 0.047)
    box(body, (0.94 * side, 0.707, 0.998), (0.201, 0.112, 0.076), 0.037)
    box(chrome, (0.94 * side, 0.62, 0.972), (0.147, 0.01, 0.086), 0.01)
    box(lens, (0.948 * side, 0.752, 0.977), (0.14, 0.019, 0.013), 0.003)
    # Wipers on the sloping screen.
    bar(rubber, (0.57 * side, 1.024, 0.998), (0.05 * side, 1.005, 1.012), 0.016, 0.018)
    strip(
        chrome,
        [
            (side * 0.566, 1.091, 0.926),
            (side * 0.494, 1.52, 0.858),
            (side * 0.374, 1.806, 0.807),
        ],
        0.004,
    )
    box(rubber, (0.812 * side, 0.02, 0.203), (0.058, 1.79, 0.053), 0.018)
    box(chrome, (0.84 * side, 0.02, 0.196), (0.022, 1.69, 0.023), 0.008)


# Tapered lamps, plastic recesses, folded metalwork and low splitter.
def contour(mat, profile, side=1, back=False):
    verts = [(x * side, y, z) for x, y, z in profile]
    return part(
        [mat],
        verts,
        [
            (
                tuple(range(len(verts)))
                if (side > 0) == back
                else tuple(reversed(range(len(verts))))
            )
        ],
    )


for s in (-1, 1):

    def ring(mat, points, w):
        strip(mat, [(s * x, y, z) for x, y, z in points], w)

    contour(
        rubber,
        [
            (0.258, 2.063, 0.529),
            (0.504, 2.066, 0.545),
            (0.734, 1.964, 0.633),
            (0.796, 1.881, 0.724),
            (0.722, 1.954, 0.742),
            (0.444, 2.058, 0.653),
            (0.337, 2.065, 0.649),
        ],
        s,
    )
    ring(
        lens,
        [
            (0.313, 2.070, 0.588),
            (0.503, 2.071, 0.603),
            (0.686, 1.998, 0.681),
            (0.751, 1.946, 0.715),
        ],
        0.019,
    )
    ring(
        chrome,
        [(0.289, 2.066, 0.557), (0.531, 2.057, 0.576), (0.701, 1.984, 0.656)],
        0.009,
    )
    bar(amber, (s * 0.735, 1.949, 0.69), (s * 0.776, 1.912, 0.70), 0.027, 0.031)
    for i in range(2):
        box(lens, (s * (0.406 + i * 0.079), 2.067, 0.609), (0.049, 0.033, 0.049), 0.017)
    contour(
        rubber,
        [
            (0.46, 2.062, 0.267),
            (0.632, 2.037, 0.278),
            (0.73, 1.975, 0.401),
            (0.708, 1.998, 0.532),
            (0.581, 2.061, 0.484),
        ],
        s,
    )
    ring(
        chrome,
        [(0.54, 2.054, 0.299), (0.636, 2.036, 0.343), (0.705, 2.014, 0.502)],
        0.012,
    )
    box(lens, (s * 0.612, 2.057, 0.38), (0.106, 0.019, 0.029), 0.009)
    # Rear lamp follows the hatch return.
    contour(
        rear,
        [
            (0.405, -2.051, 0.761),
            (0.664, -2.014, 0.723),
            (0.785, -1.921, 0.862),
            (0.754, -1.964, 0.927),
            (0.689, -2.01, 0.883),
            (0.367, -2.054, 0.871),
        ],
        s,
        True,
    )
    ring(
        rear,
        [(0.39, -2.063, 0.841), (0.631, -2.03, 0.814), (0.758, -1.978, 0.899)],
        0.023,
    )
    ring(lens, [(0.474, -2.052, 0.788), (0.621, -2.043, 0.768)], 0.012)
    box(rear, (0.617 * s, -2.015, 0.352), (0.154, 0.033, 0.031), 0.012)
    box(rubber, (0.592 * s, -2.019, 0.263), (0.211, 0.045, 0.058), 0.02)
    # Pressed tailgate, bumper crease and side marker
    ring(
        rubber,
        [
            (0.537, -1.931, 0.968),
            (0.561, -2.014, 0.889),
            (0.504, -2.047, 0.749),
            (0.496, -2.044, 0.486),
            (0.449, -2.048, 0.414),
            (0, -2.048, 0.409),
        ],
        0.005,
    )
    box(chrome, (0.583 * s, -2.034, 0.345), (0.205, 0.017, 0.009), 0)
    bar(rear, (0.741 * s, -1.97, 0.857), (0.772 * s, -1.88, 0.904), 0.054, 0.044)
    ring(
        rubber,
        [
            (0.736, -1.967, 0.893),
            (0.669, -2.031, 0.932),
            (0.399, -2.043, 0.885),
            (0.346, -2.052, 0.826),
        ],
        0.006,
    )
    box(amber, (s * 0.864, 0.995, 0.757), (0.017, 0.091, 0.032), 0.01)
    ring(
        chrome,
        [(0.365, 2.069, 0.618), (0.495, 2.070, 0.641), (0.671, 2.019, 0.694)],
        0.005,
    )

contour(
    rubber,
    [
        (-0.456, 2.059, 0.279),
        (0.456, 2.059, 0.279),
        (0.329, 2.064, 0.509),
        (-0.329, 2.064, 0.509),
    ],
)
for z in [0.293, 0.335, 0.38, 0.43]:
    box(rubber, (0, 2.07, z), (1.04 - z * 0.79, 0.044, 0.019), 0.005)
    box(chrome, (0, 2.094, z + 0.006), (0.975 - z * 0.77, 0.008, 0.005), 0)
box(rubber, (0, 2.058, 0.592), (0.692, 0.025, 0.131), 0.046)
box(chrome, (0, 2.073, 0.645), (0.676, 0.016, 0.019), 0.008)
box(rubber, (0, 2.046, 0.238), (1.115, 0.067, 0.046), 0.018)
box(rubber, (0, -2.018, 0.246), (1.333, 0.071, 0.116), 0.044)
box(chrome, (0, -2.034, 0.728), (0.415, 0.023, 0.031), 0.011)
box(rubber, (-0.064, -1.88, 1.047), (0.596, 0.033, 0.021), 0.006)
box(body, (0, -1.60, 1.447), (1.164, 0.266, 0.054), 0.026)
box(rear, (0, -1.735, 1.445), (0.301, 0.018, 0.029), 0.004)
box(body, (0, -2.034, 0.376), (1.104, 0.077, 0.079), 0.029)
box(rubber, (0, -2.043, 0.56), (0.43, 0.044, 0.22), 0.02)
box(body, (0, -2.064, 0.676), (0.426, 0.061, 0.054), 0.021)
strip(chrome, [(-0.501, -2.041, 0.38), (0, -2.087, 0.38), (0.501, -2.041, 0.38)], 0.009)
box(chrome, (0, 2.077, 0.609), (0.083, 0.015, 0.042), 0.012)
plate = paint("Plate", 0xF6F6E9, 0.06, 0.43)
for sign, y, z in [(-1, -2.068, 0.55), (1, 2.085, 0.472)]:
    box(plate, (0, y, z), (0.33, 0.017, 0.165), 0.005)
    # Fictional markings. No real names, locality or registration.
    for j, code in enumerate([0x6D, 0x4F, 0x7B, 0x77]):
        x = (j - 1.5) * 0.063 + (-0.013 if j < 2 else 0.013)
        for k, (u, w, h, v) in enumerate(
            [
                (0, 0.03, 0.027, 0.006),
                (0.014, 0.015, 0.006, 0.03),
                (0.014, -0.015, 0.006, 0.03),
                (0, -0.03, 0.027, 0.006),
                (-0.014, -0.015, 0.006, 0.03),
                (-0.014, 0.015, 0.006, 0.03),
                (0, 0, 0.027, 0.006),
            ]
        ):
            if code & (1 << k):
                box(
                    rubber,
                    (-sign * (x + u), y + 0.010 * sign, z + w - 0.014),
                    (h, 0.003, v),
                    0,
                )
    box(rubber, (0, y + 0.010 * sign, z - 0.014), (0.021, 0.003, 0.005), 0)
    for t in [-0.117, 0.117]:
        box(chrome, (t, y + 0.011 * sign, z + 0.052), (0.014, 0.009, 0.014), 0)
    for j in range(6):
        box(
            rubber,
            ((j - 2.5) * 0.019, y + 0.010 * sign, z + 0.049),
            (0.01, 0.003, 0.012),
            0,
        )

# Silhouette and sidewall; narrow backlit alloy spokes around solid hubs.
wheels = {"AxleFront": [], "AxleRear": []}
for y in arches:
    for s in (-1, 1):
        before = set(bpy.context.scene.objects)
        v, faces = [], []
        for step in range(33):
            a = pi * step / 16
            for j, (x, r) in enumerate(
                [
                    (0.639, 0.201),
                    (0.641, 0.277),
                    (0.663, 0.308),
                    (0.789, 0.308),
                    (0.822, 0.285),
                    (0.834, 0.248),
                    (0.83, 0.199),
                    (0.639, 0.201),
                ]
            ):
                v.append((s * x, y + r * sin(a), 0.308 + r * cos(a)))
                if step and j:
                    k = len(v) - 1
                    f = (k - 9, k - 1, k, k - 8)
                    faces.append(f if s < 0 else tuple(reversed(f)))
        part([rubber], v, faces, smooth=True)
        disk(chrome, (s * 0.826, y, 0.308), 0.212, 0.018)
        disk(rubber, (s * 0.834, y, 0.308), 0.19, 0.01)
        disk(chrome, (s * 0.842, y, 0.308), 0.059, 0.022)
        for j in range(5):
            a = j * pi * 0.4
            box(
                rubber,
                (s * 0.852, y + 0.039 * sin(a), 0.308 + 0.039 * cos(a)),
                (0.007, 0.012, 0.012),
                0,
            )
        for j in range(7):
            a = 2 * pi * j / 7
            for offset in [-0.139, 0.139]:
                bar(
                    chrome,
                    (s * 0.842, y + 0.051 * sin(a), 0.308 + 0.051 * cos(a)),
                    (
                        s * 0.844,
                        y + 0.198 * sin(a + offset),
                        0.308 + 0.198 * cos(a + offset),
                    ),
                    0.017,
                    0.024,
                )
        wheels["AxleFront" if y > 0 else "AxleRear"].extend(
            set(bpy.context.scene.objects) - before
        )

B.object.select_all(action="SELECT")
bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
B.object.convert(target="MESH")


def join(obs, name):
    B.object.select_all(action="DESELECT")
    for ob in obs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    B.object.join()
    B.object.transform_apply(location=True, rotation=True, scale=True)
    ob = bpy.context.object
    ob.name = name
    if name.startswith("Axle"):
        B.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")


join(
    [
        ob
        for ob in bpy.context.scene.objects
        if ob not in wheels["AxleFront"] + wheels["AxleRear"]
    ],
    "Hatchback",
)
for name, obs in wheels.items():
    join(sorted(obs, key=lambda item: item.name), name)
B.export_scene.gltf(
    filepath=str(out / "hatch.glb"),
    export_format="GLB",
    export_yup=True,
    export_cameras=False,
)
