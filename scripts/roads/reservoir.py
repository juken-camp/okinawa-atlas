"""Bake the clearance inside Haneji reservoir under Matakina bridge.

Run from the repository root with NumPy and Shapely 2. OSM contributors,
ODbL 1.0. See public/roads/NOTICE.txt. Positions in a lane page and the
building array are 1/128 atlas units. Water/woods use a coarser grid.
Keep map features and land cover separate.
"""

import base64
import gzip
import json
from pathlib import Path

import numpy as np
import shapely as sh

tile = "3504-1733"
unit = 69 / 128
step = 16


def page(layer):
    src = Path("public", layer, tile + ".bin")
    return json.loads(gzip.decompress(src.read_bytes()))


def outline(ring, factor=4):
    return sh.Polygon(np.asarray(ring).reshape(-1, 2) * factor)


def usable_area():
    data = page("map")
    lanes = page("lanes")
    if lanes[4225] != [6, 10700, 14155, 10375, 13941, 1]:
        raise ValueError("review Matakina alignment")
    lake = outline(data["data"]["water"][14])
    if not lake.is_valid or not 880000 < lake.area * unit**2 < 882000:
        raise ValueError("review reservoir outline")
    near = []
    for i, row in enumerate(lanes):
        if i == 4225 or len(row) < 5 or row[0] < 0:
            continue
        way = sh.LineString(np.array(row[1:5]).reshape(2, 2))
        if way.distance(lake) < 100:
            near.append(way.buffer((11 + max(3, row[0] / 2)) / unit))
    for b in data["build"]:
        if len(b) < 7:
            continue
        ring = outline(b[1:], 1)
        if ring.distance(lake) < 100:
            near.append(ring.buffer(12 / unit))
    for b in data["data"]["wood"]:
        if len(b) < 6:
            continue
        ring = outline(b)
        if ring.distance(lake) < 30:
            near.append(ring.buffer(4 / unit))
    return lake.difference(sh.union_all(near))


def land_clearance(a, b, size):
    # A separate grid from ESA WorldCover 2021 (CC BY 4.0). Web Mercator
    # resampling is already part of the host data. The bridge itself can
    # appear as a built-up pixel (50) between two water pixels (80).
    raw = gzip.decompress(Path("public", "land", tile + ".bin").read_bytes())
    land = np.frombuffer(raw, dtype=np.uint8).reshape(1024, 1024)
    edge = 16
    z, x = np.indices((size + 2 * edge + 1, size + 2 * edge + 1))
    x += a - edge - 1
    z += b - edge - 1
    cover = land[z, x]
    open_water = (cover == 80) | (cover == 50)
    # Samples lie at raster corners. The nearest point of a closed
    # cell is one of its corners. Reserve every incident upland cell.
    corners = (open_water[:-1, :-1] & open_water[1:, :-1]
               & open_water[:-1, 1:] & open_water[1:, 1:])
    limits = np.full((size, size), 255, dtype=np.uint8)
    for i in range(-edge, edge + 1):
        for j in range(-edge, edge + 1):
            d = int(np.floor(2 * unit * step * np.hypot(i, j)))
            if d >= 255:
                continue
            r, c = j + edge, i + edge
            dry = ~corners[r:r + size, c:c + size]
            limits[dry] = np.minimum(limits[dry], d)
    return limits


def bake():
    # Clearance rounded down in half metres. The whole triangle must fit
    # inside this radius, including the offset from its grid sample.
    usable = usable_area()
    centre = np.array((10573, 14072))
    a, b = np.floor((centre - 750 / unit) / step).astype(int)
    size = int(np.ceil(1500 / unit / step)) + 2
    z, x = np.indices((size, size))
    x = (x + a) * step
    z = (z + b) * step
    field = np.zeros_like(x, dtype=np.uint8)
    ok = sh.contains_xy(usable, x, z) & (
        np.hypot(x - centre[0], z - centre[1]) * unit < 744
    )
    pts = sh.points(x[ok], z[ok])
    field[ok] = np.clip(np.floor(sh.distance(pts, usable.boundary) * unit * 2), 0, 255)
    payload = base64.b64encode(field.tobytes()).decode("ascii")
    limits = land_clearance(a, b, size)
    guard = base64.b64encode(limits.tobytes()).decode("ascii")
    packet = [1, 164171568, step, int(a), int(b), size, payload, guard]
    plain = json.dumps(packet, separators=(",", ":")).encode("ascii")
    dest = Path("public", "roads", "l1", tile + ".bin")
    dest.parent.mkdir(exist_ok=True)
    dest.write_bytes(gzip.compress(plain, compresslevel=9, mtime=0))
    print(dest, size, dest.stat().st_size)


if __name__ == "__main__":
    bake()
