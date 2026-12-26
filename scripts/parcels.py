"""Cut OSM mapped surfaces and barriers to the normal route coverage.
    python scripts/parcels.py /path/to/kyushu.osm.pbf
Requires pyosmium and shapely >=2. Output is a separate ODbL 1.0 database.
Store interior rings to avoid growing woodland over courtyards etc.
Coordinates are in 1/16384 of a z12 tile (roughly 54 cm at this latitude).
"""
from collections import Counter
from pathlib import Path
import gzip
import json
import math
import re
import sys

import osmium
import shapely as sh

tiles = {tuple(map(int,k.split("-"))): [] for k in json.load(open("map-index.json"))}
unit = 16384
keys = ("landuse","natural","leisure","barrier","surface","highway")
counts = Counter()
names = {
    1: "wood", 2: "grass", 3: "crop", 4: "bare", 5: "scrub",
    6: "garden", 7: "playing field", 8: "construction", 9: "paving",
    10: "wall", 11: "retaining wall", 12: "fence",
}


def surface(t):
    if t.get("building") or t.get("area") == "no" or t.get("highway"):
        return
    n = t.get("natural")
    use = t.get("landuse")
    play = t.get("leisure")
    top = t.get("surface")
    if use == "forest" or n == "wood":
        return 1
    if n in {"scrub", "heath"}:
        return 5
    if use in {"meadow", "grass"} or n == "grassland":
        return 2
    if use in {"farmland","farmyard","vineyard","orchard","plant_nursery"}:
        return 3 if use != "farmyard" else None
    if use in {"construction","brownfield","quarry"}:
        return 8
    if play == "pitch":
        return 7
    if play == "garden":
        return 6
    if top in {"gravel","fine_gravel","ground","compacted","dirt","unpaved"} or n in {"bare_rock","scree"}:
        return 4
    if top in {"paving_stones","asphalt","paved","concrete"}:
        return 9
    if top == "grass":
        return 2


def project(ring):
    return [((n.lon+180)/360*4096*unit,
             (1-math.asinh(math.tan(math.radians(n.lat)))/math.pi)*2048*unit)
            for n in ring if n.location.valid()]


def valid(loc):
    return loc.valid() and 23.8 < loc.lat < 27.5 and 123 < loc.lon < 129.5


def components(g):
    if hasattr(g,"geoms"):
        for part in g.geoms:
            yield from components(part)
    else:
        yield g


def put(kind,height,feature):
    if feature.is_empty:
        return
    polygon = kind < 10
    feature = sh.simplify(feature, 1.14 if polygon else .54, preserve_topology=True)
    if not feature.is_valid:
        feature = sh.make_valid(feature)
    a,b,c,d = feature.bounds
    for u in range(int(a//unit), int(c//unit)+1):
        for v in range(int(b//unit), int(d//unit)+1):
            if (u,v) not in tiles:
                continue
            def local(line):
                result = []
                for x,z in line.coords:
                    p = [round(x - u*unit),round(z - v*unit)]
                    if result[-2:] != p:
                        result += p
                if polygon and result[-2:] == result[:2]:
                    return result[:-2]
                return result
            area=sh.box(u*unit,v*unit,(u+1)*unit,(v+1)*unit)
            for part in components(feature.intersection(area)):
                if polygon and part.geom_type == "Polygon" and part.area>12:
                    main = local(part.exterior)
                    if len(main) < 6:
                        continue
                    inner=[r for ring in part.interiors if len(r:=local(ring)) >= 6]
                    tiles[u,v].append([kind,height,main,*inner])
                    counts[kind] += 1
                if not polygon and part.geom_type == "LineString":
                    line=local(part)
                    if len(line)>=4:
                        tiles[u,v].append([kind,height,line])
                        counts[kind] += 1


stream=(osmium.FileProcessor(sys.argv[1])
        .with_locations("sparse_mem_array")
        .with_areas(osmium.filter.KeyFilter(*keys))
        .with_filter(osmium.filter.EntityFilter(osmium.osm.AREA | osmium.osm.WAY))
        .with_filter(osmium.filter.KeyFilter(*keys)))
for ob in stream:
    t=ob.tags
    if ob.is_way():
        kind={"wall":10,"retaining_wall":11,"fence":12}.get(t.get("barrier"))
        if not kind or len(ob.nodes)<2 or not valid(ob.nodes[0].location):
            continue
        if t.get("building") or t.get("tunnel")=="yes":
            continue
        h=re.fullmatch(r"(\d+(?:\.\d+)?)\s*m?", t.get("height",""))
        height=round(float(h[1])*10) if h else 0
        line=project(ob.nodes)
        if len(line)>=2 and len(line)==len(ob.nodes):
            put(kind,height,sh.LineString(line))
        continue
    kind=surface(t)
    if kind:
        for ring in ob.outer_rings():
            if len(ring)<4 or not valid(ring[0].location):
                continue
            shell=project(ring)
            if len(shell)<4:
                continue
            holes=[loop for inside in ob.inner_rings(ring) if len(loop:=project(inside))>=4]
            put(kind,0,sh.Polygon(shell,holes))

out=Path("public/plots")
out.mkdir(exist_ok=True)
for (u,v),rows in tiles.items():
    (out / f"{u}-{v}.bin").write_bytes(
        gzip.compress(json.dumps(rows,separators=(",",":")).encode(),mtime=0)
    )
print({names[id]:counts[id] for id in names})
print("total",sum(counts.values()),"bytes",sum(x.stat().st_size for x in out.glob("*.bin")))
