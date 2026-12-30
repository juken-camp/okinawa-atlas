"""Check the three added search points and the two hospital sites offline."""
import json
import os
from pathlib import Path
import sys

os.environ.setdefault("OSMIUM_POOL_THREADS", "1")
import osmium

root = Path(__file__).resolve().parents[1]
points = json.loads((root / "destination-points.json").read_text())
expected = {
    1068016324: ("病院", "amenity", "hospital"),
    2782750789: ("会議場", "amenity", "conference_centre"),
    2002004163: ("観光", "natural", "cave_entrance"),
}


def inside(x, y, ring):
    assert ring[0] == ring[-1]
    return sum(1 for (a, b), (c, d) in zip(ring, ring[1:])
               if (b > y) != (d > y) and x < (c - a) * (y - b) / (d - b) + a) % 2


def check(path):
    def features(entity, ids):
        return osmium.FileProcessor(path, entity).with_filter(osmium.filter.IdFilter(list(ids)))

    # The old hospital's name:ja omits the "(旧)" in the primary name.
    records = [(r.tags["name"], [m.ref for m in r.members if m.type == "w" and m.role == "outer"])
               for r in features(osmium.osm.RELATION, [17656088])]
    (name, [previous]), = records
    assert name == "琉球大学病院 (旧)"
    current = 1343773726
    outlines = {}
    for way in features(osmium.osm.WAY, [previous, current]):
        if way.id == current:
            assert way.tags["name"] == "琉球大学病院" and way.tags["amenity"] == "hospital"
            assert way.tags["addr:city"] == "宜野湾市"
        outlines[way.id] = [n.ref for n in way.nodes]
    ids = {n for members in outlines.values() for n in members} | set(expected) | {1423932455}
    data = {n.id: (dict(n.tags), n.location.lon, n.location.lat)
            for n in features(osmium.osm.NODE, ids)}
    assert len(points) == len(expected) and {r["node"] for r in points} == set(expected)
    for row in points:
        tags, x, y = data[row["node"]]
        kind, key, value = expected[row["node"]]
        assert row["kind"] == kind and value in tags[key].split(";"), row
        assert tags["name"] == row["name"] and tags.get("access") not in ("private", "no"), row
        assert (x, y) == (row["lon"], row["lat"]), row
        if "addr:city" in tags:
            assert row["district"].split()[0] == tags["addr:city"], row

    former, x, y = data[1423932455]
    assert former["name"] == "琉球大学医学部附属病院" and (x, y) == (127.759857, 26.241892)
    landmarks = json.loads((root / "landmarks.json").read_text())
    hospital, = [row for row in landmarks if row[0] == "琉球大学病院" and row[3] == "health"]
    for ident, a, b in [(previous, x, y), (current, *hospital[1:3])]:
        ring = [data[n][1:] for n in outlines[ident]]
        assert inside(a, b, ring), ident
    print("PASS", len(points), "search points and both university hospital sites")


if __name__ == "__main__":
    check(sys.argv[1])
