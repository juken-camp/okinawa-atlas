"""Join intact GSI firm-building polygons to the original 3D drive inventory.

Run from the repository root. Use the same OSM source as scripts/buildings.py
and the normalized GSI cache from scripts/settlement-tiles.mjs. Only --write
changes repository data. No network calls. See docs/firm-buildings.md.
"""

from pathlib import Path
from collections import Counter, defaultdict
from hashlib import sha256, file_digest
import argparse
import csv
import gzip
import json
import math
import re
import subprocess

import numpy as np
import shapely as sh

# The common grid is GSI z15 / 4096. Keep the same local scale as settlements.
M = 69 / 256
ORIGIN = np.array([3504, 1736])
OUTPUT = Path("drive/firm-buildings.json")
AUDIT = Path("scripts/firm-audit.json")
GSI_CODES = {3101, 3102, 3103}
OSM_TYPES = {
    "yes",
    "apartments",
    "residential",
    "commercial",
    "office",
    "mixed_use",
}
SCHOOL = re.compile(
    r"学校|高校|学園|大学|幼稚園|保育所|保育園|キャンパス|予備校|スクール|こども園|小中一貫|高専"
    r"|school|kindergarten|campus|academy|college|university|education",
    re.I,
)


def load(path):
    return json.loads(Path(path).read_bytes())


def packed(path):
    return json.loads(gzip.decompress(Path(path).read_bytes()))


def digest(data):
    return sha256(
        json.dumps(data, separators=(",", ":"), sort_keys=True).encode()
    ).hexdigest()


def world(key, factor=32768):
    return (
        np.array([int(v) for v in key.split("-")]) - ORIGIN * (32768 // factor)
    ) * factor


def mercator(lon, lat):
    return (
        (lon + 180) / 360 * 4096,
        (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) * 2048,
    )


def project(lon, lat):
    return (np.array(mercator(lon, lat)) - ORIGIN) * 32768


def band(area):
    return 1 + int(area >= 85) + int(area >= 305)


def shapes(rows, factor, origin=(0, 0)):
    if not rows:
        return np.empty(0, dtype=object)
    n = np.array([len(r) // 2 for r in rows])
    coords = np.array([v for r in rows for v in r], float).reshape((-1, 2))
    coords *= factor
    coords += origin
    return sh.polygons(
        sh.linearrings(coords, indices=np.repeat(np.arange(len(rows)), n))
    )


def block_invalid(polys):
    # Invalid shapes remain obstructions. Never select the repaired envelope.
    bad = ~sh.is_valid(polys) | (sh.area(polys) <= 0)
    polys[bad] = sh.envelope(polys[bad])
    return bad


def school_zones(yards, campus):
    areas = [sh.Polygon(np.asarray(c).reshape(-1, 2) / 2).buffer(0) for c in yards]
    areas.extend(campus)
    for site in load("school-sites.json").values():
        areas.append(sh.Polygon([project(*p) for p in site["ring"]]).buffer(0))
    points = [
        sh.Point(project(school["lon"], school["lat"]))
        for school in load("schools.json")
    ]
    return sh.STRtree(areas), sh.STRtree(points)


class Atlas:
    """Read complete arrays, even when the array has no eligible target."""

    def __init__(self, cache):
        self.groups = packed(cache / "firm-groups.json.gz")
        self.plateau = load("scripts/plateau-audit.json")
        obstacles = packed(cache / "firm-obstacles.json.gz")
        candidates = {}
        all_shapes = []
        lots = []
        for key, groups in self.groups.items():
            base = packed(f"public/blocks/{key}.bin")
            n, extra, styles, parking, *suffix = packed(f"public/frontage/{key}.bin")
            assert len(base) == n and len(styles) == n + len(extra)
            origin = world(key)
            lots.extend(shapes(parking, 2, origin))
            start = self.plateau.get(key, {}).get("rows", 0)
            recent = suffix[0] if suffix else 0
            assert len(suffix) <= 1 and 0 <= recent <= len(extra)
            for group, rows in enumerate((base, extra)):
                count, _, protected = groups[group]
                assert len(rows) == count
                blocked = set(protected)
                rings = shapes([r[1:] for r in rows], 2, origin)
                invalid = block_invalid(rings)
                for i, row in enumerate(rows):
                    if invalid[i] or i in blocked or not 7 <= len(row) <= 151:
                        continue
                    if group == 0:
                        if i < start or row[0] not in (3, 7, 10):
                            continue
                        kind = "osm"
                    else:
                        kind = "school" if i >= len(extra) - recent else "legacy"
                    candidates[len(all_shapes) + i] = (key, group, i, kind, row[0])
                all_shapes.extend(rings)
            all_shapes.extend(shapes(obstacles.get(key, []), 2, origin))
        self.index = sh.STRtree(all_shapes)
        self.allowed = candidates
        lots = np.array(lots, dtype=object)
        block_invalid(lots)
        self.parking = sh.STRtree(lots)
        del all_shapes, obstacles
        self.osm = packed(cache / "firm-detail.json.gz")
        detailed = shapes([r[3] for r in self.osm], 0.5)
        self.bad_detail = block_invalid(detailed)
        self.detail = sh.STRtree(detailed)
        yards, fills = packed(cache / "firm-schools.json.gz")
        self.schools, self.markers = school_zones(
            yards, [detailed[j] for j, r in enumerate(self.osm) if r[1] == "campus"]
        )
        self.school_fills = Counter(tuple(r) for r in fills)

    def clear(self, idx, polygon):
        # Compare against neighbouring districts too, including settlements.
        near = self.index.query(polygon, predicate="dwithin", distance=0.53 / M)
        if len(near) != 1 or near[0] != idx:
            return False
        return not (
            self.parking.query(polygon, predicate="dwithin", distance=0.34 / M).size
            or self.schools.query(polygon, predicate="dwithin", distance=20 / M).size
            or self.markers.query(polygon, predicate="dwithin", distance=100 / M).size
        )


def compatible(ref, feature, required_band):
    a = feature.area * M * M
    if not 17 <= a <= 2400 or band(a) != required_band:
        return False
    shared = ref.intersection(feature).area
    iou = shared / (ref.area + feature.area - shared)
    return (
        iou >= 0.85
        and ref.centroid.distance(feature.centroid) * M <= 0.60
        and sh.hausdorff_distance(ref, feature, densify=0.25) * M <= 1.5
    )


def source_ring(ref, slot):
    key = slot[0]
    coords = np.array(ref.exterior.coords[:-1]) - world(key)
    if slot[3] == "legacy":
        # Original JS Math.round in frontage_tiles.mjs (d89e7c1).
        coords = np.floor(coords / 2 + 0.5) * 2
    return coords + world(key)


def compare(atlas, tile, raw, totals):
    # Reject every edge-crossing/fragmentary polygon. Complex neighbours
    # still block an assignment by their entire exterior, including courtyards.
    eligible = []
    boundaries = []
    for ordinal, (code, rings) in enumerate(raw):
        assert code in GSI_CODES
        r = rings[0]
        assert len(r) >= 6 and len(r) % 2 == 0
        boundaries.append(r)
        if (
            code == 3102
            and len(rings) == 1
            and 8 <= len(r) <= 152
            and r[:2] == r[-2:]
            and min(r) > 0
            and max(r) < 4096
        ):
            eligible.append(ordinal)
    if not eligible:
        return
    polygons = shapes(boundaries, 1, world(tile, 4096))
    invalid = block_invalid(polygons)
    area = sh.area(polygons) * M * M
    ids = np.asarray(eligible)
    ids = ids[(~invalid[ids]) & (area[ids] >= 17) & (area[ids] <= 2400)]
    totals["complete_firm"] += len(ids)
    if not len(ids):
        return
    # A GSI shape touching multiple Atlas buildings must never choose one.
    g, a = atlas.index.query(polygons[ids], predicate="intersects")
    single = np.bincount(g)[g] == 1
    neighbors = sh.STRtree(polygons)
    for gi, idx in zip(ids[g[single]], a[single]):
        slot = atlas.allowed.get(idx)
        if not slot:
            continue
        key, group, j, kind, h = slot
        ref = polygons[gi]
        row = atlas.index.geometries[idx]
        b = band(area[gi])
        if not compatible(ref, row, b):
            continue
        if group:
            expected = source_ring(ref, slot)
            if not np.array_equal(expected, np.array(row.exterior.coords[:-1])):
                continue
            if abs(h - 3.3 * b) > 1e-6:
                continue
            if (
                kind == "school"
                and atlas.school_fills[tuple((expected * 2).ravel())] != 1
            ):
                continue
        if (
            neighbors.query(ref, predicate="intersects").size != 1
            or neighbors.query(row, predicate="intersects").size != 1
        ):
            continue
        if not atlas.clear(idx, row) or not atlas.clear(idx, ref):
            continue
        nearby = atlas.detail.query(ref, predicate="intersects")
        at_row = atlas.detail.query(row, predicate="intersects")
        way = None
        if group:
            if len(nearby) or len(at_row):
                continue
        else:
            if len(nearby) != 1 or not np.array_equal(nearby, at_row):
                continue
            di = nearby[0]
            way, usage, measure, _ = atlas.osm[di]
            if (
                measure != 0
                or usage in ("campus", "workshop", "shed")
                or atlas.bad_detail[di]
            ):
                continue
            fine = atlas.detail.geometries[di]
            if (
                not compatible(ref, fine, b)
                or not atlas.clear(idx, fine)
                or neighbors.query(fine, predicate="intersects").size != 1
            ):
                continue
        yield key, group, j, kind, h, b, tile, int(gi), way


def match_tiles(cache, tiles):
    atlas = Atlas(cache)
    print(
        "Active outlines",
        len(atlas.index.geometries),
        "OSM detail",
        len(atlas.osm),
        flush=True,
    )
    totals = Counter()
    rows = []
    for i, (key, wanted) in enumerate(sorted(tiles.items())):
        data = gzip.decompress((cache / "raw" / f"{key}.json.gz").read_bytes())
        if sha256(data).hexdigest() != wanted:
            raise ValueError("GSI input changed: " + key)
        rows.extend(compare(atlas, key, json.loads(data), totals))
        if (i + 1) % 250 == 0:
            print("Checked", i + 1, "cells", len(rows), "candidates", flush=True)
    print("Initial", totals, Counter(r[3] for r in rows), flush=True)
    wanted = {r[-1] for r in rows if r[-1] is not None}
    detail = {way: coords for way, _, _, coords in atlas.osm if way in wanted}
    assert detail.keys() == wanted
    return rows, atlas.groups, totals, detail


def is_school(tags):
    return any(
        SCHOOL.search(tags.get(k, ""))
        for k in (
            "amenity",
            "building",
            "building:use",
            "landuse",
            "name",
            "operator",
            "name:ja",
            "name:en",
            "office",
            "site",
        )
    )


def protected(tags):
    # Reject tag presence, including nonnumeric values skipped by ODV1.
    if any("height" in k or "level" in k or "floor" in k for k in tags):
        return "vertical_tag"
    if is_school(tags):
        return "school"
    if (
        tags.get("building") not in OSM_TYPES
        or tags.get("building:use", "yes") not in OSM_TYPES
    ):
        return "use"
    if any(
        k in tags
        for k in (
            "construction",
            "proposed",
            "ruins",
            "abandoned",
            "disused",
            "demolished",
            "razed",
            "destroyed",
            "building:part",
            "indoor",
            "layer",
            "covered",
            "tunnel",
            "location",
            "man_made",
            "historic",
            "parking",
            "industrial",
            "power",
            "leisure",
            "religion",
            "sport",
            "shop",
            "amenity",
            "tourism",
            "brand",
            "craft",
            "emergency",
            "cuisine",
        )
    ):
        return "special"
    if tags.get("roof:shape") not in (None, "flat"):
        return "pitched"
    return None


def original_ways(path, detail, totals):
    """Only retrieve nodes belonging to the small set of candidate ways."""
    import osmium

    ids = set(detail)
    audit = load("scripts/structure-audit.json")
    with path.open("rb") as stream:
        if file_digest(stream, "sha256").hexdigest() != audit["pbfSha256"]:
            raise ValueError(
                "Use the Geofabrik Kyushu source pinned by structure-audit.json"
            )
    pool = osmium.io.ThreadPool(1, 8)

    def scan(kind):
        return osmium.FileProcessor(str(path), kind, thread_pool=pool)

    ways = {}
    seen = set()
    source = scan(osmium.osm.WAY)
    assert source.header.get("osmosis_replication_timestamp") == audit["timestamp"]
    for way in source.with_filter(osmium.filter.IdFilter(ids)):
        if way.id not in ids:
            continue
        assert way.id not in seen
        seen.add(way.id)
        reason = protected(dict(way.tags))
        if reason:
            totals[reason] += 1
        elif way.is_closed() and 4 <= len(way.nodes) <= 76:
            ways[way.id] = [n.ref for n in way.nodes][:-1]
    if seen != ids:
        raise ValueError("A detail way is absent from the OSM source")

    # The relation might have its own height, usage, outer ring or courtyard.
    relations = scan(osmium.osm.RELATION).with_filter(
        osmium.filter.KeyFilter(
            "type", "building", "amenity", "height", "building:levels", "site"
        )
    )
    for rel in relations:
        tags = rel.tags
        if (
            tags.get("type") in ("multipolygon", "building", "site")
            or any(k in tags for k in ("building", "height", "building:levels"))
            or tags.get("amenity")
            in ("school", "kindergarten", "college", "university")
        ):
            for m in rel.members:
                if m.type == "w" and m.ref in ways:
                    del ways[m.ref]
                    totals["relation"] += 1
    refs = {node for chain in ways.values() for node in chain}
    if not refs:
        return {}
    nodes = {}
    for n in scan(osmium.osm.NODE).with_filter(osmium.filter.IdFilter(refs)):
        nodes[n.id] = mercator(n.location.lon, n.location.lat)
    if nodes.keys() != refs:
        raise ValueError("Incomplete OSM source")
    verified = {}
    for ident, chain in ways.items():
        pts = [nodes[node] for node in chain]
        high_resolution = [
            round(v * 65536) - origin
            for xy in pts
            for v, origin in zip(xy, (3504 * 65536, 1736 * 65536))
        ]
        if high_resolution != detail[ident]:
            raise ValueError("Detail street way changed")
        u, v = (int(sum(axis) / len(axis)) for axis in zip(*pts))
        key = f"{u}-{v}"
        # Exact start point, direction, order and quantization of buildings.py.
        ring = [(round((x - u) * 16384), round((y - v) * 16384)) for x, y in pts]
        area = (
            abs(
                sum(
                    x * ring[j - 1][1] - y * ring[j - 1][0]
                    for j, (x, y) in enumerate(ring)
                )
            )
            * 0.14
        )
        if area < 15:
            continue
        h = 3 if area < 65 else 7 if area < 350 else 10
        verified[ident] = (key, [h, *[v for xy in ring for v in xy]])
    return verified


def finalize(rows, groups, totals, detail, pbf):
    # Discard both sides of all repeated assignments before consulting OSM.
    uses = Counter((key, g, i) for key, g, i, *_ in rows)
    refs = Counter(r[-1] for r in rows if r[-1] is not None)
    counts = Counter()
    districts = defaultdict(lambda: [None, None])
    ways = original_ways(pbf, detail, totals)
    current = None
    provenance = []
    for key, g, i, kind, h, b, tile, feature, way in sorted(rows):
        if uses[(key, g, i)] != 1 or (way is not None and refs[way] != 1):
            totals["ambiguous"] += 1
            continue
        if kind == "osm":
            if way not in ways:
                continue
            if current != key:
                current = key
                city = packed(f"public/blocks/{key}.bin")
            if ways[way] != (key, city[i]):
                totals["different_ring"] += 1
                continue
        if districts[key][g] is None:
            districts[key][g] = groups[key][g][:2]
        districts[key][g].append(4 * i + b)
        counts[kind, b] += 1
        provenance.append((key, g, i, kind, h, b, tile, feature, way))
    totals["selected"] = len(provenance)
    totals["districts"] = len(districts)
    totals["groups"] = sum(sum(g is not None for g in v) for v in districts.values())
    bands = {
        kind: [counts[kind, b] for b in (1, 2, 3)]
        for kind in ("osm", "legacy", "school")
    }
    return dict(districts), bands, provenance


def input_tiles():
    tiles = load("scripts/settlements-audit.json")["inputs"]
    extra = load("scripts/firm-extra-tiles.json")
    if set(tiles) & set(extra):
        raise ValueError("Duplicate tile in the two GSI manifests")
    return tiles | extra


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("pbf", nargs="?", type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    for name in ("plan", "check", "write"):
        mode.add_argument("--" + name, action="store_true")
    args = parser.parse_args()
    if not __debug__:
        parser.error("Run without -O to enable consistency checks")
    cache = args.cache
    cache.mkdir(parents=True, exist_ok=True)
    tiles = input_tiles()
    if args.plan:
        # Use a separate work directory from the original settlement builder.
        path = cache / "plan.json"
        content = json.dumps(dict.fromkeys(sorted(tiles), 1))
        if path.exists() and path.read_text() != content:
            raise ValueError("Use a dedicated cache directory")
        path.write_text(content)
        return
    if not args.pbf:
        parser.error("Provide the original Kyushu .osm.pbf file")
    subprocess.run(["node", "scripts/firm-input.mjs", str(cache)], check=True)
    rows, groups, totals, detail = match_tiles(cache, tiles)
    output, bands, records = finalize(rows, groups, totals, detail, args.pbf)
    if not output or not all(sum(v) for v in bands.values()):
        raise ValueError("Unexpected empty source group, inspect inputs")
    payload = (
        json.dumps(output, sort_keys=True, separators=(",", ":")) + "\n"
    ).encode()
    metadata = dict(
        osm=load("scripts/structure-audit.json")["pbfSha256"],
        tiles=len(tiles),
        inputsSha256=digest(tiles),
        counts=dict(sorted(totals.items())),
        bands=bands,
        recordsSha256=digest(records),
        outputSha256=sha256(payload).hexdigest(),
    )
    with (cache / "firm-trace.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(
            (
                "key",
                "group",
                "index",
                "kind",
                "baseline",
                "band",
                "z15",
                "polygon",
                "osm_way",
            )
        )
        writer.writerows(records)
    print(json.dumps(metadata, indent=2))
    if args.write:
        OUTPUT.write_bytes(payload)
        AUDIT.write_text(json.dumps(metadata, indent=2) + "\n")
    elif load(AUDIT) != metadata or OUTPUT.read_bytes() != payload:
        raise SystemExit("Inconsistent firm-building survey")


if __name__ == "__main__":
    main()
