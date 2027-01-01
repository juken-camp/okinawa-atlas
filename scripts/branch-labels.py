"""Attach branch labels to exact same-name venues from the two map indexes.

Use the offline Geofabrik Kyushu snapshot used for destinations.py.
Requires pyosmium and Shapely 2. Data © OpenStreetMap contributors, ODbL 1.0.
"""
from collections import defaultdict
from pathlib import Path
import argparse
import gzip
import hashlib
import json
import math
import os
import re
import subprocess
import unicodedata

os.environ.setdefault("OSMIUM_POOL_THREADS", "1")
import osmium as osm
from shapely import Polygon
from destinations import category

ROOT = Path(__file__).resolve().parents[1]
LABELS = ("branch:ja", "branch", "addr:floor", "level:ref")


def binary(name):
    return json.loads(gzip.decompress((ROOT / "public" / (name + ".bin")).read_bytes()))


def candidates():
    records = defaultdict(set)
    for source in ("places", "destinations"):
        for name, x, y, kind, *_ in binary(source):
            records[name, kind].add((x, y))
    return {key: pts for key, pts in records.items() if len(pts) > 1}


def tagged(pbf):
    exact = candidates()
    ways = []

    def create(x, y, key, source, extra):
        # Two different working precisions. No nearest-neighbour assignment.
        matches = {(round(x, m), round(y, m)) for m in (5, 6)} & exact[key]
        if matches:
            return [*key, sorted(matches), source, extra]

    # A whole-region node-location cache is expensive. Save only reference IDs
    # needed by the named ways and make a second sequential pass for vertices.
    proc = osm.FileProcessor(pbf, osm.osm.NODE | osm.osm.WAY)
    proc = proc.with_filter(osm.filter.KeyFilter(*LABELS))
    proc = proc.with_filter(osm.filter.KeyFilter("name", "name:ja", "name:en"))
    for e in proc:
        tags = dict(e.tags)
        name = tags.get("name:ja") or tags.get("name") or tags.get("name:en")
        key = name, category(tags)
        if key not in exact:
            continue
        meta = {k: tags[k] for k in LABELS if k in tags}
        if e.is_way():
            if len(e.nodes) >= 4 and e.is_closed():
                ways.append((key, "w" + str(e.id), meta, [n.ref for n in e.nodes]))
            continue
        if not e.location.valid():
            continue
        match = create(e.location.lon, e.location.lat, key, "n" + str(e.id), meta)
        if match:
            yield match
    if not ways:
        return
    ids = {n for *_, nodes in ways for n in nodes}
    # osmium.filter.IdFilter uses a dense bitset of the highest reference ID.
    # Use an ordinary set for sparse, very large node identifiers instead.
    nodes = osm.FileProcessor(pbf, osm.osm.NODE)
    coords = {n.id: (n.location.lon, n.location.lat)
              for n in nodes if n.id in ids and n.location.valid()}
    for key, source, meta, vertices in ways:
        if any(i not in coords for i in vertices):
            continue
        x, y = coords[vertices[0]]
        if y > 27.73 or x < 123.4 or x > 128.49:
            continue
        point = Polygon([coords[i] for i in vertices]).representative_point()
        match = create(point.x, point.y, key, source, meta)
        if match:
            yield match


def collisions():
    # Use the production search merge, district captions and role exclusions.
    # The helper reads local binary indexes only.
    raw = subprocess.check_output(["node", "scripts/branch-candidates.mjs"], cwd=ROOT)
    return {tuple(row) for row in json.loads(raw)}


def tiled(x, y):
    # places.bin is derived from z14 Web Mercator tiles, extent 4096.
    # A node can fall on the other side of a decimal rounding boundary.
    n = (1 << 14) * 4096
    tx = round((x + 180) * n / 360)
    ty = round((1 - math.asinh(math.tan(math.radians(y))) / math.pi) * n / 2)
    lon = tx * 360 / n - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * ty / n))))
    return round(lon, 5), round(lat, 5)


def normalize(s):
    return unicodedata.normalize("NFKC", s).strip().casefold()


def caption(name, tags):
    # Never turn level=0 into a Japanese floor number by convention.
    branch = (tags.get("branch:ja") or tags.get("branch") or "").strip()
    if (not 1 < len(branch) <= 36 or normalize(branch) == normalize(name)
            or re.search(r"[<>;\x00-\x1f]", normalize(branch)) or branch.isdecimal()):
        branch = ""
    floors = set()
    for key in ("addr:floor", "level:ref"):
        match = re.fullmatch(r"([1-9]\d?)(?:階|f)?", normalize(tags.get(key, "")))
        if match:
            floors.add(match[1])
    if len(floors) > 1:
        return ""
    if floors:
        printed = set(re.findall(r"(\d+)\s*(?:階|f)", normalize(branch)))
        if not printed:
            return (branch + "・" if branch else "") + floors.pop() + "階"
        if printed != floors:
            return ""
    return branch


def selected(features):
    repeated = collisions()
    mapped = {(name, kind, x, y) for name, x, y, kind, *_ in binary("places")}
    points = {(name, kind, x, y) for name, x, y, kind, *_ in binary("destinations")}
    sources = defaultdict(set)
    for name, kind, matches, source, tags in features:
        for x, y in matches:
            key = name, kind, x, y
            evidence = caption(name, tags), source
            if key in repeated:
                sources[key].add(evidence)
            # Use the exact six-decimal index record as a second anchor only
            # for nodes. A polygon's tile centroid is not stable across clips.
            if source.startswith("n") and key in points:
                tile = name, kind, *tiled(x, y)
                if tile in mapped and tile in repeated:
                    sources[tile].add(evidence)
    # Never choose between conflicting OSM records at the same venue.
    return [[*key, text, source] for key, found in sorted(sources.items())
            if len(found) == 1 for text, source in found if text]


def encode(rows):
    return (json.dumps(rows, ensure_ascii=False, separators=(",", ":")) + "\n").encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    target = ROOT / "place-branches.json"
    rows = selected(tagged(args.pbf))
    if not rows:
        raise SystemExit("No matching branches, check the extract and indexes.")
    data = encode(rows)
    if args.check:
        if data != target.read_bytes():
            raise SystemExit("Branch index differs.")
    else:
        target.write_bytes(data)
    print(len(rows), "anchor labels,", len({r[-1] for r in rows}), "OSM features")
    print(hashlib.sha256(data).hexdigest(), target.name)
