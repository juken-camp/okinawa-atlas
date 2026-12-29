"""A small shelf material, not pre-rendered storefronts or place photos.
Blender 4.3 Cycles. From repository root:
blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/shop-stock.py -- CC0 public/street/shop-stock.webp
Two rows of four 2m displays, one row of generic window graphics. The runtime intersects interior surfaces in 3D.
"""

from pathlib import Path
from hashlib import sha256
from math import tau, sin, cos, radians
import os
import sys
import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from retail_kit import (
    scene,
    ops,
    box,
    button,
    colors,
    tin,
    white,
    steel,
    black,
    silver,
    mat,
    label,
    finish_batches,
    lathe,
    rng,
)

cc0, dest = [Path(f).resolve() for f in sys.argv[sys.argv.index("--") + 1 :]]
scene.camera.location = (4, -6, 3)
scene.render.resolution_y = 1536
scene.camera.data.ortho_scale = 8
scene.render.resolution_percentage = int(os.getenv("PERCENT", "50"))
scene.render.image_settings.quality = 80
scene.cycles.samples = int(os.getenv("SAMPLES", "24"))
scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.725
bar = next(o for o in scene.objects if o.type == "LIGHT")
bar.data.energy = 268
bar.data.size = 8
bar.data.size_y = 1.92
bar.location = (4, -3.9, 4.9)
bar.rotation_euler.x = radians(49)
glow = mat(0xFFF2CC, 0.77, 0, 1.62)
light = mat(0xDCFAFF, 0.57, 0, 1.54)
card = mat(0xFFF7E4, 0.68)
dark = 0x233338
pine = 0xA47B53


def bay(x, z, rows, style):
    timber = style in ("bistro", "bread", "book")
    rail = pine if timber else 0xABB5B3
    box(x, z + 1, 1.999, 2, -0.38, 0x534537 if timber else dark)
    box(x, z + 0.097, 1.99, 0.195, 0.033, rail, 0.4)
    for j in (-1, 1):
        box(x + j * 0.98, z + 1, 0.041, 2, 0.07, rail, 0.49)
    for i in range(rows):
        y = z + 0.22 + 1.56 * i / rows
        box(x, y - 0.023, 1.95, 0.04, 0.102, rail, 0.535)
        box(x, y - 0.026, 1.933, 0.01, 0.105, black)
        if style in ("drinks", "chemist", "bread", "fruit"):
            box(
                x,
                y + 1.56 / rows - 0.06,
                1.909,
                0.012,
                0.035,
                glow if timber or style == "fruit" else light,
            )
        for j in range(6):
            dx = x - 0.8 + j * 0.318
            if style not in ("bistro", "book") and rng.uniform(0.0, 1.0) < 0.89:
                box(dx, y - 0.022, 0.098, 0.035, 0.112, white)
                box(dx + 0.024, y - 0.022, 0.042, 0.019, 0.115, 0xA63D28)
        yield y
    box(x, z + 1.903, 1.97, 0.225, 0.126, rail, 0.53)
    box(x, z + 1.90, 1.94, 0.177, 0.13, 0x324044 if not timber else 0x654932)
    box(x, z + 1.815, 1.94, 0.023, 0.143, card)
    if style != "book":
        head = {
            "drinks": "DRINKS",
            "food": "FOOD",
            "fruit": "FRUIT",
            "bistro": "",
            "chemist": "CARE",
            "bread": "BAKERY",
        }[style]
        if head:
            label(x, z + 1.899, 0.148, head, 0.109, card)


def drink(x, z):
    for i, y in enumerate(bay(x, z, 6, "drinks")):
        start = rng.randrange(12)
        for j in range(23):
            if j % 4 == 0:
                start = rng.randrange(12)
            if rng.random() < 0.07:
                continue
            tin(x + (j - 11) * 0.083, y, i not in (0, 4), start)
    for j in (-1, 0, 1):
        box(x + 0.62 * j, z + 1, 0.023, 1.65, 0.164, steel, 0.08)
        box(x + 0.62 * j + 0.021, z + 1.04, 0.012, 0.44, 0.179, silver, 0.017)
    box(x, z + 0.10, 1.77, 0.136, 0.074, 0x344645)
    for i in range(46):
        box(x + (i - 22.5) * 0.038, z + 0.1, 0.009, 0.13, 0.092, steel)


def cartons(x, z, style):
    num = 5 if style == "food" else 6
    for i, y in enumerate(bay(x, z, num, style)):
        for j in range(5):
            a = x + (j - 2) * 0.377
            n = rng.choice((2, 3, 3, 4))
            w = 0.36 / n
            h = rng.uniform(0.104, 1.36 / num)
            brand = rng.choice(colors)
            fill = (
                card
                if style == "chemist" or rng.random() < 0.31
                else rng.choice(colors)
            )
            for k in range(n):
                if rng.random() < 0.096:
                    continue
                u = a + (k - n * 0.5 + 0.5) * w
                front = 0.078 - rng.random() * 0.021
                box(u, y + h * 0.5, w * 0.96, h, front, fill, 0.32)
                box(u, y + h * 0.56, w * 0.97, h * 0.38, front + 0.001, brand)
                box(u, y + h * 0.082, w * 0.88, 0.015, front + 0.001, brand)
                for row in (0, 1):
                    box(
                        u,
                        y + h * (0.78 + 0.067 * row),
                        w * 0.73,
                        0.006,
                        front + 0.004,
                        black,
                    )
                button(u, y + h * 0.5, (w * 0.256, h * 0.15), front + 0.005, card, 9)


def books(x, z):
    for i, y in enumerate(bay(x, z, 5, "book")):
        left = x - 0.952
        while left < x + 0.928:
            h = rng.uniform(0.17, 0.286)
            w = rng.uniform(0.021, 0.054)
            front = rng.uniform(0.019, 0.092)
            col = rng.choice(colors + [0xFDF5DC] * 4 + [0x546375] * 3)
            box(left + w / 2, y + h / 2, w * 0.94, h, front, col, 0.22)
            box(left + w / 2, y + 0.04, w * 0.86, 0.012, front + 0.002, card)
            for k in range(3):
                box(
                    left + w / 2,
                    y + h - 0.045 - 0.022 * k,
                    w * 0.58,
                    0.008,
                    front + 0.003,
                    dark,
                )
            left += w


def fruit(x, z):
    # Keep the unmodified UVs and normal maps for the product close-ups.
    # Only the baked colours, not these high-detail models, go on the phone.
    display = [
        tray_models(name, digest)[0]
        for name, digest in (
            (
                "food_apple_01",
                "81a7e664703b7464c0fef50ff19c3e4eba04949d3667694765679ab967a74f23",
            ),
            (
                "food_lime_01",
                "a178fcd878da90b32554970989b1e8c1f3e71cc66b43ab27cb8d00590a37c006",
            ),
            (
                "food_lychee_01",
                "89ed14dd5593d0d16b312ee61298688aa69c61a863e3941c3194bc550922af2c",
            ),
        )
    ]
    for row, y in enumerate(bay(x, z, 4, "fruit")):
        for j in (-1, 0, 1):
            k = (row + j) % 3
            step = 0.589 / 6
            centre = x + j * 0.633
            box(centre, y + 0.04, 0.618, 0.085, 0.121, pine, 0.36)
            box(centre, y + 0.04, 0.132, 0.047, 0.13, white)
            for layer, num in enumerate((6, 5, 4)):
                for u in range(num):
                    instance = bpy.data.objects.new("fruit", display[k])
                    scene.collection.objects.link(instance)
                    r = (1.0, 1.4, 2.07)[k] * rng.uniform(0.91, 1.075)
                    instance.scale = (r, r, r)
                    instance.location = (
                        centre + step * (u - 0.5 * (num - 1)),
                        0.039 + 0.06 * layer,
                        y + 0.04 + layer * 0.076,
                    )
                    instance.rotation_euler = (
                        rng.uniform(-0.3, 0.3),
                        rng.uniform(-0.3, 0.3),
                        rng.random() * tau,
                    )
    return display


def laundry(x, z):
    box(x, z + 1, 2.0, 2.0, -0.318, dark)
    for i in range(2):
        for j in (-1, 1):
            u, v = x + 0.479 * j, z + 0.5 + i * 0.928
            box(u, v, 0.95, 0.927, 0.002, 0xD3D8D7, 0.32)
            box(u, v + 0.345, 0.95, 0.17, 0.012, 0x296784)
            box(u - 0.082, v + 0.34, 0.19, 0.088, 0.038, black)
            for n in range(4):
                box(u + 0.09 + n * 0.089, v + 0.34, 0.052, 0.032, 0.027, card)
            for k, (r, c) in enumerate(
                (
                    (0.358, steel),
                    (0.338, silver),
                    (0.293, 0x162432),
                    (0.258, 0x344755),
                    (0.226, 0x1A2B32),
                )
            ):
                button(u, v - 0.043, (r, r), 0.018 + 0.01 * k, c, 46)
            button(u - 0.087, v + 0.105, (0.09, 0.034), 0.083, 0x617E89)
            box(u + 0.33, v, 0.051, 0.17, 0.118, silver, 0.101)
            box(u, v - 0.423, 0.87, 0.031, 0.026, 0x6D7571)


def counter(x, z):
    box(x, z + 1, 2.0, 2.0, -0.383, 0x5D3C29)
    for j in range(14):
        box(x + (j - 6.5) * 0.144, z + 1, 0.014, 2.0, -0.331, pine, 0.055)
    for i in range(2):
        y = z + 1.07 + 0.43 * i
        box(x, y, 1.966, 0.046, 0.04, pine, 0.48)
        box(x, y - 0.027, 1.95, 0.012, 0.05, glow)
        for j in range(17):
            u = x + (j - 8) * 0.102
            ink = mat(rng.choice([0x32241A, 0x354530, 0x60391B]), 0.19, 0.2)
            size = rng.uniform(0.225, 0.31)
            box(u, y + size / 2, 0.083, size, 0.086, ink, 0.09)
            box(u, y + size + 0.032, 0.031, 0.075, 0.06, ink, 0.032)
            box(u, y + 0.13, 0.086, 0.079, 0.089, card)
            box(u, y + 0.116, 0.056, 0.023, 0.092, rng.choice(colors))
    box(x, z + 0.422, 1.99, 0.84, 0.153, 0x815638, 0.52)
    for j in range(22):
        box(x + (j - 10.5) * 0.09, z + 0.422, 0.01, 0.84, 0.167, 0x65412B)
    box(x, z + 0.855, 1.99, 0.075, 0.171, 0x362314, 0.47)
    for j in (-1, 1):
        box(x + j * 0.53, z + 1.982, 0.007, 0.13, 0.17, black)
        button(x + j * 0.53, z + 1.904, (0.102, 0.065), 0.187, 0x5C3022)
        button(x + j * 0.53, z + 1.875, (0.092, 0.027), 0.189, glow)


def tray_models(name, digest):
    folder = cc0 / name
    h = sha256()
    for path in sorted(f for f in folder.rglob("*") if f.is_file()):
        h.update(path.read_bytes())
    if h.hexdigest() != digest:
        raise ValueError("Unexpected CC0 source " + name)
    ops.import_scene.gltf(filepath=str(folder / (name + "_1k.gltf")))
    product = []
    for model in sorted(bpy.context.selected_objects, key=lambda ob: ob.name):
        if model.type != "MESH":
            continue
        product.append(model.data)
        bpy.data.objects.remove(model, do_unlink=True)
    return product


drink(1, 0)
cartons(3, 0, "food")
fruit_models = fruit(5, 0)
cartons(7, 0, "chemist")
books(1, 2)
laundry(3, 2)
counter(5, 2)
pastry = tray_models(
    "croissant", "3151795c7e7182d128db7af4f181a556db3901e48840bb8feccc90bebd5e8853"
)
rolls = tray_models(
    "hamburger_buns", "ec5be4d707fa0f1af70827f1469e1d73718f711df57298ea5f2923af8ffe7ca8"
)
for i, y in enumerate(bay(7, 2, 5, "bread")):
    for j in range(4):
        x = 7 + (j - 1.5) * 0.465
        box(x, y + 0.015, 0.45, 0.03, 0.15, pine, 0.6)
        n = 2 if (i + j) % 3 == 0 else 3
        for layer in range(3):
            for k in range(n):
                data = rng.choice(pastry if n == 2 else rolls)
                item = bpy.data.objects.new("Bread", data)
                scene.collection.objects.link(item)
                item.location = (
                    x + (k - (n - 1) * 0.5) * 0.42 / n,
                    layer * 0.141 - 0.08,
                    y + 0.04 + layer * 0.066,
                )
                scale = rng.uniform(0.925, 1.07) if n == 2 else rng.uniform(1.02, 1.22)
                item.scale = (scale,) * 3
                item.rotation_euler = (
                    rng.uniform(0.2, 0.5),
                    0.0,
                    rng.uniform(-0.42, 0.42),
                )
        box(x, y + 0.01, 0.108, 0.04, 0.16, white)


def card(x, title, caption, base, ink, accent):
    # 0.7 x 1 print area centred on each square. No prices or operator.
    box(x, 5, 2, 2, -0.586, base)
    button(x, 4.932, (0.609, 0.609), -0.574, accent, 64)
    box(x, 4.23, 1.4, 0.293, 0.62, ink)
    label(x, 4.232, 0.732, caption, 0.134, base)
    label(x, 5.706, 0.68, title, 0.224, ink)
    box(x, 5.486, 1.18, 0.018, 0.61, ink)


def subject(mesh, x, z, scale, rot, depth=0):
    obj = bpy.data.objects.new("Print model", mesh)
    scene.collection.objects.link(obj)
    obj.location = (x, depth, z)
    obj.scale = (scale,) * 3
    obj.rotation_euler = rot


card(1, "FRUIT", "FRESH", 0xFFCC38, 0x932D13, 0xFFE888)
subject(fruit_models[0], 0.806, 4.569, 10.91, (0.467, -0.2, 2.9), 0.047)
subject(fruit_models[1], 1.283, 4.49, 9.82, (0.25, 0.216, 1.3), -0.221)
subject(fruit_models[2], 0.842, 4.389, 10.54, (-0.32, 0.093, 0.23), -0.442)
card(3, "COFFEE", "CAFE", 0xFFF4D6, 0x542D1A, 0xDC7621)
# Enamel, a narrow rolled rim and a curved handle seen above the liquid.
porcelain = mat(0xFFFCF1, 0.162)
latte = mat(0x753B20, 0.125)
lathe(
    2.91,
    [
        (4.535, 0.256, porcelain),
        (4.61, 0.326, porcelain),
        (4.69, 0.367, porcelain),
        (4.883, 0.417, porcelain),
        (5.061, 0.42, porcelain),
        (5.09, 0.4, porcelain),
        (5.083, 0.374, porcelain),
        (5.018, 0.365, porcelain),
    ],
)
ops.mesh.primitive_torus_add(
    major_radius=0.168,
    minor_radius=0.035,
    location=(3.316, -0.05, 4.833),
    rotation=(radians(90), 0, 0),
)
bpy.context.object.data.materials.append(porcelain)
button(2.91, 5.079, (0.417, 0.103), 0.377, porcelain, 64)
button(2.91, 5.075, (0.383, 0.091), 0.389, latte, 64)
button(2.91, 5.06, (0.295, 0.063), 0.399, 0xD19A66, 64)
for i in range(5):
    button(2.92, 5.032 + i * 0.01, (0.145 - 0.018 * i, 0.003), 0.407, white, 30)
card(5, "BAKERY", "BREAD", 0x9F3421, 0xFFF5DF, 0xF6CE87)
subject(pastry[0], 4.944, 4.81, 6.54, (0.8, -0.28, 0.17))
subject(rolls[0], 5.26, 4.456, 5.41, (0.65, 0.38, 0.2), -0.215)
card(7, "CITRUS", "SQUASH", 0x10848D, 0xFFF9DD, 0x9EDDDD)
lathe(
    7,
    [
        (4.424, 0.204, silver),
        (4.483, 0.25, silver),
        (4.524, 0.259, 0xFFEBD7),
        (4.846, 0.259, 0xDDF578),
        (5.207, 0.259, 0x689B2E),
        (5.23, 0.252, silver),
        (5.292, 0.21, silver),
        (5.315, 0.218, silver),
    ],
)
label(7, 4.986, 0.342, "LIME", 0.139, white)
subject(fruit_models[1], 6.704, 4.42, 8.58, (0.25, -0.4, 0.42), -0.23)
subject(fruit_models[1], 7.31, 4.413, 7.91, (0.1, 0.36, 2.76), -0.13)
finish_batches()
scene.render.filepath = str(dest)
ops.render.render(write_still=True)
