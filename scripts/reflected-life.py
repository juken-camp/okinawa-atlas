"""Render moving silhouettes from the runtime's characters and vehicles.

The atlas is only for the secondary image in rough glass. Geometry in the
actual street comes from the full articulated meshes. All passes run offline
in Blender from the repo root. Requires Blender 4.3, Node 22.18+ and ImageMagick 7 with WebP support.

blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/reflected-life.py -- public/street/reflection-views.webp
"""

from pathlib import Path
from tempfile import TemporaryDirectory
import json
import math
import subprocess
import sys

import bpy
from mathutils import Matrix, Vector


def reset(w, h, span):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 7
    scene.cycles.max_bounces = 1
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_animated_seed = False
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = w * 2
    scene.render.resolution_y = h * 2
    scene.view_settings.view_transform = "Standard"
    scene.world = bpy.data.worlds.new("Daylight")
    scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes["Background"]
    sky.inputs["Color"].default_value = (0.76, 0.88, 1, 1)
    sky.inputs["Strength"].default_value = 0.79

    bpy.ops.object.light_add(type="SUN", location=(0, 6, 8))
    sun = bpy.context.object
    sun.rotation_euler = (0.65, -0.41, 0.22)
    sun.data.energy = 2.53
    sun.data.angle = 0.24
    sun.data.color = (1, 0.929, 0.821)
    bpy.ops.object.camera_add(location=(0, 50, 0))
    cam = bpy.context.object
    scene.camera = cam
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = span
    cam.rotation_euler = Vector((0, -1, 0)).to_track_quat("-Z", "Y").to_euler()
    return scene


def material(name, rgb):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    node = m.node_tree.nodes["Principled BSDF"]
    node.inputs["Base Color"].default_value = (*rgb, 1)
    node.inputs["Roughness"].default_value = 0.43
    return m


def pose(i, n, cols, rows, width, height):
    x = (cols * 0.5 - i % cols - 0.5) * width
    z = (rows * 0.5 - i // cols - 0.5) * height
    angle = -math.tau * (i % n) / n
    return Matrix.Translation((x, 0, z)) @ Matrix.Rotation(angle, 4, "Z")


def save(scene, out):
    scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)


def traffic(tmp):
    w = 5.8
    scene = reset(384, 432, w * 0.5 * 9)
    # The green response carries the intensity of the instance's own paint.
    table = {
        "Paint": (0.011, 0.77, 0.018),
        "Tyre": (0.011, 0.012, 0.014),
        "Headlight": (0.83, 0.84, 0.86),
        "Plate": (0.78, 0.72, 0.52),
        "Smoked glass": (0.041, 0.097, 0.138),
        "Amber": (0.91, 0.29, 0.009),
        "Trim": (0.29, 0.32, 0.356),
        "Taxi stripe": (0.093, 0.113, 0.137),
        "Tail": (0.69, 0.022, 0.013),
    }
    swatches = {name: material("proxy-" + name, rgb) for name, rgb in table.items()}
    for k, (name, h) in enumerate((("kei", 1.82), ("hatch", 1.54), ("taxi", 1.65))):
        before = set(scene.objects)
        bpy.ops.import_scene.gltf(
            filepath=str(Path("public/street", name + ".glb").resolve()),
            merge_vertices=True,
        )
        bpy.context.view_layer.update()
        incoming = [m for m in scene.objects if m not in before]
        meshes = [m for m in incoming if m.type == "MESH"]
        box = [m.matrix_world @ v.co for m in meshes for v in m.data.vertices]
        floor = min(p.z for p in box)
        scale = h / (max(p.z for p in box) - floor)
        width = 2 * max(math.hypot(p.x, p.y) for p in box) * scale
        print("Vehicle", name, "envelope", round(width, 3))
        assert width < w - 0.1 and h < w * 0.5 - 0.1
        norm = Matrix.Translation((0, 0, -floor * scale - h * 0.5)) @ Matrix.Scale(
            scale, 4
        )
        for m in meshes:
            basis = norm @ m.matrix_world
            for j, mat in enumerate(m.data.materials):
                key = mat.name.split(".")[0]
                m.data.materials[j] = swatches[key]
            for step in range(12):
                clone = bpy.data.objects.new("reflected " + name, m.data)
                scene.collection.objects.link(clone)
                clone.matrix_world = pose(k * 12 + step, 12, 4, 9, w, w * 0.5) @ basis
        for m in incoming:
            bpy.data.objects.remove(m, do_unlink=True)
    save(scene, tmp / "traffic.png")


def pedestrians(tmp):
    # Export the four current WebGL meshes *after* cloth classification and
    # foot planting. Every second key of the twelve poses is adequate here.
    source = """import {pedestrians} from './drive/pedestrians.ts';
import * as T from 'three';
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
const raw=gunzipSync(readFileSync('public/kokusai/walkers.bin'));
const group=new T.Group();
pedestrians(group,()=>0,()=>0,()=>true,new T.MeshBasicMaterial(),{body:raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength),shadows:[]},Array.from({length:4},()=>new T.Texture()));
const actors=group.children.filter(x=>x.geometry?.morphAttributes?.position?.length);
const poses=actors.map(m=>{
 const g=m.geometry;
 return {verts:g.attributes.position.count,index:Array.from(g.index.array),uv:Array.from(g.attributes.uv.array),cloth:Array.from(g.attributes.garment.array),poses:g.morphAttributes.position.filter((x,i)=>i%2===0).map(x=>Array.from(x.array,v=>Math.round(v*10000)))};
});
console.log(JSON.stringify(poses));"""
    assets = json.loads(
        subprocess.check_output(["node", "--input-type=module", "-e", source])
    )
    assert len(assets) == 4
    w = 1.12
    scene = reset(384, 576, w * 2 * 12)
    jacket = material("shirt", (0.003, 0.52, 0.009))
    jeans = material("jeans", (0.066, 0.076, 0.091))
    for person, asset in enumerate(assets):
        path = Path(f"public/kokusai/walker{person}.webp").resolve()
        tex = bpy.data.images.load(str(path))
        base = material("Skin and hair", (0.24, 0.17, 0.14))
        nodes = base.node_tree.nodes
        photo = nodes.new("ShaderNodeTexImage")
        photo.image = tex
        base.node_tree.links.new(
            photo.outputs["Color"], nodes["Principled BSDF"].inputs["Base Color"]
        )
        raw = asset["index"]
        index = list(zip(raw[::3], raw[1::3], raw[2::3]))
        cloth = asset["cloth"]
        weights = [sum(cloth[i] for i in face) for face in index]
        matids = [1 if n > 1 else 2 if n < -1 else 0 for n in weights]
        assert 1 in matids and 2 in matids
        uv = asset["uv"]
        links = [uv[i * 2 + axis] for i in raw for axis in (0, 1)]
        print("Walking", person, len(index), len(asset["poses"]))
        assert len(asset["poses"]) == 6
        for frame, xyz in enumerate(asset["poses"]):
            positions = [
                (x / 1e4, -z / 1e4, y / 1e4 - 0.90)
                for x, y, z in zip(xyz[::3], xyz[1::3], xyz[2::3])
            ]
            assert max(math.hypot(x, y) for x, y, z in positions) < w * 0.5
            geometry = bpy.data.meshes.new("Walking")
            geometry.from_pydata(positions, [], index)
            geometry.update()
            geometry.uv_layers.new().data.foreach_set("uv", links)
            for mat in (base, jacket, jeans):
                geometry.materials.append(mat)
            geometry.polygons.foreach_set("material_index", matids)
            geometry.polygons.foreach_set("use_smooth", [True] * len(index))
            for step in range(8):
                shape = bpy.data.objects.new("step", geometry)
                scene.collection.objects.link(shape)
                shape.matrix_world = pose(
                    person * 48 + frame * 8 + step, 8, 16, 12, w, w * 2
                )
    save(scene, tmp / "walking.png")


def pack(tmp, trees, out):
    """The upper 288 rows are the existing 4x3 tree impressions.
    Both the 4x9 cars and the 16x12 gait strip share their sampler.
    """
    subprocess.run(
        [
            "magick",
            str(trees),
            "(",
            "(",
            str(tmp / "traffic.png"),
            "-resize",
            "384x432!",
            ")",
            "(",
            str(tmp / "walking.png"),
            "-resize",
            "384x576!",
            ")",
            "-background",
            "none",
            "-append",
            "-channel",
            "A",
            "+dither",
            "-posterize",
            "10",
            "+channel",
            ")",
            "-background",
            "none",
            "-append",
            "-strip",
            "-define",
            "webp:method=5",
            "-define",
            "webp:use-sharp-yuv=true",
            "-quality",
            "78",
            str(out),
        ],
        check=True,
    )


def extend(tmp, trees, out):
    traffic(tmp)
    pedestrians(tmp)
    pack(tmp, trees, out)


if __name__ == "__main__":
    with TemporaryDirectory() as scratch:
        extend(
            Path(scratch),
            Path("public/street/reflection-grove.webp"),
            Path(sys.argv[sys.argv.index("--") + 1]).resolve(),
        )
