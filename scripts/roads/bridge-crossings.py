"""Candidate xy crossings, not a count of distinct bridges.
Local QA only. Requires NumPy and Shapely 2. No survey of height implied.
"""
from collections import Counter
import gzip
import json
from pathlib import Path

import numpy as np
import shapely as sp


def roads():
    for filename in sorted(Path("public/lanes").glob("*.bin")):
        a, b = map(int, filename.stem.split("-"))
        ox, oy = (a-3504)*16384, (b-1736)*16384
        for row in json.loads(gzip.decompress(filename.read_bytes())):
            if len(row) < 5:
                continue
            kind, x, y, u, v = row[:5]
            if kind < 0 or kind > 10 or (x, y) == (u, v):
                continue
            yield (kind, x+ox, y+oy, u+ox, v+oy, row[5] if len(row) > 5 else 0)


rows = np.asarray(list(roads()))
# Test proper crossings, excluding shared endpoints and overlapping lines.
lines = sp.linestrings(rows[:, 1:5].reshape(-1, 2, 2))
bridge = np.flatnonzero(rows[:, 5] & 1)
i, j = sp.STRtree(lines).query(lines[bridge], predicate="crosses")
i = bridge[i]
both = (rows[j, 5] & 1) != 0
pairs = Counter((int(rows[a, 0]), int(rows[b, 0])) for a, b in zip(i, j))
print(json.dumps(dict(lines=len(rows), bridgeRows=len(bridge), hits=len(i),
                      both=int(both.sum()), one=int((~both).sum()),
                      common=pairs.most_common(9))))
