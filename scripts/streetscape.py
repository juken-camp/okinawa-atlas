"""Generate neighbourhood roads and traffic controls from Geofabrik Kyushu.
python scripts/streetscape.py kyushu.osm.pbf [output]
The optional sixth integer is the OSM flags word, see street-profile.ts.
"""
import gzip
import json
import math
import sys
from collections import Counter
from pathlib import Path

import osmium

tiles = {key: [] for key in json.load(open("map-index.json"))}
types = {
    "motorway": 9, "trunk": 8, "primary": 8, "secondary": 7,
    "tertiary": 6, "residential": 5, "service": 3, "living_street": 4,
    "unclassified": 5, "road": 4,
}


def xy(n):
    return ((n.lon+180)/360*4096, (1-math.asinh(math.tan(math.radians(n.lat)))/math.pi)*2048)


def store(k, a, b, tags=0):
    u, v = [int((x+y)/2) for x, y in zip(a, b)]
    key = f'{u}-{v}'
    if key in tiles:
        row = [k]+[round((x-y)*16384) for x, y in zip(a+b, (u, v, u, v))]
        if tags:
            row.append(tags)
        tiles[key].append(row if k > 0 else row[:3])


def within(n):
    return n.valid() and 23 < n.lat < 28 and 122 < n.lon < 130


def flags(t):
    flags = 0
    if t.get("bridge", "no") not in {"no", "0", "false"}:
        flags |= 1
    if t.get("oneway") in {"yes", "true", "1", "-1"} or (
        "oneway" not in t and (t.get("junction") == "roundabout" or t.get("highway") == "motorway")
    ):
        flags |= 2
    if t.get("lit") == "yes":
        flags |= 4
    if t.get("lit") == "no":
        flags |= 8
    if t.get("sidewalk") in {"no", "none"} or (
        t.get("sidewalk:left") == "no" and t.get("sidewalk:right") == "no"
    ):
        flags |= 16
    lanes = t.get("lanes", "")
    if lanes.isdigit() and 0 < int(lanes) <= 7:
        flags |= int(lanes) << 5
    if t.get("surface") in {"dirt", "ground", "unpaved", "gravel", "fine_gravel", "compacted"}:
        flags |= 256
    if t.get("sidewalk") in {"both", "yes", "left", "right", "separate"}:
        flags |= 512
    return flags


data = (osmium.FileProcessor(sys.argv[1], osmium.osm.NODE | osmium.osm.WAY)
        .with_locations("sparse_mem_array")
        .with_filter(osmium.filter.KeyFilter("highway")))
for w in data:
    k = w.tags.get("highway")
    if w.is_node():
        if k in ('traffic_signals', 'crossing') and within(w.location):
            p = xy(w.location)
            store(-1 if k == 'traffic_signals' or w.tags.get('crossing') == 'traffic_signals' else -2, p, p)
        continue
    if len(w.nodes) < 2 or not within(w.nodes[0].location):
        continue
    width = types.get(k.split('_link')[0])
    if not width:
        continue
    if w.tags.get("tunnel") == "yes":
        width += 10
    style = flags(w.tags)
    prev = None
    for n in w.nodes:
        if not n.location.valid():
            prev = None
            continue
        p = xy(n.location)
        if prev:
            store(width, prev, p, style)
        prev = p

output = Path(sys.argv[2] if len(sys.argv) > 2 else "public/lanes")
output.mkdir(parents=True, exist_ok=True)
counts = Counter()
for k, rows in tiles.items():
    (output / (k+".bin")).write_bytes(gzip.compress(json.dumps(rows, separators=(',', ':')).encode(), mtime=0))
    for row in rows:
        counts["all"] += 1
        if len(row) == 6:
            counts["styled"] += 1
            for feature, bit in zip(("bridge", "oneway", "lit", "dark", "no_sidewalk", "lanes", "unpaved", "sidewalk"),
                                    (1, 2, 4, 8, 16, 224, 256, 512)):
                if row[-1] & bit:
                    counts[feature] += 1
print(counts)
