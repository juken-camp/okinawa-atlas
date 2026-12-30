"""Collect anonymous closed building outlines with an explicit height or floor count.
Run against the pinned kyushu.osm.pbf. Keep no addresses, users or names.
"""

import sys, os, json, re, gzip, collections
from pathlib import Path

os.environ.setdefault("OSMIUM_POOL_THREADS", "1")
import osmium

src = sys.argv[1]
pool = osmium.io.ThreadPool(1, 8)


def scan(kind, filter):
    return osmium.FileProcessor(src, kind, thread_pool=pool).with_filter(filter)


def height(s):
    m = re.fullmatch(
        r"\s*(\d{1,3}(?:\.\d+)?)\s*(?:m|meters?|metres?)?\s*", s or "", re.I
    )
    if m and 2 <= float(m[1]) <= 250:
        return float(m[1])


def levels(s):
    if re.fullmatch(r"(?:[1-9]|[1-5][0-9]|60)(?:\.0)?", s or ""):
        return int(float(s))


ways = []
nodes = set()
unsupported = collections.Counter()
for w in scan(osmium.osm.WAY, osmium.filter.KeyFilter("height", "building:levels")):
    t = w.tags
    b = t.get("building")
    if (
        not b
        or b
        in (
            "construction",
            "ruins",
            "no",
            "demolished",
            "roof",
            "collapsed",
            "bridge",
            "greenhouse",
            "grandstand",
            "stadium",
            "tank",
            "shed",
            "carport",
            "canopy",
        )
        or t.get("building:part") not in (None, "no")
        or t.get("demolished")
        or t.get("construction")
        or t.get("min_height") not in (None, "0", "0.0")
        or t.get("building:min_level") not in (None, "0")
    ):
        continue
    h = height(t.get("height"))
    n = levels(t.get("building:levels"))
    if not (h or n):
        continue
    if not w.is_closed() or len(w.nodes) < 4 or len(w.nodes) > 500:
        continue
    refs = [p.ref for p in w.nodes]
    ways.append((w.id, h, n, b, refs))
    nodes.update(refs)
print(
    "Tagged Kyushu whole buildings", len(ways), "nodes to match", len(nodes), flush=True
)
pos = {}
for n in scan(osmium.osm.NODE, osmium.filter.IdFilter(nodes)):
    if 123.4 <= n.location.lon <= 128.6 and 24.1 <= n.location.lat <= 26.99:
        pos[n.id] = (n.location.lon, n.location.lat)
items = []
for i, h, n, b, refs in ways:
    if all(a in pos for a in refs):
        items.append((i, h, n, b, [pos[a] for a in refs]))
print(
    "Candidate Okinawa ways",
    len(items),
    "height",
    sum(bool(row[1]) for row in items),
    "levels",
    sum(bool(row[2]) for row in items),
    flush=True,
)
Path("osm-tags.json.gz").write_bytes(
    gzip.compress(
        json.dumps(items, separators=(",", ":")).encode(), compresslevel=2, mtime=0
    )
)
