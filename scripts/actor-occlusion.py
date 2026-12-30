"""Bake local ambient occlusion with Blender's CPU ray caster, in metres.
Invoked by node scripts/actor-occlusion.mjs. Existing atlases are read-only.
"""

import json
import sys
from array import array
from math import cos, pi, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# Skin, fabric, hair, footwear, eyes, brows, lashes. Keep the length short
# enough that a passing hand does not leave a stain across the trousers.
RADIUS = (0.089, 0.122, 0.054, 0.075, 0.032, 0.032, 0.032)
GAIN = (0.91, 1.05, 0.41, 0.92, 0.39, 0.45, 0.45)
RAYS = 24


def coverage(style, uv, tags, faces):
    """Approximate the runtime alpha test on hair and facial cutouts."""
    image = bpy.data.images.load(f"public/kokusai/walker{style}.webp")
    width, height = image.size
    assert width and height
    pixels = array("f", [0.0]) * (width * height * 4)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)

    def weight(tri):
        if tags[tri[0]] not in (2, 5, 6):
            return 1.0
        samples = ((1, 1, 1), (4, 1, 1), (1, 4, 1), (1, 1, 4))
        hits = 0
        for bary in samples:
            u = sum(uv[2 * i] * b for i, b in zip(tri, bary)) / sum(bary)
            v = sum(uv[2 * i + 1] * b for i, b in zip(tri, bary)) / sum(bary)
            at = int(v * height) * width + int(u * width)
            hits += pixels[4 * at + 3] >= 0.38
        return hits / len(samples)

    return [weight(tri) for tri in faces]


def cosine_rays(frame):
    # Rotate a cosine-weighted hemisphere between gait samples. No random
    # state, temporal dithering, textures or extra draws at runtime.
    for i in range(RAYS):
        t = (i + 0.5) / RAYS
        theta = pi * (3 - sqrt(5)) * (i + frame * RAYS)
        yield sqrt(t) * cos(theta), sqrt(t) * sin(theta), sqrt(1 - t)


def cast(coords, faces, tags, alpha, frame):
    vertices = [Vector(coords[i : i + 3]) for i in range(0, len(coords), 3)]
    tree = BVHTree.FromPolygons(vertices, faces, all_triangles=True)
    # Share a single estimate across coincident UV seam vertices, but keep
    # touching pieces of different materials independent.
    keys = [(tag, tuple(p)) for tag, p in zip(tags, vertices)]
    normals = dict((key, Vector()) for key in keys)
    for a, b, c in faces:
        normal = (vertices[b] - vertices[a]).cross(vertices[c] - vertices[a])
        for i in (a, b, c):
            normals[keys[i]] += normal

    rays = list(cosine_rays(frame))
    values = {}
    for key, normal in normals.items():
        tag, point = key
        if normal.length_squared < 1e-22:
            values[key] = 0.0
            continue
        normal.normalize()
        u = normal.orthogonal().normalized()
        v = normal.cross(u)
        origin = Vector(point) + normal * 0.0018
        limit = RADIUS[tag]
        total = 0.0
        for x, y, z in rays:
            direction = u * x + v * y + normal * z
            _, _, face, d = tree.ray_cast(origin, direction, limit)
            if face is not None:
                total += alpha[face] * (1 - (d / limit) ** 2) ** 2
        values[key] = total / RAYS
    return [values[key] for key in keys]


def bake(style, folder):
    data = json.loads((folder / f"{style}.json").read_text())
    tags, indices = data["tags"], data["faces"]
    faces = [indices[i : i + 3] for i in range(0, len(indices), 3)]
    alpha = coverage(style, data["uv"], tags, faces)
    passes = [
        cast(coords, faces, tags, alpha, phase)
        for phase, coords in enumerate(data["poses"])
    ]
    levels = bytearray()
    for tag, samples in zip(tags, zip(*passes)):
        # Keep mainly persistent contact. If a limb only blocks light on
        # part of its swing, cap the mean near the less occluded quartile.
        mean = sum(samples) / len(samples)
        stable = sorted(samples)[len(samples) // 4]
        occlusion = min(mean, stable + 0.045) * GAIN[tag]
        levels.append(min(15, round(15 * occlusion)))
    (folder / f"{style}.bin").write_bytes(levels)
    print(
        "actor",
        style,
        "vertices",
        len(levels),
        "mean level",
        round(sum(levels) / len(levels), 2),
        flush=True,
    )


for actor in range(4):
    bake(actor, Path(sys.argv[-1]))
