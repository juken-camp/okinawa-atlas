"""Offline decimetre corrections, never a new online DEM source.

node scripts/roads/pass-grid.mjs | python scripts/roads/pass-cuts.py CACHE
The GSI read is opt-in and the original tiles remain in the private cache.
"""
import argparse
import json
import math
from pathlib import Path
import sys

from elevation_tiles import Elevation

parser = argparse.ArgumentParser()
parser.add_argument("cache", type=Path)
parser.add_argument("--fetch-gsi", action="store_true")
args = parser.parse_args()
dem = Elevation(args.cache, args.fetch_gsi)
# Unit spacing is 17.25 m in the atlas. Suppress a single bad sample
# while retaining the valley. Limit a smoothed cut by the local evidence.
kernel = [math.exp(-0.5 * (k / .65)**2) for k in range(-3, 4)]
kernel = [v / sum(kernel) for v in kernel]
near = sorted((math.hypot(dx, dz), dz, dx)
              for dx in range(-2, 3) for dz in range(-2, 3)
              if 0 < math.hypot(dx, dz) < 3)


def compile_pass(item):
    source = {1: "dem5a_png", 2: "dem5b_png"}[item["source"]]
    height = {}
    for i, j, raw, *_ in item["knots"]:
        y = dem.sample((i * 32, j * 32), source, 15)
        height[i, j] = max(0, raw - y - 1) if y is not None else None
    # A void is not zero elevation. Join short gaps using the nearest
    # usable shore, releasing the extrapolation within 3 grid steps.
    def margin(i, j):
        if height[i, j] is not None:
            return height[i, j]
        for d, dz, dx in near:
            y = height.get((i + dx, j + dz), 0)
            if y is not None:
                return y * (3 - d) * .5
        return 0

    room = {p: margin(*p) for p in height}
    values = {}
    for i, j, _, *limits in item["knots"]:
        values[i, j] = max(min(room[i, j], cap) * scale
                           for cap, scale in zip(limits[::2], limits[1::2]))
    rows = []
    last = None
    for i, j in sorted(values, key=lambda p: (p[1], p[0])):
        smooth = sum(x * z * values.get((i + u, j + v), 0)
                     for u, x in enumerate(kernel, -3)
                     for v, z in enumerate(kernel, -3))
        cut = round(10 * min(room[i, j] + .5, smooth))
        if not cut:
            continue
        if last != (i - 1, j):
            rows.append([i * 65536 + j])
        rows[-1].append(cut)
        last = i, j
    if not rows:
        raise ValueError("missing elevation coverage")
    return [item["ends"], rows]


data = json.load(sys.stdin)
print(json.dumps({"groups": [compile_pass(item) for item in data["groups"]],
                  "profiles": data["profiles"]}, separators=(",", ":")))
