"""Build local guide layers. Python 3, shapely 2, osmium. See README for attribution."""
import gzip
import json
import math
from pathlib import Path
import re
import sys
import urllib.request

import osmium
from shapely.geometry import LineString

source, cache = Path(sys.argv[1]), Path(sys.argv[2])
cache.mkdir(exist_ok=True, parents=True)
base = "https://geoshape.ex.nii.ac.jp/ka/"
regions = json.loads(Path("tiles.json").read_text())


def save(name, data):
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    dest = Path("public") / (name + ".bin")
    dest.write_bytes(gzip.compress(raw, mtime=0))
    print(dest, len(data), dest.stat().st_size)


def point(x, y):
    return [round(x * 1e6), round(y * 1e6)]


def flat(coords):
    # Interleaved integer pairs avoid allocating a JS array for each vertex.
    return [v for xy in coords for v in xy]


def towns():
    listing = urllib.request.urlopen(base + "resource/").read().decode()
    files = sorted(set(re.findall(r"topojson/2020/47/r2ka47\d{3}\.topojson", listing)))
    if len(files) != 41:
        raise ValueError("Expected Okinawa's 41 municipalities")
    for filename in files:
        path = cache / Path(filename).name
        if not path.exists():
            urllib.request.urlretrieve(base + filename, path)
        doc = json.loads(path.read_bytes())
        assert "transform" not in doc  # unquantized, absolute coordinates
        # Simplify each shared arc once so adjacent towns retain the same edge.
        arcs = []
        for coords in doc["arcs"]:
            line = LineString(coords).simplify(0.000008)
            arcs.append([point(x, y) for x, y in line.coords])
        for g in doc["objects"]["town"]["geometries"]:
            props = g["properties"]
            if props["HCODE"] != 8101 or not props["S_NAME"]:
                continue
            assert g["type"] == "Polygon"
            rings = []
            for indices in g["arcs"]:
                ring = []
                for i in indices:
                    part = arcs[i] if i >= 0 else arcs[~i][::-1]
                    ring.extend(part[:-1])
                if len(ring) >= 3:
                    rings.append(flat(ring))
            if rings:
                yield [props["CITY_NAME"], props["S_NAME"], rings]


def in_region(x, y):
    u = (x + 180) / 360 * 2048
    v = (1 - math.asinh(math.tan(math.radians(y))) / math.pi) * 1024
    return any(a <= u < a+w/256 and b <= v < b+h/256 for a,b,w,h in regions)


def streets():
    ways = (osmium.FileProcessor(source, osmium.osm.NODE | osmium.osm.WAY)
            .with_locations("sparse_mem_array")
            .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
            .with_filter(osmium.filter.KeyFilter("highway")))
    allowed = set(("motorway trunk primary secondary tertiary residential living_street "
                   "unclassified pedestrian footway path steps road").split())
    for w in ways:
        t = w.tags
        if len(w.nodes) < 2 or t["highway"] not in allowed or t.get("area") == "yes":
            continue
        loc = w.nodes[0].location
        if not loc.valid() or not 23 < loc.lat < 28 or not in_region(loc.lon, loc.lat):
            continue
        name = t.get("name:ja") or t.get("name") or t.get("loc_name") or ""
        name = name.split(";")[0].strip()
        if not name or name in ("市道", "村道", "町道", "歩道") or len(name) > 35:
            continue
        if t.get("access") in ("no", "private", "military") or t.get("construction"):
            continue
        coords = [point(n.lon, n.lat) for n in w.nodes if n.location.valid()]
        if len(coords) >= 2:
            yield [name, flat(coords)]


save("guide-towns", list(towns()))
save("guide-roads", list(streets()))
