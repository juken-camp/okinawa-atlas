"""Extract street axes and building-use evidence for frontage.py (Geofabrik Kyushu OSM)."""

import gzip, json, math, osmium, sys
from pathlib import Path

keys = set(json.loads(Path("map-index.json").read_text()))
features = []
roads = {
    "residential",
    "unclassified",
    "service",
    "tertiary",
    "secondary",
    "primary",
    "trunk",
    "living_street",
    "pedestrian",
}
retail = {"retail", "commercial", "supermarket", "kiosk"}
homes = {
    "house",
    "detached",
    "residential",
    "apartments",
    "terrace",
    "semidetached_house",
    "dormitory",
}
utility = {
    "industrial",
    "warehouse",
    "garage",
    "garages",
    "shed",
    "hangar",
    "factory",
    "barn",
}
for obj in (
    osmium.FileProcessor(sys.argv[1], osmium.osm.NODE | osmium.osm.WAY)
    .with_locations("sparse_mem_array")
    .with_filter(
        osmium.filter.KeyFilter(
            "highway", "building", "amenity", "shop", "landuse", "office", "tourism"
        )
    )
):
    loc = (
        obj.location
        if obj.is_node()
        else obj.nodes[0].location if len(obj.nodes) else None
    )
    if not loc or not loc.valid() or not (23 < loc.lat < 28 and 122 < loc.lon < 130):
        continue
    t = obj.tags
    b = t.get("building")
    if (
        t.get("highway") in roads
        and obj.is_way()
        and t.get("tunnel") != "yes"
        and t.get("bridge") != "yes"
    ):
        kind = "road"
    elif (
        t.get("shop") not in (None, "no", "vacant")
        or t.get("amenity")
        in {"restaurant", "cafe", "bar", "fast_food", "pub", "pharmacy"}
        or b in retail
    ):
        kind = "store"
    elif b in homes:
        kind = "home"
    elif b in utility:
        kind = "utility"
    elif (
        b
        in {
            "office",
            "public",
            "civic",
            "hospital",
            "school",
            "hotel",
            "university",
            "government",
        }
        or t.get("office")
        or t.get("tourism") == "hotel"
    ):
        kind = "office"
    elif t.get("landuse") in ("commercial", "industrial", "residential", "retail"):
        kind = t["landuse"]
    elif t.get("amenity") == "parking" and t.get("parking", "surface") == "surface":
        kind = "parking"
    else:
        continue
    pts = []
    for p in [loc] if obj.is_node() else [n.location for n in obj.nodes]:
        if p.valid():
            x = (p.lon + 180) / 360 * 4096
            y = (1 - math.asinh(math.tan(math.radians(p.lat))) / math.pi) * 2048
            pts.append([round(x * 16384), round(y * 16384)])
    if not pts or f"{pts[0][0]//16384}-{pts[0][1]//16384}" not in keys:
        continue
    if len(pts) > 1 and kind != "road" and (len(pts) < 4 or pts[0] != pts[-1]):
        continue
    features.append([kind, pts])
print(len(features))
with gzip.open(sys.argv[2], "wt") as stream:
    json.dump(features, stream, separators=(",", ":"))
