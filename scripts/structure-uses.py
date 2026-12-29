"""Exact footprint use survey across all public tiles. Offline only."""

import argparse, gzip, json, math, collections
import numpy as np
from shapely.geometry import Polygon
from hothouse import local_sites, select, download, RoofCover
from pathlib import Path
import osmium

from hashlib import sha256

category = {
    "greenhouse": 1,
    "warehouse": 2,
    "hangar": 2,
    "industrial": 3,
    "storage_tank": 4,
    "silo": 4,
    "barn": 5,
    "farm_auxiliary": 5,
    "cowshed": 5,
    "garage": 6,
    "garages": 6,
    "carport": 7,
    "parking": 8,
    "factory": 3,
}


def parse(file):
    keys = set(json.load(open("map-index.json")))
    accepted = {"building": [*category, "yes"], "man_made": ["silo", "storage_tank"]}
    proc = osmium.FileProcessor(
        str(file), osmium.osm.NODE | osmium.osm.WAY
    ).with_locations("sparse_mem_array")
    out = []
    unknown = []
    for w in proc.with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(
        osmium.filter.TagFilter(*[(k, v) for k, vals in accepted.items() for v in vals])
    ):
        if len(w.nodes) < 4 or not w.is_closed():
            continue
        loc = w.nodes[0].location
        if not loc.valid() or not 23 < loc.lat < 28 or not 122 < loc.lon < 130:
            continue
        general = w.tags.get("building") == "yes" and w.tags.get("man_made") not in (
            "storage_tank",
            "silo",
        )
        if general and (
            len(w.nodes) > 37
            or any(
                w.tags.get(j)
                for j in (
                    "building:levels",
                    "height",
                    "roof:shape",
                    "roof:material",
                    "building:material",
                    "roof:colour",
                    "building:colour",
                    "building:use",
                    "amenity",
                    "office",
                    "shop",
                    "tourism",
                    "name",
                    "building:part",
                    "leisure",
                    "religion",
                    "industrial",
                    "man_made",
                    "layer",
                    "indoor",
                    "location",
                )
            )
        ):
            continue
        pts = [
            (
                (n.lon + 180) / 360 * 4096,
                (1 - math.asinh(math.tan(math.radians(n.lat))) / math.pi) * 2048,
            )
            for n in w.nodes
            if n.location.valid()
        ][:-1]
        if len(pts) != len(w.nodes) - 1:
            continue
        x, y = (int(sum(c) / len(c)) for c in zip(*pts))
        key = f"{x}-{y}"
        if key not in keys:
            continue
        stored = [round((p - u) * 16384) for pt in pts for p, u in zip(pt, (x, y))]
        if general:
            area = (
                abs(
                    sum(
                        stored[2 * j] * stored[2 * j - 1]
                        - stored[2 * j + 1] * stored[2 * j - 2]
                        for j in range(len(pts))
                    )
                )
                * 0.5
            )
            if 580 <= area <= 120000:
                unknown.append([key, w.id, stored])
            continue
        info = {
            k: v
            for k, v in w.tags
            if k
            in (
                "man_made",
                "building",
                "height",
                "building:levels",
                "roof:shape",
                "roof:material",
                "roof:colour",
                "building:colour",
                "building:material",
                "roof:orientation",
                "location",
                "silo",
                "layer",
                "covered",
                "indoor",
            )
        }
        out.append([key, w.id, info, stored])
    return out, unknown, proc.header.get("osmosis_replication_timestamp")


# Unlabelled blocks within 30 m of multiple registered farm roofs are
# candidates only. An independent aerial pattern check below must also pass.
def possible(blocks, matched):
    from shapely.strtree import STRtree

    def shape(k, r):
        a, b = map(int, k.split("-"))
        return Polygon(np.array(r).reshape(-1, 2) + np.array([a * 16384, b * 16384]))

    registered = [
        shape(k, r) for k, i, h, r, osm, t, kind in matched if kind == "greenhouse"
    ]
    other = STRtree(registered)

    def include(k, r):
        q = shape(k, r)
        if (
            not q.is_valid
            or not 580 <= q.area <= 120000
            or q.area < 0.71 * q.minimum_rotated_rectangle.area
        ):
            return False
        n = other.query(q, predicate="dwithin", distance=30 / 0.539)
        return len(n) >= 2

    return {(k, tuple(r)): i for k, i, r in blocks if include(k, r)}


def sets():
    for key in sorted(json.load(open("map-index.json"))):
        b = json.load(gzip.open("public/blocks/" + key + ".bin"))
        count, _, fronts, *_ = json.load(gzip.open("public/frontage/" + key + ".bin"))
        if count != len(b) or len(fronts) < count:
            raise ValueError("different frontage version " + key)
        yield key, b, fronts


def collect(data, unknown):
    lookup = collections.defaultdict(dict)
    matched = []
    counted = collections.Counter()
    for k, id, t, r in data:
        lookup[k][tuple(r)] = [id, t]
    audit = json.load(open("scripts/plateau-audit.json"))
    for key, blocks, _ in sets():
        for j, (h, *r) in enumerate(blocks):
            if j < audit.get(key, {}).get("rows", 0):
                continue
            if m := lookup[key].get(tuple(r)):
                id, t = m
                kind = (
                    t.get("man_made")
                    if t.get("man_made") in ("silo", "storage_tank")
                    else t.get("building")
                )
                counted[kind] += 1
                matched.append([key, j, h, r, id, t, kind])
    print(len(matched), "exact", counted)
    candidates = possible(unknown, matched)
    for key, blocks, front in sets():
        for j, (h, *r) in enumerate(blocks):
            if j < audit.get(key, {}).get("rows", 0) or (front[j] & 7) in (1, 2, 3, 4):
                continue
            if osm := candidates.get((key, tuple(r))):
                matched.append([key, j, h, r, osm, {}, "inferred"])
    return sorted(matched, key=lambda v: (v[0], v[1]))


def plan(data, cache, photos):
    hints = collections.defaultdict(list)
    districts = set()
    counts = collections.Counter()
    cover = RoofCover(cache, photos, select(data))
    tables = []
    for key, i, h, r, id, t, kind, pts, name in local_sites(data):
        assumed = kind == "inferred"
        code = 1 if assumed else category[kind]
        # Never lower an existing surveyed or OSM-tagged height, even if
        # it is unusually high for a farm structure.
        tagged = bool(t.get("height") or t.get("building:levels"))
        if code in (6, 7) and h > 6 and tagged:
            continue
        if code == 8 and (h <= 3 or t.get("location") == "surface"):
            continue
        if code == 4:
            poly = Polygon(pts)
            if not poly.is_valid or poly.area * 4 * math.pi / poly.length**2 < 0.88:
                continue
        if code == 1:
            paint, bays, across = cover.inspect(pts, assumed)
            if assumed and not bays:
                continue
        else:
            paint = bays = across = 0
        form = t.get("roof:shape")
        flags = (
            code
            | int(tagged) << 4
            | across << 5
            | bays << 6
            | paint << 10
            | int(form == "flat") << 25
            | int(form in ("gabled", "2 faces (pitched)")) << 26
            | int(assumed) << 27
        )
        districts.add(name)
        counts[kind] += 1
        if paint:
            counts["cover"] += 1
        if bays:
            counts["stripes"] += 1
        if tagged:
            counts["height tags"] += 1
        if code == 1 and not tagged:
            counts["film " + str(h)] += 1
        hints[key].extend([i, flags])
        tables.append([key, i, kind, paint, bays, across, tagged, name, id])
    o = {}
    for key, b, _ in sets():
        if key in hints:
            o[key] = [len(b), signature(b), *hints[key]]
    print(
        len(districts),
        "municipalities",
        len(tables),
        "mapped",
        len(cover.used),
        "photos",
    )
    print(counts)
    (cache / "report.json").write_text(json.dumps(tables, ensure_ascii=False))
    return o, cover.used, tables, dict(sorted(counts.items()))


def signature(rows):
    h = 2166136261
    for b in rows:
        h = ((h ^ len(b)) * 16777619) & 0xFFFFFFFF
        for v in b:
            h = ((h ^ math.floor(v * 100 + 0.5)) * 16777619) & 0xFFFFFFFF
    return h


def digest(obj):
    return sha256(
        json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path)
    cli.add_argument("cache", type=Path)
    mode = cli.add_mutually_exclusive_group(required=True)
    for m in ["download", "write", "check", "inspect"]:
        mode.add_argument("--" + m, action="store_true")
    args = cli.parse_args()
    cache = args.cache
    cache.mkdir(exist_ok=True, parents=True)
    raw, candidates, stamp = parse(args.source)
    print(stamp, len(raw), "typed polygons")
    matches = collect(raw, candidates)
    if args.download:
        download(matches, cache)
        return
    wanted = set(select(matches)) - set(json.load(open("ortho.json")))
    photos = json.loads((cache / "photos.json").read_text())
    absent = (
        json.loads((cache / "absent.json").read_text())
        if (cache / "absent.json").is_file()
        else []
    )
    if set(photos) | set(absent) != wanted or (set(photos) & set(absent)):
        raise ValueError("different imagery plan, use --download")
    for key, expected in photos.items():
        path = cache / (key + ".jpg")
        if sha256(path.read_bytes()).hexdigest() != expected:
            raise ValueError("version mismatch " + key)
    output, used, tables, counts = plan(matches, cache, photos)
    sha = sha256()
    with args.source.open("rb") as f:
        while chunk := f.read(2**20):
            sha.update(chunk)
    audit = {
        "timestamp": stamp,
        "pbfSha256": sha.hexdigest(),
        "districtFileSha256": sha256(
            Path("public/districts.bin").read_bytes()
        ).hexdigest(),
        "districts": len(set(v[-2] for v in tables)),
        "groups": len(output),
        "osm": len(tables) - counts.get("inferred", 0),
        "total": len(tables),
        "samples": len(used),
        "skipped": sorted(absent),
        "counts": counts,
        "sampleManifestSha256": digest(used),
        "usedWayIdsSha256": digest([v[-1] for v in tables]),
        "outputSha256": digest(output),
    }
    text = json.dumps(output, separators=(",", ":")) + "\n"
    summary = json.dumps(audit, indent=2, ensure_ascii=False) + "\n"
    (cache / "audit.json").write_text(summary)
    (cache / "index.json").write_text(text)
    (cache / "sampled.json").write_text(json.dumps(used, sort_keys=True, indent=2))
    if args.inspect:
        return
    for path, new in [
        (Path("drive/structure-uses.json"), text),
        (Path("scripts/structure-audit.json"), summary),
    ]:
        if args.check:
            if path.read_text() != new:
                raise ValueError("mismatch " + str(path))
        else:
            path.write_text(new)
        print("checked" if args.check else "wrote", path, len(new.encode()), "bytes")


if __name__ == "__main__":
    main()
