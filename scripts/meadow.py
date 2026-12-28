"""Compact four real models from Poly Haven Grass Medium 01 (CC0).
These are decorative. Neither the plant species nor locations are surveyed.
Run from the project root with Python, NumPy, Pillow.
python scripts/meadow.py CACHE [--download]
"""

from pathlib import Path
import argparse
import gzip
import json
import struct
import urllib.request
import numpy as np
from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("src", type=Path)
parser.add_argument("--download", action="store_true")
args = parser.parse_args()
args.src.mkdir(parents=True, exist_ok=True)
name = "grass_medium_01"


def get(part, suffix):
    filename = name + suffix
    path = args.src / filename
    if not path.exists() and args.download:
        url = f"https://dl.polyhaven.org/file/ph-assets/Models/{part}/{name}/{filename}"
        request = urllib.request.Request(
            url,
            headers={
                "User-Agent": "OkinawaHighSchoolAtlas/1.0 (https://okinawa-map.jp/)"
            },
        )
        with urllib.request.urlopen(request, timeout=50) as r:
            path.write_bytes(r.read())
    return path


model = json.loads(get("gltf/1k", "_1k.gltf").read_bytes())
vertices = get("gltf/8k", ".bin").read_bytes()
assert len(vertices) == model["buffers"][0]["byteLength"]
texture = np.asarray(Image.open(get("jpg/1k", "_diff_1k.jpg")).convert("RGB"))
nodes = {i["name"]: model["meshes"][i["mesh"]] for i in model["nodes"]}


def read(i):
    a = model["accessors"][i]
    buf = model["bufferViews"][a["bufferView"]]
    assert not buf.get("byteStride")
    kind = {5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]]
    start = int(buf.get("byteOffset", 0)) + a.get("byteOffset", 0)
    return np.frombuffer(
        vertices, kind, offset=start, count=buf["byteLength"] // np.dtype(kind).itemsize
    ).reshape((a["count"], -1))


out = bytearray(b"OKG1")
for variant in ["tall_a", "tall_b", "tall_c", "tiny_a"]:
    shape = nodes[f"{name}_{variant}_LOD0"]["primitives"][0]
    pos = read(shape["attributes"]["POSITION"])
    uv = read(shape["attributes"]["TEXCOORD_0"])
    ind = read(shape["indices"]).reshape(-1)
    assert len(ind) % 3 == 0 and 0 <= ind.min() and ind.max() < len(pos)
    # Preserve the scanned blade proportions and the gradient along the
    # length of each leaf. No alpha planes or runtime image needed.
    # UV borders of these thin leaves land on the texture's black padding.
    # Sample the interior of each actual face before averaging at vertices.
    tri = ind.reshape(-1, 3)
    coord = uv[tri].mean(axis=1)
    size = texture.shape[:2][::-1]
    samples = np.mod(np.floor(coord * size).astype(int), size)
    diffuse = texture[samples[:, 1], samples[:, 0]].astype(float)
    good = diffuse.max(axis=1) > 12
    diffuse[~good] = np.median(diffuse[good], axis=0)
    colour = np.zeros_like(pos, dtype=float)
    np.add.at(colour, ind, np.repeat(diffuse, 3, axis=0))
    colour /= np.maximum(1, np.bincount(ind, minlength=len(pos)))[:, None]
    h = pos[:, 1].max()
    assert h > 0 and not np.any(np.abs(pos / h) >= 1.6)
    print(variant, len(pos), len(ind) // 3, np.round(h, 3), np.median(colour, axis=0))
    out.extend(struct.pack("<HH", len(pos), len(ind)))
    # Signed 16-bit XYZ in relative tuft heights. RGB565 of sampled diffuse.
    for (x, y, z), (r, g, b) in zip(
        np.rint(pos * (16000 / h)).astype(int), colour.astype(int)
    ):
        out.extend(
            struct.pack("<hhhH", x, y, z, (r >> 3) << 11 | (g >> 2) << 5 | (b >> 3))
        )
    out.extend(ind.astype("<u2").tobytes())

file = Path("public/street/meadow.bin")
file.write_bytes(gzip.compress(bytes(out), mtime=0))
print(file, file.stat().st_size)
