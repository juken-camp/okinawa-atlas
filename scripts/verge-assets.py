"""Rebuild the roadside foliage materials from Poly Haven CC0 sources.

blender --background --factory-startup -t 2 -P scripts/verge-assets.py -- /tmp/plants
Requires ImageMagick (convert, montage). Keep the source glTF files in the cache.
"""
import json
import math
from pathlib import Path
from random import Random
import subprocess
import sys
import urllib.request

import bpy
from mathutils import Vector

cache = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
output = Path(__file__).resolve().parents[1] / "public/street"
base = "https://dl.polyhaven.org/file/ph-assets"
rng = Random(735)
B = bpy.ops


def download(name, url):
    p = cache / name
    if not p.exists():
        p.parent.mkdir(exist_ok=True, parents=True)
        urllib.request.urlretrieve(f"{base}/{url}", p)
    return p


def polyhaven(model, alpha_name=None):
    root = f"Models/gltf/1k/{model}"
    gltf = download(f"{model}/{model}.gltf", f"{root}/{model}_1k.gltf")
    data = json.loads(gltf.read_text())
    for b in data["buffers"]:
        # The different texture resolutions share the same geometry.
        p = download(f"{model}/" + b["uri"], f"Models/gltf/4k/{model}/" + b["uri"])
        assert p.stat().st_size == b["byteLength"]
    for image in data["images"]:
        download(f"{model}/" + image["uri"],
                 f"Models/jpg/1k/{model}/" + Path(image["uri"]).name)
    B.import_scene.gltf(filepath=str(gltf))
    group = [x for x in bpy.context.selected_objects if x.type == "MESH"]
    if alpha_name:
        # The glTF references a JPEG for base colour. The opacity map is separate.
        alpha = download(f"{model}/textures/alpha.jpg",
                         f"Models/jpg/1k/{model}/{model}_{alpha_name}_1k.jpg")
        graph = group[0].active_material.node_tree
        tex = graph.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(alpha))
        tex.image.colorspace_settings.name = 'Non-Color'
        shader = next(n for n in graph.nodes if n.type == "BSDF_PRINCIPLED")
        graph.links.new(tex.outputs[0], shader.inputs["Alpha"])
    for o in group:
        o.hide_render = True
    return group


B.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 32
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 2
scene.cycles.diffuse_bounces = 1
scene.cycles.transparent_max_bounces = 12
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.resolution_x = scene.render.resolution_y = 512
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "Standard"
scene.world = bpy.data.worlds.new("Skylight")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (1, 1, 1, 1)
scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.55
B.object.camera_add()
cam = scene.camera = bpy.context.object
cam.data.type = "ORTHO"
# Broad light from above instead of a fixed azimuth. The real-time sun can rotate.
B.object.light_add(type="AREA", location=(0.0, 0.0, 2.0))
key = bpy.context.object.data
key.size = 3.0
key.energy = 17
flowers = polyhaven("periwinkle_plant", "opacity")
bush = polyhaven("shrub_04")
grass = polyhaven("grass_bermuda_01", "alpha")
cluster = []


def sprig(model, x, y, height, angle, lean):
    ob = model.copy()
    scene.collection.objects.link(ob)
    cluster.append(ob)
    ob.hide_render = False
    ob.location = (x, y, 0)
    ob.rotation_euler = (0, lean, angle)
    ob.scale = (1, 1, 1)
    ob.scale *= height / max(0.01, max(pt[2] for pt in model.bound_box))


def shoot(index, pitch):
    bpy.context.view_layer.update()
    corners = [ob.matrix_world @ Vector(corner) for ob in cluster for corner in ob.bound_box]
    cam.location = (0, -3, 0)
    cam.rotation_euler = (math.pi / 2 - pitch, 0, 0)
    bpy.context.view_layer.update()
    projected = [cam.matrix_world.inverted() @ v for v in corners]
    x0, y0 = (min(p[i] for p in projected) for i in range(2))
    x1, y1 = (max(p[i] for p in projected) for i in range(2))
    cam.data.ortho_scale = max(x1-x0, y1-y0) * 1.015
    cam.location += cam.rotation_euler.to_matrix() @ Vector(((x0+x1)/2, (y0+y1)/2, 0))
    scene.render.filepath = str(cache / f"growth{index}.png")
    B.render.render(write_still=True)
    for o in cluster:
        bpy.data.objects.remove(o, do_unlink=True)
    cluster.clear()


for i in range(28):
    a = i * 2.4
    r = math.sqrt(i / 28) * .19
    sprig(rng.choice(flowers), r*math.cos(a), r*math.sin(a), rng.uniform(.23,.39), a, r*1.65)
shoot(0, .22)
for i in range(15):
    # Shrub 04 includes four branches laid out in a strip.
    sprig(bush[0], rng.uniform(.03,.3), rng.uniform(-.16,.16),
          rng.uniform(.21,.31), rng.uniform(-.4,.4), rng.uniform(-.25,.3))
shoot(1, .24)
for i in range(26):
    a = i * 2.4
    r = math.sqrt(i / 26) * .24
    sprig(rng.choice(flowers), r*math.cos(a), r*math.sin(a), rng.uniform(.22,.38), a, .16)
shoot(2, 1.23)
for i in range(60):
    a = i * 2.4
    r = math.sqrt(i / 60) * .085
    sprig(rng.choice([o for o in grass if "tall" in o.name or "medium" in o.name]),
          r*math.cos(a), r*math.sin(a), rng.uniform(.07,.145), a, .05)
shoot(3, .22)
subprocess.run(["montage", *(str(cache / f"growth{i}.png") for i in range(4)),
                "-tile", "2x2", "-geometry", "384x384+0+0", "-background", "none",
                "-quality", "86", str(output / "foliage.webp")], check=True)
for src, name in [("diff", "bark"), ("nor_gl", "bark-normal")]:
    f = f"palm_tree_bark_{src}_1k.jpg"
    tex = download(f"palm_tree_bark-{src}.jpg", f"Textures/jpg/1k/palm_tree_bark/{f}")
    subprocess.run(["convert", str(tex), "-resize", "384x768", "-quality", "83",
                    str(output / (name + ".webp"))], check=True)
