"""Regenerate the Naha map overview from merged street footprints with a fixed building budget."""

import gzip, json, math
from pathlib import Path


def rank(b):
    ring = list(zip(b[1::2], b[2::2]))
    twice_area = abs(
        sum(x * ring[i - 1][1] - y * ring[i - 1][0] for i, (x, y) in enumerate(ring))
    )
    return twice_area * math.sqrt(b[0])


for key, budget in {
    "3500-1738": 7564,
    "3500-1739": 3228,
    "3501-1738": 13702,
    "3501-1739": 1848,
}.items():
    path = Path(f"public/map/{key}.bin")
    data = json.loads(gzip.decompress(path.read_bytes()))
    rows = json.load(gzip.open(f".geodata/blocks/{key}.bin"))
    data["build"] = sorted(rows, key=rank, reverse=True)[:budget]
    print(key, len(data["build"]), sum(len(b) // 2 for b in data["build"]))
    path.write_bytes(
        gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    )
