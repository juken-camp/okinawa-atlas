"""Match OSM retail categories to existing 3D footprints across all districts.
python scripts/store-survey.py kyushu-261217.osm.pbf OUT
Python 3.11+, pyosmium, shapely 2, numpy, Pillow, Node 22.18+.
OSM data © OpenStreetMap contributors, ODbL 1.0. No door photographs,
operator names, contact information or addresses. See docs/street-scene.md.
"""

from collections import Counter, defaultdict
from pathlib import Path
import sys, math, json, osmium, gzip, hashlib

from roof_photos import rows
import shapely as sh
import numpy as np


def survey(pbf):
    tags = (
        "shop",
        "amenity",
        "level",
        "location",
        "indoor",
        "layer",
        "access",
        "tourism",
        "building",
        "building:levels",
        "height",
        "emergency",
        "cuisine",
        "entrance",
        "healthcare",
        "leisure",
        "office",
        "disused",
        "construction",
        "abandoned",
        "covered",
    )
    keys = set(json.load(open("map-index.json")))
    proc = (
        osmium.FileProcessor(str(pbf), osmium.osm.NODE | osmium.osm.WAY)
        .with_locations("sparse_mem_array")
        .with_filter(
            osmium.filter.KeyFilter(
                "shop", "amenity", "tourism", "entrance", "office", "healthcare"
            )
        )
    )

    def xy(point):
        return [
            (point.lon + 180) / 360 * 4096,
            (1 - math.asinh(math.tan(math.radians(point.lat))) / math.pi) * 2048,
        ]

    for p in proc:
        way = p.is_way()
        if way and (len(p.nodes) < 4 or not p.is_closed()):
            continue
        location = p.nodes[0].location if way else p.location
        if (
            not location.valid()
            or not 23 < location.lat < 28
            or not 122 < location.lon < 130
        ):
            continue
        x, y = xy(location)
        if f"{int(x)}-{int(y)}" not in keys:
            continue
        if way:
            poly = [xy(n) for n in p.nodes if n.location.valid()][:-1]
            if len(poly) != len(p.nodes) - 1:
                continue
        else:
            poly = [[x, y]]
        yield ("w" if way else "n") + str(p.id), poly, {
            k: v for k, v in p.tags if k in tags
        }


kinds = {
    "market": ("supermarket",),
    "local": ("convenience",),
    "pharmacy": ("chemist",),
    "bread": ("bakery", "pastry"),
    "barber": ("hairdresser", "beauty"),
    "linen": ("laundry",),
    "dry": ("dry_cleaning",),
    "dive": ("scuba_diving",),
    "gift": ("gift",),
    "fruit": ("greengrocer",),
    "treat": ("confectionery",),
    "flower": ("florist",),
    "book": ("books",),
    "shops": (
        "yes",
        "clothes",
        "boutique",
        "shoes",
        "optician",
        "electronics",
        "stationery",
        "hardware",
        "sports",
        "pottery",
        "second_hand",
        "variety_store",
        "seafood",
        "mobile_phone",
        "doityourself",
        "alcohol",
        "video",
        "car_parts",
        "jewelry",
        "bag",
        "deli",
        "cosmetics",
        "outdoor",
        "fashion",
        "travel_agency",
        "musical_instrument",
        "bicycle",
        "houseware",
    ),
}
retail = {tag: key for key, vs in kinds.items() for tag in vs}
services = {
    "bank": "bank",
    "post_office": "post",
    "cafe": "cafe",
    "ice_cream": "cafe",
    "pharmacy": "pharmacy",
    "dive_centre": "dive",
    "restaurant": "meal",
    "fast_food": "food",
    "pub": "pub",
    "bar": "bar",
}
index = [
    "meal",
    "shops",
    "local",
    "market",
    "pharmacy",
    "cafe",
    "bread",
    "barber",
    "linen",
    "dive",
    "gift",
    "fruit",
    "treat",
    "flower",
    "book",
    "bank",
    "post",
    "pub",
    "bar",
    "food",
    "soba",
    "noodle",
    "dry",
]


def kind(t):
    value = services.get(t.get("amenity")) or retail.get(t.get("shop"))
    if value == "meal":
        if t.get("cuisine") in ("soba", "okinawa_soba"):
            value = "soba"
        if t.get("cuisine") == "ramen":
            value = "noodle"
    return value


def available(t):
    return (
        t.get("access", "yes") in {"customers", "yes", "permissive", "public"}
        and t.get("layer", "0") == "0"
        and t.get("indoor", "no") == "no"
        and t.get("building", "yes")
        not in {
            "no",
            "roof",
            "shed",
            "kiosk",
            "garage",
            "construction",
            "houseboat",
            "ruins",
            "carport",
            "garages",
        }
        and t.get("level", "0") in ("0", "0.0")
        and not any(
            t.get(k, "no") != "no" for k in ("abandoned", "construction", "disused")
        )
        and t.get("location", "surface") in ("surface", "outdoor")
    )


# Return the outgoing edge index (or -1), and the anchor along it.
# 1: an entrance at an outline vertex. 2..1024: 1..1023/1024 of an edge.
# A grid step is 1/16384 of a z12 tile, about 54 cm at Naha. The maximum
# error from rounding both horizontal axes is sqrt(.5) grid steps.
def doorway(shape, doors):
    missing = (-1, 0)
    allowed = [
        i
        for i in doors
        if i[0] in {"yes", "main", "shop"} and shape.exterior.distance(i[1]) < 1.4
    ]
    main = [p for k, p in allowed if k in ("main", "shop")]
    if len(main) > 1 or not main and len(allowed) != 1:
        return missing
    w = main[0] if main else allowed[0][1]
    xy = np.array(shape.exterior.coords)[:-1]
    index = np.where(np.linalg.norm(xy - np.array(w.coords[0]), axis=1) <= 0.71)[0]
    if len(index) > 1:
        return missing
    if len(index):
        # An entrance on an OSM way typically splits a straight wall into
        # two segments, even when there is no actual turn at the vertex.
        i = int(index[0])
        a, b = xy[i] - xy[i - 1], xy[(i + 1) % len(xy)] - xy[i]
        left, right = np.linalg.norm(a), np.linalg.norm(b)
        if min(left, right) < 3.28 or (a @ b) < left * right * math.cos(
            math.radians(9)
        ):
            return missing
        return i, 1
    closest = []
    for i, a in enumerate(xy):
        line = sh.LineString((a, xy[(i + 1) % len(xy)]))
        d = line.distance(w)
        u = line.project(w)
        if d < 1.4 and 3.28 < u < line.length - 3.28:
            closest.append((i, 1 + min(1023, max(1, round(u / line.length * 1024)))))
    if len(closest) != 1:
        return missing
    return closest[0]


def matching(rows_geo):
    places = []
    entrances = []
    stats = Counter()
    for id, points, tags in rows_geo:
        label = kind(tags)
        if label:
            stats["all"] += 1
        if not available(tags):
            if label:
                stats[
                    (
                        "level/indoor"
                        if tags.get("level", "0") not in ("0", "0.0")
                        or tags.get("indoor", "no") != "no"
                        else "other status"
                    )
                ] += 1
            continue
        point = len(points) == 1
        if point and tags.get("entrance") in ("shop", "main", "yes"):
            entrances.append(
                (tags["entrance"], sh.Point(np.asarray(points[0]) * 16384))
            )
        if not label:
            continue
        coord = np.asarray(points) * 16384
        g = sh.Point(coord[0]) if point else sh.Polygon(coord)
        if not g.is_valid or not point and not (42 <= g.area <= 9400):
            stats["area/status"] += 1
            continue
        places.append((id, g, label, tags))
    stats["consider"] = len(places)
    matching = defaultdict(list)
    detail = {}
    features = sh.STRtree([p[1] for p in places])
    doors = sh.STRtree([p[1] for p in entrances])
    total = {}
    plateau = json.load(open("scripts/plateau-audit.json"))
    for key, *batches in rows():
        x, z = map(int, key.split("-"))
        origin = np.asarray([x * 16384, z * 16384])
        total[key] = list(map(len, batches))
        keep = set(features.query(sh.box(*list(origin - 405), *list(origin + 16789))))
        if not keep:
            continue
        records = [
            (i, j, b) for i, batch in enumerate(batches) for j, b in enumerate(batch)
        ]
        if not records:
            continue
        # Reject non-street uses in a second pass after testing containment
        frontage = json.load(gzip.open("public/frontage/" + key + ".bin"))
        base, extra, codes, *_ = frontage
        n_school = frontage[4] if len(frontage) > 4 else 0
        counts = np.array([(len(b) - 1) // 2 for i, j, b in records])
        vertices = np.array([k for _, _, b in records for k in b[1:]]).reshape(-1, 2)
        strings = sh.linearrings(
            vertices + origin, indices=np.repeat(np.arange(len(records)), counts)
        )
        shapes = sh.polygons(strings)
        tree = sh.STRtree(shapes)
        for n in sorted(keep):
            id, g, label, tags = places[n]
            point = id[0] == "n"
            for at in tree.query(g):
                i, j, b = records[at]
                shape = shapes[at]
                if not shape.is_valid or shape.area < 42:
                    continue
                if point:
                    if not shape.covers(g):
                        continue
                    method = "point"
                else:
                    if not shape.intersects(g):
                        continue
                    score = shape.intersection(g).area / max(shape.area, g.area)
                    if score < 0.83:
                        continue
                    projected = sh.Polygon(np.round(np.array(g.exterior.coords)))
                    method = (
                        "exact"
                        if i == 0
                        and j >= plateau.get(key, {}).get("rows", 0)
                        and projected.equals_exact(shape, 0)
                        else "overlap"
                    )
                k = (key, i, j)
                matching[n].append((k, method))
                if k not in detail:
                    candidates = [
                        entrances[h]
                        for h in doors.query(shape, predicate="dwithin", distance=1.4)
                    ]
                    code = codes[(base if i else 0) + j] if i < 2 else 0
                    detail[k] = (
                        b,
                        shape,
                        doorway(shape, candidates),
                        code & 7,
                        i == 1 and j >= len(extra) - n_school,
                    )
    return stats, places, total, matching, detail


def choose(stats, places, matches, detail):
    chosen = []
    groups = defaultdict(list)
    stats["no-match"] = stats["consider"] - len(matches)
    for n, ms in matches.items():
        if len(ms) != 1:
            stats["overlap-ambiguous"] += 1
            continue
        key, method = ms[0]
        groups[key].append((n, method))
    for key, ls in sorted(groups.items()):
        b, shape, (door, anchor), use, school = detail[key]
        if len(ls) != 1:
            # A shop and an adjoining shop are not necessarily on the same
            # level. Never guess an order, or paste an unrelated store here.
            stats["multi-place"] += len(ls)
            continue
        n, method = ls[0]
        source_id, g, label, tags = places[n]
        if use in (2, 3, 4, 7) or school:
            stats["excluded-use"] += 1
            continue
        distance = shape.exterior.distance(g)
        if method == "point" and (
            distance < 0.63 or distance > 23 or shape.area > 4780
        ):
            stats["unclear-ground"] += 1
            continue
        if b[0] < 2.78 or shape.area > 8700 or len(b) > 351:
            stats["size"] += 1
            continue
        # An area-derived building height is not evidence of an apartment per floor.
        # Only a shop tagged on the identical OSM building, without recorded
        # heights or floors, may use an unfenestrated retail parapet.
        hall = (
            method == "exact"
            and label in ("market", "local", "pharmacy")
            and tags.get("building") in ("yes", "retail", "supermarket", "commercial")
            and "height" not in tags
            and "building:levels" not in tags
            and tags.get("layer", "0") == "0"
            and use in (0, 1, 6)
            and 3 <= b[0] <= 10
            and shape.area >= 215
        )
        chosen.append((key, method, label, door, b, source_id, hall, anchor))
    return chosen


def fingerprint(batch):
    # Only a compatibility guard for rolling deployments. Full source and
    # output checksums live in the audit, along with the input file lists.
    value = 2166136261
    for row in batch:
        value = (value ^ len(row)) * 16777619 & 0xFFFFFFFF
        for n in row:
            value = (value ^ math.floor(n * 100 + 0.5)) * 16777619 & 0xFFFFFFFF
    return value


# The digest over the sparse rows must match fingerprint() in roof-finish.ts.
def build(pbf, raw, output):
    stats, places, counts, match, detail = matching(raw)
    results = choose(stats, places, match, detail)
    listings = defaultdict(lambda: [[], [], []])
    identities = hashlib.sha256()
    for (key, part, j), method, label, door, shape, osm_id, hall, anchor in results:
        identity = json.dumps(
            [key, part, j, method, label, door, shape, osm_id, hall, anchor],
            separators=(",", ":"),
        )
        identities.update(identity.encode() + b"\n")
        code = (
            (index.index(label) + 1)
            | (["exact", "overlap", "point"].index(method) << 5)
            | ((door + 1) << 7)
            | (int(hall) << 15)
            | (anchor << 16)
        )
        listings[key][part].append((j, shape, code))

    def pack(key, i, records):
        if not records:
            return None
        check = fingerprint([row for j, row, code in records])
        return [
            counts[key][i],
            check,
            *[n for j, row, code in records for n in (j, code)],
        ]

    data = {
        key: [pack(key, i, values) for i, values in enumerate(groups)]
        for key, groups in listings.items()
    }
    payload = json.dumps(data, sort_keys=True, separators=(",", ":")) + "\n"
    plateau = json.load(open("scripts/plateau-audit.json"))

    def substrate(rec):
        k, i, j = rec[0]
        if i > 0:
            return "GSI"
        if j < plateau.get(k, {}).get("rows", 0):
            return "PLATEAU"
        return "OSM"

    summary = {
        "provider": "© OpenStreetMap contributors, ODbL 1.0",
        "pbfSha256": pbf,
        "sourceAndJoinSha256": identities.hexdigest(),
        "outputSha256": hashlib.sha256(payload.encode()).hexdigest(),
        "checkedTiles": len(counts),
        "tiles": len(data),
        "records": len(results),
        "categories": index,
        "types": Counter(r[2] for r in results),
        "matchedTo": Counter(substrate(r) for r in results),
        "method": Counter(r[1] for r in results),
        "entranceEdge": sum(r[3] >= 0 for r in results),
        "entranceVertex": sum(r[7] == 1 for r in results),
        "inferredParapet": sum(r[6] for r in results),
        "filter": stats,
    }
    output.mkdir(exist_ok=True, parents=True)
    (output / "store-survey.json").write_text(payload)
    (output / "store-audit.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False, sort_keys=True) + "\n"
    )
    print(
        summary["records"],
        summary["method"],
        summary["matchedTo"],
        summary["outputSha256"],
    )


if __name__ == "__main__":
    path, out = map(Path, sys.argv[1:3])
    with path.open("rb") as f:
        pbf = hashlib.file_digest(f, "sha256").hexdigest()
    build(pbf, list(survey(path)), out)
