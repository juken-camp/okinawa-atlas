"""Orthographic colour/opacity atlas for distant foliage, Poly Haven CC0.
    blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/canopy.py -- /tmp/leaves
The original glTF is needed only when baking, never sent to phones.
"""
from pathlib import Path
import json
import subprocess
import sys
import urllib.request

import bpy
from mathutils import Vector

cache = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
output = Path(__file__).resolve().parents[1] / "public/street"
base = "https://dl.polyhaven.org/file/ph-assets/Models"
B = bpy.ops


def get(name, url):
    file = cache / name
    if not file.exists():
        file.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(base + "/" + url, file)
    return file


def source(name):
    path = get(name+".gltf", f"gltf/1k/{name}/{name}_1k.gltf")
    data = json.loads(path.read_text())
    for buf in data["buffers"]:
        src = get(buf["uri"], f"gltf/4k/{name}/" + buf["uri"])
        assert src.stat().st_size == buf["byteLength"]
    # Only colour and cutouts are retained for foliage at a distance.
    for mat in data["materials"]:
        mat.pop("normalTexture", None)
        mat.pop("occlusionTexture", None)
        mat["pbrMetallicRoughness"].pop("metallicRoughnessTexture", None)
        mat["pbrMetallicRoughness"].update(roughnessFactor=.8, metallicFactor=0.)
    for img in data["images"]:
        if "_diff_" in img["uri"]:
            get(img["uri"], f'jpg/1k/{name}/'+Path(img["uri"]).name)
    path = cache / (name+"-colour.gltf")
    path.write_text(json.dumps(data))
    alpha = f'{name}_leaves_alpha_1k.jpg'
    opacity = get("textures/"+alpha, f'jpg/1k/{name}/'+alpha)
    B.import_scene.gltf(filepath=str(path))
    plant = next(o for o in bpy.context.selected_objects if o.type == "MESH")
    leaves = next(m for m in plant.data.materials if "leaves" in m.name)
    graph = leaves.node_tree
    tex = graph.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(str(opacity))
    tex.image.colorspace_settings.name = "Non-Color"
    shader = next(n for n in graph.nodes if n.type == "BSDF_PRINCIPLED")
    graph.links.new(tex.outputs[0], shader.inputs["Alpha"])
    return plant


def bake(species):
    B.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 1
    scene.cycles.transparent_max_bounces = 8
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_x = scene.render.resolution_y = 384
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "Standard"
    scene.world = bpy.data.worlds.new("Diffuse skylight")
    scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes.get("Background")
    sky.inputs["Color"].default_value = (1., .99, .95, 1)
    sky.inputs["Strength"].default_value = 2.4

    name = f'island_tree_{species:02}'
    shrub = source(name)
    bpy.context.view_layer.update()
    bounds = [shrub.matrix_world @ Vector(corner) for corner in shrub.bound_box]
    low = Vector(min(a) for a in zip(*bounds))
    high = Vector(max(a) for a in zip(*bounds))
    center = (low + high)*.5
    aim = Vector((0, -1, .06)).normalized()
    B.object.camera_add()
    cam = bpy.context.object
    scene.camera = cam
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = max(high-low)*1.07
    print("bounds", name, tuple(low), tuple(high), cam.data.ortho_scale, flush=True)
    for layer, axis in enumerate((aim, Vector((0,0,1)))):
        cam.location = center + axis * 80
        cam.rotation_euler = (-axis).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(cache / f"crown{layer}-{species}.png")
        B.render.render(write_still=True)


if __name__ == "__main__":
    for k in (1,2,3):
        bake(k)
    files = [str(cache / f"crown{layer}-{i}.png") for layer in (0,1) for i in (1,2,3)]
    subprocess.run(["montage", *files, "-tile", "3x2", "-geometry", "256x256+0+0",
                    "-background", "none", "-quality", "88",
                    str(output / "grove.webp")], check=True)
