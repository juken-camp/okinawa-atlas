"""Shared polygon comparisons. Coordinates in one z15 tile at extent 4096.
Use the same nominal metres per tick as scripts/settlements.py to match its bins.
"""

import gzip, math, json
from pathlib import Path
import numpy as np
import shapely as sh

M = 69 / 256
import os

ROOT = Path(os.environ.get("ATLAS_ROOT", "../.."))


def outlines(rows):
    lengths = np.array([len(r) // 2 for r in rows], dtype=np.int32)
    coords = np.array([v for r in rows for v in r], dtype=np.float64).reshape(-1, 2)
    return sh.polygons(
        sh.linearrings(coords, indices=np.repeat(np.arange(len(rows)), lengths))
    )


def read(key):
    return json.loads(gzip.decompress(Path(key + ".json.gz").read_bytes()))


def matches(key, rows, min_iou):
    """Return only unambiguous matches. Rows and GSI are (coordinates, ...) and (code,coordinates,level)."""
    source = read(key)
    if not source or not rows:
        return
    gs = outlines([r[1] for r in source])
    ps = outlines([r[0] for r in rows])
    gm = sh.is_valid(gs) & (sh.area(gs) > 0)
    pm = sh.is_valid(ps) & (sh.area(ps) > 0)
    gi, pi = sh.STRtree(ps[pm]).query(gs[gm])
    gi = np.flatnonzero(gm)[gi]
    pi = np.flatnonzero(pm)[pi]
    a = sh.area(sh.intersection(gs[gi], ps[pi]))
    iou = a / (sh.area(gs[gi]) + sh.area(ps[pi]) - a)
    keep = iou >= min_iou
    pi, gi, iou = pi[keep], gi[keep], iou[keep]
    if not len(pi):
        return
    ok = (np.bincount(pi)[pi] == 1) & (np.bincount(gi)[gi] == 1)
    area = sh.area(gs)
    length = sh.length(gs)
    for g, p, s in zip(gi[ok], pi[ok], iou[ok]):
        code, ring, level = source[g]
        yield (
            code,
            area[g] * M * M,
            4 * math.pi * area[g] / length[g] ** 2,
            float(s),
            int(level),
            len(ring) // 2 - 1,
        ), rows[p][1:]


def eligible(code, area, comp, iou, level, n):
    return 17 <= area <= 2400 and 3 <= n <= 75 and code in (3101, 3102)
