"""県内の遠景用に地理院標高と ESA WorldCover 2021 を同じ投影で集約。

python scripts/distant-land.py /path/to/walk-elevation-cache [output]
キャッシュは scripts/walk-elevation.py と共通。地図の通行判定、勾配、建物の高さは変更しない。
"""

from pathlib import Path
import numpy as np
from PIL import Image
import sys, struct, gzip, json

cache = Path(sys.argv[1])
dest = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("public/street")
dest.mkdir(parents=True, exist_ok=True)
assert cache.is_dir()
tiles = json.loads(Path("tiles.json").read_text())
source = Path("public/land")
seen = set()


def decode(path):
    with Image.open(path) as im:
        assert im.size == (256, 256)
        a = np.asarray(im.convert("RGB"), dtype=np.int32)
    v = (a[:, :, 0] << 16) + (a[:, :, 1] << 8) + a[:, :, 2]
    v[v > 2**23] -= 2**24
    return np.where(v == 2**23, np.nan, v / 100)


def dem(i, j):
    # One 32 by 32 block of samples on the atlas grid. A missing DEM
    # sample is not evidence of ocean or a building-free area.
    h = np.full((256, 256), np.nan)
    for mode in ("", "dem5a_png-", "dem5b_png-", "dem5c_png-"):
        if np.isfinite(h).all():
            break
        file = cache / f"{mode}{i}-{j}.png"
        if not file.exists():
            continue
        seen.add(file)
        h = np.where(np.isfinite(h), h, decode(file))
    n = np.sum(np.isfinite(h).reshape(32, 8, 32, 8), axis=(1, 3))
    weighted = np.nansum(h.reshape(32, 8, 32, 8), axis=(1, 3)) / np.maximum(1, n)
    return np.where(n >= 14, np.clip(np.rint(2 * weighted), 0, 2046), 2047).astype(
        "<u2"
    )


def field(code):
    count = code.reshape(128, 8, 128, 8).sum(axis=(1, 3))
    return np.rint(count * 3 / 64).astype("<u2")


def cell(file, i, j):
    land = np.frombuffer(gzip.decompress(file.read_bytes()), dtype="u1").reshape(
        1024, 1024
    )
    # Ten-metre classes averaged over ~69 metres. 11 bits for the
    # height above sea level at half-metre intervals, 2047 for a gap.
    tile = np.empty((128, 128), dtype="<u2")
    for u in range(4):
        for v in range(4):
            tile[32 * v : 32 * (v + 1), 32 * u : 32 * (u + 1)] = dem(
                i * 4 + u, j * 4 + v
            )
    tile |= (field(land == 80) >= 2).astype("<u2") << 11
    tile |= field((land == 10) | (land == 95)) << 12
    tile |= field(land == 50) << 14
    return tile


for k, (x, y, w, h) in enumerate(tiles):
    chunks = []
    survey = 0
    for file in sorted(source.glob("*.bin")):
        i, j = map(int, file.stem.split("-"))
        if not (2 * x <= i < 2 * x + w // 128 and 2 * y <= j < 2 * y + h // 128):
            continue
        tile = cell(file, i, j)
        survey += np.count_nonzero((tile & 2047) != 2047)
        chunks.append(struct.pack("<HH", i, j) + tile.tobytes())
    assert survey > 0
    data = gzip.compress(
        struct.pack("<4sHH", b"OKH1", k, len(chunks)) + b"".join(chunks), mtime=0
    )
    (dest / f"landscape-{k}.bin").write_bytes(data)
    print(k, len(chunks), survey, len(data), flush=True)
print(len(seen), "source DEM files")
