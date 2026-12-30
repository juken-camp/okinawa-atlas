"""Documented straight Langer spans on existing lane edges.

python3 scripts/roads/through-arch.py > drive/roads/through-arch.json

Kadena's 2025 maintenance plan, PDF page 4, and the Japan Bridge
Association yearbook, entry 11281. North to south: short plate girder,
then the 75.4 m Langer span. The bearing setback and rise are estimates.
The axis comes from the existing OpenStreetMap lane page (ODbL).
"""
import gzip
import json
from pathlib import Path


def straight(tile, index, way, edge, **design):
    rows = json.loads(gzip.decompress(Path("public/lanes", tile + ".bin").read_bytes()))
    assert rows[index] == edge
    kind, a, b, c, d, bits = edge
    assert (kind, bits) == (6, 65)
    for xy in [edge[1:3], edge[3:5]]:
        assert sum(1 for r in rows if r[1:3] == xy or r[3:5] == xy) == 2
    u, v = map(int, tile.split("-"))
    x, z = (u - 3504) * 16384, (v - 1736) * 16384
    return dict(way=way, line=[x + a, z + b, x + c, z + d], **design)


items = [
    straight("3501-1736", 3848, 170432613, [6, 8045, 13888, 8058, 14057, 65],
             length=93, width=12.8, start=17, span=75.4, rise=11.3, bays=10),
]
print(json.dumps(items, separators=(",", ":")))
