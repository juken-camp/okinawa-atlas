"""Compare complete shelf-profile groups against GSI 5 m terrain.

Use DEM5A, then DEM5B, both at z15. No use of DEM10B as a substitute.
Scores include unchanged roads. Heights and 30 m grades are absolute
errors at the projected centreline, not surveyed pavement measurements.
"""
import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path

from elevation_tiles import Elevation


def read(path):
    with path.open() as stream:
        cases = list(map(json.loads, stream))
    group = cases[0]["group"] if cases else None
    if group not in ("development", "post"):
        raise ValueError(f"{path}: missing or invalid group")
    ids = [f"shelf-{i:02d}" for i in range(1, 18) if (i % 4 == 0) == (group == "post")]
    if [c["id"] for c in cases] != ids or any(c["group"] != group for c in cases):
        raise ValueError(f"{path}: incomplete, reordered or mixed group")
    return cases


def stats(values):
    v = sorted(abs(x) for x in values)
    if not v:
        raise ValueError("No comparable elevations")
    return [round(v[math.ceil(len(v) * p) - 1], 3) for p in (.5, .95)]


def score(old, new, dem, digest, sources):
    name = old["id"]
    n = math.floor(old["length"] / 5) + 1
    if (name, old["length"]) != (new["id"], new["length"]):
        raise ValueError(f"{name}: inconsistent route or length")
    if any(len(case["points"]) != n for case in (old, new)):
        raise ValueError(f"{name}: inconsistent station count")
    errors = []
    columns = [[] for _ in range(4)]
    for i, (a, b) in enumerate(zip(old["points"], new["points"])):
        if a[:2] != b[:2] or a[3] != b[3]:
            raise ValueError(f"{name} at {i * 5} m: station or structure mismatch")
        if a[3]:
            errors.clear()
            continue
        point = (a[0] * 128 / 69, a[1] * 128 / 69)
        for mode in ("dem5a_png", "dem5b_png"):
            h = dem.sample(point, mode, 15)
            if h is not None:
                break
        if h is None:
            raise ValueError(f"{name} at {i * 5} m: missing GSI 5 m terrain")
        sources[mode] += 1
        digest.update(f"{name},{i},{a[0]:.3f},{a[1]:.3f},{mode},{h:.2f}\n".encode())
        # Use the same 0.002 scene-unit lift as the shared terrain audit.
        row = [v[2] - .138 - h for v in (a, b)]
        errors.append(row)
        for j, value in enumerate(row):
            columns[j].append(value)
            if len(errors) > 6:
                columns[2 + j].append((value - errors[-7][j]) * 100 / 30)
    return columns


def report(name, columns):
    print(json.dumps(dict(
        id=name, n=len(columns[0]), n30=len(columns[2]),
        heightM=[stats(c) for c in columns[:2]],
        gradePoints=[stats(c) for c in columns[2:]],
    )))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Each pair is [prior, candidate], each value [median, P95]")
    parser.add_argument("cache", type=Path)
    parser.add_argument("prior", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--fetch-gsi", action="store_true")
    args = parser.parse_args()
    before, after = read(args.prior), read(args.candidate)
    if before[0]["group"] != after[0]["group"]:
        parser.error("Use the same group for both runs")
    dem = Elevation(args.cache, args.fetch_gsi)
    digest, sources = hashlib.sha256(), Counter()
    totals = [[], [], [], []]
    for a, b in zip(before, after):
        results = score(a, b, dem, digest, sources)
        report(a["id"], results)
        for out, values in zip(totals, results):
            out.extend(values)
    report(before[0]["group"], totals)
    print(json.dumps(dict(sources=sources, referenceSHA256=digest.hexdigest())))
