"""Print the small upper-work catalogue. No route or elevation changes.

python3 scripts/roads/extradosed.py > drive/roads/extradosed.json

Lane coordinates are from the existing OpenStreetMap graph. Dimensions
are factual, from the 1998 and 2000 JPCI symposium proceedings, 569–570
and 691. The short span is at the start of the stored lane.
"""
import gzip
import json
from pathlib import Path

def straight(tile, index, way, endpoints, approach, **dimensions):
    data = Path("public/lanes") / (tile + ".bin")
    rows = json.loads(gzip.decompress(data.read_bytes()))
    row = rows[index]
    # The two outermost stay anchors are on this continuation. The
    # eight-metre lead is an estimate, not a surveyed chainage.
    assert rows[approach] == [6, 10748, 14188, *endpoints[:2]]
    assert sum(1 for r in rows if r[1:3] == endpoints[:2] or
               r[3:5] == endpoints[:2]) == 2
    assert row == [6, *endpoints, 1], (way, row)
    u, v = map(int, tile.split("-"))
    x, z = (u - 3504) * 16384, (v - 1736) * 16384
    a, b, c, d = endpoints
    return dict(way=way, line=[x+a, z+b, x+c, z+d], **dimensions)

items = [
    straight("3504-1733", 4225, 164171568, [10700, 14155, 10375, 13941], 2691,
             lead=8, mast=90, width=11.3, rise=26.4, inside=9.2,
             leg=2, depth=3, anchors=15, low=13.7, step=0.8,
             reach=30.5, pitch=4, length=200, standard=3.5, haunch=6,
             web=4.5, baseHalf=3.5, coreHalf=2.574, pierWidth=10.7,
             pierDepth=5.5, shaft=33.018),
]
print(json.dumps(items, separators=(",", ":")))
