"""Bake the six orthographic faces of each Poly Haven Exterior Aircon Unit.

Monsta3D, CC0. https://polyhaven.com/a/exterior_aircon_unit
Blender 4.3, 1k glTF, textures/ with the uncompressed-by-glTF 02_diff JPG
for both variants as well. The exporter stores only opacity in two of the
JPEG base color slots. Read colour and coverage separately.
blender -b --factory-startup -t 1 --python-exit-code 1 -P scripts/split-unit.py -- \
   exterior_aircon_unit_1k.gltf public/street/split.webp

The orthographic film is 2.5 by 2 m. Bake albedo and occlusion, never the
sun, sky or the wall's shadow. The runtime geometry is in drive/split-system.ts.
"""

import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

source, dest = [Path(q).resolve() for q in sys.argv[sys.argv.index("--") + 1:]]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 8
scene.cycles.use_adaptive_sampling = False
scene.cycles.use_denoising = False
scene.cycles.transparent_max_bounces = 8
scene.cycles.max_bounces = 0
scene.render.resolution_x = 640
scene.render.resolution_y = 512
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.quality = 94
scene.render.image_settings.color_mode = "RGB"
scene.view_settings.view_transform = 'Standard'
scene.render.filepath = str(dest)
world = bpy.data.worlds.new("Neutral")
world.color = (.21, .2, .19)
scene.world = world
units = list(scene.objects)
assert len(units) == 2

for unit in units:
    old = int("rusted" in unit.name)
    assert .79 < unit.dimensions.x < .81 and .92 < unit.dimensions.z < .94
    bm = bmesh.new()
    bm.from_mesh(unit.data)
    # The drain hose would project into the row below. Clip the hose
    # below the feet. The runtime also fits a separate external line.
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -.0001],
                     context='VERTS')
    bm.to_mesh(unit.data)
    bm.free()
    for i, mat in enumerate(unit.data.materials):
        nt = mat.node_tree
        nt.nodes.clear()

        def image(s, linear=False):
            f = source.parent / "textures" / f"{s}_1k.jpg"
            assert f.is_file(), f
            n = nt.nodes.new('ShaderNodeTexImage')
            n.image = bpy.data.images.load(str(f))
            if linear:
                n.image.colorspace_settings.name = "Non-Color"
            return n.outputs['Color']

        prefix = unit.name + ('_02' if i else '_01')
        colour = image(prefix + "_diff")
        orm = image(prefix + "_arm", True)
        red = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(orm, red.inputs[0])
        mix = nt.nodes.new("ShaderNodeMixRGB")
        mix.blend_type = 'MULTIPLY'
        mix.inputs[0].default_value = .94
        nt.links.new(colour, mix.inputs[1])
        nt.links.new(red.outputs[0], mix.inputs[2])
        emission = nt.nodes.new("ShaderNodeEmission")
        nt.links.new(mix.outputs[0], emission.inputs[0])
        sh = emission.outputs[0]
        if i:
            mask = image(unit.name + ("_02" if old else "_01") + "_opacity", True)
            transparent = nt.nodes.new('ShaderNodeBsdfTransparent')
            cutout = nt.nodes.new('ShaderNodeMixShader')
            nt.links.new(mask, cutout.inputs[0])
            nt.links.new(transparent.outputs[0], cutout.inputs[1])
            nt.links.new(sh, cutout.inputs[2])
            sh = cutout.outputs[0]
        nt.links.new(sh, nt.nodes.new("ShaderNodeOutputMaterial").inputs['Surface'])

    # Place copies on different depth planes to keep the side and top
    # projections independent. The source pivot is the foot of the unit.
    for k, (x, z, axis, angle) in enumerate([
        (.41, .676, "Z", 0), (1.23, .676, "Z", 180),
        (1.85, .676, "Z", -90), (2.25, .676, "Z", 90),
        (.41, .186, "X", 90), (1.23, .186, "X", -90),
    ]):
        view = unit.copy()
        scene.collection.objects.link(view)
        view.matrix_world = (Matrix.Translation((x, k, old+z)) @
                             Matrix.Rotation(math.radians(angle), 4, axis) @
                             Matrix.Translation((0, -.029, -.3)))
    unit.hide_render = True

lens = bpy.data.cameras.new("Orthographic")
lens.type = "ORTHO"
lens.ortho_scale = 2.5
camera = bpy.data.objects.new(lens.name, lens)
scene.collection.objects.link(camera)
scene.camera = camera
camera.location = Vector((1.25, -5, 1))
camera.rotation_euler = (math.pi/2, 0, 0)
bpy.ops.render.render(write_still=True)
