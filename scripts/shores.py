"""Mapped beach/sand outlines in tile-local 1/4096 units, ODbL (Geofabrik)."""

import json, math, osmium, sys, gzip
from pathlib import Path
from collections import defaultdict

keys = set(json.loads(Path("map-index.json").read_text()))
result = defaultdict(list)
for way in (
    osmium.FileProcessor(sys.argv[1], osmium.osm.NODE | osmium.osm.WAY)
    .with_locations("sparse_mem_array")
    .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
    .with_filter(osmium.filter.TagFilter(("natural", "beach"), ("natural", "sand")))
):
    if len(way.nodes) < 4 or not way.is_closed():
        continue
    loc = way.nodes[0].location
    if not loc.valid() or not (23 < loc.lat < 28 and 122 < loc.lon < 130):
        continue
    pts = [
        (
            (n.lon + 180) / 360 * 4096,
            (1 - math.asinh(math.tan(math.radians(n.lat))) / math.pi) * 2048,
        )
        for n in way.nodes
        if n.location.valid()
    ][:-1]
    if len(pts) < 3:
        continue
    xs, zs = zip(*pts)
    for u in range(int(min(xs)), int(max(xs)) + 1):
        for v in range(int(min(zs)), int(max(zs)) + 1):
            key = f"{u}-{v}"
            if key not in keys:
                continue
            row = []
            for x, z in pts:
                tup = [round(4096 * (x - u)), round(4096 * (z - v))]
                if row[-2:] != tup:
                    row.extend(tup)
            if len(row) >= 6:
                result[key].append(row)
print(len(result), sum(map(len, result.values())))
Path("public/shores.bin").write_bytes(
    gzip.compress(json.dumps(result, separators=(",", ":")).encode(), mtime=0)
)
