"""Build the small, optional off-street marking layer for all drive districts.

Requires pyosmium, numpy, Pillow, Shapely 2.1+ and Node 24. Use the same extract as
the frontage lots. Original OSM geometry (ODbL), inferred decorative rows
and unmarked surfaces are distinct records. Not an inventory of parking.
  python scripts/parking_cover.py /tmp/lot-cache --download
  python scripts/parking-plan.py kyushu.osm.pbf /tmp/lot-cache --check
  python scripts/parking-plan.py kyushu.osm.pbf /tmp/lot-cache --write
"""

from collections import Counter
import argparse, gzip, json, math, struct, subprocess
from pathlib import Path
import numpy as np
import shapely as sh
from shapely import Polygon, LineString, Point, STRtree
import settlements

TICK = 69 / 512
M = TICK * 4
WIDTH = 2.5
DEPTH = 4.9
TARGET = Path("public/street/parking.bin")
CODES = {
    "amenity": {
        "parking",
        "parking_space",
        "bicycle_parking",
        "motorcycle_parking",
        "parking_entrance",
        "charging_station",
        "parking_ticket_machine",
    },
    "highway": {"service"},
    "barrier": {"gate", "lift_gate", "ticket_machine", "toll_booth"},
}
KEEP = {
    "amenity",
    "parking",
    "service",
    "surface",
    "parking_space",
    "capacity",
    "access",
    "layer",
    "width",
    "highway",
    "tunnel",
    "bridge",
    "barrier",
}


def position(f):
    x = (180 + f.lon) / 360 * 16384 - 14016
    z = (1 - math.asinh(math.tan(math.radians(f.lat))) / math.pi) * 8192 - 6944
    return round(x * 16384), round(z * 16384)


def read_ways(pbf):
    import osmium as osm

    cells = set(settlements.keys)
    proc = osm.FileProcessor(str(pbf), osm.osm.NODE | osm.osm.WAY).with_locations(
        "sparse_mem_array"
    )
    for e in proc.with_filter(
        osm.filter.TagFilter(*[(k, v) for k, values in CODES.items() for v in values])
    ):
        w = e.is_way()
        if w and len(e.nodes) < 2:
            continue
        f = e.nodes[0].location if w else e.location
        if not f.valid() or f.lat > 27.92:
            continue
        x, z = position(f)
        if f"{x//65536+3504}-{z//65536+1736}" not in cells:
            continue
        t = {k: v for k, v in e.tags if k in KEEP}
        coords = (
            [position(p.location) for p in e.nodes if p.location.valid()]
            if w
            else [[x, z]]
        )
        if w and len(coords) != len(e.nodes):
            continue
        yield e.id if w else -e.id, t, coords
    print("OSM", proc.header.get("osmosis_replication_timestamp"))


def sites():
    # Hash the complete signed ring rather than relying on array indices. A
    # changed footprint in a mixed or stale cache falls back to its own ring.
    seen = set()
    for key in settlements.keys:
        i, j = map(int, key.split("-"))
        x0, z0 = (i - 3504) * 16384, (j - 1736) * 16384
        for slot, ring in enumerate(settlements.read("frontage", key)[3]):
            pts = [(x0 + x, z0 + z) for x, z in zip(ring[::2], ring[1::2])]
            code = 2166136261
            for x, z in pts:
                for value in (x, z):
                    code = ((code ^ value) * 16777619) & 0xFFFFFFFF
            assert code not in seen
            seen.add(code)
            yield key, slot, code, pts


def classify(ways):
    footprints = []
    marked = []
    paths = []
    for ident, t, pts in ways:
        a = t.get("amenity")
        xy = [(x * TICK, z * TICK) for x, z in pts]
        closed = len(pts) > 3 and pts[0] == pts[-1]
        if a == "parking" and closed:
            footprints.append((Polygon(xy).buffer(0), ident, t))
        elif a == "parking_space" and (closed or len(xy) == 1):
            marked.append((Polygon(xy).buffer(0) if closed else Point(xy[0]), pts, t))
        elif t.get("highway") == "service" and len(xy) >= 2:
            if (
                t.get("layer", "0") != "0"
                or t.get("tunnel") == "yes"
                or t.get("bridge") == "yes"
            ):
                continue
            radius = 2.45 if t.get("service") == "parking_aisle" else 2.35
            try:
                radius = max(radius, min(8, float(t.get("width")) / 2))
            except (TypeError, ValueError):
                pass
            paths.append((LineString(xy), radius, t.get("service") == "parking_aisle"))
        elif (
            a
            in (
                "charging_station",
                "bicycle_parking",
                "motorcycle_parking",
                "parking_entrance",
                "parking_ticket_machine",
            )
            or t.get("barrier") in CODES["barrier"]
        ):
            r = 2.2 if a == "parking_entrance" else 1.55
            paths.append(
                (
                    (
                        Point(xy[0])
                        if len(xy) == 1
                        else Polygon(xy).buffer(0) if closed else LineString(xy)
                    ),
                    r,
                    False,
                )
            )
    return [(v, STRtree([e[0] for e in v])) for v in [footprints, marked, paths]]


def barriers():
    # Reuse the map's own bounds and road clearance tables, read-only.
    js = """
import {crossWidth} from './drive/street-profile.ts'
console.log(JSON.stringify(Array.from({length:10},(_,i)=>Array.from({length:1024},(_,flags)=>crossWidth(i,flags)))))
"""
    widths = json.loads(
        subprocess.check_output(["node", "--input-type=module", "-e", js])
    )
    return [
        (index, margin)
        for kind, index, margin in settlements.barriers(widths)
        if kind != "parking"
    ]


def clear_site(poly, paths, static):
    route = []
    cut = []
    for p, r, aisle in paths:
        b = p.buffer(r, quad_segs=4)
        if not b.intersects(poly):
            continue
        cut.append(b)
        if aisle:
            for a, d in zip(p.coords, list(p.coords)[1:]):
                if math.dist(a, d) >= 5:
                    route.append((a, d, r))
    # Convert the GSI decoder's world geometry only at the edge of a lot.
    metres = settlements.metre
    q = sh.box(*(v / metres for v in poly.bounds))
    hard = []
    for tree, margins in static:
        ids = tree.query(q, predicate="dwithin", distance=15 / metres)
        if not ids.size:
            continue
        occupied = sh.buffer(
            tree.geometries[ids],
            margins[ids] if isinstance(margins, np.ndarray) else margins,
            quad_segs=3,
        )
        occupied = occupied[sh.intersects(occupied, q)]
        if len(occupied):
            (cut if isinstance(margins, np.ndarray) else hard).extend(
                sh.transform(occupied, lambda c: c * metres)
            )
    building_free = poly.difference(sh.union_all(hard)) if hard else poly
    safe = building_free.difference(sh.union_all(cut)) if cut else building_free
    return safe, route, building_free


def observed(spaces, org, safe, counts):
    results = []
    for g, pts, t in spaces:
        # Record a bay only when its actual four corners are known.
        if len(pts) != 5 or g.area < 2 or not g.is_valid:
            continue
        xy = [(a * TICK, b * TICK) for a, b in pts[:-1]]
        short = math.dist(xy[0], xy[1]) <= math.dist(xy[1], xy[2])
        p = pts[:-1] if short else pts[1:]
        if not short:
            xy = xy[1:] + xy[:1]
        a, b, c, d = xy
        dx = (d[0] - a[0] + c[0] - b[0]) * 0.5
        dz = (d[1] - a[1] + c[1] - b[1]) * 0.5
        h = math.hypot(dx, dz)
        kind = 3
        if (
            h >= 3.7
            and t.get("parking_space", "normal") == "normal"
            and t.get("access") != "no"
        ):
            x, z = np.mean(xy, axis=0)
            u, v = dx / h, dz / h
            # Half extents include the side mirrors of the actual car
            # model and a margin. The shorter option is kei only.
            for length, width, record in [(2.20, 1.09, 2), (1.80, 0.94, 5)]:
                if h < 2 * length + 0.09:
                    continue
                rect = Polygon(
                    [
                        (x + u * l - v * w, z + v * l + u * w)
                        for w, l in [
                            (-width, -length),
                            (width, -length),
                            (width, length),
                            (-width, length),
                        ]
                    ]
                )
                if g.contains(rect) and safe.contains(rect):
                    kind = record
                    break
        values = [v - 4 * org[k] for pt in p for k, v in enumerate(pt)]
        results.append(struct.pack("<B8h", kind, *values))
        counts[{2: "mapped_usable", 3: "mapped_empty", 5: "kei_only"}[kind]] += 1
    return results


def lines(route, lot):
    # Along actual aisles prefer the two sides facing the aisle. At the
    # perimeter, point the access rectangle towards the interior instead.
    for a, b, r in sorted(route, key=lambda it: -math.dist(it[0], it[1]))[:50]:
        for p, q in [(a, b), (b, a)]:
            yield p, q, -(max(2.8, r + 0.16) + DEPTH / 2), 1
    if lot.geom_type != "Polygon":
        return
    pts = list(sh.orient_polygons(lot).exterior.coords)
    for p, q in sorted(zip(pts, pts[1:]), key=lambda it: -math.dist(*it))[:9]:
        yield p, q, 0.57 + DEPTH / 2, 0


def infer(lot, org, route, safe, open_area, limit, c):
    # Test the exact quantized layout loaded by the renderer. A stripe or
    # car may not straddle a boundary. Neither may a second row close the
    # access in front of an existing one. Access areas can share an aisle.
    sh.prepare(safe)
    sh.prepare(open_area)
    rows = []
    total = 0
    taken = []
    clearance = []
    for p, q, offset, code in lines(route, lot):
        length = math.dist(p, q)
        count = min(128, math.floor((length - 0.45) / WIDTH))
        if count < 2:
            continue
        theta = round(math.atan2(q[1] - p[1], q[0] - p[0]) * 32768 / math.pi) & 65535
        angle = theta * math.pi / 32768
        u, v = math.cos(angle), math.sin(angle)
        mid = (length - (count - 1) * WIDTH) / 2
        # Encode one anchor, with no separate rounding of adjacent bays.
        x0 = round(((p[0] - org[0] * M) + mid * u - offset * v) * 16)
        z0 = round(((p[1] - org[1] * M) + mid * v + offset * u) * 16)
        X = org[0] * M + x0 / 16
        Z = org[1] * M + z0 / 16

        # Trim sub-runs around trees, corners and entrances. Allow 5 cm for
        # run re-quantization plus 8 cm for the half-width of an end stripe.
        def boxes(low, high, pad):
            rect = np.array(
                [
                    [-WIDTH / 2 - pad, low],
                    [WIDTH / 2 + pad, low],
                    [WIDTH / 2 + pad, high],
                    [-WIDTH / 2 - pad, high],
                ]
            )
            axis = np.arange(count) * WIDTH
            return sh.polygons(
                rect @ np.array([[u, v], [-v, u]])
                + np.column_stack((X + axis * u, Z + axis * v))[:, None, :]
            )

        bays = boxes(-DEPTH / 2 - 0.13, DEPTH / 2 + 0.13, 0.13)
        good = sh.covers(safe, bays)
        if not good.any():
            continue
        access = boxes(DEPTH / 2, DEPTH / 2 + 3.65, -0.18)
        good &= sh.covers(open_area, access)
        if not good.any():
            continue
        if taken:
            good[STRtree(taken + clearance).query(bays, predicate="intersects")[0]] = (
                False
            )
            good[STRtree(taken).query(access, predicate="intersects")[0]] = False
        starts = np.flatnonzero(np.diff(np.r_[False, good, False]))
        for i, j in zip(starts[::2], starts[1::2]):
            n = min(limit - total, int(j - i))
            if n < 2:
                continue
            dx, dz = round(x0 + i * WIDTH * u * 16), round(z0 + i * WIDTH * v * 16)
            if not (-32768 <= dx <= 32767 and -32768 <= dz <= 32767):
                continue
            rows.append(struct.pack("<BhhHB", code, dx, dz, theta, n))
            total += n
            c["along_aisle" if code else "perimeter"] += n
            taken.extend(bays[i : i + n])
            clearance.extend(access[i : i + n])
        if total >= limit - 1 or len(rows) >= 12:
            break
    return rows


def greenrows(cover, area, safe, recorded, org, counts):
    patches = cover.patches(area, safe, recorded, org)
    if not patches:
        return [], None
    counts["green_lots"] += 1
    counts["groups"] += len(patches)
    counts["crowns"] += sum(1 for x, z, r, t in patches if t)
    points = []
    out = []
    for x, z, r, t in patches:
        X = round((x - org[0] * M) * 16)
        Z = round((z - org[1] * M) * 16)
        out.append(struct.pack("<BhhB", 4, X, Z, r + (128 if t else 0)))
        points.append(
            Point(org[0] * M + X / 16, org[1] * M + Z / 16).buffer(
                r / 32 + 0.23, quad_segs=4
            )
        )
    return out, sh.union_all(points)


def build(ways, cover):
    (lots, lot_tree), (spaces, space_tree), (paths, path_tree) = classify(ways)
    print("Indexed", len(lots), "lots", len(spaces), "spaces", len(paths), "clearances")
    static = barriers()
    counts = Counter()
    out = bytearray()
    used = set()
    for key, num, code, coords in sites():
        poly = Polygon([(x * M, z * M) for x, z in coords]).buffer(0)
        score, index = max(
            (
                (
                    poly.intersection(lots[j][0]).area
                    / max(lots[j][0].area, poly.area),
                    j,
                )
                for j in lot_tree.query(poly)
            ),
            default=(0, None),
        )
        if score < 0.80:
            raise ValueError(f"refresh lot match {key}:{num}")
        original, ident, t = lots[index]
        assert ident not in used
        used.add(ident)
        area = poly.intersection(original)
        recorded = [
            spaces[j]
            for j in sorted(space_tree.query(original))
            if original.contains(spaces[j][0].centroid)
        ]
        unpaved = t.get("surface") not in (
            None,
            "paved",
            "asphalt",
            "concrete",
            "paving_stones",
        )
        flags = int(unpaved) | (2 if recorded else 0)
        rows = []
        green = []
        if unpaved:
            counts["unpainted"] += 1
        elif area.area > 20:
            nearby = (
                paths[j]
                for j in sorted(path_tree.query(area, predicate="dwithin", distance=8))
            )
            safe, route, clear = clear_site(area, nearby, static)
            if route:
                flags |= 4
                counts["near_aisle"] += 1
            green, planted = greenrows(cover, area, safe, recorded, coords[0], counts)
            if planted is not None:
                safe = safe.difference(planted)
                clear = clear.difference(planted)
            if recorded:
                rows = observed(recorded, coords[0], safe, counts)
                counts["with_spaces"] += 1
            elif safe.area > 35:
                s = t.get("capacity", "")
                limit = min(96, int(s)) if s.isdecimal() else 96
                if limit >= 2:
                    rows = infer(original, coords[0], route, safe, clear, limit, counts)
                    counts["estimated_rows"] += len(rows)
        counts["with_layout" if rows else "outline"] += 1
        counts["lots"] += 1
        rows += green
        out += struct.pack("<IBH", code, flags, len(rows))
        out += b"".join(rows)
    print(dict(counts))
    return gzip.compress(b"PAK2" + struct.pack("<H", len(used)) + out, mtime=0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    parser.add_argument("cache", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--check", action="store_true")
    args = parser.parse_args()
    from parking_cover import Cover

    cover = Cover(args.cache)
    data = build(read_ways(args.pbf), cover)
    manifest = Path("scripts/parking-photos.json")
    print("Ortho tiles", len(cover.used))
    if args.write:
        manifest.write_text(
            json.dumps(dict(sorted(cover.used.items())), indent=2) + "\n"
        )
    if args.check:
        assert json.loads(manifest.read_text()) == cover.used
    print("Bytes", len(data))
    if args.write:
        TARGET.write_bytes(data)
    elif args.check:
        assert gzip.decompress(data) == gzip.decompress(TARGET.read_bytes())
