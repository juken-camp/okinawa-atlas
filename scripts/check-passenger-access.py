"""Offline check of the public entrance catalogue against its OSM extract.

Run with pyosmium and the same Kyushu snapshot that supplied the roads.
This checks labelled features and locations, not live passenger operations.
"""

import json
import os
from pathlib import Path
import sys

os.environ.setdefault("OSMIUM_POOL_THREADS", "1")
import osmium


def main(pbf):
    rows = json.loads((Path(__file__).resolve().parents[1] / "passenger-points.json").read_text())

    def features(entity, ids):
        return osmium.FileProcessor(pbf, entity).with_filter(osmium.filter.IdFilter(list(ids)))

    way_ids = {r["way"] for r in rows if "way" in r}
    relation_ids = {r["relation"] for r in rows if "relation" in r}
    ways = {w.id: (dict(w.tags), [n.ref for n in w.nodes])
            for w in features(osmium.osm.WAY, way_ids)}
    relations = {r.id: {m.ref for m in r.members if m.type == "n"}
                 for r in features(osmium.osm.RELATION, relation_ids)}
    node_ids = {r["node"] for r in rows}
    assert len(node_ids) == len(rows)
    for _, members in ways.values():
        node_ids.update(members)
    nodes = {n.id: (dict(n.tags), n.location.lon, n.location.lat)
             for n in features(osmium.osm.NODE, node_ids)}

    for row in rows:
        ref = row["node"]
        tags, x, y = nodes[ref]
        assert abs(x - row["lon"]) < 0.00000051 and abs(y - row["lat"]) < 0.00000051, row
        assert tags.get("access") not in ("private", "no"), row
        if "relation" in row:
            assert ref in relations[row["relation"]], row
        if "way" in row:
            parent, members = ways[row["way"]]
            assert parent.get("access") not in ("private", "no"), row
            if row["at"] == "とまりん":
                assert parent.get("name") == "とまりん" and members[0] == members[-1], row
                # The ticket office is a POI inside the terminal polygon.
                edges = zip(members, members[1:])
                crossings = 0
                for a, b in edges:
                    (_, x1, y1), (_, x2, y2) = nodes[a], nodes[b]
                    if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
                        crossings += 1
                assert crossings % 2, row
            else:
                assert ref in members, row
            if row.get("walk"):
                assert parent["highway"] in ("footway", "pedestrian") and parent["bridge"] == "yes", row
        if row.get("kind") == "通路":
            assert row.get("walk") and "way" in row, row
        elif row.get("kind") == "港":
            assert tags.get("amenity") == "ferry_terminal" or tags.get("shop") == "ticket", row
        else:
            assert tags.get("entrance") in ("yes", "main") or tags.get("railway") == "subway_entrance", row
            if row["at"] == "那覇空港":
                assert tags.get("ref") in row["alias"] or (tags.get("ref") == "F3-11" and "3F-11" in row["alias"]), row
            if row["at"] == "美栄橋駅":
                assert tags["name"] == row["label"], row
    print("PASS", len(rows), "passenger points,", len(ways), "ways,", len(relations), "relations")


if __name__ == "__main__":
    main(sys.argv[1])
