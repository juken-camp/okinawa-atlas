"""Downsample WRI/Meta's canopy height *estimates*, keeping the subcell
direction of a distinct crown. Not individual tree observations.

Run with Python 3, GDAL 3.10 and NumPy 2. The command defaults to an
offline audit. --build reads the public source, one sheet at a time.
No source imagery, school data, route geometry or user locations are input.
See docs/street-scene.md for provenance, accuracy and cloud caveats.
"""

from pathlib import Path
import argparse
from collections import defaultdict
from functools import cache
import gzip
from hashlib import sha256
import json
import math
import urllib.request
import numpy as np

BASE = "https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/"
WORLD = BASE + "alsgedi_global_v6_float/"
STRIP = BASE + "alsgedi_global_v6_float_epsg4326_v3_10deg/meta_chm_lat=30.0_lon=120.0_"
SIZE = 1024
KEYS = json.loads(Path("map-index.json").read_text())
HEIGHTS = np.array(
    [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 19, 23], dtype=np.uint8
)
HEIGHT_CODE = np.abs(np.arange(256)[:, None] - HEIGHTS).argmin(axis=1).astype(np.uint8)
# 4x4 subcell with coherent coverage. Heights below 2m include vegetation
# that should not produce large trees. Tall outliers cannot create a grove.
MIN_CROWN = 6


def key9(i, j):
    return "".join(str((i >> q & 1) + 2 * (j >> q & 1)) for q in range(11, 2, -1))


def spatial(key):
    i, j = map(int, key.split("-"))
    return key9(i, j), i, j


def height_cells(z, valid):
    """8x8 pixels -> byte. High nibble: height index. 2 bits: coverage.
    Last 2 bits place isolated crowns in the best 4x4 subcell, NW,NE,SW,SE.
    In continuous forest these bits are zero to avoid a false regular bias.
    """
    rows, cols = z.shape
    assert not rows % 8 and not cols % 8 and valid.shape == (rows // 8, cols // 8)
    # Select the most coherent quadrant, not the tallest single branch.
    patch = (
        z.reshape(rows // 8, 2, 4, cols // 8, 2, 4)
        .transpose(0, 3, 1, 4, 2, 5)
        .reshape(rows // 8, cols // 8, 4, 16)
    )
    n = np.count_nonzero(patch >= 2, axis=3).astype(np.uint8)
    counts = n.sum(axis=2, dtype=np.uint8)
    where = (
        n.astype(np.int16) * 512 + np.minimum(patch, 26).sum(axis=3, dtype=np.int16)
    ).argmax(axis=2)
    winner = np.take_along_axis(patch, where[:, :, None, None], axis=2)[:, :, 0]
    # Robust top of the crown, third tallest of 16 pixels. Discard very
    # high values that would not be credible in this dataset/landscape.
    top = np.partition(winner, 13, axis=2)[:, :, 13]
    good = valid & (n.max(axis=2) >= MIN_CROWN) & (top >= 2) & (top <= 36)
    density = (counts >= 14).astype(np.uint8) + (counts >= 29) + (counts >= 48)
    quadrant = np.where(counts >= 40, 0, where).astype(np.uint8)
    return np.where(
        good, (HEIGHT_CODE[top] << 4) | (density << 2) | quadrant, 0
    ).astype(np.uint8)


def fetch(label, url):
    from osgeo import gdal

    with urllib.request.urlopen(url, timeout=120) as r:
        content = r.read()
        if len(content) != int(r.headers.get("Content-Length", len(content))):
            raise RuntimeError("Incomplete TIFF " + url)
    name = "/vsimem/" + label + ".tif"
    gdal.FileFromMemBuffer(name, content)
    return name, sha256(content).hexdigest()


def quality(label):
    # The coarser WRI products are also georeferenced. The separate native
    # .msk legend is ambiguous for these sheets. Do not treat either value
    # of that mask as proof of clear weather.
    from osgeo import gdal

    name, digest = fetch(label, STRIP + label + ".tif")
    f = gdal.Open(name)
    if f.GetGeoTransform() != (120.0, 0.00025, 0.0, 30.0, 0.0, -0.00025):
        raise ValueError("quality grid")
    # Crop in geography. Only retain 10-degree grid pixels near the atlas.
    x, y = limits()
    sub = f.ReadAsArray(x.start, y.start, x.stop - x.start, y.stop - y.start)
    f = None
    gdal.Unlink(name)
    if label == "clouds":
        print(label, digest, "nonzero", int(np.count_nonzero(sub)), flush=True)
        return sub == 0, digest
    print(
        label,
        digest,
        "positive",
        int(np.count_nonzero((sub >= 100) & (sub < 65535))),
        flush=True,
    )
    return (sub >= 100) & (sub <= 3600), digest


def region(i, j):
    px = (np.arange(SIZE) + 0.5) / SIZE
    lon = (i + px) / 4096 * 360 - 180
    lat = np.rad2deg(np.arctan(np.sinh(math.pi * (1 - 2 * (j + px) / 4096))))
    return np.floor((lon - 120) * 4000).astype(int), np.floor((30 - lat) * 4000).astype(
        int
    )


@cache
def limits():
    arr = np.array([region(*spatial(key)[1:]) for key in KEYS])
    if arr.min() < 0 or arr.max() >= 40000:
        raise ValueError("outside quality region")
    return [slice(int(a.min()), int(a.max() + 1)) for a in arr.transpose(1, 0, 2)]


def guard(i, j, grid):
    x, y = region(i, j)
    sx, sy = limits()
    return grid[np.ix_(y - sy.start, x - sx.start)]


def source(sheet, ij, quality_grid, save):
    from osgeo import gdal

    name, digest = fetch(sheet, WORLD + "chm/" + sheet + ".tif")
    f = gdal.Open(name)
    x, y = ij[0]
    span = math.pi * 6378137 / 256
    transform = (
        (x // 8 - 256) * span,
        span / 65536,
        0.0,
        (256 - y // 8) * span,
        0.0,
        -span / 65536,
    )
    if (
        f.RasterXSize != 65536
        or f.RasterYSize != 65536
        or not np.allclose(f.GetGeoTransform(), transform, rtol=0, atol=1e-6)
    ):
        raise ValueError("height grid " + sheet)
    if (
        f.GetMetadataItem("UNITS") != "METERS"
        or f.GetRasterBand(1).DataType != gdal.GDT_Byte
    ):
        raise ValueError("unsupported units " + repr(f.GetMetadata()))
    # Strip-organised BigTIFF. Only inflate rows touching the site tiles,
    # then split each strip between the relevant 8.8km atlas cells.
    for j in sorted({j for i, j in ij}):
        cols = sorted(i for i, v in ij if v == j)
        left, right = min(cols) % 8, max(cols) % 8 + 1
        checks = {i: guard(i, j, quality_grid) for i in cols}
        out = {i: np.zeros((SIZE, SIZE), np.uint8) for i in cols}
        for first in range(0, SIZE, 64):
            data = f.ReadAsArray(
                left * 8192, (j % 8) * 8192 + first * 8, (right - left) * 8192, 512
            )
            for i in cols:
                offset = (i % 8 - left) * 8192
                interval = slice(first, first + 64)
                out[i][interval] = height_cells(
                    data[:, offset : offset + 8192], checks[i][interval]
                )
        for i in cols:
            save(f"{i}-{j}", out[i])
    f = None
    gdal.Unlink(name)
    print(sheet, digest, len(ij), "pages", flush=True)
    return digest


def build(folder, select):
    from osgeo import gdal

    gdal.UseExceptions()
    gdal.SetCacheMax(64 << 20)
    gdal.SetConfigOption("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
    folder.mkdir(parents=True, exist_ok=True)
    sheets = defaultdict(list)
    for key in KEYS:
        if select and key not in select:
            continue
        sheet, i, j = spatial(key)
        sheets[sheet].append((i, j))
    if not sheets:
        raise ValueError("No matching pages")
    # Test a populated neighbourhood before processing the smaller islands.
    record = {"quality": {}, "sheets": {}, "tiles": {}}

    def save(key, out):
        raw = out.tobytes()
        n = int(np.count_nonzero(out))
        content = gzip.compress(raw, 6, mtime=0)
        print(key, n, len(content), flush=True)
        record["tiles"][key] = [n, sha256(raw).hexdigest()]
        (folder / (key + ".bin")).write_bytes(content)

    mask, d1 = quality("clouds")
    height, d2 = quality("p95")
    record["quality"] = {"clouds": d1, "p95": d2}
    allowed = mask & height
    for sheet, ij in sorted(sheets.items(), key=lambda e: e[0] != "132132103"):
        record["sheets"][sheet] = source(sheet, ij, allowed, save)
    (folder / "sources.json").write_text(
        json.dumps(record, sort_keys=True, indent=2) + "\n"
    )
    return sorted(record["tiles"])


def audit(folder, keys):
    meta = json.loads((folder / "sources.json").read_text())
    total, active, max_bytes = 0, 0, 0
    if set(keys) != set(meta["tiles"]):
        raise ValueError("page index")
    for key in keys:
        blob = (folder / (key + ".bin")).read_bytes()
        total += len(blob)
        max_bytes = max(max_bytes, len(blob))
        raw = gzip.decompress(blob)
        assert len(raw) == SIZE**2
        data = np.frombuffer(raw, dtype=np.uint8)
        assert not np.any((data > 0) & (data < 16))
        n = int(np.count_nonzero(data))
        assert [n, sha256(raw).hexdigest()] == meta["tiles"][key]
        active += n
        assert spatial(key)[0] in meta["sheets"]
    print(
        "Verified",
        len(keys),
        "tiles",
        active,
        "active cells",
        total,
        "bytes",
        max_bytes,
        "largest",
    )


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--build", action="store_true")
    cli.add_argument("--dir", type=Path, default=Path("public/canopy"))
    cli.add_argument("--tile", action="append")
    args = cli.parse_args()
    if args.tile and (
        not args.build or args.dir.resolve() == Path("public/canopy").resolve()
    ):
        cli.error("Choose --build --dir <scratch folder> to sample individual tiles.")
    keys = build(args.dir, args.tile) if args.build else KEYS
    audit(args.dir, keys)
