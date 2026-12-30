from pathlib import Path
import json, hashlib, gzip
from measures import ROOT
from math import floor

manifest = json.load(open(ROOT / "scripts/plateau-audit.json"))


def iterate():
    for tile, p in manifest.items():
        x, y = map(int, tile.split("-"))
        raw = (ROOT / "public" / "blocks" / f"{tile}.bin").read_bytes()
        assert hashlib.sha256(raw).hexdigest() == p["sha256"], tile
        for row in json.loads(gzip.decompress(raw))[: p["rows"]]:
            h, *coords = row
            xs = coords[::2]
            ys = coords[1::2]
            tx = x * 8 + floor((min(xs) + max(xs)) / 4096)
            ty = y * 8 + floor((min(ys) + max(ys)) / 4096)
            yield x, y, h, coords, tx, ty
