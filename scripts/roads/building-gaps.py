"""Compare road edges with the read-only blocks and frontage footprints.
Python 3.12, Shapely 2, NumPy. Does not fetch, modify or generate map data.
Usage: python scripts/roads/building-gaps.py capture-dir [trial-dir ...]
The first directory must include browser stats. Others need only profile.json.
"""
import gzip
import json
import os
from pathlib import Path
import sys

import numpy as np
import shapely as sh


def footprints(box):
    """Load neighbouring pages too. Filter by the bounds of the local fan."""
    x, z, u, v = box
    out = []
    scale = 69/128
    for a in range(int((x-192)//8832), int((u+192)//8832)+1):
        for b in range(int((z-192)//8832), int((v+192)//8832)+1):
            name = f"{a+3504}-{b+1736}.bin"
            for origin in ("blocks", "frontage"):
                file = Path("public", origin, name)
                if not file.exists():
                    continue
                with gzip.open(file) as f:
                    records = json.load(f)
                for row in records[1] if origin == "frontage" else records:
                    xs = row[1::2]
                    zs = row[2::2]
                    if (max(xs)*scale + a*8832 < x or min(xs)*scale + a*8832 > u
                            or max(zs)*scale + b*8832 < z or min(zs)*scale + b*8832 > v):
                        continue
                    if len(xs) < 3:
                        continue
                    p = sh.Polygon([(i*scale + a*8832, j*scale + b*8832)
                                    for i, j in zip(xs, zs)])
                    out.append(p if p.is_valid else sh.make_valid(p))
    return sh.STRtree(out)


def section(profile, focus, walking):
    samples = json.loads(profile.read_text())["samples"]
    # Use the exact two road vertices, not an offset in degrees.
    rows = []
    for r in samples:
        if r[12] or r[11] & 1:
            continue
        w = r[7]
        lip = (0.16 if w < 2.6 else
               (1.29 if walking else .64) if r[13] > .5 or r[11] & 256 else
               .45 if w < 4.5 and not walking and r[13] > -.5 else 1.95)
        left = r[17] if len(r) > 17 and r[17] is not None else lip
        right = r[16] if len(r) > 16 and r[16] is not None else lip
        if abs(r[0]-focus) <= 90:
            rows.append([r[0], r[1]*69, r[3]*69, r[4]*69, r[6]*69, w, r[8], right, left])
    return np.array(rows, dtype=float).reshape((-1, 9))


def classify(s, tree, walking, name):
    if not len(s):
        return {"stations": 0, "body": 0, "paved": 0, "edges": 0}
    c = (s[:, 1:3] + s[:, 3:5]) * .5
    n = s[:, 3:5] - s[:, 1:3]
    span = np.linalg.norm(n, axis=1)
    n /= np.maximum(span[:, None], 1e-8)
    half = np.minimum(span * .5, s[:, 5] * .5)
    edge = np.minimum(span[:, None] * .5, half[:, None] + s[:, 7:9])
    body = .27 if walking else .84

    def rays(lo, hi):
        return sh.linestrings(np.stack((c + n * lo[:, None], c + n * hi[:, None]), axis=1))

    def hits(lines):
        return np.unique(tree.query(lines, predicate="intersects")[0])

    centre = hits(rays(s[:, 6] - body, s[:, 6] + body))
    asphalt = hits(rays(-half, half))
    sides = 0
    for k, sign in enumerate([-1, 1]):
        lines = rays(sign * half, sign * edge[:, k])
        hit = hits(lines)
        sides += len(hit)
        if os.getenv("TRACE") and hit.size:
            print(name, sign, np.round(s[hit, 0], 1).tolist(), file=sys.stderr)
    return {"stations": len(s), "body": len(centre), "paved": len(asphalt), "edges": sides}


def main():
    dirs = [Path(p) for p in sys.argv[1:]]
    if not dirs:
        sys.exit("Provide at least one browser capture directory.")
    ids = sorted(p.parent.name for p in dirs[0].glob("*/stats.json"))
    if os.getenv("COURSES"):
        ids = os.environ["COURSES"].split(",")
    if not ids:
        sys.exit("No browser stats")
    for name in ids:
        cfg = json.loads((dirs[0] / name / "stats.json").read_text())
        walk = cfg["course"]["mode"] == "walk"
        focus = cfg["length"] * cfg["point"]["seek"] / 10000
        data = [section(p / name / "profile.json", focus, walk) for p in dirs]
        all_rows = np.vstack(data)
        tree = sh.STRtree([])
        if all_rows.size:
            x, z = np.min(all_rows[:, 1:3], axis=0)
            u, v = np.max(all_rows[:, 1:3], axis=0)
            tree = footprints([x-24, z-24, u+24, v+24])
        print(json.dumps({"id": name, "rows": [classify(s, tree, walk, name) for s in data]}))


if __name__ == "__main__":
    main()
