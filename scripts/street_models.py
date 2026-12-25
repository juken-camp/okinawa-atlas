"""blender -b -t 2 -P scripts/street_models.py — original, unbranded scenery in metres."""

from pathlib import Path
from math import pi, sin, cos
import bpy
from mathutils import Vector

B = bpy.ops
out = Path(__file__).resolve().parents[1] / "public" / "street"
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
        m.segments = 3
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


def loft(mat, levels, r):
    # softened corners in plan, swept over hand-set cross sections
    vs = []
    fs = []
    for z, w, y1, y2 in levels:
        for x, y, a in [
            (w - r, y2 - r, 0),
            (-w + r, y2 - r, 1),
            (-w + r, y1 + r, 2),
            (w - r, y1 + r, 3),
        ]:
            for k in range(4):
                theta = (a + k / 3) * pi / 2
                vs.append((x + cos(theta) * r, y + sin(theta) * r, z))
    for i in range(len(levels) - 1):
        for j in range(16):
            a = i * 16 + j
            b = i * 16 + (j + 1) % 16
            fs.append((a, b, b + 16, a + 16))
    fs.extend((tuple(reversed(range(16))), tuple(range(len(vs) - 16, len(vs)))))
    me = bpy.data.meshes.new("Coachwork")
    me.from_pydata(vs, [], fs)
    me.materials.append(mat)
    ob = bpy.data.objects.new("Panel", me)
    bpy.context.collection.objects.link(ob)
    for p in me.polygons[:-2]:
        p.use_smooth = True


body = paint("Paint", 0xDBDEDC, 0.32, 0.20)
rubber = paint("Tyre", 0x19191C, 0.01, 0.72)
glass = paint("Smoked glass", 0x233948, 0.51, 0.12)
chrome = paint("Trim", 0xB3BAC1, 0.8, 0.21)
lens = paint("Headlight", 0xE2F4FC, 0.17, 0.12)
rear = paint("Tail", 0xB51B10, 0.24, 0.22)
amber = paint("Amber", 0xFFAC1C)
stripe = paint("Taxi stripe", 0x008769, 0.18, 0.34)
for taxi in (False, True):
    B.object.select_all(action="SELECT")
    B.object.delete()
    axles = { "AxleFront": [], "AxleRear": [] }
    w, L, H = (0.86, 2.24, 1.47) if taxi else (0.73, 1.695, 1.81)
    belt = 0.91 if taxi else 0.98
    loft(
        body,
        [
            (0.20, w - 0.12, -L + 0.16, L - 0.14),
            (0.28, w - 0.03, -L + 0.04, L - 0.04),
            (0.43, w, -L, L),
            (0.68, w, -L + 0.02, L - 0.03),
            (belt - 0.13, w - 0.022, -L + 0.06, L - 0.066),
            (belt, w - 0.042, -L + 0.10, L - (0.53 if taxi else 0.24)),
        ],
        0.185,
    )
    a, b = (-1.55, 1.23) if taxi else (-1.6, 1.24)
    c, d = (-0.98, 0.59) if taxi else (-1.51, 0.91)
    loft(
        glass,
        [
            (belt - 0.04, w - 0.024, a, b),
            (H - 0.16, w - 0.095, c - 0.055, d + 0.052),
            (H - 0.085, w - 0.12, c, d),
        ],
        0.119,
    )
    loft(
        body,
        [
            (H - 0.108, w - 0.09, c - 0.045, d + 0.041),
            (H - 0.055, w - 0.098, c - 0.027, d + 0.02),
            (H - 0.009, w - 0.165, c + 0.05, d - 0.042),
            (H, w - 0.28, c + 0.15, d - 0.14),
        ],
        0.138,
    )
    for s in [-1, 1]:
        # window frames, mirrors, door handles, panel seams
        for low, high in [(a, c), (b, d), (-0.08, -0.08), (-0.94, -0.94)]:
            mid = Vector(((w - 0.069) * s, (low + high) * 0.5, (belt + H - 0.09) * 0.5))
            delta = Vector((-0.087 * s, high - low, H - 0.09 - belt))
            ob = box(
                body if low in (a, b) else rubber,
                mid,
                (0.063, 0.084, delta.length + 0.025),
                0.017,
            )
            ob.rotation_euler = delta.to_track_quat("Z", "Y").to_euler()
        box(chrome, (s * (w - 0.021), -0.15, belt), (0.026, 2.49, 0.033))
        box(rubber, (s * w, -0.06, 0.62), (0.012, 0.016, 0.57), 0)
        for y in [-0.86, 0.095]:
            box(chrome, (s * w, y, belt - 0.12), (0.036, 0.17, 0.033), 0.015)
        box(body, (s * (w + 0.058), 1.005, belt + 0.09), (0.218, 0.139, 0.12), 0.049)
        box(rubber, (s * (w + 0.047), 1.004, belt + 0.029), (0.23, 0.136, 0.047), 0.02)
        if taxi:
            box(stripe, (s * w, -0.05, 0.71), (0.027, 4.04, 0.117))
        for y in ([-1.31, 1.33] if taxi else [-1.15, 1.146]):
            before = set(bpy.context.scene.objects)
            disk(rubber, (s * (w - 0.072), y, 0.315), 0.322, 0.205)
            disk(chrome, (s * (w + 0.034), y, 0.315), 0.213, 0.017)
            disk(rubber, (s * (w + 0.045), y, 0.315), 0.181, 0.012)
            disk(chrome, (s * (w + 0.062), y, 0.315), 0.07, 0.03)
            for j in range(8):
                t = j * pi / 4
                box(
                    chrome,
                    (s * (w + 0.061), y + 0.123 * sin(t), 0.315 + 0.123 * cos(t)),
                    (0.014, 0.043, 0.137),
                    0.006,
                    -t,
                )
            axles["AxleFront" if y > 0 else "AxleRear"].extend(
                set(bpy.context.scene.objects) - before
            )
        # Recessed optical units with a reflector lip, projectors and a
        # wraparound corner indicator. Use existing car materials throughout.
        x = s * (w - 0.277)
        box(chrome, (x, L - .026, .676), (.447, .108, .19 if taxi else .265), .044)
        box(rubber, (x, L + .018, .676), (.414, .032, .154 if taxi else .224), .023)
        for u in (-.114, .027):
            cx = x + s * u
            for mat, rad, dy in [(chrome, .067, .038), (rubber, .051, .046), (lens, .034, .055)]:
                B.mesh.primitive_cylinder_add(vertices=12, radius=rad, depth=.012,
                    rotation=(pi/2, 0, 0), location=(cx,L+dy,.674))
                finish(mat)
        box(lens, (x, L+.036, .748 if taxi else .77), (.347,.017,.016), .004)
        box(amber, (s*(w-.124), L+.024,.668), (.068,.035,.103), .015)
        box(chrome, (s*(w-.063), L-.15,.671), (.036,.225,.166), .017)
        # Glazing gasket and bonnet seams. Ground-level shadows under the sills.
        box(rubber, (s*.347, b+.004,belt+.008), (.697,.04,.035),.007)
        box(rubber, (s*w, -.06,.292), (.031,1.57,.042),.006)
        if taxi:
            box(chrome, (s*.64,1.45,belt-.001), (.016,.71,.017),.004)
            box(rubber, (s*.643,1.45,belt+.006), (.009,.725,.01),0)
            box(chrome, (s*.595,L-.014,.513), (.43,.071,.03), .009)
        for yw in ([-1.31,1.33] if taxi else [-1.15,1.146]):
            for i in range(11):
                t=(i+.5)*pi/11
                box(rubber,(s*(w+.003),yw+.337*cos(t),.315+.337*sin(t)),
                    (.029,.102,.026),0,t-pi/2)
        box(rear, (s * (w - 0.16), -L + 0.028, 0.694), (0.228, 0.085, 0.234), 0.034)
        box(rubber, (s * (w - 0.22), L - 0.014, 0.38), (0.217, 0.062, 0.098), 0.025)
        box(lens, (s * (w - 0.22), L + 0.014, 0.38), (0.124, 0.021, 0.047), 0.009)
    box(rubber, (0, L - 0.016, 0.62), (0.775, 0.092, 0.324), 0.031)
    box(chrome,(0,L+.019,.801),(.802,.055,.034),.011)
    box(chrome,(0,L+.027,.477),(.76,.036,.018),.006)
    for x in (-.377,.377):
        box(chrome,(x,L+.033,.639),(.021,.028,.313),.005)
    for k in range(5):
        box(chrome, (0, L + 0.032, 0.51 + 0.056 * k), (0.761, 0.023, 0.013), 0.004)
    box(rubber, (0, L, 0.338), (0.84, 0.08, 0.132), 0.018)
    for k in range(7):
        box(rubber,((k-3)*.109,L+.046,.366),(.014,.015,.151),0)
    box(chrome,(0,L+.045,.431),(.373,.047,.192),.01)
    box(stripe if taxi else amber, (0, L + 0.054, 0.432), (0.34, 0.034, 0.17), 0.007)
    for j in range(4):
        box(
            lens if taxi else rubber,
            (-0.099 + 0.066 * j, L + 0.075, 0.413),
            (0.026, 0.009, 0.054),
            0.002,
        )
    # Rear fascia and hatch. The stylised plate has no real registration.
    box(rubber, (0, -L + 0.006, 0.35), (w * 1.77, 0.083, 0.095), 0.028)
    box(chrome, (0, -L - 0.017, 0.421), (w * 1.71, 0.033, 0.02), 0.008)
    box(rubber, (0, -L + 0.011, 0.562), (0.453, 0.067, 0.227), 0.017)
    box(stripe if taxi else amber, (0, -L - 0.03, 0.563), (0.338, 0.023, 0.169), 0.008)
    box(chrome, (0, -L - 0.008, 0.72), (0.72, 0.051, 0.039), 0.009)
    for j in range(4):
        box(lens if taxi else rubber, (-0.1 + 0.068 * j, -L - 0.043, 0.542),
            (0.027, 0.008, 0.053), 0.002)
    for side in (-1, 1):
        x = side * (w - 0.175)
        box(rubber, (x, -L + 0.022, 0.685), (0.26, 0.054, 0.269), 0.025)
        box(amber, (x, -L - 0.016, 0.759), (0.189, 0.017, 0.038), 0.006)
        box(chrome, (x, -L - 0.016, 0.619), (0.173, 0.017, 0.029), 0.006)
        box(rear, (x, -L - 0.033, 0.343), (0.118, 0.019, 0.026), 0.007)
        # Front blades and bonnet crease.
        box(rubber, (side * 0.282, b + 0.034, belt + 0.016), (0.508, 0.037, 0.023), 0.006)
        box(chrome, (side * (w - 0.083), 0, 0.237), (0.06, 1.69, 0.036), 0.008)
    if not taxi:
        box(body, (0, c - 0.044, H - 0.04), (1.196, 0.209, 0.059), 0.024)
        box(rear, (0, c - 0.148, H - 0.047), (0.32, 0.019, 0.028), 0.007)
        box(rubber, (0, a - 0.015, belt + 0.065), (1.21, 0.037, 0.077), 0.015)
        box(rubber, (-0.142, a - 0.052, belt + 0.132), (0.605, 0.027, 0.028), 0.007)
        box(rubber, (0.089, a - 0.039, belt + 0.095), (0.041, 0.031, 0.109), 0.01)
        for j in range(6):
            box(rubber, (0, a - 0.007, belt + 0.207 + j * 0.069), (1.008, 0.013, 0.004), 0)
    if taxi:
        box(lens, (0, -0.18, H + 0.087), (0.42, 0.184, 0.17), 0.059)
        box(stripe, (0, -0.18, H + 0.017), (0.45, 0.21, 0.052), 0.024)
        box(stripe, (0, 0.02, H), (0.32, 1.09, 0.014))
    # Preserve each wheel pair as a rigid body with its pivot at the hub.
    # Spokes must rotate independently of the paint and trim in the browser.
    def join(parts, name):
        B.object.select_all(action="DESELECT")
        for ob in parts:
            ob.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        B.object.join()
        B.object.transform_apply(location=True, rotation=True, scale=True)
        ob = bpy.context.object
        ob.name = name
        if name.startswith("Axle"):
            B.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
    wheels = axles["AxleFront"] + axles["AxleRear"]
    join([ob for ob in bpy.context.scene.objects if ob not in wheels], "Coachwork")
    for label, wheels in axles.items():
        join(sorted(wheels,key=lambda ob:ob.name), label)
    B.export_scene.gltf(
        filepath=str(out / ("taxi.glb" if taxi else "kei.glb")),
        export_format="GLB",
        export_yup=True,
        export_cameras=False,
    )
