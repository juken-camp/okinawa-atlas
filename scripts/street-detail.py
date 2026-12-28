"""Extract compact z14 map details from Geofabrik's Kyushu OSM snapshot.

python scripts/street-detail.py kyushu.osm.pbf <empty output directory>
The output index.json records the exact source grid. Only geometries drawn
near street level are fetched. Roads and area styling are not routing data.
"""

import gzip
import json
import math
import re
import struct
import sys
from collections import Counter, defaultdict
from pathlib import Path

import osmium

kinds = json.loads(Path("detail-kinds.json").read_text())
assert len(kinds) <= 64 and len(set(kinds)) == len(kinds)
types = {k: i for i, k in enumerate(kinds)}
output = Path(sys.argv[2])
output.mkdir(parents=True, exist_ok=True)
cells = {tuple(map(int, key.split("-"))) for key in json.loads(Path("map-index.json").read_text())}
z = 1 << 14
units = 1 << 14
scale = z * units
content = defaultdict(bytearray)
records = Counter()
summary = Counter()


def point(p):
    # Round one absolute Mercator position before partitioning shared ways.
    return (round((p.lon + 180) / 360 * scale),
            round((1 - math.asinh(math.tan(math.radians(p.lat))) / math.pi) * scale / 2))


def unsigned(out, n):
    assert n >= 0
    while n >= 128:
        out.append(128 | (n & 127))
        n >>= 7
    out.append(n)


def zig(n):
    return 2 * n if n >= 0 else -2 * n - 1


def save(kind, ident, measure, pts, flags=0):
    # Keep whole ways on both sides of a tile boundary. The renderer
    # de-duplicates by OSM way ID, avoiding cracks in a building or road.
    xs, ys = zip(*pts)
    x0, x1 = min(xs) // units, max(xs) // units
    y0, y1 = min(ys) // units, max(ys) // units
    if (x1 - x0 + 1) * (y1 - y0 + 1) > 100:
        summary["outside_budget"] += 1
        return
    buf = bytearray([types[kind] | flags])
    unsigned(buf, ident)
    unsigned(buf, zig(measure))
    unsigned(buf, len(pts))
    tail = bytearray()
    x, y = pts[0]
    for a, b in pts[1:]:
        unsigned(tail, zig(a-x))
        unsigned(tail, zig(b-y))
        x, y = a, b
    used = False
    for i in range(x0, x1+1):
        for j in range(y0, y1+1):
            if (i//4, j//4) not in cells:
                continue
            block = content[(i, j)]
            block.extend(buf)
            unsigned(block, zig(pts[0][0]-i*units))
            unsigned(block, zig(pts[0][1]-j*units))
            block.extend(tail)
            records[(i, j)] += 1
            used = True
    if used:
        summary[kind] += 1


def metric(s, limit):
    # Never guess which of several heights a non-numeric value means.
    m = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*m?\s*", s)
    if not m:
        return 0
    a = float(m[1])
    return round(a * 10) if 0 < a <= limit else 0


def building_type(b, t):
    if b in ("school", "university", "kindergarten", "college"):
        return "campus"
    if b in ("hospital", "clinic") or t.get("amenity") in ("clinic", "hospital"):
        return "clinic"
    if b in ("retail", "commercial", "supermarket", "office", "hotel"):
        return "retail"
    if b in ("garage", "garages", "shed", "carport", "hut"):
        return "shed"
    if b in ("residential", "house", "apartments", "dormitory", "detached", "terrace"):
        return "residence"
    if b in ("industrial", "warehouse", "factory"):
        return "workshop"
    return "building"


def style(w):
    t = w.tags
    b = t.get("building")
    if b and b not in ("no", "roof", "construction", "ruins", "demolished") and w.is_closed():
        return building_type(b, t), metric(t.get("height", ""), 300) or -metric(t.get("building:levels", ""), 95), True
    h = t.get("highway")
    if h:
        if h in ("construction", "proposed", "abandoned", "raceway", "planned", "platform") or t.get("construction"):
            return
        if t.get("access") in ("private", "no", "military") or (t.get("foot") in ("no","private") and h in ("footway","steps","path","pedestrian")):
            return "private", 0, False
        if h == "footway" and t.get("footway") == "crossing":
            h = "crossing"
        elif h in ("residential","living_street"):
            h = "local"
        elif h in ("unclassified","road","busway","bus_guideway"):
            h = "minor"
        elif h == "service" and t.get("service") in ("parking_aisle","driveway","drive-through"):
            h = "aisle"
        elif h in ("track", "bridleway"):
            h = "lane"
        elif h.endswith("_link"):
            h = h[:-5]
        if h in ("local", "minor", "service", "aisle", "lane", "tertiary", "secondary", "primary", "trunk", "motorway",
                 "footway", "pedestrian", "steps", "crossing", "cycleway", "path"):
            return h, metric(t.get("width", ""), 45), False
        return
    rail = t.get("railway")
    if rail in ("monorail","rail","light_rail"):
        return ("mono" if rail=="monorail" else "rail"), 0, False
    if not w.is_closed():
        return
    a = t.get("amenity")
    l = t.get("leisure")
    if a in ("school","kindergarten","college","university"):
        return "schoolyard",0,True
    if a=="parking" and t.get("parking") not in ("multi-storey","underground","rooftop"):
        return "parking",0,True
    if l in ("park","playground","garden"):
        return ("garden" if l == "garden" else "park"),0,True
    if l in ("pitch","track","swimming_pool"):
        return ("pool" if l=="swimming_pool" else "sports"),0,True


proc = osmium.FileProcessor(sys.argv[1], osmium.osm.NODE | osmium.osm.WAY)
proc = proc.with_locations("sparse_mem_array").with_filter(
    osmium.filter.KeyFilter("building", "highway", "railway", "amenity", "leisure", "crossing"))
for w in proc:
    if w.is_node():
        p = w.location
        if not p.valid() or not (23 < p.lat < 28 and 122 < p.lon < 130):
            continue
        if w.tags.get("railway") in ("level_crossing","crossing"):
            key = "railCross"
        elif w.tags.get("highway") == "traffic_signals" or w.tags.get("crossing")=="traffic_signals" or w.tags.get("crossing:signals")=="yes":
            key = "signals"
        elif w.tags.get("highway") == "crossing":
            key = "cross"
        else:
            continue
        save(key,w.id,0,[point(p)])
        continue
    if not w.is_way() or len(w.nodes)<2:
        continue
    loc=w.nodes[0].location
    if not loc.valid() or not (23<loc.lat<28 and 122<loc.lon<130):
        continue
    chosen=style(w)
    if not chosen:
        continue
    kind, measure, closed=chosen
    if not all(n.location.valid() for n in w.nodes):
        continue
    pts=[point(n) for n in w.nodes]
    if closed:
        pts.pop()
        if len(pts)<3:
            continue
    layer=0
    if not closed:
        if w.tags.get("bridge", "no")!="no":
            layer=64
        elif w.tags.get("tunnel","no")!="no":
            layer=128
    save(kind,w.id,measure,pts,layer)

keys = []
sizes = []
for key, data in sorted(content.items()):
    i, j = key
    k = f"{i}-{j}"
    keys.append(k)
    header = struct.pack("<4sHHI",b"ODV1",i,j,records[key])
    packed=gzip.compress(header+data,compresslevel=9,mtime=0)
    sizes.append(len(packed))
    (output/f"{k}.bin").write_bytes(packed)
(output/"index.json").write_text(json.dumps(keys,separators=(",",":"))+"\n")
print("Features",sum(summary.values()),dict(summary))
print("Tiles",len(keys),"bytes",sum(sizes),"largest",max(sizes))
