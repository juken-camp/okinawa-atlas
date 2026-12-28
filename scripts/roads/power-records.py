"""Offline audit of the existing scenery supports against the source PBF.

Usage: python scripts/roads/power-records.py kyushu-261221.osm.pbf
Requires osmium. The source is OpenStreetMap (ODbL), see docs/roads/SOURCES.md.
Do not infer from a missing tag that a real structure does not exist.
"""
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

import osmium


def scene(lon, lat):
    x = (lon + 180) / 360 * 524288 - 448512
    z = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) * 262144 - 222208
    return round(x, 4), round(z, 4)


units, lines = json.loads(Path("public/power.json").read_bytes())
points = {}
for x, z, u, v, h in lines:
    points.setdefault((x, z), h)
    points.setdefault((u, v), h)
for x, z in units:
    points.setdefault((x, z), 10)
nodes = defaultdict(list)
ways = defaultdict(list)


class Read(osmium.SimpleHandler):
    def node(self, p):
        lon, lat = p.location.lon, p.location.lat
        if 123 < lon < 129 and 24 < lat < 28:
            key = scene(lon, lat)
            if key in points:
                nodes[key].append((p.id, p.tags.get("power", "-")))

    def way(self, w):
        if w.tags.get("power") in ("line", "minor_line"):
            for p in w.nodes:
                ways[p.ref].append(w.id)


Read().apply_file(sys.argv[1])
summary = Counter()
for coord, h in points.items():
    entries = nodes[coord]
    label = entries[0][1] if len(entries) == 1 else ("multiple" if entries else "missing")
    summary[label] += 1
    print(json.dumps([*coord, h, label, [(i, k, ways[i]) for i, k in entries]]))
print(len(points), dict(summary), file=sys.stderr)
