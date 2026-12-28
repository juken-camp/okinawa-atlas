"""Rebuild the one-way road graph for the 3D simulation only.
python scripts/drive-roads.py kyushu.osm.pbf
This is not navigation. Turn restrictions and time-dependent rules are not evaluated.
"""
import gzip
import json
import math
from pathlib import Path
import struct
import sys

import numpy as np
import osmium
from graph_codec import pack_edges

regions = json.loads(Path("tiles.json").read_text())
allowed = set("residential living_street service tertiary secondary primary trunk unclassified road motorway tertiary_link secondary_link primary_link trunk_link motorway_link".split())
barriers = set("wall fence block bollard cycle_barrier bus_trap sump_buster jersey_barrier debris".split())


def region(x, y):
    u = (x+180)/360*2048
    v = (1-math.asinh(math.tan(math.radians(y)))/math.pi)*1024
    for i, (a,b,w,h) in enumerate(regions):
        if a <= u < a+w/256 and b <= v < b+h/256:
            return i


def access(tags):
    for key in ("motorcar", "motor_vehicle", "vehicle", "access"):
        if key in tags:
            return tags[key]
    return "yes"


def nearby(loc):
    return loc.valid() and 23 < loc.lat < 28 and 122 < loc.lon < 130


blocked = set()
points = osmium.FileProcessor(sys.argv[1], osmium.osm.NODE)
for n in points.with_filter(osmium.filter.KeyFilter("barrier","access","motor_vehicle","motorcar","vehicle")):
    if nearby(n.location) and (access(n.tags) in ("no","private","military") or n.tags.get("barrier") in barriers):
        blocked.add(n.id)

graphs = [{} for _ in regions]
edges = [set() for _ in regions]
roads = osmium.FileProcessor(sys.argv[1], osmium.osm.NODE | osmium.osm.WAY).with_locations("sparse_mem_array")
for w in roads.with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter("highway")):
    if len(w.nodes) < 2 or not nearby(w.nodes[0].location):
        continue
    loc = w.nodes[0].location
    i = region(loc.lon,loc.lat)
    h = w.tags["highway"]
    if i is None or h not in allowed or w.tags.get("area") == "yes":
        continue
    if access(w.tags) not in ("yes","permissive","designated","official"):
        continue
    if w.tags.get("service") in ("driveway","parking_aisle","drive-through") or w.tags.get("construction"):
        continue
    default = "yes" if h == "motorway" or w.tags.get("junction") == "roundabout" else "no"
    direction = w.tags.get("oneway:motorcar", w.tags.get("oneway:motor_vehicle", w.tags.get("oneway",default)))
    if direction in ("reversible","alternating"):
        continue
    g = graphs[i]
    previous = None
    for n in w.nodes:
        if not n.location.valid() or n.ref in blocked:
            previous = None
            continue
        if n.ref not in g:
            g[n.ref] = (len(g),round(n.location.lon*1e6),round(n.location.lat*1e6))
        a = g[n.ref][0]
        if previous is not None and previous != a:
            if direction not in ("-1","reverse"):
                edges[i].add((previous,a))
            if direction not in ("yes","1","true"):
                edges[i].add((a,previous))
        previous = a

for area, g in enumerate(graphs):
    src, dest = np.array(sorted(edges[area])).T
    xy = np.array(list(g.values()))[:,1:]
    degree = np.bincount(src, minlength=len(g))
    assert max(degree) < 256
    b = bytearray(struct.pack("<4sII",b"RIDE",len(g),len(dest)))
    pack_edges(b,xy,degree,dest)
    packed = gzip.compress(b,compresslevel=9,mtime=0)
    Path(f"public/car-{area}.bin").write_bytes(packed)
    print(area,len(g),len(dest),len(packed))
