"""Constrain exposed offshore rocks near the street grid.

The island texture blends steep land with the sea over hundreds of
metres. An isolated reef can inherit a mountain's elevation. Only use
small closed land rings adjacent to road controls with no intersecting
lane. Never infer the height of an inhabited island from its perimeter.
"""
import argparse
from collections import defaultdict
import gzip
import json
import math
from pathlib import Path
import shutil
import zlib

import shapely
from shapely.geometry import Point
from elevation_tiles import Elevation

cli = argparse.ArgumentParser()
cli.add_argument("source", type=Path, help="unmodified output of ground.mjs")
cli.add_argument("cache", type=Path, help="private DEM tile cache")
cli.add_argument("dest", type=Path, help="new, empty h1 directory")
cli.add_argument("--fetch-gsi", action="store_true")
args = cli.parse_args()
if args.dest.exists() and any(args.dest.iterdir()):
    cli.error("choose an empty destination")
if not args.source.is_dir() or args.dest.resolve() == args.source.resolve():
    cli.error("choose separate input and output directories")
dem = Elevation(args.cache, args.fetch_gsi)
scale = 69 / 32
edges = {}
files = sorted(args.source.glob("*.bin"))
for path in files:
    version, name, _, _, coast = json.loads(gzip.decompress(path.read_bytes()))
    if version != 1 or name != path.stem:
        raise ValueError(path)
    u, v = map(int, name.split("-"))
    for i in range(0, len(coast), 4):
        x, z, dx, dz = coast[i:i+4]
        x += (u - 7008) * 2048
        z += (v - 3472) * 2048
        edges[((x, z), (x + dx, z + dz))] = (name, i // 4)


def candidates():
    # All coordinates are exact multiples of 1/32 scene unit. GEOS
    # emits clockwise exteriors: require matching directed source edges
    # and no holes. An open coast across the end of a tile is ineligible.
    rings = shapely.get_parts(shapely.polygonize(shapely.linestrings(list(edges))))
    for polygon in rings:
        if polygon.area * scale**2 < 180 or polygon.length * scale > 450:
            continue
        if polygon.interiors or polygon.buffer(-2.65).is_empty:
            continue
        line = list(polygon.exterior.coords)
        if all((a, b) in edges for a, b in zip(line, line[1:])):
            yield polygon


def unoccupied(rings):
    # A road or footway, including an approach or bridge, disqualifies
    # the whole ring. Leave space for a road width and map quantisation.
    index = shapely.STRtree([r.buffer(6) for r in rings])
    occupied = set()
    for name in json.loads(Path("map-index.json").read_text()):
        u, v = map(int, name.split("-"))
        x, z = (u - 3504) * 4096, (v - 1736) * 4096
        path = Path("public/lanes") / (name + ".bin")
        rows = json.loads(gzip.decompress(path.read_bytes()))
        lines = [[(x + a/4, z + b/4), (x + c/4, z + d/4)]
                 for kind, a, b, c, d, *_ in (r for r in rows if len(r) >= 5)
                 if 0 < kind <= 10 and (a != c or b != d)]
        if lines:
            _, hits = index.query(shapely.linestrings(lines), predicate="intersects")
            occupied.update(hits)
    return [r for i, r in enumerate(rings) if i not in occupied]


def heights(ring):
    # Use the native DEM10B grid, not hundreds of interpolated values.
    # In units of 1/32 the pixel size is 4. Centres are at 4i + 2.
    left, top, right, bottom = ring.bounds
    for i in range(math.floor(left / 4), math.ceil(right / 4)):
        for j in range(math.floor(top / 4), math.ceil(bottom / 4)):
            x, z = i * 4 + 2, j * 4 + 2
            if ring.contains(Point(x, z)):
                yield dem.sample((x * 4, z * 4), "dem_png", 14)


shapes = list(candidates())
eligible = unoccupied(shapes)
controls = defaultdict(dict)
accepted = observations = voids = 0
for polygon in eligible:
    samples = list(heights(polygon))
    data = [h for h in samples if h is not None]
    observations += len(data)
    voids += len(samples) - len(data)
    # A single shoreline pixel, water only or sparse coverage cannot
    # resolve the summit. Reject large formations and implausible data.
    if len(data) < 3 or len(data) * 2 < len(samples) or not 0.1 <= max(data) <= 80:
        continue
    accepted += 1
    limit = math.ceil((max(data) + 0.3) * 10)
    line = list(polygon.exterior.coords)
    for a, b in zip(line, line[1:]):
        name, i = edges[a, b]
        controls[name][i] = limit

args.dest.mkdir(parents=True, exist_ok=True)
for path in files:
    dest = args.dest / path.name
    if path.stem not in controls:
        shutil.copyfile(path, dest)
        continue
    page = json.loads(gzip.decompress(path.read_bytes()))
    page.append([e for pair in sorted(controls[path.stem].items()) for e in pair])
    data = json.dumps(page, separators=(",", ":")).encode()
    dest.write_bytes(zlib.compress(data, level=9, wbits=31))

sizes = [p.stat().st_size for p in args.dest.glob("*.bin")]
print(dict(candidates=len(shapes), eligible=len(eligible), samples=observations,
           missing=voids, accepted=accepted, pages=len(controls),
           edges=sum(map(len, controls.values())), files=len(sizes),
           bytes=sum(sizes), largest=max(sizes)))
