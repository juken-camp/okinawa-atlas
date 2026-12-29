"""Choose a fixed GSI supplement by lot coverage across map districts.
Used offline only, after the map and frontage layers. Files shared with the
main aerial map are read from public/ortho. Never request a driver's position.
"""

from collections import Counter
from functools import lru_cache
from hashlib import sha256
from PIL import Image
import numpy as np
import shapely as sh
import argparse, gzip, json, math
from pathlib import Path
from roof_photos import fetch
from shapely import Polygon, box


def footprints():
    for p in sorted(Path("public/frontage").glob("*.bin")):
        x, z = map(int, p.stem.split("-"))
        for k, ring in enumerate(json.loads(gzip.decompress(p.read_bytes()))[3]):
            pts = [
                (x * 16384 + a, z * 16384 + b) for a, b in zip(ring[::2], ring[1::2])
            ]
            yield p.stem, k, Polygon(pts).buffer(0)


def supplement():
    current = set(json.load(open("ortho.json")))
    scores = Counter()
    large = set()
    districts = {}
    for key, _, polygon in footprints():
        if polygon.area < 310 / (69 / 128) ** 2:
            continue
        a, b, c, d = [math.floor(x / 512) for x in polygon.bounds]
        for x in range(a, c + 1):
            for y in range(b, d + 1):
                tile = f"17/{x}/{y}"
                if tile in current:
                    continue
                if all(
                    f"18/{x*2+i}/{y*2+j}" in current for i in [0, 1] for j in [0, 1]
                ):
                    continue
                overlap = (
                    box(x * 512, y * 512, (x + 1) * 512, (y + 1) * 512)
                    .intersection(polygon)
                    .area
                    * (69 / 128) ** 2
                )
                if overlap < 100:
                    continue
                if polygon.area * (69 / 128) ** 2 >= 8500 and overlap > 200:
                    large.add(tile)
                scores[tile] += round(overlap)
                districts[tile] = key
    # Rank by covered area and include outlying districts in the first pass.
    # Put a fixed budget on the optional supplement and keep raw imagery
    # out of the drive payload.
    result = {}
    seen = set()
    for tile, weight in scores.most_common():
        if districts[tile] not in seen:
            seen.add(districts[tile])
            result[tile] = weight
    for tile, weight in scores.most_common():
        if len(result) >= 360:
            break
        result[tile] = weight
    # Do not truncate a large car park at a tile boundary.
    for tile in large:
        result[tile] = scores[tile]
    return dict(sorted(result.items()))


class Cover:
    # Work at z17, with a 2x2 average of any local z18 tiles filling holes.
    # Pixel centres and lot boundaries use the same Web Mercator origin.
    step = 69 / 64

    def __init__(self, cache):
        self.cache = Path(cache)
        self.extra = json.load(open(self.cache / "photos.json"))
        self.available = set(json.load(open("ortho.json")))
        if set(self.extra) != set(supplement()):
            raise ValueError("missing or stale parking photo supplement")
        self.used = {}

    @lru_cache(maxsize=32)
    def image(self, k):
        p = (self.cache if k in self.extra else Path("public/ortho")) / (k + ".jpg")
        digest = sha256(p.read_bytes()).hexdigest()
        if k in self.extra and self.extra[k] != digest:
            raise ValueError(k)
        self.used[k] = digest
        with Image.open(p) as im:
            if im.size != (256, 256) or im.format != "JPEG":
                raise ValueError(k)
            return np.asarray(im.convert("RGB"), dtype=np.int16)

    @lru_cache(maxsize=32)
    def tile(self, x, y):
        tx, tz = x + 3504 * 32, y + 1736 * 32
        tile = f"17/{tx}/{tz}"
        if tile in self.available or tile in self.extra:
            return self.image(tile)
        fallback = None
        for i in range(2):
            for j in range(2):
                k = f"18/{tx*2+i}/{tz*2+j}"
                if k not in self.available:
                    continue
                if fallback is None:
                    fallback = np.zeros((256, 256, 3), np.int16)
                v = self.image(k)
                fallback[j * 128 : (j + 1) * 128, i * 128 : (i + 1) * 128] = (
                    v[::2, ::2] + v[1::2, ::2] + v[::2, 1::2] + v[1::2, 1::2]
                ) // 4
        return fallback

    def green(self, poly):
        a, b, c, d = poly.bounds
        u, v = math.floor(a / self.step), math.floor(b / self.step)
        r, s = math.ceil(c / self.step), math.ceil(d / self.step)
        if (r - u) * (s - v) > 1200000:
            raise ValueError("unusually large lot")
        img = None
        for x in range(u // 256, (r - 1) // 256 + 1):
            for z in range(v // 256, (s - 1) // 256 + 1):
                tile = self.tile(x, z)
                if tile is None:
                    continue
                if img is None:
                    img = np.zeros((s - v, r - u, 3), np.int16)
                l, t = max(u, x * 256), max(v, z * 256)
                m, n = min(r, x * 256 + 256), min(s, z * 256 + 256)
                img[t - v : n - v, l - u : m - u] = tile[
                    t - z * 256 : n - z * 256, l - x * 256 : m - x * 256
                ]
        if img is None:
            return
        # Reject isolated green pixels and blue-green roofs. This is only
        # spectral evidence of a planted patch, never a surveyed tree.
        red, g, blue = np.moveaxis(img, 2, 0)
        bright = (g > 28) & (g < 189)
        green = bright & (g >= red + 3) & (g > blue + 8) & (2 * g - red - blue > 23)
        if np.count_nonzero(green) < 8:
            return
        X = (np.arange(u, r) + 0.5) * self.step
        Z = (np.arange(v, s) + 0.5) * self.step
        green &= sh.contains_xy(poly, X[None, :], Z[:, None])
        buf = np.pad(green, 3).cumsum(0).cumsum(1)

        def window(n):
            w = 2 * n + 1
            a = buf[2 - n : 3 - n + s - v + 2 * n, 2 - n : 3 - n + r - u + 2 * n]
            return a[w:, w:] + a[:-w, :-w] - a[w:, :-w] - a[:-w, w:]

        local = window(1)
        area = window(2)
        j, i = np.nonzero(green & (local >= 5) & (area >= 9))
        if i.size == 0:
            return
        return X[i], Z[j], area[j, i], g[j, i]

    def dividers(self, spaces, safe, data):
        """Short edges of two facing rectangles can indicate a narrow island.
        Require nearby green texture and clearance for a trunk after rounding.
        The crown can overhang a bay. No stem may move onto the recorded area.
        """
        if not spaces or len(spaces) < 6:
            return []
        x, z, counts, levels = data
        points = []
        for ind, (poly, _, _) in enumerate(spaces):
            if (
                poly.area < 6
                or poly.geom_type != "Polygon"
                or len(poly.exterior.coords) != 5
            ):
                continue
            a, b, c, d = list(poly.exterior.coords)[:4]
            if math.dist(a, b) > math.dist(b, c):
                a, b, c, d = b, c, d, a
            for first, last in [(a, b), (c, d)]:
                w = math.dist(first, last)
                if not 1.8 < w < 3.9:
                    continue
                u = (first[0] + last[0]) / 2
                v = (first[1] + last[1]) / 2
                dx = u - poly.centroid.x
                dz = v - poly.centroid.y
                length = math.hypot(dx, dz)
                if length > 1.78:
                    points.append((u, v, dx / length, dz / length, ind))
        sites = sh.points([(a, b) for a, b, *_ in points]) if points else []
        near = sh.STRtree(sites)
        patch = []
        for j, (a, b, c, d, i) in enumerate(points):
            for k in sorted(near.query(sites[j], predicate="dwithin", distance=1.7)):
                if j >= k:
                    continue
                u, v, g, h, other = points[k]
                if i == other or c * g + d * h > -0.97:
                    continue
                X, Z = (a + u) * 0.5, (b + v) * 0.5
                if (u - a) * c + (v - b) * d < 0.37 or abs(
                    (u - a) * d - (v - b) * c
                ) > 0.75:
                    continue
                dot = sh.Point(X, Z)
                radius = math.floor((dot.distance(safe.boundary) - 0.054) * 32)
                if radius < 4 or not safe.contains(dot):
                    continue
                within = (x - X) ** 2 + (z - Z) ** 2 < 3.55**2
                if (
                    within.sum() < 6
                    or counts[within].max() < 14
                    or levels[within].min() > 119
                ):
                    continue
                if any(math.hypot(X - p, Z - q) < 5 for p, q, _, _ in patch):
                    continue
                patch.append((X, Z, min(20, radius), True))
        return patch[:64]

    def patches(self, poly, safe, spaces, org):
        if poly.area < 175 or safe.area < 20:
            return []
        data = self.green(poly)
        if data is None:
            return []
        x, z, counts, levels = data
        if spaces:
            safe = safe.difference(sh.union_all([p for p, _, _ in spaces]))
        if safe.is_empty:
            return []
        ans = self.dividers(spaces, safe, data)
        if len(ans) >= 64:
            return ans
        keep = np.nonzero(sh.contains_xy(safe, x, z))[0]
        if not len(keep):
            return ans
        radii = sh.distance(safe.boundary, sh.points(x[keep], z[keep]))
        radii = np.floor(
            32 * np.minimum(radii - 0.095, 0.57 + 0.079 * counts[keep])
        ).astype(int)
        candidates = np.nonzero(radii >= 21)[0]
        keys = np.argsort(
            -radii[candidates] * 6 - counts[keep[candidates]], kind="stable"
        )
        stops = {}
        for a, b, r, _ in ans:
            stops.setdefault((math.floor(a / 4), math.floor(b / 4)), []).append(
                (a, b, r)
            )
        for j in candidates[keys]:
            k = keep[j]
            r = int(radii[j])
            a, b = float(x[k]), float(z[k])
            u, v = math.floor(a / 4), math.floor(b / 4)
            if any(
                math.hypot(c - a, d - b) < max(2.75, (r + e) * 0.049)
                for i in range(u - 1, u + 2)
                for w in range(v - 1, v + 2)
                for c, d, e in stops.get((i, w), [])
            ):
                continue
            tall = bool(counts[k] >= 14 and levels[k] < 125 and r >= 26)
            stops.setdefault((u, v), []).append((a, b, r))
            ans.append((a, b, r, tall))
            if len(ans) >= 64:
                break
        return ans


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("cache", type=Path)
    ap.add_argument("--download", action="store_true")
    args = ap.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    selected = supplement()
    print("additional tiles", len(selected), "area", sum(selected.values()), flush=True)
    (args.cache / "selected.json").write_text(json.dumps(selected, indent=2) + "\n")
    if args.download:
        fetch(args.cache, selected)
