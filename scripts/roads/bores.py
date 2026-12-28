"""Create t1 pages for simple, long road tunnels and grade cross-checks.

Python 3.12 + Pillow. --fetch-gsi opts into offline DEM lookups. No raw
tiles in output. Sources and limitations in docs/roads/TUNNELS.md.
"""
import argparse
import collections
import gzip
import hashlib
import json
import math
from pathlib import Path
import statistics
import subprocess
from PIL import Image

parser = argparse.ArgumentParser()
parser.add_argument("cache", type=Path)
parser.add_argument("out", type=Path)
parser.add_argument("--fetch-gsi", action="store_true")
args = parser.parse_args()
args.cache.mkdir(exist_ok=True, parents=True)
args.out.mkdir(exist_ok=True, parents=True)
tiles = {}
# In the base coordinate grid, a unit is 1 / 128 of a scene unit.
SCALE = 256 * 2048
LEFT, TOP = 1752 * 256, 868 * 256


def metres(a, b):
    """Correct the Mercator scale at the midpoint."""
    y = ((a[1] + b[1]) / 256 + TOP) / SCALE
    return (math.dist(a, b) / 128 * 40075017 / SCALE
            / math.cosh(math.pi * (1 - 2 * y)))


def dem(mode, zoom, x, y):
    key = mode, zoom, x, y
    if key in tiles:
        return tiles[key]
    name = "%s_%d_%d_%d.png" % key
    dest = args.cache / name
    if not dest.exists():
        if not args.fetch_gsi:
            raise FileNotFoundError(name)
        url = "https://cyberjapandata.gsi.go.jp/xyz/%s/%d/%d/%d.png" % key
        res = subprocess.run(["curl", "-sS", "--compressed", "--max-time", "40",
                              "-w", "%{http_code}", url],
                             stdout=subprocess.PIPE, check=True).stdout
        if res[-3:] not in (b"200", b"404", b"410"):
            raise ValueError((name, res[-3:]))
        data = res[:-3] if res[-3:] == b"200" else b""
        if data and not data.startswith(b"\x89PNG"):
            raise ValueError(name)
        dest.write_bytes(data)
    pic = None
    if dest.stat().st_size:
        with Image.open(dest) as im:
            if im.size != (256, 256):
                raise ValueError(name)
            pic = im.convert("RGB")
    tiles[key] = pic
    return pic


def sample(point, mode, zoom):
    # Pixel centres. Signed centimetres, 0x800000 is a void.
    x, y = ((v / 128 + d) * (2 ** (zoom - 11)) - .5
            for v, d in zip(point, (LEFT, TOP)))
    weight = total = 0
    for u in (int(x), int(x) + 1):
        for v in (int(y), int(y) + 1):
            w = (1 - abs(u - x)) * (1 - abs(v - y))
            if w < 1e-8:
                continue
            im = dem(mode, zoom, u // 256, v // 256)
            if im is None:
                continue
            r, g, b = im.getpixel((u % 256, v % 256))
            z = r * 65536 + g * 256 + b
            if z == 8388608:
                continue
            total += w * (z - (16777216 if z > 8388608 else 0)) * .01
            weight += w
    if weight >= .55:
        return round(total / weight, 2)


def elevation(points):
    if len(points) < 2:
        return None
    # 5 m lidar, photogrammetry, then 10 m contour-derived data.
    for k, mode in enumerate(["dem5a_png", "dem5b_png", "dem5c_png", "dem_png"]):
        z = [sample(p, mode, 14 if k == 3 else 15) for p in points]
        valid = [v for v in z if v is not None]
        if len(valid) >= 2:
            control = [(m, v) for m, v in zip((10, 21, 33), z)
                       if v is not None]
            (a, u), (b, v) = control[0], control[-1]
            return [round(statistics.median(valid), 1), k + 1,
                    round(max(valid) - min(valid), 1),
                    round(100 * (v - u) / (b - a), 2)]


def turn(a, b, c):
    x, z = b[0] - a[0], b[1] - a[1]
    u, v = c[0] - b[0], c[1] - b[1]
    return (x * u + z * v) / (math.hypot(x, z) * math.hypot(u, v))


def steps(a, b, kind):
    """10, 21 and 33 m OUTSIDE a portal on its actual approach, if present."""
    targets = [10, 21, 33]
    out = []
    walked = 0
    for _ in range(15):
        options = [(turn(a, b, c) - (.2 if kind != road else 0), c, road)
                   for c, road in adjacent.get(b, ()) if c != a]
        if not options:
            break
        score, c, road = max(options)
        if score < .5 or road != kind and len(options) > 1:
            break
        length = metres(b, c)
        while targets and targets[0] <= walked + length:
            q = (targets.pop(0) - walked) / length
            out.append(tuple(u + q * (v - u) for u, v in zip(b, c)))
        if not targets:
            break
        walked += length
        a, b = b, c
    return out


def lanes():
    for file in sorted(Path("public/lanes").glob("*.bin")):
        i, j = map(int, file.stem.split("-"))
        x, z = (i - 3504) * 16384, (j - 1736) * 16384
        data = gzip.decompress(file.read_bytes())
        rows = json.loads(data)
        pages[file.stem] = [1, hashlib.sha256(data).hexdigest(), len(rows), []]
        for ix, row in enumerate(rows):
            if row[0] <= 0 or len(row) < 5:
                continue
            k, a, b, u, v = row[:5]
            if a != u or b != v:
                yield file.stem, ix, k, (x + a, z + b), (x + u, z + v)


pages = {}
adjacent = collections.defaultdict(list)
bore = collections.defaultdict(list)
for key, i, k, a, b in lanes():
    if k > 10:
        bore[a].append((b, key, i, k))
        bore[b].append((a, key, i, k))

# Keep only non-tunnel rows near a mouth, by exact endpoints.
boundary = {p for p in bore if len(bore[p]) == 1}
near = {(x // 128 + dx, z // 128 + dz) for x, z in boundary
        for dx in (-1, 0, 1) for dz in (-1, 0, 1)}
for key, i, k, a, b in lanes():
    if k <= 10 and ((a[0] // 128, a[1] // 128) in near
                    or (b[0] // 128, b[1] // 128) in near):
        adjacent[a].append((b, k))
        adjacent[b].append((a, k))


def out_of_scope(point):
    # The base export also includes roads on Yoron (Kagoshima).
    x, z = point
    lon = (LEFT + x / 128) * 360 / SCALE - 180
    lat = math.degrees(math.atan(math.sinh(
        math.pi * (1 - 2 * (TOP + z / 128) / SCALE))))
    return 128.34 < lon < 128.50 and 26.98 < lat < 27.12


seen = set()
count = n_links = 0
for first in sorted(boundary):
    if first in seen or not adjacent.get(first) or out_of_scope(first):
        continue
    pairs = collections.defaultdict(list)
    line = [[*first, 0]]
    dist = 0
    start = first
    prev = None
    order = []
    while start not in seen:
        seen.add(start)
        available = [e for e in bore[start] if e[0] != prev]
        if len(available) != 1:
            break
        end, tile, index, k = available[0]
        pairs[tile].append([index, len(line) - 1])
        order.append(k - 10)
        dist += metres(start, end)
        line.append([*end, round(dist, 2)])
        prev, start = start, end
    if (not order or start not in boundary or not adjacent.get(start)
            or min(order) < 5 or dist < 65 or len(line) > 100
            or any(len(bore[tuple(p[:2])]) != 2 for p in line[1:-1])):
        continue
    if any(px[2] >= py[2] for px, py in zip(line, line[1:])):
        raise ValueError(line)
    h = []
    for j, s, tag in [(0, 1, order[0]), (-1, -2, order[-1])]:
        a = tuple(line[j][:2])
        b = tuple(line[s][:2])
        h.append(elevation(steps(b, a, tag)))
    count += 1
    n_links += len(order)
    for tile, refs in pairs.items():
        pages[tile][3].append(dict(rows=refs, line=line, terrain=h))
    print(count, line[0][:2], line[-1][:2], round(dist), len(order), h, flush=True)

total = files = 0
for tile, page in sorted(pages.items()):
    if not page[3]:
        continue
    out = gzip.compress(json.dumps(page, separators=(",", ":")).encode(), mtime=0)
    (args.out / (tile + ".bin")).write_bytes(out)
    files += 1
    total += len(out)
print(count, "chains,", n_links, "edges,", files, "tiles,", total, "bytes")
