"""Collect only the records with facade or roof details for exact ring matches.
python scripts/roof-tags.py kyushu-261217.osm.pbf CACHE
"""

import osmium
import sys, math, json, gzip
from pathlib import Path
from hashlib import sha256

names = {
    "roof:shape",
    "roof:material",
    "roof:colour",
    "roof:color",
    "roof:orientation",
    "roof:direction",
    "building:colour",
    "building:color",
    "roof:levels",
}
pbf, cache = map(Path, sys.argv[1:3])
cache.mkdir(exist_ok=True, parents=True)
districts = {key: [] for key in json.load(open("map-index.json"))}
ways = (
    osmium.FileProcessor(str(pbf), osmium.osm.NODE | osmium.osm.WAY)
    .with_locations("sparse_mem_array")
    .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
    .with_filter(osmium.filter.KeyFilter(*sorted(names)))
)
# Match scripts/buildings.py's exact stored sequence, including the start
# vertex. No nearest-neighbour join and no transfer to a PLATEAU replacement.
for w in ways:
    if (
        len(w.nodes) < 4
        or not w.is_closed()
        or w.tags.get("building") in ("no", "roof", "construction", "ruins", None)
    ):
        continue
    loc = w.nodes[0].location
    if not loc.valid() or not 23 < loc.lat < 28 or not 122 < loc.lon < 130:
        continue
    pts = [
        (
            (n.lon + 180) / 360 * 4096,
            (1 - math.asinh(math.tan(math.radians(n.lat))) / math.pi) * 2048,
        )
        for n in w.nodes
        if n.location.valid()
    ][:-1]
    if len(pts) < 3:
        continue
    u, v = (int(sum(c) / len(c)) for c in zip(*pts))
    key = f"{u}-{v}"
    if key not in districts:
        continue
    ring = [(round((x - u) * 16384), round((y - v) * 16384)) for x, y in pts]
    tags = {k: v for k, v in w.tags if k in names}
    districts[key].append([[c for p in ring for c in p], tags])
with pbf.open("rb") as f:
    h = sha256()
    for b in iter(lambda: f.read(1 << 20), b""):
        h.update(b)
raw = json.dumps([h.hexdigest(), districts], separators=(",", ":"), sort_keys=True)
(cache / "tags.json.gz").write_bytes(gzip.compress(raw.encode(), mtime=0))
print(h.hexdigest(), sum(map(len, districts.values())), "tagged buildings")
