"""Optimise modular hardware for the pole assemblies in the street scene.

Poly Haven Modular Electricity Poles, CC0 (1k glTF with its original folder).
https://polyhaven.com/a/modular_electricity_poles
Use the arm and transformer hardware, without the original wooden pole.
blender -b --factory-startup -t 1 --python-exit-code 1 -P scripts/service-gear.py -- path/to/modular_electricity_poles_1k.gltf drive/service-gear.json
"""

import sys, json
from pathlib import Path
import bpy, bmesh
import numpy as np

src, dst = map(Path, sys.argv[sys.argv.index("--") + 1 :])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(src.resolve()))


def read(suffix):
    image = bpy.data.images.load(
        str(
            (
                src.parent
                / "textures"
                / f"modular_electricity_poles_pieces_{suffix}_1k.jpg"
            ).resolve()
        ),
        check_existing=True,
    )
    image.colorspace_settings.name = "sRGB" if suffix == "diff" else "Non-Color"
    w, h = image.size
    assert w and h
    result = np.empty((h, w, 4), np.float32)
    image.pixels.foreach_get(result.ravel())
    return result


diffuse = read("diff")
occlusion = read("arm")


def bake(name, goal):
    o = bpy.data.objects["preset_01_" + name]
    original = len(o.data.polygons)
    mesh = bmesh.new()
    mesh.from_mesh(o.data)
    bmesh.ops.remove_doubles(mesh, verts=mesh.verts[:], dist=0.00018)
    mesh.to_mesh(o.data)
    mesh.free()
    mod = o.modifiers.new("Mobile silhouette", "DECIMATE")
    mod.ratio = goal / len(o.data.polygons)
    mod.use_collapse_triangulate = True
    view = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    geo = view.to_mesh()
    geo.calc_loop_triangles()
    vertices = [o.matrix_world @ v.co for v in geo.vertices]
    # glTF Y up, X is the horizontal direction along a crossarm.
    points = [
        (round((p.x + 2.5) * 1000), round(p.z * 1000), round(-p.y * 1000))
        for p in vertices
    ]
    uv = geo.uv_layers.active.data
    colors = []
    faces = []
    for face in geo.loop_triangles:
        pixels = []
        for loop in face.loops:
            u, v = uv[loop].uv
            k = (
                int(v * diffuse.shape[0]) % diffuse.shape[0],
                int(u * diffuse.shape[1]) % diffuse.shape[1],
            )
            pixels.append(diffuse[k][:3] * (0.46 + 0.54 * float(occlusion[k][0])))
        normal = face.normal
        # Small palette of galvanised greys, baked with the source's occlusion.
        level = round((np.mean(pixels) ** 0.4545 * 1.15 + 0.07) * 15)
        colors.append(min(15, max(1, level)))
        faces.extend(face.vertices)
    print(
        name,
        original,
        len(faces) // 3,
        "range",
        [(min(q), max(q)) for q in zip(*points)],
        "shade",
        round(np.mean(colors), 1),
    )
    view.to_mesh_clear()
    return [
        [v for p in points for v in p],
        faces,
        "".join(format(c, "x") for c in colors),
    ]


parts = {
    "arm": bake("connection_large_02", 330),
    "can": bake("transformer_01", 278),
    "box": bake("transformer_02", 104),
    "fuse": bake("fuse_02", 140),
}
dst.write_text(json.dumps(parts, separators=(",", ":")) + "\n")
print(dst, dst.stat().st_size)
