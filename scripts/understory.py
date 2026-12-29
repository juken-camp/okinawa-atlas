"""Bake azimuth-independent ground and canopy views of branching shrubs.

From the project root, with Blender 4.3, Cycles and ImageMagick 6:
blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/understory.py -- ASSETS public/street/understory.webp

ASSETS/{shrub_04,periwinkle_plant}/ holds each Poly Haven CC0 1K glTF
with its .bin and textures/. Branches come from the 3D meshes. Neither
species, flower colour nor pruning at a particular site is a measurement.
"""

from pathlib import Path
from tempfile import TemporaryDirectory
import math
import random
import subprocess
import sys

import bpy
import numpy as np
from mathutils import Vector


ops = bpy.ops
root, target = (Path(arg).resolve() for arg in sys.argv[sys.argv.index("--") + 1:])
ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 10
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 2
scene.cycles.transparent_max_bounces = 8
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.resolution_x = scene.render.resolution_y = 288
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "Standard"
scene.world = bpy.data.worlds.new("Open sky")
scene.world.use_nodes = True
dome = scene.world.node_tree.nodes["Background"]
dome.inputs["Color"].default_value = (0.86, 0.95, 1.0, 1)
dome.inputs["Strength"].default_value = 2.15
ops.object.light_add(type="SUN")
key = bpy.context.object
key.data.energy = 2.8
key.data.color = (1.0, 0.954, 0.84)
key.data.angle = 0.48
key.rotation_euler = (0.24, -0.16, 0)
ops.object.camera_add()
cam = bpy.context.object
scene.camera = cam
cam.data.type = "ORTHO"
cam.data.ortho_scale = 0.59


def templates(name):
    ops.import_scene.gltf(filepath=str(root / name / (name + ".gltf")))
    meshes = []
    for item in tuple(scene.objects):
        if item.type == "MESH":
            meshes.append(item.data)
            bpy.data.objects.remove(item, do_unlink=True)
    return meshes


def shoots():
    # Poly Haven's four shoots share a material, with their bases on one axis.
    # Split the source along gaps between their stems. Retain original UVs.
    src, = templates("shrub_04")
    src.calc_loop_triangles()
    pos = np.array([v.co for v in src.vertices], dtype=np.float64)
    indexes = np.array([f.loops[:] for f in src.loop_triangles])
    verts = np.array([v.vertex_index for v in src.loops])
    uv = np.array([v.uv[:] for v in src.uv_layers.active.data])
    region = np.digitize(pos[verts[indexes], 0].mean(axis=1), [-0.414, -0.27, -0.118])
    for part in range(4):
        use = indexes[region == part]
        original, faces = np.unique(verts[use], return_inverse=True)
        points = pos[original]
        stem = points[points[:, 2] <= points[:, 2].min() + 0.011]
        points -= stem.mean(axis=0)
        mesh = bpy.data.meshes.new("Stem %d" % part)
        mesh.from_pydata(points.tolist(), [], faces.reshape(-1, 3).tolist())
        mesh.uv_layers.new().data.foreach_set("uv", uv[use].astype("f").ravel())
        mesh.materials.append(src.materials[0])
        yield mesh


sprigs = list(shoots())
flowers = templates("periwinkle_plant")


def cluster(slot, dest):
    rng = random.Random(7901 + 721 * slot)
    plants = []
    for i in range(61):
        angle = i * 2.399963 + rng.uniform(-0.21, 0.21)
        depth = math.sqrt((i + 0.5) / 61)
        radius = (0.109 if slot == 1 else 0.134) * depth
        petal = (slot == 3 and i % 5 == 0) or (slot == 2 and i % 16 == 1)
        mesh = rng.choice(flowers if petal else sprigs)
        sprig = bpy.data.objects.new("Leaf cluster", mesh)
        scene.collection.objects.link(sprig)
        plants.append(sprig)
        # Radiating, slightly bowed outer growth. The crown has its own
        # outline from above. It is never the flat curb-facing image.
        sprig.location = (math.cos(angle) * radius, math.sin(angle) * radius, 0.0)
        sprig.rotation_euler = (0, depth * 0.38, angle + rng.uniform(-0.95, 0.95))
        height = max(v.co.z for v in mesh.vertices)
        head = (0.302 if slot == 1 else 0.258) * (1.0 - depth**2 * 0.16)
        size = head / height * rng.uniform(0.79, 1.06) * (1.09 if petal else 1)
        sprig.scale = (size * 0.91, size * 0.91, size)

    for top in (0, 1):
        focus = Vector((0, 0, 0.14))
        cam.location = focus + Vector((0, 0, 3) if top else (0, -3, 0.19))
        cam.rotation_euler = (focus - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(dest / f"{top}{slot}.png")
        ops.render.render(write_still=True)
    for obj in plants:
        bpy.data.objects.remove(obj, do_unlink=True)


with TemporaryDirectory() as temp:
    folder = Path(temp)
    for k in range(4):
        cluster(k, folder)
    subprocess.run(
        ["montage", *sorted(folder.glob("*.png")), "-background", "none",
         "-geometry", "208x208+0+0", "-tile", "4x2", "-define", "webp:method=6",
         "-quality", "84", target], check=True,
    )
