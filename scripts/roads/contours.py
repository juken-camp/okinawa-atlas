"""Read-only check of the model at surveyed stations on GSI 5 m terrain.

Z15, no DEM10B fallback. Relief used for the public walk graph can use
other GSI meshes over voids. Treat the two series as related sources.
Keep the raw height capture outside the repository.
"""
import argparse
import collections
import json
import math
from pathlib import Path
import statistics
from elevation_tiles import Elevation

cli = argparse.ArgumentParser()
cli.add_argument("cache", type=Path)
cli.add_argument("runs", nargs="+", type=Path)
cli.add_argument("--fetch-gsi", action="store_true")
cli.add_argument("--samples", type=Path)
cli.add_argument("--only")
args = cli.parse_args()
sample = Elevation(args.cache, args.fetch_gsi).sample
runs = [[json.loads(line) for line in name.read_text().splitlines()]
        for name in args.runs]


def truth(x, z):
    for kind in ("dem5a_png", "dem5b_png", "dem5c_png"):
        h = sample((x*128/69, z*128/69), kind, 15)
        if h is not None:
            return kind, h
    return "void", None


def describe(vals):
    if not vals:
        return "-"
    x = sorted(map(abs, vals))
    return "%.3f/%.3f" % (statistics.median(x), x[math.ceil(.95 * len(x)) - 1])


def assess(data, n):
    error, slope = [], []
    # Overlapping 30 m secants. Do not compare a surface with a bridge,
    # the terrain over a tunnel, an unsupported void or another mesh.
    for course in data:
        for k, (_, observed, h, values) in enumerate(course):
            if h is None:
                continue
            error.append(values[n] - h - .138)
            for j in range(k + 1, min(k + 32, len(course))):
                s, label, a, b = course[j]
                d = s - course[k][0]
                if a is None or label != observed or d > 30:
                    break
                if d == 30:
                    slope.append(100 * (b[n] - values[n] - (a - h)) / d)
                    break
    return len(error), describe(error), len(slope), describe(slope)


def emit(name, data):
    print(name, *(" ".join(map(str, assess(data, n)))
                  for n in range(len(runs))), flush=True)


out = {}
source = collections.Counter()
for group in zip(*runs, strict=True):
    idx = group[0]["id"]
    assert all(r["id"] == idx for r in group)
    if args.only and idx not in args.only.split(","):
        continue
    data = out[idx] = []
    for rows in zip(*(r["points"] for r in group), strict=True):
        m, x, z = rows[0][:3]
        assert all(row[:3] == [m, x, z] for row in rows)
        flag = any(row[5] for row in rows)
        mode, dem = ("structure", None) if flag else truth(x, z)
        source[mode] += 1
        data.append((m, mode, dem, [row[4] for row in rows]))
    emit(idx, [data])
emit("ALL", out.values())
print(dict(source))
if args.samples:
    args.samples.write_text(json.dumps(out, separators=(",", ":")))
