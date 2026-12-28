"""Classify the existing public/power.json supports without moving any.
python scripts/power-kinds.py /path/to/kyushu-261217.osm.pbf
Uses pyosmium. Geofabrik Kyushu, © OpenStreetMap contributors, ODbL 1.0.
"""

from collections import Counter
from hashlib import sha256
from pathlib import Path
import json
import math
import sys
import osmium

base = Path("public/power.json").read_bytes()
poles, lines = json.loads(base)
# Insertion order matches drive/utility-network.ts. Check the whole original
# file in tests, as both coordinates and the order of the links matter.
index = {}
for x, z, u, v, h in lines:
    for p in [(x, z), (u, v)]:
        index[p] = h
for x, z in poles:
    index.setdefault((x, z), 10)


def point(loc):
    x = (loc.lon + 180) / 360 * 4096
    z = (1 - math.asinh(math.tan(math.radians(loc.lat))) / math.pi) * 2048
    return (round((x - 3504) * 128, 4), round((z - 1736) * 128, 4))


kinds = {}
conflicts = set()
labels = {"tower": "T", "pole": "P", "transformer": "X", "portal": "G"}
for n in osmium.FileProcessor(sys.argv[1], osmium.osm.NODE).with_filter(
    osmium.filter.KeyFilter("power")
):
    if not n.location.valid() or not (
        23 < n.location.lat < 28 and 122 < n.location.lon < 130
    ):
        continue
    p = point(n.location)
    if p not in index:
        continue
    value = labels.get(n.tags.get("power"), "-")
    if p in kinds and kinds[p] != value:
        conflicts.add(p)
    kinds[p] = value
keys = "".join("-" if p in conflicts else kinds.get(p, "-") for p in index)
print(len(keys), Counter(keys))
Path(sys.argv[2] if len(sys.argv) > 2 else "drive/power-kinds.json").write_text(
    json.dumps(
        {"source": sha256(base).hexdigest(), "labels": keys}, separators=(",", ":")
    )
    + "\n"
)
