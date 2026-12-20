"""MakeHuman HM08 CC0 assets -> lightweight indexed pedestrians in metres.
Run with Blender 4.3. Input paths and reproduction steps are in README.
"""

import gzip
import re
import struct
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

root = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
out = Path(__file__).resolve().parents[1] / "public/kokusai"
pack = root / "pack"


def read_obj(path):
    v, uv, faces = [], [], defaultdict(list)
    name = ""
    for line in path.read_text().splitlines():
        fields = line.split()
        if line.startswith("v "):
            v.append([float(n) for n in fields[1:4]])
        if line.startswith("vt "):
            uv.append([float(n) for n in fields[1:3]])
        if line.startswith("g "):
            name = fields[1]
        if line.startswith("f "):
            faces[name].append(
                [tuple(int(n or 1) - 1 for n in x.split("/")[:2]) for x in fields[1:]]
            )
    return np.array(v), np.array(uv), faces


base, base_uv, groups = read_obj(root / "base")


def costume(vertices, folder, name, hidden):
    prefix = pack / folder / name / name
    desc = prefix.with_suffix(".mhclo").read_text()
    scale = np.ones(3)
    for i, axis in enumerate("xyz"):
        m = re.search(rf"{axis}_scale\s+(\d+)\s+(\d+)\s+([.\d]+)", desc)
        if m:
            a, b, f = m.groups()
            scale[i] = abs(vertices[int(a), i] - vertices[int(b), i]) / float(f)
    weights, _, remove = desc.split("verts 0")[1].partition("delete_verts")
    for a, b in re.findall(r"(\d+)(?:\s*-\s*(\d+))?", remove):
        hidden.update(range(int(a), int(b or a) + 1))
    coords = []
    for line in weights.splitlines():
        if not line.strip() or not line.strip()[0].isdigit():
            continue
        t = np.array(line.split(), float)
        if len(t) == 1:
            coords.append(vertices[int(t[0])])
        else:
            coords.append(t[3:6] @ vertices[t[:3].astype(int)] + t[6:9] * scale)
    raw, uv, parts = read_obj(prefix.with_suffix(".obj"))
    assert len(coords) == len(raw), name
    return np.array(coords), uv, sum(parts.values(), [])


def smooth(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def avatar(sex, clothing, hair, shoe, number):
    vertices = base.copy()
    shape = np.loadtxt(root / f"asian-{sex}-young.target")
    vertices[shape[:, 0].astype(int)] += shape[:, 1:]

    def pivot(name):
        i = list({j for f in groups["joint-l-" + name] for j, _ in f})
        return Vector(vertices[i].mean(axis=0))

    shoulder, elbow, wrist, hip, ankle = map(
        pivot, ["shoulder", "elbow", "hand", "upper-leg", "ankle"]
    )
    hidden = set()
    parts = [
        costume(vertices, kind, name, hidden)
        for kind, name in [
            ("clothes", clothing),
            ("hair", hair),
            ("clothes", shoe),
            ("eyes", "low-poly"),
            ("eyebrows", "eyebrow001"),
            ("eyelashes", "eyelashes01"),
        ]
    ]
    exposed = [f for f in groups["body"] if not all(i in hidden for i, _ in f)]
    parts.insert(0, (vertices, base_uv, exposed))

    # Fit arms and legs from the source A pose into a relaxed walking stance.
    def aim(a, b, direction):
        return (b - a).rotation_difference(Vector(direction).normalized()).to_matrix()

    upper = aim(shoulder, elbow, (0.22, -1, -0.09))
    lower = aim(elbow, wrist, (0.025, -1, 0.27))
    finger = pivot("finger-3-4")
    hand = aim(wrist, finger, (-0.09, -1, 0.15))
    hand_axis = (finger - wrist).normalized()
    leg = aim(hip, ankle, (-0.013, -1, 0.018))
    floor = (
        leg @ (Vector((ankle.x, min(p[1] for p in parts[3][0]), ankle.z)) - hip) + hip
    ).y
    scale = (1.74 if sex == "male" else 1.64) / (vertices[:13380, 1].max() - floor)

    def rest(point):
        v = Vector(point)
        side = -1 if v.x < 0 else 1
        v.x = abs(v.x)
        arm = smooth((v.x - shoulder.x + 0.42) / 0.81) * smooth(
            (shoulder.y + 0.77 - v.y) / 1.4
        )
        # In the original A-pose, the feet are as far apart as the
        # shoulders. Only fingers reach far to the side below the hips.
        arm *= max(
            smooth((v.y - hip.y - 0.2) / 1.5),
            smooth((v.x - shoulder.x - 0.97) / 0.78),
        )
        blend = smooth(((v - elbow).dot((wrist - shoulder).normalized()) + 0.5))
        a = shoulder + upper @ (v - shoulder)
        b = shoulder + upper @ (elbow - shoulder) + lower @ (v - elbow)
        # Finger tips in the A pose can lie below the pelvis. Exclude them
        # from thigh alignment, relax the wrist and curl the fingertips.
        along = (v - wrist).dot(hand_axis)
        palm = hand @ (v - wrist)
        palm.x -= 0.155 * smooth((along - 0.88) / 0.96)
        palm.z *= 1 - 0.24 * smooth((along - 0.74) / 0.82)
        relaxed = shoulder + upper @ (elbow - shoulder) + lower @ (wrist - elbow) + palm
        b = b.lerp(relaxed, smooth((along + 0.15) / 0.54))
        limb = v.lerp(a.lerp(b, blend), arm)
        limb = limb.lerp(
            hip + leg @ (v - hip), (1 - arm) * smooth((hip.y + 0.6 - v.y) / 1.48)
        )
        limb.x *= side
        limb.y -= floor
        limb.z -= hip.z
        return limb * scale, arm

    skin = next((pack / "skins" / f"young_asian_{sex}").glob("*diffuse*.png"))
    images = [
        skin,
        pack / "clothes" / clothing / (clothing + "_diffuse.png"),
        pack / "hair" / hair / (hair + "_diffuse.png"),
        pack / "clothes" / shoe / (shoe + "_diffuse.png"),
        pack / "eyes/materials/brown_eye.png",
        pack / "eyebrows/eyebrow001/eyebrow001.png",
        pack / "eyelashes/eyelashes01/eyelashes01.png",
    ]
    # The atlas layout is shared across characters. Leave padding at UV seams.
    layout = [
        (0, 0, 512),
        (512, 0, 384),
        (896, 0, 128),
        (896, 128, 128),
        (896, 256, 128),
        (896, 384, 128),
        (768, 384, 128),
    ]
    cmd = ["convert", "-size", "1024x512", "xc:none"]
    blob, ids = [], []
    for kind, (raw, uv, faces) in enumerate(parts):
        x, y, w = layout[kind]
        cmd += [
            "(",
            str(images[kind]),
            "-resize",
            f"{w-4}x{w-4}!",
            ")",
            "-geometry",
            f"+{x+2}+{y+2}",
            "-composite",
        ]
        used = sorted(set(i for f in faces for i, _ in f))
        remap = {k: i for i, k in enumerate(used)}
        mesh = bpy.data.meshes.new("Part")
        mesh.from_pydata(
            raw[used].tolist(), [], [[remap[i] for i, _ in f] for f in faces]
        )
        layer = mesh.uv_layers.new()
        layer.data.foreach_set(
            "uv", np.array([uv[j] for f in faces for _, j in f], dtype="f").ravel()
        )
        obj = bpy.data.objects.new("Pedestrian", mesh)
        bpy.context.collection.objects.link(obj)
        bpy.context.view_layer.objects.active = obj
        count = sum(len(f) - 2 for f in faces)
        target = [3400, 2100, 1050, 780, 300, 220, 160][kind]
        if count > target:
            modifier = obj.modifiers.new("Street LOD", "DECIMATE")
            modifier.ratio = target / count
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        mesh = obj.data
        mesh.calc_loop_triangles()
        keys = {}
        for tri in mesh.loop_triangles:
            for corner in tri.loops:
                i = mesh.loops[corner].vertex_index
                u, v = mesh.uv_layers.active.data[corner].uv
                key = (i, round(u, 5), round(v, 5))
                if key not in keys:
                    pos, arm = rest(mesh.vertices[i].co)
                    keys[key] = len(blob)
                    clamp = lambda q: min(1, max(0, q))
                    blob.append(
                        struct.pack(
                            "<3h2HBB",
                            *[round(q * 10000) for q in pos],
                            round((x + 2 + clamp(u) * (w - 4)) * 64),
                            round((y + 2 + (1 - clamp(v)) * (w - 4)) * 128),
                            round(arm * 255),
                            kind,
                        )
                    )
                ids.append(keys[key])
        bpy.data.objects.remove(obj, do_unlink=True)
    subprocess.run(
        [s.strip() for s in cmd]
        + ["-quality", "87", str(out / f"walker{number}.webp")],
        check=True,
    )
    print(sex, len(blob), len(ids) // 3, scale, flush=True)
    return (
        struct.pack("<II", len(blob), len(ids))
        + b"".join(blob)
        + np.array(ids, dtype="<u2").tobytes()
    )


bpy.ops.wm.read_factory_settings(use_empty=True)
models = [
    ("male", "male_casualsuit06", "short01", "shoes05"),
    ("female", "female_casualsuit01", "bob01", "shoes06"),
    ("male", "male_casualsuit03", "short04", "shoes02"),
    ("female", "female_casualsuit02", "ponytail01", "shoes05"),
]
data = b"".join(avatar(*m, i) for i, m in enumerate(models))
(out / "walkers.bin").write_bytes(gzip.compress(data, mtime=0))
