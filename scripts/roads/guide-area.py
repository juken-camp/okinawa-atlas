"""Compare the blue guide in matched WebGL captures, including LOD changes.

Run with Python 3, Pillow and NumPy. Reports a colour proxy, not a semantic
segmentation. Review large changes in the actual images (especially traffic).
"""
from pathlib import Path
import json
import math
import sys

import numpy as np
from PIL import Image


def read(path):
    with path.open() as src:
        return json.load(src)


def mask(file):
    with Image.open(file) as im:
        rgb = np.asarray(im.convert("RGB"), dtype=np.int16)
    # Exclude sky and the horizon. Keep the inside of the saturated
    # blue stripe, including the outside lane in a tight turn.
    r, g, b = rgb[int(len(rgb)*.54):].transpose(2, 0, 1)
    return (b > 155) & (b-r > 103) & (b-g > 54) & (g-r > 42)


def interior(a):
    # Require a complete 3x3 block to discount JPEG fringes.
    h, w = a.shape
    return np.logical_and.reduce([a[i:h-2+i, j:w-2+j]
                                  for i in range(3) for j in range(3)])


def compare(pa, pb):
    a, b = [read(p / "stats.json") for p in (pa, pb)]
    for key in ("course", "viewport", "seed", "length"):
        assert a[key] == b[key]
    assert not a["errors"] and not b["errors"]
    assert len(a["rows"]) == len(b["rows"]) > 0
    rows = []
    for k, (p, q) in enumerate(zip(a["rows"], b["rows"])):
        assert p["buffer"] == q["buffer"] and p["fov"] == q["fov"]
        assert abs(p["metres"] - q["metres"]) < .001
        assert math.dist(p["camera"], q["camera"]) * 69 < .001
        assert math.dist(p["euler"][:3], q["euler"][:3]) < 1.e-6
        old, new = [mask(d / f"frame-{k:03d}.jpg") for d in (pa, pb)]
        rows.append([int(v.sum()) for v in (old, new, interior(old & ~new),
                                             interior(new & ~old))])
    count, result = len(rows), np.sum(rows, axis=0)
    return {"id": pa.name, "frames": count, "old": int(result[0]),
            "new": int(result[1]), "lost": int(result[2]),
            "gained": int(result[3]), "peak": max(v[2] for v in rows)}


if __name__ == "__main__":
    left, right, *courses = map(Path, sys.argv[1:])
    if not courses:
        courses = [p.name for p in sorted(left.iterdir()) if p.is_dir()]
    assert courses
    for course in courses:
        print(json.dumps(compare(left / course, right / course)))
