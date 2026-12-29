"""Shared Blender 4.3 / Cycles studio and unbranded packaging for streets."""

from math import tau, radians, sin, cos
from random import Random
import os

import bpy

ops = bpy.ops
ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = int(os.getenv("SAMPLES", "34"))
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 2
scene.cycles.seed = 3
scene.view_settings.view_transform = "Standard"
scene.render.resolution_x, scene.render.resolution_y = 2048, 1024
scene.render.resolution_percentage = 75
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.quality = 81
scene.world = bpy.data.worlds.new("Shop canopy")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = (0.91, 0.95, 1, 1)
bg.inputs["Strength"].default_value = 1.08

ops.object.light_add(type="AREA", location=(1.35, -2.4, 2.9))
lamp = bpy.context.object
lamp.data.shape = "RECTANGLE"
lamp.data.size, lamp.data.size_y = 3.4, 1.35
lamp.data.energy = 43
lamp.rotation_euler = (radians(53), -0.08, 0.08)
ops.object.camera_add(location=(2, -5, 1), rotation=(radians(90), 0, 0))
scene.camera = bpy.context.object
scene.camera.data.type = "ORTHO"
scene.camera.data.ortho_scale = 4
fonts = [
    bpy.data.fonts.load(s)
    for s in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    )
]
rng = Random(434)
materials = {}
batches = {}


def linear(color):
    def srgb(c):
        f = c / 255
        return f / 12.92 if f < 0.04045 else ((f + 0.055) / 1.055) ** 2.4

    return tuple(srgb((color >> i) & 255) for i in (16, 8, 0)) + (1,)


def mat(col, gloss=0.36, metal=0.0, lamp=0.0):
    if not isinstance(col, int):
        return col
    key = (col, gloss, metal, lamp)
    if key in materials:
        return materials[key]
    m = bpy.data.materials.new("%06X" % col)
    m.use_nodes = True
    inputs = m.node_tree.nodes["Principled BSDF"].inputs
    inputs["Base Color"].default_value = linear(col)
    inputs["Metallic"].default_value = metal
    inputs["Roughness"].default_value = gloss
    inputs["Emission Color"].default_value = linear(col)
    inputs["Emission Strength"].default_value = lamp
    materials[key] = m
    return m


def face(color, points):
    verts, polys = batches.setdefault(mat(color), ([], []))
    polys.append(list(range(len(verts), len(verts) + len(points))))
    verts.extend(points)


# Front normal -Y. 'out' increases towards the observer.
def box(x, z, width, ht, out, color, depth=0.006):
    x0, x1, z0, z1 = x - width * 0.5, x + width * 0.5, z - ht * 0.5, z + ht * 0.5
    a = [(x0, -out, z0), (x1, -out, z0), (x1, -out, z1), (x0, -out, z1)]
    b = [(u, v + depth, w) for u, v, w in a]
    face(color, a)
    for i in range(4):
        face(color, (a[i], a[i - 1], b[i - 1], b[i]))


def label(x, z, out, body, size, ink, jp=False):
    c = bpy.data.curves.new("Printed label", "FONT")
    c.align_x = c.align_y = "CENTER"
    c.size = size * (1.72 if jp else 1)
    c.resolution_u = 2
    c.font = fonts[int(jp)]
    c.body = body
    c.materials.append(mat(ink))
    ob = bpy.data.objects.new("Print", c)
    scene.collection.objects.link(ob)
    ob.rotation_euler.x = radians(90)
    ob.location = (x, -out, z)


def button(x, z, radii, out, color, steps=20):
    rx, rz = radii
    face(
        color,
        [
            (x + rx * cos(tau * i / steps), -out, z + rz * sin(tau * i / steps))
            for i in range(steps)
        ],
    )


def lathe(x, rings):
    top = None
    for z, r, col in rings:
        rim = [
            (x + r * cos(tau * i / 20), -0.049 + r * sin(tau * i / 20), z)
            for i in range(20)
        ]
        if top:
            for i in range(20):
                face(col, (top[i - 1], top[i], rim[i], rim[i - 1]))
        top = rim
    face(silver, top)


silver = mat(0xA3ADB4, 0.25, 0.58)
steel = mat(0x556365, 0.28, 0.54)
white = 0xF8F7E9
black = 0x15212C
led = mat(0xD0F9FF, 0.38, 0, 1.1)
colors = [
    0xDC3A32,
    0xAB0E23,
    0x412318,
    0xF99B18,
    0x163B8B,
    0xA8D6EC,
    0x008045,
    0xD8B847,
    0x4084BC,
    0x008888,
    0x61812D,
    0xF5E790,
]
names = [
    "SEA",
    "UP",
    "ICE",
    "SUN",
    "BLUE",
    "水",
    "茶",
    "涼",
    "AIR",
    "TEA",
    "葉",
    "LIME",
]


def tin(x, z, pet, index):
    ink = mat(colors[index], 0.22, 0.12 if pet else 0.35)
    paper = mat(0xF8FDE9 if index in [0, 1, 2, 4, 6, 8, 9, 10] else 0x173B54)
    r = rng.uniform(0.029, 0.035)
    size = rng.uniform(0.177, 0.2) if pet else rng.uniform(0.115, 0.162)
    glass = mat([0xBCE4E5, 0xC2C3B8, 0xB0D2E8, 0x976128][index % 4], 0.18, 0.21)
    lid = mat(rng.choice([0xEEEEED, 0x2166AE, 0xFAD351, 0xE85622]), 0.34)
    body = glass if pet else silver
    top = size * 0.66
    rings = [
        (0, r * 0.8, silver),
        (0.006, r * 0.95, body),
        (0.021, r, body),
        (0.025, r, paper),
        (0.034, r * 0.995, ink),
        (0.038, r, ink),
        (0.041, r, paper),
        (top, r, ink),
    ]
    if pet:
        rings.extend(
            [
                (top + 0.008, r, paper),
                (size - 0.043, r, glass),
                (size - 0.024, 0.014, glass),
                (size - 0.019, 0.014, glass),
                (size - 0.017, 0.016, lid),
                (size, 0.016, lid),
            ]
        )
    else:
        rings.extend(
            [
                (size - 0.012, r, ink),
                (size - 0.006, r * 0.86, ink),
                (size - 0.005, r * 0.9, silver),
                (size, r * 0.9, silver),
            ]
        )
    lathe(x, [(z + v, r, c) for v, r, c in rings])
    label(
        x,
        z + 0.56 * top + 0.016,
        0.05 + r,
        names[index],
        0.025 if index in [5, 6, 7, 10] else 0.0165,
        paper,
        index in [5, 6, 7, 10],
    )
    button(x, z + 0.046, (0.005, 0.005), 0.051 + r, paper, 8)


def finish_batches():
    for i, (material, (verts, polys)) in enumerate(batches.items()):
        mesh = bpy.data.meshes.new("Cabinet trim %d" % i)
        mesh.from_pydata(verts, [], polys)
        mesh.materials.append(material)
        mesh.update()
        obj = bpy.data.objects.new("Display", mesh)
        scene.collection.objects.link(obj)
