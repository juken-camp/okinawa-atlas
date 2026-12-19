"""Extract mapped distribution lines and poles in covered map tiles."""

import osmium, math, json, sys
from pathlib import Path

keys = set(json.load(open("map-index.json")))


def point(n):
    if not n.valid() or not 23 < n.lat < 28 or not 122 < n.lon < 130:
        return None
    x = (n.lon + 180) / 360 * 4096
    y = (1 - math.asinh(math.tan(math.radians(n.lat))) / math.pi) * 2048
    if f"{int(x)}-{int(y)}" in keys:
        return round((x - 3504) * 128, 4), round((y - 1736) * 128, 4)


poles = set()
lines = []
for obj in (
    osmium.FileProcessor(sys.argv[1], osmium.osm.NODE | osmium.osm.WAY)
    .with_locations("sparse_mem_array")
    .with_filter(osmium.filter.KeyFilter("power"))
):
    power = obj.tags.get("power")
    if obj.is_node() and power == "pole":
        p = point(obj.location)
        if p:
            poles.add(p)
    elif obj.is_way() and power in ("minor_line", "line"):
        prev = None
        for n in obj.nodes:
            p = point(n.location)
            if prev and p:
                lines.append([*prev, *p, 10 if power == "minor_line" else 22])
            prev = p
print(len(poles), len(lines))
Path("public/power.json").write_text(
    json.dumps([sorted(poles), lines], separators=(",", ":"))
)
