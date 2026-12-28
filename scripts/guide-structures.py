"""Named bridges, tunnels and local route names for the street commentary.

python scripts/guide-structures.py /path/to/kyushu.osm.pbf
Requires pyosmium and shapely 2.x. Data © OpenStreetMap contributors, ODbL.
Never used to draw, position or classify the carriageway or calculate a route.
"""

import gzip
import json
from pathlib import Path
import re
import sys
import osmium as osm
from shapely import Polygon, LineString, union_all, prepare


def plain(value):
    # Do not overlay multiple semicolon-separated names. Japanese tags take
    # priority over bilingual labels and transliterations.
    value = re.sub(r"\s*[(（][a-zA-Z][^）)]*[）)]$", "", value.split(";")[0].strip())
    return value if 1 < len(value) <= 35 else ""


def pick(t):
    bridge = t.get("bridge", "no") != "no"
    tunnel = t.get("tunnel") == "yes"
    if not (bridge or tunnel):
        return None
    key = "bridge" if bridge else "tunnel"
    name = plain(t.get("name:ja") or t.get("name", ""))
    structure = plain(t.get(key + ":name:ja") or t.get(key + ":name", ""))
    if not structure and name.endswith(
        ("大橋", "橋", "歩道橋") if bridge else ("トンネル", "隧道")
    ):
        structure = name
    if structure:
        return key, structure
    # An alternative street name, e.g. 糸満道路, does not name a bridge.
    alternate = plain(t.get("alt_name:ja") or t.get("alt_name", ""))
    if (
        alternate
        and alternate != name
        and alternate.endswith(("道路", "バイパス", "通り", "線"))
    ):
        return "alias", alternate


def compile_labels(pbf):
    with gzip.open("public/districts.bin") as data:
        # Town polygons often stop at the seawall. Include the short distance
        # offshore, only to filter the source region, never to assign addresses.
        area = union_all(
            [Polygon(r[0], r[1:]).buffer(0.017) for _, _, r in json.load(data)]
        )
    prepare(area)
    result = {"bridge": [], "tunnel": [], "alias": []}
    source = osm.FileProcessor(pbf, osm.osm.NODE | osm.osm.WAY).with_locations(
        "sparse_mem_array"
    )
    for w in source.with_filter(osm.filter.KeyFilter("bridge", "tunnel")):
        if not w.is_way() or len(w.nodes) < 2 or "highway" not in w.tags:
            continue
        if not w.nodes[0].location.valid() or w.nodes[0].lat > 28:
            continue
        label = pick(dict(w.tags))
        if not label or not all(n.location.valid() for n in w.nodes):
            continue
        path = [(n.lon, n.lat) for n in w.nodes]
        if not area.intersects(LineString(path)):
            continue
        key, title = label
        result[key].append([title, [round(d * 1_000_000) for xy in path for d in xy]])
    for key, records in result.items():
        records.sort()
        print(key, len(records), "segments,", len({s for s, _ in records}), "names")
    return result


if __name__ == "__main__":
    output = Path(sys.argv[2] if len(sys.argv) > 2 else "public/guide-structures.bin")
    result = compile_labels(sys.argv[1])
    assert len(result["bridge"]) > 200 and len(result["tunnel"]) > 20
    payload = json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode()
    output.write_bytes(gzip.compress(payload, mtime=0))
