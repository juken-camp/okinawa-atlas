"""blender -b -t 2 -P scripts/roof_models.py
Original roof fittings in metres. One vertex-coloured primitive per instance group.
"""

from pathlib import Path
import bpy
from math import pi

ops = bpy.ops
out = Path(__file__).resolve().parents[1] / "public" / "street"


def start(name, metal, rough):
    global mat
    ops.object.select_all(action="SELECT")
    ops.object.delete(use_global=False)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    node = mat.node_tree.nodes.get("Principled BSDF")
    node.inputs["Base Color"].default_value = (1, 1, 1, 1)
    node.inputs["Metallic"].default_value = metal
    node.inputs["Roughness"].default_value = rough


def color(hex):
    obj = bpy.context.object
    m = obj.data
    m.materials.append(mat)
    colors = m.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    for v in colors.data:
        v.color_srgb = (*[(hex >> i & 255) / 255 for i in (16, 8, 0)], 1)
    m.color_attributes.active_color = colors


def box(x, y, z, w, d, h, tone, tilt=0):
    ops.mesh.primitive_cube_add(size=1, location=(x, y, z))
    ob = bpy.context.object
    ob.scale = (w, d, h)
    ob.rotation_euler.x = tilt
    color(tone)


def disk(x, y, z, r, h, tone, n=16):
    ops.mesh.primitive_cylinder_add(vertices=n, radius=r, depth=h, location=(x, y, z))
    for face in bpy.context.object.data.polygons:
        face.use_smooth = abs(face.normal.z) < 0.01
    color(tone)


def save(name):
    ops.object.select_all(action="SELECT")
    ops.object.join()
    ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.context.object.name = name
    ops.export_scene.gltf(
        filepath=str(out / (name + ".glb")),
        export_format="GLB",
        export_yup=True,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
    )


start("Stainless reservoir", 0.48, 0.36)
box(0, 0, 0.10, 1.49, 1.49, 0.20, 0x81817B)
disk(0, 0, 0.31, 0.49, 0.22, 0x48535B)
disk(0, 0, 1.05, 0.64, 1.34, 0xCFD4D1)
for z in (0.42, 0.84, 1.31, 1.70):
    disk(0, 0, z, 0.665, 0.049, 0x818F94)
ops.mesh.primitive_cone_add(
    vertices=16, radius1=0.65, radius2=0.36, depth=0.13, location=(0, 0, 1.79)
)
color(0xB6C5C9)
disk(0, 0, 1.88, 0.245, 0.07, 0x485760)
disk(0, 0, 1.93, 0.275, 0.05, 0xBCC4C3)
disk(0.72, 0, 0.93, 0.04, 1.7, 0x808D91, 8)
box(0.60, 0, 1.75, 0.28, 0.08, 0.08, 0x718688)
save("reservoir")

start("Condenser", 0.13, 0.64)
box(0, 0, 0.09, 2.04, 1.16, 0.18, 0x777970)
box(0, 0, 0.77, 1.89, 1.0, 1.20, 0xDEDACC)
for x in (-0.46, 0.46):
    disk(x, 0, 1.38, 0.409, 0.045, 0x384247)
    disk(x, 0, 1.425, 0.106, 0.066, 0x828B87, 10)
    for i in range(-2, 3):
        box(x + 0.133 * i, 0, 1.41, 0.025, 0.764 - 0.092 * abs(i), 0.025, 0xAFB5B2)
    for y in (-0.505, 0.505):
        box(x, y, 0.76, 0.79, 0.021, 0.91, 0x647378)
        for z in (0.5, 0.75, 1.0):
            box(x, y * 1.03, z, 0.78, 0.026, 0.042, 0xAAB2AD)
save("condenser")

start("PV laminate", 0.39, 0.27)
for x in (-1.38, 1.38):
    for y in (-0.72, 0.72):
        h = 0.48 + y * 0.24
        box(x, y, h / 2, 0.11, 0.16, h, 0x737872)
box(0, 0, 0.49, 3.85, 1.92, 0.11, 0xC1C8C9, 0.235)
for x in (-1.41, -0.47, 0.47, 1.41):
    box(x, 0, 0.553, 0.896, 1.83, 0.022, 0x1B3657, 0.235)
    box(x, 0, 0.568, 0.012, 1.82, 0.012, 0x758697, 0.235)
for y in (-0.428, 0, 0.428):
    box(0, y, 0.57 + y * 0.24, 3.73, 0.017, 0.016, 0x8599AA, 0.235)
save("solar")
