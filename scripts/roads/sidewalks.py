"""Extract line-mapped OSM sidewalks for visual cross-section fitting.
Use the same public PBF as pack.py. Keep the travel graph untouched.
Input and output databases ODbL 1.0, see docs/roads/SOURCES.md.
"""
import argparse
import gzip
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import osmium

from pack import xy

# Simplify open lines in the local scene plane. Keep closed rings out rather
# than creating a path across a plaza. The tolerance is 0.18 scene metres.
TOL = (0.18 / (69 * 128)) ** 2


def reduced(points):
    keep = {0, len(points) - 1}
    pending = [(0, len(points) - 1)]
    while pending:
        start, end = pending.pop()
        if end <= start + 1:
            continue
        x, y = points[start]
        dx, dy = points[end][0] - x, points[end][1] - y
        norm = dx * dx + dy * dy or 1
        error, split = TOL, 0
        for k in range(start + 1, end):
            u, v = points[k][0] - x, points[k][1] - y
            t = max(0, min(1, (u * dx + v * dy) / norm))
            d2 = (u - t * dx) ** 2 + (v - t * dy) ** 2
            if d2 > error:
                error, split = d2, k
        if split:
            pending.extend(((start, split), (split, end)))
            keep.add(split)
    return [points[i] for i in sorted(keep)]


def paths(source):
    stream = (osmium.FileProcessor(str(source), osmium.osm.NODE | osmium.osm.WAY)
              .with_locations("sparse_mem_array")
              .with_filter(osmium.filter.KeyFilter("footway")))
    for w in stream:
        if w.is_node() or len(w.nodes) < 2 or w.is_closed():
            continue
        t = w.tags
        if t.get("footway") != "sidewalk" or t.get("highway") != "footway":
            continue
        if (t.get("tunnel", "no") != "no" or t.get("area") == "yes"
                or t.get("access") in ("no", "private") or t.get("foot") == "no"):
            continue
        loc = w.nodes[0].location
        if not loc.valid() or not 23 < loc.lat < 28 or not 122 < loc.lon < 130:
            continue
        if not all(n.location.valid() for n in w.nodes):
            continue
        try:
            layer = int(t.get("layer", "0"))
        except ValueError:
            continue
        if abs(layer) > 5:
            continue
        surface = {"concrete": 3, "concrete:plates": 3, "asphalt": 4,
                   "paving_stones": 5}.get(t.get("surface"), 2)
        bridge = t.get("bridge", "no") != "no"
        # Width is present on a small minority. Use only literal metre values.
        width = t.get("width", "")
        dm = round(float(width) * 10) if width.replace(".", "", 1).isdigit() else 0
        if not 8 <= dm <= 50:
            dm = 0
        yield [xy(n.location) for n in w.nodes], surface + 8 * bridge + (
            layer + 5) * 16 + 256 * dm


def split(points):
    """Keep each piece's midpoint at most 60 scene metres away per axis."""
    for a, b in zip(points, points[1:]):
        dx, dz = b[0] - a[0], b[1] - a[1]
        n = max(1, math.ceil(max(abs(dx), abs(dz)) * 128 * 69 / 120))
        for k in range(n):
            yield a[0] + dx * k / n, a[1] + dz * k / n
    yield points[-1]


def pack_sides(source, destination):
    roads = {p.stem for p in Path("public/lanes").glob("*.bin")}
    packets = defaultdict(list)
    count = Counter()
    for raw, code in paths(source):
        count["input"] += len(raw) - 1
        points = list(split(reduced(raw)))
        previous = None
        row = []
        for a, b in zip(points, points[1:]):
            # Quarter-size pages keep a dense urban supplement off the
            # critical path on the far side of the same large road tile.
            u = math.floor((a[0] + b[0]) * 2)
            v = math.floor((a[1] + b[1]) * 2)
            tile = f"{u}-{v}"
            if f"{u // 4}-{v // 4}" not in roads:
                previous = None
                continue
            x, y, X, Y = (round((p - q) * 32768)
                          for p, q in zip(a + b, (u/4, v/4, u/4, v/4)))
            if x == X and y == Y:
                continue
            assert max(abs(x-X), abs(y-Y)) <= 446
            if previous != (tile, x, y):
                row = [code, x, y]
                packets[tile].append(row)
                count["lines"] += 1
            row.extend([X-x, Y-y])
            previous = tile, X, Y
            count["segments"] += 1
            if code & 8:
                count["bridge"] += 1
            if code & 7 != 2:
                count["material"] += 1
            if code >> 8:
                count["width"] += 1
    destination.mkdir(parents=True, exist_ok=True)
    for tile, rows in sorted(packets.items()):
        data = gzip.compress(json.dumps(
            [1, tile, rows], separators=(",", ":")).encode(), mtime=0)
        (destination / (tile + ".bin")).write_bytes(data)
        count["bytes"] += len(data)
        count["tiles"] += 1
        count["largest"] = max(count["largest"], len(data))
    print(json.dumps(count, sort_keys=True, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    pack_sides(args.source, args.destination)
