"""Match optional OSM detail to existing lanes, without changing the base.

    python scripts/roads/pack.py /path/to/kyushu-261221.osm.pbf /tmp/road-tiles
    Python 3.12, osmium 4.2.0. Output and input OSM databases are ODbL 1.0.
    See docs/roads/SOURCES.md for sources, tests, and the on-disk format.
"""
import argparse
import gzip
import hashlib
import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path

import osmium

KINDS = {
    "motorway": 9, "trunk": 8, "primary": 8, "secondary": 7,
    "tertiary": 6, "residential": 5, "service": 3, "living_street": 4,
    "unclassified": 5, "road": 4,
}
RANGES = {
    "1.5m未満": 1, "1.5m〜3.0m": 2, "3.0m〜5.5m": 3,
    "3.0-5.5": 3, "5.5m〜13.0m": 4, "13.0-": 5, "13.0m以上": 5,
}
SIDE = {"no": 1, "none": 1, "yes": 2, "both": 2, "separate": 3, "lane": 4}


def xy(p):
    # Reproduce the source lanes quantizer, including rounding to even.
    return (p.lon + 180) / 360 * 4096, (1 - math.asinh(
        math.tan(math.radians(p.lat))) / math.pi) * 2048


def detail(t):
    def side(name):
        common = t.get("sidewalk:both", t.get("sidewalk"))
        value = t.get("sidewalk:" + name, common)
        return 2 if value == name else SIDE.get(value, 0)

    width = 0
    value = re.fullmatch(r"(\d+(?:\.\d+)?)\s*m?", t.get("width", ""))
    if value and 1.5 <= float(value[1]) <= 16:
        width = round(float(value[1]) * 10)
    rank = RANGES.get(t.get("est_width"), 0)
    # A historical import's literal width bucket is weak evidence only.
    # Do not guess the meaning of a rank code or treat it as a survey.
    if not rank and t.get("yh:WIDTH") in RANGES:
        rank = 10 + RANGES[t["yh:WIDTH"]]
    stripes = {"no": 1, "yes": 2}.get(t.get("lane_markings"), 0)
    concrete = int(t.get("surface", "").split(":")[0] == "concrete")
    layer = t.get("layer", "")
    level = int(layer) if re.fullmatch("-?[0-4]", layer) else 0
    reverse = int(t.get("oneway") == "-1")
    lanes = t.get("lanes", "")
    forward, back = t.get("lanes:forward", ""), t.get("lanes:backward", "")
    flow = 0
    if all(s.isdigit() for s in (lanes, forward, back)):
        f, b = int(forward), int(back)
        if f > 0 and b > 0 and f != b and f + b == int(lanes) <= 7 and not (
                "lanes:forward:conditional" in t or "lanes:backward:conditional" in t):
            flow = f
    def slabs(name):
        value = t.get("sidewalk:" + name + ":surface", t.get("sidewalk:both:surface"))
        return {"asphalt": 1, "concrete": 2, "paving_stones": 3}.get(value, 0)

    return (side("left"), side("right"), width, rank, stripes, concrete,
            level, reverse, flow, slabs("left") + 4 * slabs("right"))


def marking(t):
    # 0 = unknown, 1 = explicitly unmarked, 2 = marked, 3 = crossing
    # controlled by signals. Do not infer a crossing from a traffic light.
    value = t.get("crossing")
    paint = t.get("crossing:markings")
    if paint == "no" or value in ("no", "unmarked", "informal"):
        return 1
    if value == "traffic_signals":
        return 3
    if paint in ("zebra", "zebra:bicolour", "yes") or value in (
            "marked", "uncontrolled", "zebra", "marked;uncontrolled"):
        return 2
    return 0


def collect(source, areas):
    candidates = defaultdict(dict)
    refs, split = {}, set()
    stops, gates = {}, defaultdict(list)
    marked, courses = {}, defaultdict(set)
    for_axes = defaultdict(set)

    def insert(k, a, b, info, endpoints):
        i = math.floor((a[0] + b[0]) / 2)
        j = math.floor((a[1] + b[1]) / 2)
        tile = f"{i}-{j}"
        if tile not in areas:
            return
        pts = tuple(round((x - u) * 16384)
                    for x, u in zip(a + b, (i, j, i, j)))
        key = (k,) + (pts[:2] if k < 0 else pts)
        value = (info, endpoints)
        index = candidates[tile]
        # An ambiguous row is less useful than the original fallback.
        index[key] = value if index.get(key, value) == value else None
        if k > 0:
            for offset, ref in zip((0, 2), endpoints):
                loc = (i * 16384 + pts[offset], j * 16384 + pts[offset + 1])
                if refs.setdefault(loc, ref) != ref:
                    split.add(loc)

    data = (osmium.FileProcessor(str(source), osmium.osm.NODE | osmium.osm.WAY)
            .with_locations("sparse_mem_array")
            .with_filter(osmium.filter.KeyFilter("highway", "barrier")))
    for w in data:
        t = w.tags
        h = t.get("highway")
        if not w.is_node() and len(w.nodes) < 2:
            continue
        loc = w.location if w.is_node() else w.nodes[0].location
        if not loc.valid() or not 23 < loc.lat < 28 or not 122 < loc.lon < 130:
            continue
        if w.is_node():
            if h == "stop" and t.get("direction") in ("forward", "backward"):
                stops[w.id] = t.get("direction")
            if h in ("traffic_signals", "crossing"):
                point = xy(loc)
                signal = h == "traffic_signals" or t.get("crossing") == "traffic_signals"
                tactile = {"no": 1, "yes": 2}.get(t.get("tactile_paving"), 0)
                paint = marking(t)
                insert(-1 if signal else -2, point, point, paint + tactile * 4, (w.id,))
                if paint >= 2 and t.get("crossing:island") != "yes":
                    marked[w.id] = tuple(round(v * 16384) for v in point)
            continue
        if (h == "footway" and t.get("footway") == "crossing"
                and marking(t) >= 2 and t.get("crossing:island") != "yes"
                and t.get("tunnel", "no") == "no" and t.get("bridge", "no") == "no"
                and t.get("access") not in ("no", "private") and t.get("foot") != "no"
                and t.get("layer", "0") == "0"):
            # Only a single, uninterrupted edge between two marked highway
            # points can carry paint across the middle. Separated crossings
            # and staggered safety islands deliberately keep individual axes.
            nodes = list(w.nodes)
            hits = [i for i, n in enumerate(nodes) if n.ref in marked]
            if len(hits) == 2 and hits[0] + 1 == hits[1]:
                a, b = (nodes[i].ref for i in hits)
                courses[a].add(b)
                courses[b].add(a)
            for i in hits:
                if i == 0 or i + 1 == len(nodes):
                    continue
                pts = nodes[i - 1:i + 2]
                if not all(p.location.valid() for p in pts):
                    continue
                a, b, c = (xy(p.location) for p in pts)
                dx, dz = b[0] - a[0], b[1] - a[1]
                ex, ez = c[0] - b[0], c[1] - b[1]
                u, v = math.hypot(dx, dz), math.hypot(ex, ez)
                if min(u, v) * 8832 < 1 or dx * ex + dz * ez < .965 * u * v:
                    continue
                angle = math.degrees(math.atan2(dz / u + ez / v, dx / u + ex / v))
                for_axes[nodes[i].ref].add(round(angle) % 180)
        if t.get("barrier") == "guard_rail":
            nodes = list(w.nodes)
            for a, b in zip(nodes, nodes[1:]):
                if not a.location.valid() or not b.location.valid():
                    continue
                start, end = xy(a.location), xy(b.location)
                x = math.floor((start[0] + end[0]) / 2)
                y = math.floor((start[1] + end[1]) / 2)
                name = f"{x}-{y}"
                if name in areas:
                    # Match wayside at its original 0.1 m precision. Do
                    # not add another rail beside an unmatched fence.
                    gates[name].append(tuple(round((p - o) * 8832, 1)
                                      for p, o in zip(start + end, (3504, 1736) * 2)))
        if not h:
            continue
        kind = KINDS.get(h.split("_link")[0])
        if not kind:
            continue
        if t.get("tunnel") == "yes":
            kind += 10
        info = detail(t)
        prev = None
        for n in w.nodes:
            if not n.location.valid():
                prev = None
                continue
            p = xy(n.location)
            if prev:
                stop = (int(stops.get(prev[1]) == "backward")
                        + 2 * int(stops.get(n.ref) == "forward"))
                insert(kind, prev[0], p, (*info, stop), (prev[1], n.ref))
            prev = (p, n.ref)
    axes = {ref: [next(iter(v))] for ref, v in for_axes.items() if len(v) == 1}
    for a, refs in courses.items():
        if len(refs) != 1:
            continue
        b = next(iter(refs))
        if len(courses[b]) != 1:
            continue
        dx, dz = (t - s for s, t in zip(marked[a], marked[b]))
        if 8 <= math.hypot(dx, dz) <= 39:
            axes[a] = [dx, dz]
    return candidates, split, gates, axes


def pack(source, destination):
    names = sorted(p.stem for p in Path("public/lanes").glob("*.bin"))
    candidates, split, gates, axes = collect(source, set(names))
    destination.mkdir(parents=True, exist_ok=True)
    stats = Counter()
    for tile in names:
        i, j = map(int, tile.split("-"))
        raw = gzip.decompress(Path("public/lanes", tile + ".bin").read_bytes())
        rows = json.loads(raw)
        keys = Counter(tuple(row[:5]) for row in rows)
        lines, markings, distinct = [], [], []
        for index, row in enumerate(rows):
            key = tuple(row[:5])
            item = candidates[tile].get(key)
            typ = "lines" if row[0] > 0 else "points"
            stats[typ] += 1
            if not item or keys[key] > 1:
                continue
            info, endpoints = item
            stats["matched_" + typ] += 1
            if row[0] < 0:
                if info:
                    axis = axes.get(endpoints[0], [])
                    markings.append([index, info, *axis])
                    if axis:
                        stats["paired_point" if len(axis) == 2 else "foot_axis"] += 1
                    stats["marking_" + str(info & 3)] += 1
                    if info >> 2:
                        stats["tactile_" + str(info >> 2)] += 1
                continue
            if any(info):
                data = list(info)
                while data and not data[-1]:
                    data.pop()
                lines.append([index, *data])
                if info[3] > 10:
                    stats["historical"] += 1
                stats["annotated"] += 1
                for label, field in zip(("left", "right", "width", "range",
                                         "stripe", "concrete", "layer", "reverse", "flow",
                                         "slabs", "stops"), info):
                    if field:
                        stats[label] += 1
            # Only retain identity where quantization collapsed distinct
            # nodes. This also handles coincident points across tile borders.
            ends = [ref if (i * 16384 + row[k], j * 16384 + row[k + 1]) in split
                    else 0 for k, ref in zip((1, 3), endpoints)]
            if any(ends):
                distinct.append([index, *ends])
                stats["separated"] += 1
        rails = []
        path = Path("public/wayside", tile + ".bin")
        if gates[tile] and path.exists():
            existing = Counter(tuple(r[1:]) for r in json.loads(gzip.decompress(path.read_bytes()))
                               if r[0] == "rail")
            for piece, n in Counter(gates[tile]).items():
                if n != 1 or existing[piece] != 1:
                    stats["unmatched_rail"] += 1
                    continue
                # Preserve the v2 format. Its 1/1024 unit is smaller
                # than a decimetre, so rounding back is unambiguous.
                origin = ((i - 3504) * 8832, (j - 1736) * 8832)
                rails.append([round((p - o) * 1024 / 69)
                              for p, o in zip(piece, origin * 2)])
        stats["rail_pieces"] += len(rails)
        if not (lines or markings or distinct or rails):
            continue
        packet = [2, hashlib.sha256(raw).hexdigest(), len(rows), lines, markings, distinct, rails]
        data = gzip.compress(json.dumps(packet, separators=(",", ":")).encode(), mtime=0)
        (destination / (tile + ".bin")).write_bytes(data)
        stats["tiles"] += 1
        stats["bytes"] += len(data)
    print(json.dumps(stats, sort_keys=True, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    pack(args.source, args.destination)
