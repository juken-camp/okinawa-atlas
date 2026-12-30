"""Bake the shared 3-by-2 woodland texture from two Poly Haven CC0 trees.

blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/grove-bake.py \
  -- ASSETS SCRATCH public/street/grove.webp

Use the island_tree_01 and island_tree_02 glTF 1K inputs of tree-canopy.py.
The profiles, two views through the crown and a tile of their branch material
share one draw and texture. There is no rock or ground in any profile.
"""
import json
from os.path import relpath
from pathlib import Path
import subprocess
import sys

import bpy
import numpy as np
from mathutils import Vector

source, folder, target = map(
    lambda x: Path(x).resolve(), sys.argv[sys.argv.index("--") + 1:]
)
folder.mkdir(exist_ok=True, parents=True)
ops = bpy.ops


def prepare(name):
    # Diffuse and cutouts alone. In the glTF download the leaf alpha is
    # supplied separately, and light direction changes when a tree rotates.
    doc = json.loads((source / (name + ".gltf")).read_text())
    for image in doc["images"]:
        image["uri"] = relpath(source / image["uri"], folder)
    for buf in doc["buffers"]:
        buf["uri"] = relpath(source / buf["uri"], folder)
    for mat in doc["materials"]:
        mat.pop("normalTexture", None)
        mat.pop("occlusionTexture", None)
        pbr = mat["pbrMetallicRoughness"]
        pbr.pop("metallicRoughnessTexture", None)
        pbr["roughnessFactor"] = .88
    model = folder / (name + ".gltf")
    model.write_text(json.dumps(doc))
    return model


def bake(number):
    name = "island_tree_0" + str(number)
    ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    ops.import_scene.gltf(filepath=str(prepare(name)))
    bpy.context.view_layer.update()
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        nodes = mat.node_tree.nodes
        shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
        shader.inputs["Specular IOR Level"].default_value = .16
        texture = shader.inputs["Base Color"].links[0].from_node
        assert texture.image and texture.image.size[0] >= 1024
        if "leaves" not in mat.name:
            continue
        alpha = nodes.new("ShaderNodeTexImage")
        alpha.image = bpy.data.images.load(
            str(source / "textures" / (name + "_leaves_alpha_1k.jpg"))
        )
        alpha.image.colorspace_settings.name = "Non-Color"
        mat.node_tree.links.new(alpha.outputs["Color"], shader.inputs["Alpha"])

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 1
    scene.cycles.transparent_max_bounces = 18
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_x = scene.render.resolution_y = 384
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "Standard"
    scene.world = bpy.data.worlds.new("Diffuse sky")
    scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes.get("Background")
    sky.inputs["Color"].default_value = (.92, .97, 1., 1)
    sky.inputs["Strength"].default_value = 2.15
    ops.object.light_add(type="SUN", location=(1, -3, 8))
    key = bpy.context.object
    key.rotation_euler = (.38, -.24, 0.)
    key.data.angle = .35
    key.data.energy = 1.45
    key.data.color = (1, .93, .8)
    ops.object.camera_add()
    camera = bpy.context.object
    scene.camera = camera
    camera.data.type = "ORTHO"
    tall = number == 1
    h = 5.027 if tall else 3.407
    mid = Vector((0., 0., h * .5 - .02))
    views = [
        (number - 1, (0., -1., 0.), mid, h / (.924 if tall else .744)),
        (number + 2, (.12, -.11, 1.), mid + Vector((0., .13 if tall else -.84, 0.)),
         5.61 if tall else 4.77),
    ]
    if tall:
        views.append((2, (1., 0., 0.), mid, h / .924))
    for slot, eye, center, size in views:
        camera.location = center + Vector(eye) * (2 * h)
        camera.data.ortho_scale = size
        rotation = (-Vector(eye)).to_track_quat("-Z", "Y")
        camera.rotation_euler = rotation.to_euler()
        if slot >= 3:
            # Leave clear alpha around the entire crown, even when the
            # original trunk leans. Fitting only the axis-aligned model
            # height used to cut off the diagonal tips of the second tree.
            obj = next(o for o in scene.objects if o.type == "MESH")
            positions = np.empty((len(obj.data.vertices), 3), dtype=np.float32)
            obj.data.vertices.foreach_get("co", positions.reshape(-1))
            view = rotation.inverted().to_matrix().to_4x4() @ obj.matrix_world
            local = positions @ np.asarray(view)[:2, :3].T + np.asarray(view)[:2, 3]
            lo, hi = local.min(axis=0), local.max(axis=0)
            middle = (hi + lo) * .5
            distance = (rotation.inverted() @ camera.location).z
            camera.location = rotation @ Vector((*middle, distance))
            camera.data.ortho_scale = float(max(hi - lo) / .912)
        scene.render.filepath = str(folder / f"{slot}.png")
        print("Baking", name, slot, flush=True)
        ops.render.render(write_still=True)


for i in (1, 2):
    bake(i)
subprocess.run([
    "montage", *(folder / f"{slot}.png" for slot in range(5)),
    source / "textures" / "island_tree_01_branches_diff_1k.jpg",
    "-background", "none", "-geometry", "256x256+0+0", "-tile", "3x2",
    "-define", "webp:method=6", "-quality", "85", target
], check=True)
