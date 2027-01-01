"""Offline compatibility survey for garden candidates, not the shipped map.

Keep this independent of garden-canopy.py. Never use the filtered coordinates
to repack a PC02 file. Scenes still apply camera and object budgets at runtime.
Run scripts/firm-input.mjs into the same work directory first.
"""

import argparse
import gzip
from hashlib import sha256
import json
from pathlib import Path
import runpy
import struct

import numpy as np
import shapely as sh

B = runpy.run_path("scripts/firm-buildings.py")
M, world, packed, load = B["M"], B["world"], B["packed"], B["load"]


def read(folder):
    arrays = []
    for k, (count, size, digest) in load(folder / "sources.json").items():
        encoded = (folder / (k + ".bin")).read_bytes()
        raw = gzip.decompress(encoded)
        i, j = map(int, k.split("-"))
        if (
            len(encoded) != size
            or len(raw) != 12 + count * 5
            or sha256(raw).hexdigest() != digest
            or struct.unpack_from("<4sHHI", raw) != (b"PC02", i, j, count)
        ):
            raise ValueError(k)
        a = np.empty((count, 4), np.int64)
        a[:, 0:2] = (i, j)
        a[:, 2] = np.frombuffer(raw, "<u4", count, 12)
        a[:, 3] = np.frombuffer(raw, "u1", count, 12 + 4 * count)
        arrays.append(a)
    return np.vstack(arrays)


def survey(rows, cache):
    counts = {}

    def log(name, value):
        counts[name] = int(value)

    ix, iy, v, flags = rows.T
    x = (ix - 3504) * 32768 + ((v >> 6) & 8191) * 4 + 2
    z = (iy - 1736) * 32768 + (v >> 19) * 4 + 2
    pts = sh.points(x, z)
    keep = ((v >> 2) & 15) >= 3
    keep &= ((v >> 2) & 15) <= 11
    keep &= (v & 3) >= 1
    keep &= (
        ((flags >> 4) >= 1)
        & ((flags >> 4) <= 3)
        & ((flags & 15) >= 4)
        & ((flags & 15) <= 8)
    )
    if not np.all(keep):
        raise ValueError("weak height or photo evidence")
    log("matched", len(rows))

    # These are distance buffers in the scene projection, not surveys of stems.
    def cut(name, drop):
        keep[drop] = False
        log(name, keep.sum())

    def exclude(name, idx, radius):
        chosen = np.flatnonzero(keep)
        aa, _ = idx.query(pts[chosen], predicate="dwithin", distance=radius / M)
        cut(name, chosen[aa])

    def nearest(idx, radius=42):
        chosen = np.flatnonzero(keep)
        dist = np.full(len(pts), 1000.0)
        (i, _), d = idx.query_nearest(
            pts[chosen],
            max_distance=radius / M,
            return_distance=True,
            all_matches=False,
        )
        dist[chosen[i]] = d * M
        return dist

    # Geometric filters here do not sample any aerial photographs.
    cover = np.zeros(len(rows), np.uint8)
    coarse = np.zeros(len(rows), np.uint8)
    for i, j in sorted(set(zip(ix, iy))):
        ids = np.flatnonzero((ix == i) & (iy == j))
        idx = ((v[ids] >> 9) & 1023) + ((v[ids] >> 22) * 1024)
        for name, a in [("land", cover), ("canopy", coarse)]:
            vals = np.frombuffer(
                gzip.decompress(Path(f"public/{name}/{i}-{j}.bin").read_bytes()),
                np.uint8,
            )
            a[ids] = vals[idx]
    cut("worldcover", np.isin(cover, [40, 80]))
    # Preserve every protected OSM site, even invalid rings, by blocking
    # their envelope. Keep a margin around independent roof quadrilaterals.
    polys = []
    for _, _, *coords in packed("public/street/green-spaces.bin"):
        poly = sh.Polygon(np.cumsum(np.asarray(coords).reshape(-1, 2), axis=0) * 0.5)
        polys.append(poly if poly.is_valid else poly.envelope)
    exclude("sites", sh.STRtree(polys), 1.1)
    deck = load("drive/shelter-survey.json")
    buf = gzip.decompress(Path("public/street-shelters.bin").read_bytes())
    roofs = []
    for k, (at, n, check) in deck["cells"].items():
        a = np.frombuffer(buf, "<u2", n * 8, 8 + 16 * at).copy().reshape(n, 4, 2)
        a[:, 0, 0] &= 32767
        roofs.extend(sh.polygons(a + world(k)))
    exclude("open roofs", sh.STRtree(roofs), 1.5)
    plots = []
    for f in sorted(Path("public/plots").glob("*.bin")):
        org = world(f.stem)
        for kind, h, *parts in packed(f):
            if kind not in (3, 4, 6, 7, 8, 9):
                continue
            contours = [np.asarray(p).reshape(-1, 2) * 2 + org for p in parts]
            poly = sh.Polygon(contours[0], contours[1:])
            plots.append(poly if poly.is_valid else poly.envelope)
    exclude("plots", sh.STRtree(plots), 1)
    del polys, roofs, plots
    # Street width convention shared with open-roofs.py. Scan across
    # neighbouring pages. Gap is measured from the estimated lane edge.
    index = sh.STRtree(pts)
    gap = np.full(len(pts), 1e7)
    for k in sorted(load("map-index.json")):
        spans = []
        w = []
        for t in packed(Path("public/lanes", k + ".bin")):
            if t[0] <= 0 or len(t) < 5:
                continue
            f = t[5] if len(t) > 5 else 0
            lanes = (f >> 5) & 7
            width = max(t[0], min(12.4, lanes * 2.9 + 0.38)) if lanes >= 2 else t[0]
            spans.append(t[1:5])
            w.append(0.5 * width)
        if not spans:
            continue
        seg = sh.linestrings(np.asarray(spans).reshape(-1, 2, 2) * 2 + world(k))
        a, b = index.query(seg, predicate="dwithin", distance=38 / M)
        np.minimum.at(gap, b, sh.distance(seg[a], pts[b]) * M - np.asarray(w)[a])
    cut("lanes", gap < 2.45)
    cut("distance", gap > 22)
    del index
    atlas = B["Atlas"](cache)
    for title, idx, pad in [
        ("bldg", atlas.index, 1.8),
        ("detail", atlas.detail, 1.15),
        ("lot", atlas.parking, 1.05),
        ("schools", atlas.schools, 2.5),
        ("school point", atlas.markers, 18.0),
    ]:
        exclude(title, idx, pad)
    dist = nearest(atlas.index)
    cut("building proximity", dist > 32)

    lon = (3504 + x / 32768) / 4096 * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - (1736 + z / 32768) / 2048))))
    groups = {
        "mainAndNeighbours": (lat > 25.76)
        & (lat < 27.73)
        & (lon > 127.08)
        & (lon < 128.49),
        "kume": (lat > 26.20) & (lat < 26.49) & (lon > 126.5) & (lon < 126.99),
        "miyako": (lat > 24.59) & (lat < 25.06) & (lon > 124.99) & (lon < 125.65),
        "yaeyama": (lat > 24.0) & (lat < 24.75) & (lon > 123.4) & (lon < 124.55),
    }
    if not np.logical_or.reduce(list(groups.values())).all():
        raise ValueError("outside the drive coverage")
    return {
        "remaining": counts,
        "areas": {
            name: int(np.count_nonzero(keep & mask)) for name, mask in groups.items()
        },
        "built": int(np.count_nonzero(keep & (cover == 50))),
        "close": int(np.count_nonzero(keep & (gap < 10) & (dist < 17))),
        "coarseBelow3m": int(np.count_nonzero(keep & ((coarse >> 4) < 2))),
        "within12m": int(np.count_nonzero(keep & (gap < 12))),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--work", required=True, type=Path)
    parser.add_argument("--pages", type=Path, default=Path("public/garden-canopy"))
    args = parser.parse_args()
    result = survey(read(args.pages), args.work)
    report = json.dumps(result, indent=2) + "\n"
    (args.work / "garden-survey.json").write_text(report)
    print(report, end="")
