"""A distant-only 3D level for the two existing cars, baked with Blender 4.3.
Run at the repository root. Includes wheel wells, glass and lights in a
single material. Axis convention at export: Y up, forward along -Z, metres.
blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/parked.py
"""

import bpy, bmesh
import gzip, math, struct
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def geometry(obj, limit):
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.transform(obj.matrix_world)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.0018)
    # Collapse coplanar tessellation, but keep the colour boundaries.
    bmesh.ops.dissolve_limit(
        bm,
        angle_limit=0.085,
        verts=list(bm.verts),
        edges=list(bm.edges),
        delimit={"MATERIAL"},
    )
    # Omit isolated fine chrome, rivets and tyre lettering smaller than a pixel.
    visited = set()
    tiny = []
    for v in bm.verts:
        if v in visited:
            continue
        group = {v}
        todo = [v]
        while todo:
            a = todo.pop()
            for e in a.link_edges:
                b = e.other_vert(a)
                if b not in group:
                    todo.append(b)
                    group.add(b)
        visited.update(group)
        spread = sorted(
            max(p.co[k] for p in group) - min(p.co[k] for p in group) for k in range(3)
        )
        island = {f for p in group for f in p.link_faces}
        area = sum(face.calc_area() for face in island)
        lamp = any(
            mesh.materials[f.material_index].name
            in ("Headlight", "Tail", "Amber", "Plate")
            for f in island
        )
        if not lamp and (area < 0.029 or spread[-1] < 0.125 or max(spread[:2]) < 0.034):
            tiny.extend(group)
    bmesh.ops.delete(bm, geom=tiny, context="VERTS")
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    obj.matrix_world.identity()
    mod = obj.modifiers.new(name="distance", type="DECIMATE")
    mod.ratio = min(1.0, limit / max(1, len(mesh.polygons)))
    mod.use_collapse_triangulate = True
    bpy.context.view_layer.update()
    low = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    for face in low.polygons:
        tag = low.materials[face.material_index].name
        yield tag, face.normal.copy(), [
            (low.vertices[v].co.copy(), low.vertices[v].normal.copy())
            for v in face.vertices
        ]


def ambient(bvh, p, n):
    origin = p + n * 0.021
    t = n.orthogonal().normalized()
    b = n.cross(t)
    light = 0.0
    for i in range(13):
        phi = i * 2.399963229728653
        a = math.sqrt((i + 0.5) / 13)
        d = n * math.sqrt(1 - a * a) + a * (t * math.cos(phi) + b * math.sin(phi))
        hit = bvh.ray_cast(origin, d, 0.72)[3]
        light += (1 if hit is None else min(1, hit / 0.72)) * (
            0.77 + 0.28 * max(-0.75, d.z)
        )
    return min(1.0, 0.41 + 0.66 * light / 13) * (
        0.65 + 0.35 * min(1, (p.z + 0.05) * 1.48)
    )


def source(name, height):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(
        filepath=str(Path(f"public/street/{name}.glb").resolve()), merge_vertices=True
    )
    bpy.context.view_layer.update()
    parts = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    vertices = []
    polys = []
    for obj in parts:
        offset = len(vertices)
        vertices.extend(obj.matrix_world @ v.co for v in obj.data.vertices)
        polys.extend([i + offset for i in p.vertices] for p in obj.data.polygons)
    z0 = min(v.z for v in vertices)
    scale = height / (max(v.z for v in vertices) - z0)
    bvh = BVHTree.FromPolygons(vertices, polys)
    faces = []
    for obj in parts:
        wheel = obj.parent and obj.parent.name.startswith("Axle")
        faces += list(geometry(obj, 128 if wheel else 670))
    # A decimated tyre must still touch the support plane.
    # Per wheel rather than globally: an unconstrained collapse can pull
    # one tyre a few centimetres above the other three. Also cap the
    # occasional projection of a collapsed chrome strip outside the body.
    lower = [min(v[k] for v in vertices) for k in range(3)]
    upper = [max(v[k] for v in vertices) for k in range(3)]

    def side(v):
        return v.x > 0, v.y > 0

    bottoms = {}
    for _, _, face in faces:
        for v, _ in face:
            bottoms[side(v)] = min(bottoms.get(side(v), 1e3), v.z)

    def lift(p):
        w = min(1.0, max(0.0, (p.z - bottoms[side(p)]) / 0.28))
        return max(
            0.0, min(p.z - z0 + (z0 - bottoms[side(p)]) * (1 - w), upper[2] - z0)
        )

    def bound(p, k):
        return min(max(p[k], lower[k]), upper[k])

    pal = {
        "Paint": ((1.0, 1.0, 1.0), 255),
        "Smoked glass": ((0.015, 0.035, 0.056), 128),
        "Trim": ((0.37, 0.419, 0.465), 42),
        "Tyre": ((0.012, 0.013, 0.015), 0),
        "Headlight": ((0.61, 0.70, 0.75), 41),
        "Tail": ((0.44, 0.012, 0.006), 22),
        "Amber": ((0.90, 0.41, 0.036), 10),
        "Plate": ((0.83, 0.85, 0.81), 12),
    }
    indices = []
    rows = {}
    stats = {}
    for label, n, poly in faces:
        if len(poly) != 3 or n.length < 0.7:
            continue
        stats[label] = stats.get(label, 0) + 1
        rgb, finish = pal[label]
        for p, v in poly:
            N = n.lerp(v, 0.47).normalized() if n.dot(v) > 0.76 else n
            ao = ambient(bvh, p, N)

            def pos(q):
                return round(q * scale * 2000)

            xyz = pos(bound(p, 0)), pos(lift(p)), pos(-bound(p, 1))
            norm = [round(q * 127) for q in [N.x, N.z, -N.y]]
            colors = [round(math.sqrt(c * ao) * 255) for c in rgb]
            key = struct.pack("<hhhbbbBBBB", *xyz, *norm, *colors, finish)
            indices.append(rows.setdefault(key, len(rows)))
    print(name, len(rows), len(indices) // 3, stats)
    assert len(rows) < 3000 and stats["Paint"] > 32 and stats["Smoked glass"] >= 8
    return (
        struct.pack("<HH", len(rows), len(indices))
        + b"".join(rows)
        + struct.pack(f"<{len(indices)}H", *indices)
    )


raw = b"PRK1" + source("kei", 1.79) + source("hatch", 1.54)
data = gzip.compress(raw, mtime=0)
print("Bytes", len(data))
Path("public/street/parked.bin").write_bytes(data)
