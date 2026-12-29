"""Bake a small right-hand-drive interior and two poses of the existing
CC0 clothed MakeHuman meshes. Axes in Blender: X right, Y forward, Z up.
From the repository root: blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/cabin.py
"""

from pathlib import Path
from math import atan2, cos, hypot, sin, pi, radians, sqrt
import gzip
import struct
import sys

import bpy
import bmesh
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

root = Path("public/kokusai")
B = bpy.ops
B.object.select_all(action="SELECT")
B.object.delete(use_global=False)
wheel = (0.335, 0.565, 0.878)
tilt = radians(24)
seat = (0.126, 0.139, 0.14)
black = (0.031, 0.033, 0.04)
cloth = (0.071, 0.080, 0.087)
steel = (0.29, 0.31, 0.34)
neutral = (0.11, 0.12, 0.11)


def cabin():
    """The shell is shared with empty parked cars. No glass panes here."""
    coords, faces, values = [], [], []

    def put(mesh, colour, transform, moving=False):
        bmesh.ops.transform(mesh, matrix=transform, verts=list(mesh.verts))
        bmesh.ops.triangulate(mesh, faces=list(mesh.faces))
        mesh.verts.index_update()
        off = len(coords)
        for v in mesh.verts:
            coords.append(v.co.copy())
            values.append((colour, 1 if moving else 0))
        for f in mesh.faces:
            faces.append(tuple(off + v.index for v in f.verts))
        mesh.free()

    def block(p, size, tint, radius=0, slope=0, moving=False):
        mesh = bmesh.new()
        bmesh.ops.create_cube(mesh, size=1)
        bmesh.ops.scale(mesh, vec=Vector(size), verts=list(mesh.verts))
        if radius:
            bmesh.ops.bevel(
                mesh,
                geom=list(mesh.edges),
                offset=radius,
                segments=1,
                profile=0.5,
                affect="EDGES",
            )
        put(mesh, tint, Matrix.Translation(p) @ Matrix.Rotation(slope, 4, "X"), moving)

    # Slightly raked front bucket seats, padded wings, stalks and headrests.
    for side in (-1, 1):
        x = side * wheel[0]
        block((x, -0.056, 0.793), (0.485, 0.116, 0.583), cloth, 0.043, 0.174)
        block((x, -0.011, 0.84), (0.315, 0.067, 0.426), seat, 0.027, 0.174)
        for d in (-1, 1):
            block(
                (x + d * 0.177, 0.002, 0.842),
                (0.081, 0.102, 0.422),
                cloth,
                0.035,
                0.174,
            )
            block((x + d * 0.068, -0.095, 1.117), (0.014, 0.014, 0.127), steel)
        block((x, -0.092, 1.2), (0.242, 0.129, 0.197), seat, 0.044, -0.076)
        block((x, -0.849, 1.118), (0.231, 0.131, 0.192), cloth, 0.042)
    block((0, -0.858, 0.786), (1.201, 0.181, 0.527), cloth, 0.066, 0.097)
    block((0, -0.95, 0.936), (1.22, 0.32, 0.069), black, 0.027)
    # The shaded dash and instrument binnacle. The rim, spokes and hands
    # turn about the same inclined steering axis, not the mesh centre.
    block((0, 0.843, 0.853), (1.295, 0.296, 0.14), black, 0.049)
    block((0.339, 0.733, 0.927), (0.34, 0.172, 0.1), cloth, 0.042)
    block((0.335, 0.654, 0.848), (0.081, 0.24, 0.08), black, 0.02, -0.35)
    block((-0.247, 0.701, 0.88), (0.658, 0.022, 0.028), steel, 0.006)
    ring = bmesh.new()
    segments = 26
    arc = [
        [
            ring.verts.new(
                (
                    (0.161 + 0.014 * cos(b)) * cos(a),
                    0.014 * sin(b),
                    (0.161 + 0.014 * cos(b)) * sin(a),
                )
            )
            for b in [k * pi / 3 for k in range(6)]
        ]
        for a in [k * 2 * pi / segments for k in range(segments)]
    ]
    for i in range(segments):
        for j in range(6):
            ring.faces.new([arc[i - 1][j - 1], arc[i][j - 1], arc[i][j], arc[i - 1][j]])
    bmesh.ops.recalc_face_normals(ring, faces=list(ring.faces))
    put(ring, black, Matrix.Translation(wheel) @ Matrix.Rotation(-tilt, 4, "X"), True)
    block(wheel, (0.289, 0.03, 0.026), cloth, 0.01, moving=True)
    block(wheel, (0.113, 0.064, 0.108), black, 0.019, -tilt, moving=True)
    block(
        (wheel[0], 0.545, 0.897),
        (0.039, 0.018, 0.023),
        steel,
        0.004,
        -tilt,
        moving=True,
    )
    return coords, faces, values


def smooth(x):
    x = max(0, min(1, x))
    return x * x * (3 - 2 * x)


def pose(female, arm, x, z, forward):
    # In the two source poses the palms sit by the hips. Bind the upper
    # and lower arm separately about the elbow to preserve both volumes.
    k, hip = (1.053, 0.835) if female else (1, 0.893)
    h = (z - hip) * k
    y, high = 0.133 + forward * k - 0.128 * h, 0.462 + h
    across, motion = -x * k, 2
    w = arm / 255
    if w:
        z0, y0, upper = (1.063, -0.020, 0.69) if female else (1.108, 0.017, 0.76)
        dz, dy, ax = (z - z0) * k, (forward - y0) * k, abs(across)
        palm_z, palm_y = (0.774, 0.058) if female else (0.774, 0.092)
        palm_x = 0.208 if female else 0.228
        grip_y, grip_z = wheel[1] + 0.017, wheel[2] + 0.039
        reach = hypot(palm_z - z0, palm_y - y0) * k
        # The elbows remain below the dash. Keep the source wrist-to-
        # elbow span even when the two models have different statures.
        ey = grip_y - sqrt(reach * reach - 0.144**2)
        ez = grip_z - 0.144
        lower = atan2(0.144, grip_y - ey) - atan2(palm_z - z0, palm_y - y0)
        bend = smooth(0.5 - dz / 0.11)
        angle = upper + (lower - upper) * bend
        arm_y = ey + cos(angle) * dy - sin(angle) * dz
        arm_z = ez + sin(angle) * dy + cos(angle) * dz
        grip = smooth(-dz / 0.28)
        lateral = ax + (0.157 - palm_x) * grip
        # Curl the fingers around the steering wheel instead of pushing
        # all the fingertips into the gauge cluster.
        hand = smooth((0.89 - z) / 0.092)
        if hand:
            a = (arm_z - wheel[2]) * cos(tilt) + (arm_y - wheel[1]) * sin(tilt)
            b = (arm_y - wheel[1]) * cos(tilt) - (arm_z - wheel[2]) * sin(tilt)
            radius = max(0.1, hypot(lateral, a))
            curl = smooth((palm_z + 0.02 - z) / 0.119) * 2.75
            depth = 0.033 * sin(curl) - 0.014 + 0.4 * b
            ratio = (0.159 + 0.021 * cos(curl) + 0.45 * (radius - 0.16)) / radius
            lateral *= 1 + hand * (ratio - 1)
            arc = a * ratio
            arm_y += (wheel[1] + cos(tilt) * depth + sin(tilt) * arc - arm_y) * hand
            arm_z += (wheel[2] + cos(tilt) * arc - sin(tilt) * depth - arm_z) * hand
        across += w * ((1 if across > 0 else -1) * lateral - across)
        y += w * (arm_y - y)
        high += w * (arm_z - high)
        motion = round(2 + 94 * w * grip)
    return Vector((wheel[0] + across, y, high)), motion


def person(i):
    data = gzip.decompress((root / "walkers.bin").read_bytes())
    offset = 0
    for j in range(i + 1):
        n, m = struct.unpack_from("<II", data, offset)
        offset += 8
        if j < i:
            offset += n * 12 + m * 2
    rows = list(struct.iter_unpack("<hhhHHBB", data[offset : offset + 12 * n]))
    offset += 12 * n
    triangles = list(struct.iter_unpack("<HHH", data[offset : offset + 2 * m]))
    image = bpy.data.images.load(str((root / f"walker{i}.webp").resolve()))
    rgb = image.pixels[:]
    w, h = image.size
    vertices, values = [], []
    for x, z, y, u, v, arm, tag in rows:
        p, twist = pose(i == 3, arm, x / 10000, z / 10000, y / 10000)
        vertices.append(p)
        # Walker UVs are stored top-down, Blender images start at
        # the bottom, as in the browser's flipped texture upload.
        at = 4 * (int(u * w / 65536) + w * (h - 1 - int(v * h / 65536)))
        colour = rgb[at : at + 3]
        if tag == 1:
            fold = 0.22 + 0.76 * smooth(sum(colour) * 1.2)
            colour = tuple(
                c * fold
                for c in ((0.11, 0.23, 0.32) if i == 0 else (0.44, 0.32, 0.216))
            )
        # Tint transparent edges of the hair cards and the small iris
        # islands. Avoid picking the clear background colour at UV seams.
        elif tag == 2:
            colour = tuple(0.012 + min(0.065, c) * 0.66 for c in colour)
        elif tag >= 4:
            colour = (0.024, 0.019, 0.015)
        elif tag == 0:
            value = max(0.45, min(1.0, sum(colour) / 0.92))
            colour = tuple(v * value for v in (0.46, 0.283, 0.19))
        values.append((colour, twist))
    # Only the upper body can be seen from outside the car.
    faces = [tri for tri in triangles if min(vertices[t].z for t in tri) > 0.428]
    source = bpy.data.meshes.new("driver")
    source.from_pydata(vertices, [], faces)
    obj = bpy.data.objects.new("driver", source)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    # Merge duplicate UV seams before reduction. Only baked vertex colour
    # survives the export, and separated seams would split during simplification.
    clean = bmesh.new()
    clean.from_mesh(source)
    bmesh.ops.remove_doubles(clean, verts=list(clean.verts), dist=0.00045)
    clean.to_mesh(source)
    clean.free()
    mod = obj.modifiers.new("mobile", "DECIMATE")
    mod.ratio = min(1, 1420 / len(faces))
    B.object.modifier_apply(modifier=mod.name)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bm.verts.index_update()
    verts = [v.co.copy() for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    tree = KDTree(len(vertices))
    for k, p in enumerate(vertices):
        tree.insert(p, k)
    tree.balance()
    return verts, faces, [values[tree.find(v)[1]] for v in verts]


def encode(mesh, environment):
    positions, faces, paints = mesh
    verts, tris, _ = environment
    tree = BVHTree.FromPolygons(
        verts + positions,
        tris + [tuple(j + len(verts) for j in t) for t in faces],
        all_triangles=True,
    )
    stream = bytearray(struct.pack("<HH", len(positions), len(faces)))
    normals = [Vector() for _ in positions]
    for tri in faces:
        a, b, c = (positions[j] for j in tri)
        n = (b - a).cross(c - a).normalized()
        for j in tri:
            normals[j] += n
    # Fibonacci hemisphere occlusion baked in cabin space. The roof sits
    # above this mesh and attenuates the upper lobe of the ambient light.
    for k, p in enumerate(positions):
        n = normals[k].normalized()
        vis = 0
        weight = 0
        for i in range(56):
            z = (i + 0.5) / 28 - 1
            r = sqrt(1 - z * z)
            d = Vector((cos(i * 2.39996) * r, sin(i * 2.39996) * r, z))
            f = n.dot(d)
            if f < 0.01:
                continue
            weight += f
            if tree.ray_cast(p + n * 0.004, d, 0.543)[0] is None:
                vis += f * (1 - 0.54 * max(0, d.z))
        tint, motion = paints[k]
        gain = 0.25 + 0.75 * vis / max(1, weight)
        srgb = [min(255, round(255 * (max(0, v) * gain) ** (1 / 2.2))) for v in tint]
        stream += struct.pack(
            "<hhhBBBB", *(round(v * 1000) for v in (p.x, p.z, -p.y)), *srgb, motion
        )
    for t in faces:
        stream += struct.pack("<HHH", *t)
    print(
        len(positions),
        "vertices,",
        len(faces),
        "triangles",
        "bounds",
        [(round(min(a), 3), round(max(a), 3)) for a in zip(*positions)],
    )
    return stream


shell = cabin()
out = bytearray(b"CAB1")
out += encode(shell, ([], [], []))
for i in [0, 3]:
    out += encode(person(i), shell)
target = Path(
    sys.argv[sys.argv.index("--") + 1]
    if "--" in sys.argv
    else "public/street/cabins.bin"
)
target.write_bytes(gzip.compress(bytes(out), mtime=0))
print(target, target.stat().st_size, "bytes")
