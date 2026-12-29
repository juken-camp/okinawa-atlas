"""Shore landmarks shared by trip commentary and destination search.
Run from root with the Kyushu Geofabrik extract and an output directory.
OSM contributors, ODbL. A port's reference position isn't a terminal entrance.
"""

import gzip
import json
import math
import subprocess
import sys
from pathlib import Path
from collections import Counter
import osmium as osm
from shapely.affinity import scale
from shapely import Polygon, Point, LineString, union_all, prepare


def category(t):
    if (
        t.get("access") in ("private", "no", "restricted", "military")
        or t.get("military")
        or t.get("construction")
    ):
        return
    if t.get("place") in ("island", "islet", "archipelago"):
        return
    if t.get("natural") in ("cape", "beach"):
        return {"cape": "岬", "beach": "ビーチ"}[t["natural"]]
    if t.get("man_made") == "lighthouse":
        return "灯台"
    if (
        t.get("man_made") in ("pier", "quay", "jetty")
        and not t.get("aeroway")
        and t.get("mooring") != "no"
    ):
        return "桟橋"
    if t.get("amenity") == "ferry_terminal":
        # Some nodes bear an island name rather than a terminal name.
        # Preserve actual names only. Never infer service or a timetable.
        return "港"
    if (
        t.get("seamark:type") == "harbour"
        or t.get("harbour") == "yes"
        or t.get("landuse") in ("port", "harbour")
        or t.get("water") == "harbour"
        or t.get("leisure") == "marina"
    ):
        return "港"


def candidates(pbf):
    with gzip.open("public/districts.bin") as data:
        islands = union_all(
            [Polygon(r[0], r[1:]).buffer(0.004) for _, _, r in json.load(data)]
        )
    prepare(islands)
    districts = set(json.load(open("map-index.json")))
    source = osm.FileProcessor(pbf, osm.osm.NODE | osm.osm.WAY).with_locations(
        "sparse_mem_array"
    )
    for e in source.with_filter(osm.filter.KeyFilter("name", "name:ja", "name:en")):
        w = e.is_way()
        if w and len(e.nodes) < 2:
            continue
        ll = e.nodes[0].location if w else e.location
        if not ll.valid() or not 23.9 < ll.lat < 27.95 or not 122.7 < ll.lon < 131.7:
            continue
        t = dict(e.tags)
        kind = category(t)
        if not kind:
            continue
        name = (t.get("name:ja") or t.get("name") or "").strip()
        if (
            not name
            or len(name) > 24
            or name in ("港", "桟橋", "漁港", "灯台", "ビーチ", "フェリー乗り場")
        ):
            continue
        if w:
            coords = [(n.lon, n.lat) for n in e.nodes if n.location.valid()]
            if len(coords) != len(e.nodes):
                continue
            geo = (
                Polygon(coords)
                if e.is_closed() and len(coords) >= 4
                else LineString(coords)
            )
            if not geo.is_valid:
                continue
            p = geo.representative_point()
        else:
            p = Point(ll.lon, ll.lat)
        if not islands.contains(p):
            continue
        x = int((p.x + 180) / 360 * 4096)
        y = int((1 - math.asinh(math.tan(math.radians(p.y))) / math.pi) * 2048)
        if f"{x}-{y}" not in districts:
            continue
        alt = []
        for k in (
            "name:ja-Hira",
            "name:ja_kana",
            "name:ja-Latn",
            "name:en",
            "name:ko",
            "name:zh",
            "alt_name",
            "name",
        ):
            for text in t.get(k, "").split(";"):
                if 2 <= len(text) <= 64 and text != name and text not in alt:
                    alt.append(text)
        yield [
            name,
            round(p.x, 6),
            round(p.y, 6),
            kind,
            " ".join(alt),
            ("w" if w else "n") + str(e.id),
        ]


def project(rows):
    # Discard points that do not have even one walking path within 160 m.
    # Keep the underlying OSM location. No invented walkable links to shore.
    js = """
import {Network} from './foot.ts';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
const points=JSON.parse(readFileSync(0)),sep=points.map(()=>201);
for(let n=0;n<4;n++){
 const bytes=gunzipSync(readFileSync("public/walk-"+n+".bin"));
 const w=new Network(Uint8Array.from(bytes).buffer);
 for(const [i,[,lon,lat]] of points.entries()){
    const r=w.snap({lon,lat},.11132*Math.cos(lat*Math.PI/180),.1108,false);
    if(r)sep[i]=Math.min(sep[i],r.gap);
 }
}
console.log(JSON.stringify(sep));
"""
    p = subprocess.run(
        ["node", "--input-type=module", "-e", js],
        input=json.dumps(rows),
        capture_output=True,
        text=True,
    )
    if p.returncode:
        raise RuntimeError(p.stderr)
    return json.loads(p.stdout)


def search_area():
    # Some terminals are on the water side of a simplified N03 outline.
    # A nearby district is a *search hint*, not a point-in-polygon address.
    def metric(g):
        return scale(g, xfact=100000, yfact=111000, origin=(0, 0))

    with gzip.open("public/districts.bin") as data:
        areas = [(name, metric(Polygon(r[0], r[1:]).buffer(0))) for name, _, r in json.load(data)]

    def near(lon, lat):
        p = metric(Point(lon, lat))
        if any(poly.intersects(p) for _, poly in areas):
            return ""
        adjacent = {name for name, poly in areas if p.distance(poly) <= 160}
        return next(iter(adjacent)) if len(adjacent) == 1 else ""

    return near


def pack(rows, out):
    rows = sorted(rows)
    distances = project(rows)
    used, ids = [], []
    near = search_area()
    for r, m in zip(rows, distances, strict=True):
        if m > 160:
            continue
        ids.append(r[5])
        used.append([*r[:5], near(r[1], r[2])])
    assert len(used) > 100 and len(set(ids)) == len(ids)
    print(len(rows), len(used), Counter(r[3] for r in used))
    print("Nearby, not inside", sum(bool(r[5]) for r in used))
    print([r for r in used if "慶留間" in r[0]])
    out.mkdir(exist_ok=True, parents=True)
    data = json.dumps(used, ensure_ascii=False, separators=(",", ":")).encode()
    with (out / "guide-shores.bin").open("wb") as target:
        with gzip.GzipFile(filename="", mode="wb", fileobj=target, mtime=0) as f:
            f.write(data)
    (out / "guide-shores-osm.json").write_text(
        json.dumps(ids, separators=(",", ":")) + "\n"
    )


if __name__ == "__main__":
    pack(candidates(sys.argv[1]), Path(sys.argv[2]))
