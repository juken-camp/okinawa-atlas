"""Transfer the CC0 HM08 normals onto the packed walkers at matching UVs.
Blender 4.3.2 --background --factory-startup --disable-autoexec --offline-mode
  --python-exit-code 1 --python scripts/actor-normals.py -- <source> \
  public/kokusai/walkers.bin public/kokusai/walker-skin.bin

<source> is the local MakeHuman asset directory with the files listed below.
The exporter does not download data or bake scene lighting.
No face photos, new geometry, or changes to the pose, outfit, silhouette or UVs.
"""

import gzip
import hashlib
import math
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform as project

hm, walk, dst = map(Path, sys.argv[sys.argv.index("--") + 1 :])
for name, digest in {
    "base": "8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c",
    "asian-female-young.target": "095fe79694fa19e1fe98d93009ec116199bd524e081c640351a10eccf2cca1eb",
    "asian-male-young.target": "ed2e8c191cb6b87b4a2d97c80486acb2604fa549316c7aa2a738a5d5a14334dc",
}.items():
    if hashlib.sha256((hm / name).read_bytes()).hexdigest() != digest:
        raise ValueError(f"Different MakeHuman source {name}")

raw = gzip.decompress(walk.read_bytes())
point, uv, face = [], [], []
name = ""
for line in (hm / "base").read_text().splitlines():
    fields = line.split()
    if line.startswith("v "):
        point.append([float(f) for f in fields[1:4]])
    if line.startswith("vt "):
        uv.append(tuple([float(f) for f in fields[1:3]] + [0.0]))
    if line.startswith("g "):
        name = fields[1]
    if name == "body" and line.startswith("f "):
        face.append([tuple(int(n) - 1 for n in f.split("/")[:2]) for f in fields[1:]])
bpy.ops.wm.read_factory_settings(use_empty=True)
mesh = bpy.data.meshes.new("Source")
mesh.from_pydata(point, [], [[i for i, _ in f] for f in face])
mesh.update()
tex = [j for f in face for i, j in f]
mesh.calc_loop_triangles()
pairs = [
    (tuple(tex[k] for k in t.loops), tuple(t.vertices)) for t in mesh.loop_triangles
]
bv = BVHTree.FromPolygons(uv, [a for a, b in pairs], all_triangles=True)
print("CC0", len(point), len(face), len(pairs))


def normalize(v):
    l = np.linalg.norm(v, axis=-1)
    return v / np.maximum(1e-12, l[..., None])


def reference(sex):
    xyz = np.array(point)
    target = np.loadtxt(hm / f"asian-{sex}-young.target")
    xyz[target[:, 0].astype(int)] += target[:, 1:]
    mesh.vertices.foreach_set("co", np.asarray(xyz, dtype="f").reshape(-1))
    mesh.update()
    p = np.zeros((len(xyz), 3), dtype="f")
    mesh.vertices.foreach_get("normal", p.ravel())
    return xyz, p


sources = [reference(sex) for sex in ("male", "female")]
offset = 0
out = bytearray()
for style in range(4):
    n, c = struct.unpack_from("<II", raw, offset)
    offset += 8
    a = np.frombuffer(
        raw,
        offset=offset,
        count=n,
        dtype=np.dtype(
            [("p", "<i2", 3), ("uv", "<u2", 2), ("arm", "u1"), ("part", "u1")]
        ),
    )
    offset += n * 12
    tri = np.frombuffer(raw, offset=offset, count=c, dtype="<u2").reshape(-1, 3)
    offset += c * 2
    p = a["p"].astype("f") / 10000
    normal = np.zeros_like(p)
    t = p[tri]
    np.add.at(
        normal,
        tri,
        np.repeat(
            np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])[:, None, :], 3, axis=1
        ),
    )
    normal = normalize(normal)
    ref, nref = sources[style % 2]
    upper = [1.74, 1.64][style % 2]
    ids = np.where((a["part"] == 0) & (p[:, 1] > upper - 0.269))[0]
    uvp = (a["uv"][ids] * np.array([1 / 64, 1 / 128]) - 2.0) / 508
    source = []
    projected = []
    errors = []
    for u, v in uvp:
        xy, _, ti, dist = bv.find_nearest((u, 1.0 - v, 0.0))
        ui, vi = pairs[ti]
        args = [Vector(uv[j]) for j in ui]
        source.append(tuple(project(xy, *args, *(Vector(nref[j]) for j in vi))))
        projected.append(tuple(project(xy, *args, *(Vector(ref[j]) for j in vi))))
        errors.append(dist)
    corrected = normalize(np.array(source))
    projected = np.array(projected)
    # Infer the scale and translation of the shipped walkers from the
    # untouched vertices, robust to the decimator's occasional UV slides.
    actual = p[ids]
    valid = np.array(errors) < 0.0001
    for _ in range(4):
        if valid.sum() < len(ids) * 0.5:
            raise ValueError("Mesh and UV transfer do not agree")
        scale = np.sum(projected[valid, 0] * actual[valid, 0]) / np.sum(
            projected[valid, 0] ** 2
        )
        shift = np.median(actual[valid] - scale * projected[valid], axis=0)
        residual = np.linalg.norm(actual - (scale * projected + shift), axis=1)
        valid &= residual < 0.002

    # A split UV can jump to the other eyelid on a decimated triangle.
    # Cross-check with the closest point on the full resolution 3D surface.
    # Keep the UV match when the two agree or when either side is occluded.
    def fade(q):
        return np.clip(q, 0.0, 1.0)

    points = ref * scale + shift
    skin = BVHTree.FromPolygons(
        points.tolist(), [f for _, f in pairs], all_triangles=True
    )
    other = []
    confidence = []
    for v, mesh_normal in zip(actual, normal[ids]):
        place, face_normal, ti, dist = skin.find_nearest(v)
        vi = pairs[ti][1]
        other.append(
            tuple(
                project(
                    place,
                    *(Vector(points[j]) for j in vi),
                    *(Vector(nref[j]) for j in vi),
                )
            )
        )
        confidence.append(
            fade((0.004 - dist) / 0.002)
            * fade((np.dot(face_normal, mesh_normal) - 0.62) / 0.22)
        )
    alt = normalize(np.asarray(other))
    certainty = np.array(confidence) * fade(((alt * normal[ids]).sum(1) - 0.51) / 0.34)
    shift3 = fade((residual - 0.0016) / 0.002) * certainty
    corrected = normalize(corrected + (alt - corrected) * shift3[:, None])
    angle = np.rad2deg(np.arccos(np.clip((normal[ids] * corrected).sum(1), -1, 1)))
    print(
        "style",
        style,
        n,
        len(ids),
        "scale",
        scale,
        "mm",
        np.round(shift * 1e3, 2),
        "u<1mm",
        np.sum(residual < 0.001),
        np.round(np.percentile(residual * 1e3, [50, 90, 98, 100]), 2),
        "deg",
        np.round(np.percentile(angle, [50, 75, 90, 99, 100]), 1),
    )
    # Reject badly shifted UVs / back-facing matches and feather out on the neck.
    use_uv = fade((0.008 - residual) / 0.005) * fade(
        (0.0020 - np.array(errors)) / 0.0017
    )
    wt = (
        np.maximum(shift3, use_uv)
        * fade((77 - angle) / 31)
        * fade((actual[:, 1] - upper + 0.269) / 0.047)
        * 0.96
    )
    fixed = normalize(normal[ids] + wt[:, None] * (corrected - normal[ids]))
    # Resample the interior as well as the corners: a single coarse triangle
    # can span the whole cheek. Fit its interpolated field to the high-poly
    # head, retaining the seam-aware UV transfer as a regularizer.
    local = np.full(n, -1, dtype=int)
    local[ids] = np.arange(len(ids))
    faces = local[tri]
    faces = faces[np.all(faces >= 0, axis=1)]

    def sample(weights):
        loc = np.einsum("b,fbd->fd", weights, actual[faces])
        hint = normalize(np.einsum("b,fbd->fd", weights, normal[ids][faces]))
        target = []
        good = []
        for v, g in zip(loc, hint):
            pos, direction, ti, d = skin.find_nearest(v)
            vx = pairs[ti][1]
            target.append(
                tuple(
                    project(
                        pos,
                        *(Vector(points[j]) for j in vx),
                        *(Vector(nref[j]) for j in vx),
                    )
                )
            )
            good.append(
                max(0, min(1, (0.0045 - d) / 0.003))
                * max(0, min(1, (np.dot(g, direction) - 0.42) / 0.33))
            )
        field = normalize(np.array(target))
        return field, np.asarray(good) * fade(((field * hint).sum(1) - 0.55) / 0.25)

    def score(method, metrics, layers):
        angles = []
        for w, ideal, ok in layers:
            est = normalize(np.einsum("b,fbd->fd", w, metrics[faces]))
            angles.append(
                np.degrees(np.arccos(np.clip((est * ideal).sum(1), -1, 1)))[ok > 0.9]
            )
        err = np.concatenate(angles)
        print(
            method,
            len(err),
            "med,p90,rmse",
            np.round(np.percentile(err, [50, 90]), 2),
            round(np.mean(err**2) ** 0.5, 2),
        )

    test = [
        (w, *sample(w)) for w in [[1.0 / 3] * 3, [0.1, 0.35, 0.55], [0.55, 0.1, 0.35]]
    ]
    score("packed", normal[ids], test)
    score("UV+3D", fixed, test)
    lhs = np.zeros((len(ids), len(ids)))
    rhs = np.zeros_like(fixed)
    reg = np.zeros(len(ids))
    for w in [
        [0.62, 0.19, 0.19],
        [0.19, 0.62, 0.19],
        [0.19, 0.19, 0.62],
        [0.5, 0.5, 0],
        [0, 0.5, 0.5],
        [0.5, 0, 0.5],
    ]:
        ideal, weights = sample(w)
        for a1, wi in enumerate(w):
            corner = faces[:, a1]
            np.add.at(rhs, corner, ideal * (wi * weights)[:, None])
            np.add.at(reg, corner, wi * weights)
            for b1, wj in enumerate(w):
                np.add.at(lhs, (corner, faces[:, b1]), wi * wj * weights)
    reg = 0.12 + 0.172 * reg
    adjusted = normalize(
        np.linalg.solve(lhs + np.diag(reg), rhs + fixed * reg[:, None])
    )
    blend = wt * fade(((adjusted * normal[ids]).sum(1) - 0.62) / 0.26)
    fixed = normalize(fixed + (adjusted - fixed) * blend[:, None])
    mod = np.rint((fixed - normal[ids]) * 112).clip(-127, 127).astype("b")
    print(
        "transfer",
        np.sum(wt > 0.11),
        "residual deg",
        np.round(
            np.percentile(
                np.arccos(np.clip((fixed * corrected).sum(1), -1, 1)) * 180 / math.pi,
                [50, 75, 90, 99],
            ),
            1,
        ),
    )
    # Store only non-negligible changes (about 2.5 degrees) on the head.
    # Byte corrections, not positions. The fourth component on the GPU
    # is the component tag already present in walkers.bin.
    mask = (mod.astype("i") ** 2).sum(1) >= 25
    score("reconstructed", normalize(normal[ids] + mod * mask[:, None] / 112.0), test)
    out += struct.pack("<HH", n, int(mask.sum()))
    for ix, diff in zip(ids[mask], mod[mask]):
        out += struct.pack("<Hbbb", int(ix), *diff)
    print(
        "samples", len(ids), int(mask.sum()), "max", np.linalg.norm(mod, axis=1).max()
    )
if offset != len(raw) or len(out) > 13 * 1024 - 8:
    raise ValueError("Unexpected mesh or vertex budget")
# Same checksum as actorChecksum(body, records) in drive/actor-surface.ts.
checksum = 0x811C9DC5
for byte in raw + out:
    checksum = ((checksum ^ byte) * 0x01000193) & 0xFFFFFFFF
dst.write_bytes(struct.pack("<4sI", b"DRM1", checksum) + out)
print(dst, len(out) + 8)
