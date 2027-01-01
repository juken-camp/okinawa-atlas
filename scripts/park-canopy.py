"""Fine crown locations from the WRI / Meta height grid.

Run from the project root. This processes only source rasters with hashes in
public/canopy/sources.json. A park or campus selects whole satellite blocks.
The file has no OSM coordinates, names or categories. At display time the
independent polygons, paths, water, buildings and street trees take priority.
See docs/street-scene.md for attribution, limits and the rebuild instructions.
"""

import argparse
from collections import defaultdict
import gzip
import hashlib
import json
from pathlib import Path
import runpy
import struct
import shutil
import urllib.request

import numpy as np
from osgeo import gdal
from scipy.ndimage import convolve, maximum_filter

BASELINE = runpy.run_path("scripts/island-canopy.py")
SOURCE = Path("public/canopy/sources.json")
PLAN = Path("public/street/green-spaces.bin")
SIDE = 128
HALO = 6
PAGE = 8192
SHEET = 65536
# Each street-space unit is an eighth of one raster pixel. The map origin is z12 tile 3504/1736.
WEST, NORTH = 3504 * PAGE, 1736 * PAGE
MAGIC = b"PC01"


def coverage():
    """Select 128x128 blocks. Raster processing itself is independent of land use."""
    plans = defaultdict(lambda: defaultdict(set))
    keys = set(BASELINE["KEYS"])
    for kind, _, *coords in json.loads(gzip.decompress(PLAN.read_bytes())):
        if kind not in (1, 2):
            continue
        points = np.cumsum(np.asarray(coords, dtype=np.int64).reshape(-1, 2), axis=0)
        x0, z0 = points.min(axis=0) // (8 * SIDE)
        x1, z1 = points.max(axis=0) // (8 * SIDE)
        for z in range(int(z0) * SIDE + NORTH, int(z1 + 1) * SIDE + NORTH, SIDE):
            for x in range(int(x0) * SIDE + WEST, int(x1 + 1) * SIDE + WEST, SIDE):
                i, j = x // PAGE, z // PAGE
                if f"{i}-{j}" in keys:
                    plans[BASELINE["key9"](i, j)][z].add(x)
    return plans


def digest(path):
    with path.open("rb") as fp:
        return hashlib.file_digest(fp, "sha256").hexdigest()


def checked(cache, name, expected):
    path = cache / (name + ".tif")
    if digest(path) != expected:
        raise ValueError(f"Unexpected source {path}")
    return gdal.Open(str(path))


def usable(cache, meta):
    x, y = BASELINE["limits"]()
    accepted = None
    for label, expected in meta["quality"].items():
        dataset = checked(cache, label, expected)
        values = dataset.ReadAsArray(x.start, y.start, x.stop - x.start, y.stop - y.start)
        if label == "clouds":
            keep = values == 0
        elif label == "p95":
            keep = (values >= 100) & (values <= 3600)
        else:
            raise ValueError(label)
        accepted = keep if accepted is None else accepted & keep
    return accepted


GAUSS = np.array([[1, 2, 1], [2, 4, 2], [1, 2, 1]], dtype=np.uint16)
ONES = np.ones((5, 5), dtype=np.uint8)
OFFSET = np.arange(-2, 3)


def peaks(values, origin_x, origin_y):
    """Separate small crowns from isolated pixels. Avoid the plateau bias
    of choosing the very first maximum on a long row of equally tall cells.
    Every accepted centre is an original source cell, not an added offset.
    """
    data = np.where(values <= 36, values, 0)
    if data.max() < 3:
        return ()
    mass = convolve(data, GAUSS, output=np.uint16, mode="constant")
    cover = convolve((data >= 2).astype(np.uint8), ONES, mode="constant")
    # Prioritise a supported crown top, then coverage and centre height.
    score = mass.astype(np.int32) * 1024 + cover * np.int32(32) + data
    eligible = (data >= 3) & (cover >= 9) & (mass >= 36)
    score[~eligible] = 0
    # Stable tie breaker over uniform tops; the same global pixel always wins.
    zi, xi = np.nonzero(eligible)
    distinct = score.astype(np.float64)
    distinct[zi, xi] += (
        ((xi + origin_x) * 73856093 ^ (zi + origin_y) * 19349663) % 104729
    ) / 104729
    winner = eligible & (maximum_filter(distinct, size=7) == distinct)
    z, x = np.nonzero(winner[HALO:-HALO, HALO:-HALO])
    if not len(x):
        return ()
    z += HALO
    x += HALO
    patch = data[z[:, None, None] + OFFSET[:, None], x[:, None, None] + OFFSET]
    top = np.partition(patch.reshape(len(z), 25), 22, axis=1)[:, 22]
    high = BASELINE["HEIGHT_CODE"][top]
    full = np.count_nonzero(patch * 2 >= np.maximum(top[:, None, None], 4), axis=(1, 2))
    # Compact crown density in the two bits below the height code.
    shape = (full >= 12).astype(np.uint8) + (full >= 18) + (full >= 23)
    return zip(x + origin_x, z + origin_y, high, shape)


def extract(cache, output, plans=None):
    gdal.UseExceptions()
    gdal.SetCacheMax(48 << 20)
    gdal.SetConfigOption("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
    meta = json.loads(SOURCE.read_bytes())
    if plans is None:
        plans = coverage()
    quality = usable(cache, meta)
    output.mkdir(parents=True, exist_ok=True)
    counts = {}
    for label, bands in sorted(plans.items()):
        source = checked(cache, label, meta["sheets"][label])
        values, guards = defaultdict(list), {}
        if source.RasterXSize != SHEET or source.RasterYSize != SHEET:
            raise ValueError(label)
        for z, columns in sorted(bands.items()):
            # Strips cover the whole TIFF width. Cache only the halo around
            # this horizontal band and do not borrow missing neighbour sheets.
            y0, y1 = max(0, z % SHEET - HALO), min(SHEET, z % SHEET + SIDE + HALO)
            x0, x1 = max(0, min(columns) % SHEET - HALO), min(SHEET, max(columns) % SHEET + SIDE + HALO)
            band = source.ReadAsArray(x0, y0, x1 - x0, y1 - y0)
            for x in sorted(columns):
                i, j = x // PAGE, z // PAGE
                if (i, j) not in guards:
                    guards[i, j] = BASELINE["guard"](i, j, quality)
                usable_cells = guards[i, j]
                a, b = x % SHEET - x0 - HALO, z % SHEET - y0 - HALO
                size = SIDE + 2 * HALO
                # Missing neighbours at the original 65,536-pixel boundary
                # affect only the halo. Leave the outside six lines to the
                # coarse fallback. Never pad missing data as clear ground.
                first, last = max(0, a), min(band.shape[1], a + size)
                top, bottom = max(0, b), min(band.shape[0], b + size)
                for u, v, h, shape in peaks(
                    band[top:bottom, first:last],
                    x - HALO + (first-a),
                    z - HALO + (top-b),
                ):
                    px, py = int(u % PAGE), int(v % PAGE)
                    if h >= 2 and usable_cells[py // 8, px // 8]:
                        values[i, j].append((py << 19) | (px << 6) | (int(h) << 2) | int(shape))
        print(label, len(bands), sum(map(len, values.values())), flush=True)
        for (i, j), page in sorted(values.items()):
            if len(set(v >> 6 for v in page)) != len(page):
                raise ValueError((i, j))
            page.sort()
            raw = struct.pack("<4sHHI", MAGIC, i, j, len(page))
            raw += np.asarray(page, dtype="<u4").tobytes()
            key = f"{i}-{j}"
            encoded = gzip.compress(raw, 6, mtime=0)
            (output / (key + ".bin")).write_bytes(encoded)
            counts[key] = (len(page), len(encoded), hashlib.sha256(raw).hexdigest())
    print("TOTAL", len(counts), sum(c[0] for c in counts.values()),
          sum(c[1] for c in counts.values()), max(c[1] for c in counts.values()))
    (output / "sources.json").write_text(json.dumps(counts, sort_keys=True, indent=2) + "\n")


def fetch(cache):
    # Retain the original source files locally for subsequent offline checks.
    cache.mkdir(parents=True, exist_ok=True)
    meta = json.loads(SOURCE.read_bytes())
    for group, base in [("sheets", BASELINE["WORLD"]+"chm/"), ("quality", BASELINE["STRIP"])]:
        for label, expected in meta[group].items():
            path = cache/(label+".tif")
            if path.exists():
                if digest(path) != expected:
                    raise ValueError(f"Unexpected source {path}")
                continue
            tmp = path.with_suffix(".part")
            with urllib.request.urlopen(base + path.name, timeout=180) as source, tmp.open("wb") as out:
                shutil.copyfileobj(source, out)
            if digest(tmp) != expected:
                raise ValueError(f"Updated source {label}. Review the new edition before rebuilding.")
            tmp.replace(path)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--sources", type=Path, required=True)
    p.add_argument("--dest", type=Path, required=True)
    p.add_argument("--fetch", action="store_true")
    args = p.parse_args()
    if args.fetch:
        fetch(args.sources)
    extract(args.sources, args.dest)
