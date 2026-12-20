"""Extract OSM street furniture and coastline in the existing map coverage.
Input is the Kyushu Geofabrik extract used by scripts/streetscape.py.
"""

import gzip, json, math, osmium, sys
from pathlib import Path
from collections import Counter

tiles = set(json.loads(Path("map-index.json").read_text()))
rows = []


def point(n):
    if not n.valid() or not 23 < n.lat < 28 or not 122 < n.lon < 130:
        return None
    x = (n.lon + 180) / 360 * 4096
    y = (1 - math.asinh(math.tan(math.radians(n.lat))) / math.pi) * 2048
    if f"{int(x)}-{int(y)}" in tiles:
        return round((x - 3504) * 128 * 69, 1), round((y - 1736) * 128 * 69, 1)


for obj in (
    osmium.FileProcessor(sys.argv[1], osmium.osm.NODE | osmium.osm.WAY)
    .with_locations("sparse_mem_array")
    .with_filter(
        osmium.filter.KeyFilter("barrier", "natural", "amenity", "highway", "man_made")
    )
):
    t = obj.tags
    if obj.is_node():
        kind = (
            "tree"
            if t.get("natural") == "tree"
            else (
                "bench"
                if t.get("amenity") == "bench"
                else "light" if t.get("highway") == "street_lamp" else None
            )
        )
        if kind and (p := point(obj.location)):
            rows.append([kind, *p])
    elif obj.is_way():
        kind = {"guard_rail": "rail", "hedge": "hedge", "railing": "fence"}.get(
            t.get("barrier")
        )
        if t.get("natural") == "tree_row":
            kind = "grove"
        if t.get("natural") == "coastline":
            kind = "coast"
        if not kind:
            continue
        prev = None
        for n in obj.nodes:
            p = point(n.location)
            if p and prev and 0.4 < math.dist(p, prev) < 650:
                rows.append([kind, *prev, *p])
            prev = p
print(Counter(r[0] for r in rows))

# Store small geographic pages by midpoint. Pre-project in the same units as
# the street meshes. Each page is fetched locally as the camera approaches.
pages = {}
for row in rows:
    x = sum(row[1::2]) / len(row[1::2])
    z = sum(row[2::2]) / len(row[2::2])
    key = f"{3504+int(x//8832)}-{1736+int(z//8832)}"
    if key in tiles:
        pages.setdefault(key, []).append(row)
dest = Path("public/wayside")
dest.mkdir(exist_ok=True)
for k, batch in pages.items():
    (dest / (k + ".bin")).write_bytes(
        gzip.compress(json.dumps(batch, separators=(",", ":")).encode(), mtime=0)
    )
Path("wayside.json").write_text(json.dumps(sorted(pages)) + "\n")
