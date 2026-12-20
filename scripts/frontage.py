"""Build a compact street-facing edge/use sidecar. Run after plateau.py.
Units are 1/16384 of a z12 tile. Use the same local metric scale as streets.ts.
"""

from pathlib import Path
import shapely as s
import numpy as np
import collections, sys, json, gzip, math

out = Path("public/frontage")
out.mkdir(exist_ok=True)
osm = collections.defaultdict(list)
for kind, pts in json.load(gzip.open(sys.argv[1])):
    obj = (
        s.Point(pts[0])
        if len(pts) == 1
        else s.LineString(pts) if kind == "road" else s.Polygon(pts)
    )
    if obj.is_valid:
        osm[kind].append(obj)
roads = s.STRtree(osm.pop("road"))
layers = {k: s.STRtree(v) for k, v in osm.items()}
print({k: len(v) for k, v in osm.items()}, len(roads), flush=True)


def ring(b, x=0, y=0):
    return s.Polygon([(a + x, d + y) for a, d in zip(b[1::2], b[2::2])])


keys = json.load(open("map-index.json"))
base = {}
all_polys = []
for key in keys:
    x, y = [int(i) * 16384 for i in key.split("-")]
    base[key] = json.load(gzip.open(f"public/blocks/{key}.bin"))
    all_polys.extend(ring(b, x, y) for b in base[key])
existing = s.STRtree(all_polys)
supp = collections.defaultdict(list)
seen = set()
for b in json.load(open(sys.argv[2])):
    p = ring(b)
    if not p.is_valid or p.area < 54:
        continue
    # Reject any overlap with the bundled city, or a street centreline.
    # Use distance rather than topology for imperfect input footprints.
    if len(existing.query(p, predicate="dwithin", distance=0.6)) or len(
        roads.query(p, predicate="dwithin", distance=2.7)
    ):
        continue
    x, y = p.centroid.coords[0]
    u, v = int(x // 16384), int(y // 16384)
    key = f"{u}-{v}"
    if key not in base or (round(x), round(y)) in seen:
        continue
    seen.add((round(x), round(y)))
    supp[key].append(
        [b[0], *[c - (u if i % 2 == 0 else v) * 16384 for i, c in enumerate(b[1:])]]
    )
print("additional", len(seen), flush=True)


def facing(b, street):
    # Prefer broad, unbroken walls with an outward normal facing the road.
    xs, ys = b[1::2], b[2::2]
    winding = (
        1
        if sum(x * ys[i - 1] - y * xs[i - 1] for i, (x, y) in enumerate(zip(xs, ys)))
        < 0
        else -1
    )
    px, py = street
    best, side = 0, 0
    for i, (x, y) in enumerate(zip(xs, ys)):
        j = (i + 1) % len(xs)
        dx, dy = xs[j] - x, ys[j] - y
        length = math.hypot(dx, dy)
        if length < 8:
            continue
        a, d = px - x - dx * 0.5, py - y - dy * 0.5
        facing = winding * (a * dy - d * dx) / length
        score = facing * min(24, length) ** 0.65 / (a * a + d * d + 45)
        if score > best:
            best, side = score, i + 1
    return side


# Geometry only for mapped, surface parking areas. Do not expand point POIs.
lots = collections.defaultdict(list)
for lot in osm["parking"]:
    if lot.geom_type != "Polygon" or lot.area < 85:
        continue
    x, y = lot.centroid.coords[0]
    u, v = int(x // 16384), int(y // 16384)
    k = f"{u}-{v}"
    if k in base:
        lots[k].append(
            [
                int(c)
                for a, b in list(lot.exterior.coords)[:-1]
                for c in (a - u * 16384, b - v * 16384)
            ]
        )
print("parking", sum(map(len, lots.values())), flush=True)
totals = collections.Counter()
start = 0
for key, rows in base.items():
    x, y = [int(i) * 16384 for i in key.split("-")]
    polys = np.array(
        all_polys[start : start + len(rows)] + [ring(b, x, y) for b in supp[key]],
        dtype=object,
    )
    start += len(rows)
    if not len(polys):
        (out / (key + ".bin")).write_bytes(
            gzip.compress(
                json.dumps([0, [], [], lots[key]], separators=(",", ":")).encode(),
                mtime=0,
            )
        )
        continue
    centres = s.point_on_surface(polys)
    use = np.zeros(len(polys), dtype=int)
    # Codes 1–4 use mapped evidence. Codes 5–7 are zoning hints only.
    for k, code in [
        ("industrial", 7),
        ("commercial", 6),
        ("retail", 6),
        ("residential", 5),
        ("utility", 4),
        ("office", 3),
        ("home", 2),
        ("store", 1),
    ]:
        if k not in layers:
            continue
        ids, other = layers[k].query(
            centres if code > 4 else polys, predicate="intersects"
        )
        if code <= 4:
            candidates = layers[k].geometries[other]
            inside = s.contains(
                polys[ids], s.point_on_surface(candidates)
            ) | s.contains(candidates, centres[ids])
            ids = ids[inside]
        use[ids] = code
    totals.update(use.tolist())
    ind, rd = roads.query_nearest(centres, max_distance=128, all_matches=False)
    edges = s.shortest_line(centres[ind], roads.geometries[rd])
    targets = s.get_coordinates(s.get_point(edges, -1)) - [x, y]
    packed = use.copy()
    combined = rows + supp[key]
    for i, t in zip(ind, targets):
        packed[i] += 8 * facing(combined[i], t)
    data = [len(rows), supp[key], packed.tolist(), lots[key]]
    (out / (key + ".bin")).write_bytes(
        gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    )
print(totals)
