"""Compare the two h1 options to GSI terrain, not to surveyed pavement.

Requires Pillow, NumPy and the output of hill-elevation.mjs. Cached by
default. DEM10B may also have contributed to the walk network and h1.
"""
import argparse
import json
from pathlib import Path

import numpy as np

from elevation_tiles import Elevation


def stats(values):
    return [round(float(i), 3) for i in (values.mean(), *np.percentile(values, [50, 95, 100]))]


def score(case, elevation):
    old, new = np.array(case["profiles"], dtype=np.float64)
    if not np.array_equal(old[:, :3], new[:, :3]):
        raise ValueError("station mismatch")
    changed = np.abs(old[:, 3:] - new[:, 3:]).max(axis=1) > .005
    result = {"id": case["id"], "samples": len(old), "changed": int(changed.sum())}
    for mode in ("dem5a_png", "dem5b_png", "dem5c_png", "dem_png"):
        heights = np.array([
            elevation.sample(row[1:3], mode, 14 if mode == "dem_png" else 15)
            for row in old[changed]
        ], dtype=np.float64)
        mask = np.isfinite(heights)
        if not mask.any():
            continue
        group = {"n": int(mask.sum())}
        result[mode] = group
        for name, rows in (("before", old), ("after", new)):
            sample = rows[changed, 3:][mask]
            error = np.abs(sample - heights[mask, None])
            group[name] = {
                "ground": stats(error[:, 0]),
                "pavement": stats(error[:, 1]),
                "uncutGap": stats(np.abs(sample[:, 0] - sample[:, 1])),
            }
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Mean |error|, median, P95, maximum (m)")
    parser.add_argument("cache", type=Path)
    parser.add_argument("input", type=Path)
    parser.add_argument("--fetch-gsi", action="store_true")
    args = parser.parse_args()
    dem = Elevation(args.cache, args.fetch_gsi)
    with args.input.open() as fp:
        for line in fp:
            print(json.dumps(score(json.loads(line), dem)))
