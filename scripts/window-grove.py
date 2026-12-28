"""Bake a tiny reflection atlas of the actual street trees.

Public trees from scripts/tree-canopy.py, CC0. The third tree is the
deterministic mesh from drive/palm-fronds.ts. Use the same scale, axes and
random seed as the WebGL instances. Build from the project root, Node 22+
with TS stripping, Blender 4.3, ImageMagick with WebP.

blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/window-grove.py -- public/street/reflection-grove.webp
"""

import bpy
import json
import math
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from mathutils import Vector

OPS = bpy.ops
target = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
source = """
import {palmGeometry} from './drive/palm-fronds.ts';
let n=4921;
const g=palmGeometry(()=> (n=n*16807%2147483647)/2147483647);
const rows=a=>Array.from({length:a.count},(_,i)=>[a.getX(i),a.getY(i),a.getZ(i)]);
const ids=Array.from(g.index.array.slice(0,g.userData.fine));
console.log(JSON.stringify([rows(g.attributes.position),rows(g.attributes.color),
Array.from({length:ids.length/3},(_,i)=>ids.slice(i*3,i*3+3))]))
"""


def palm():
    points, colors, triangles = json.loads(
        subprocess.check_output(["node", "--input-type=module", "-e", source])
    )
    data = bpy.data.meshes.new("Palm")
    data.from_pydata([(x, -z, y) for x, y, z in points], [], triangles)
    data.update()
    obj = bpy.data.objects.new("Palm", data)
    bpy.context.scene.collection.objects.link(obj)
    attr = data.color_attributes.new("tint", "FLOAT_COLOR", "POINT")
    for i, rgb in enumerate(colors):
        # The shaft in the app also carries a bark map.
        if i < 19 * 15:
            rgb = [c * 0.31 for c in rgb]
        attr.data[i].color = (*rgb, 1)
    mat = bpy.data.materials.new("Palm")
    mat.use_nodes = True
    tree = mat.node_tree
    src = tree.nodes.new("ShaderNodeVertexColor")
    src.layer_name = "tint"
    tree.links.new(
        src.outputs["Color"], tree.nodes["Principled BSDF"].inputs["Base Color"]
    )
    data.materials.append(mat)


def bake(model, part, out):
    OPS.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    if model:
        OPS.import_scene.gltf(filepath=str(Path(model).resolve()))
    else:
        palm()
    bpy.context.view_layer.update()
    corners = [
        o.matrix_world @ Vector(v)
        for o in scene.objects
        if o.type == "MESH"
        for v in o.bound_box
    ]
    floor = min(q.z for q in corners) if model else 0
    h = max(q.z for q in corners) - floor
    radius = max(max(abs(q.x), abs(q.y)) for q in corners)
    print("Reflection grove", model, h, radius / h, flush=True)
    ortho = 1.88 if part == 1 else 1.19
    assert 0.1 < h < 30 and radius / h < ortho * 0.48
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        for node in mat.node_tree.nodes:
            if node.type == "TEX_IMAGE":
                assert node.image and node.image.size[0] > 0, node.name
            if node.type == "BSDF_PRINCIPLED":
                node.inputs["Specular IOR Level"].default_value = 0.19
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 1
    scene.cycles.transparent_max_bounces = 12
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = scene.render.resolution_y = 192
    scene.view_settings.view_transform = "Standard"
    scene.world = bpy.data.worlds.new("Diffuse sky")
    scene.world.use_nodes = True
    world = scene.world.node_tree.nodes["Background"]
    world.inputs["Color"].default_value = (0.76, 0.87, 1.0, 1.0)
    world.inputs["Strength"].default_value = 1.3
    OPS.object.light_add(type="SUN", location=(1, -3, h * 4))
    key = bpy.context.object
    key.rotation_euler = (0.36, -0.24, 0)
    key.data.energy = 2.5
    key.data.angle = 0.2
    key.data.color = (1, 0.935, 0.815)
    OPS.object.camera_add()
    cam = bpy.context.object
    scene.camera = cam
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = h * ortho
    focus = Vector((0, 0, floor + h * 0.5))
    for col in range(4):
        azimuth = col * math.pi / 2
        cam.location = focus + Vector((-math.sin(azimuth), math.cos(azimuth), 0)) * (
            h * 2.0
        )
        cam.rotation_euler = (focus - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(out / f"{part}{col}.png")
        OPS.render.render(write_still=True)


with TemporaryDirectory() as work:
    folder = Path(work)
    for i, model in enumerate(("public/tree.glb", "public/kokusai/tree.glb", None)):
        bake(model, i, folder)
    subprocess.run(
        [
            "montage",
            *sorted(folder.glob("*.png")),
            "-background",
            "none",
            "-geometry",
            "96x96+0+0",
            "-tile",
            "4x3",
            "-define",
            "webp:method=6",
            "-quality",
            "81",
            target,
        ],
        check=True,
    )
