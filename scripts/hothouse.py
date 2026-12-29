"""Offline GSI imagery for the mapped farm structures.
The web client never queries a photo service or sends a trip location.
"""

from collections import Counter
from io import BytesIO
from hashlib import sha256
from functools import lru_cache
from pathlib import Path
from shapely.geometry import Point, Polygon
from shapely.strtree import STRtree
from roof_photos import fetch
import json, gzip, math
import shapely as sh
import numpy as np
from PIL import Image


def local_sites(data):
    # A tile touching the prefecture may contain features on another island.
    # Use the same simplified N03 municipal polygons as the map, allowing
    # for the generalised shore at a small harbour.
    rows = json.load(gzip.open("public/districts.bin"))
    districts = STRtree([Polygon(p[0], p[1:]).buffer(0.00048) for name, _, p in rows])
    for key, i, h, r, osm, t, kind in data:
        u, v = map(int, key.split("-"))
        x = u * 16384 + np.array(r[::2])
        y = v * 16384 + np.array(r[1::2])
        lon = x.mean() * 360 / 2**26 - 180
        lat = math.degrees(math.atan(math.sinh(math.pi * (1 - y.mean() / 2**25))))
        q = districts.query(Point(lon, lat), predicate="intersects")
        if not len(q):
            continue
        if (
            t.get("location") == "underground"
            or t.get("layer") in ("-1", "-2")
            or t.get("indoor") == "yes"
        ):
            continue
        yield key, i, h, r, osm, t, kind, np.column_stack([x, y]), rows[q[0]][0]


def tiles(pts):
    x0, y0 = pts.min(axis=0) // 256
    x1, y1 = pts.max(axis=0) // 256
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            yield f"18/{x}/{y}"


def select(data):
    eligible = Counter()
    for key, i, h, r, osm, t, kind, pts, municipality in local_sites(data):
        if kind == "greenhouse":
            eligible.update(tiles(pts))
    return dict(sorted(eligible.items()))


def download(data, cache):
    eligible = select(data)
    local = set(json.load(open("ortho.json")))
    use = {k: v for k, v in eligible.items() if k not in local}
    cache.mkdir(exist_ok=True, parents=True)
    print(len(eligible), "photos,", len(use), "additional")
    (cache / "targets.json").write_text(json.dumps(eligible, indent=1))
    fetch(cache, use)
    done = json.loads((cache / "photos.json").read_text())
    (cache / "absent.json").write_text(json.dumps(sorted(set(use) - set(done))))


class RoofCover:
    # The coordinate units of the existing z12 blocks coincide with native
    # z18 pixel boundaries. Work at pixel centres. Do not over-zoom a z17.
    def __init__(self, cache, photos, eligible):
        self.eligible = eligible
        self.cache = cache
        self.photos = photos
        self.used = {}

    @lru_cache(maxsize=36)
    def pixels(self, k):
        if k not in self.eligible:
            return None
        if k in self.photos:
            p = self.cache / (k + ".jpg")
        else:
            p = Path("public/ortho") / (k + ".jpg")
        if not p.is_file():
            return None
        data = p.read_bytes()
        digest = sha256(data).hexdigest()
        if k in self.photos and self.photos[k] != digest:
            raise ValueError("unexpected photo version " + k)
        self.used[k] = digest
        with Image.open(BytesIO(data)) as im:
            if im.size != (256, 256):
                raise ValueError("unexpected tile dimensions")
            return np.asarray(im.convert("RGB"))

    def inspect(self, pts, uncertain=False):
        # Reject irregular or clipped polygons for ridge inference. A ring must
        # have sufficient interior area to carry an independent colour sample.
        plan = Polygon(pts)
        if not plan.is_valid or not 80 < plan.area < 120000:
            return (0, 0, 0)
        inside = plan.buffer(-1.85)
        if inside.is_empty:
            return (0, 0, 0)
        lo, hi = pts.min(axis=0), pts.max(axis=0)
        if np.prod(hi - lo) > 250000:
            return (0, 0, 0)
        y, x = np.mgrid[lo[1] : hi[1], lo[0] : hi[0]]
        q = sh.contains_xy(inside, x + 0.5, y + 0.5)
        x = x[q]
        y = y[q]
        if len(x) < 50:
            return (0, 0, 0)
        rgb = np.empty((len(x), 3), dtype=float)
        for k in tiles(pts):
            _, tx, ty = map(int, k.split("/"))
            take = ((x >> 8) == tx) & ((y >> 8) == ty)
            if not take.any():
                continue
            image = self.pixels(k)
            if image is None:
                return (0, 0, 0)
            rgb[take] = image[y[take] % 256, x[take] % 256]
        med = np.median(rgb, axis=0)
        # Structures and imagery may be years apart. Do not interpret crops,
        # bare red soil or hard building shadows as a colour of a plastic roof.
        r, g, b = med
        if (
            min(med) < 72
            or max(med) - min(med) > 44
            or g - min(r, b) > 23
            or r - b > 28
        ):
            return (0, 0, 0)
        rgb5 = np.rint(med / 8).clip(0, 31).astype(int)
        paint = int(rgb5[0] * 1024 + rgb5[1] * 32 + rgb5[2])
        if uncertain:
            check = clear_ridges(pts, np.column_stack([x, y]) + 0.5, rgb)
            if not check:
                return (0, 0, 0)
            score, n, turn, f, steady, peaks, _ = check
            # A weak triplet on a bright block may just be the edge and
            # two rows of rooftop equipment. Require peaks in all five
            # sections and stronger evidence for the shortest sequence.
            minimum = 0.50 if n == 3 else 0.42
            if abs(f - n) > 0.25 or steady < 0.985 or score < minimum or peaks != 5:
                return (0, 0, 0)
            return paint, n, turn
        if plan.area < 280 or plan.area < 0.84 * plan.minimum_rotated_rectangle.area:
            return (paint, 0, 0)
        # Test both directions for a sequence of repeated bays with consistent
        # phase in independent slices. A single bright edge is not evidence.
        sides = np.roll(pts, -1, axis=0) - pts
        axis = sides[np.argmax((sides**2).sum(axis=1))]
        axis = axis / np.linalg.norm(axis)
        basis = np.array([[-axis[1], axis[0]], axis])
        bounds = (pts - pts[0]) @ basis.T
        L = np.ptp(bounds, axis=0)
        q = (
            (np.column_stack([x, y]) + 0.5 - pts[0]) @ basis.T - bounds.min(axis=0)
        ) / L
        value = rgb @ np.array([0.24, 0.62, 0.14])
        a, b = np.quantile(value, [0.08, 0.92])
        if b - a < 13:
            return (paint, 0, 0)
        value = value.clip(a, b)
        fit = []
        for turn in [0, 1]:
            across = q[:, turn]
            along = q[:, 1 - turn]
            span = L[turn] * 69 / 128
            if span < 8.8 or L[1 - turn] < 14:
                continue
            parts = []
            for j in range(4):
                part = (along >= j / 4) & (along < (j + 1) / 4)
                if part.sum() < 23 or np.ptp(across[part]) < 0.71:
                    break
                coords = across[part]
                # Remove the slope in illumination within each slice.
                u = coords - coords.mean()
                h = value[part] - value[part].mean()
                h -= u * ((u @ h) / (u @ u))
                parts.append((coords, h, max(2.0, h.std())))
            if len(parts) != 4:
                continue
            for n in range(2, 16):
                if not 3.8 <= span / n <= 10.8:
                    continue
                amps = []
                for coord, h, scale in parts:
                    f = np.exp(-2j * math.pi * n * coord)
                    amps.append(np.mean(f * h) / scale)
                z = np.array(amps)
                score = abs(z.mean())
                steady = abs((z / np.maximum(0.07, abs(z))).mean())
                # Exclude stripes that are nearly unrelated to the footprint
                # (e.g. the corrugations of an adjacent or newer structure).
                if steady < 0.80 or score < 0.297 or z.real.mean() > -0.018:
                    continue
                fit.append((score, n, turn))
        fit.sort(reverse=True)
        if not fit or len(fit) > 1 and fit[1][0] > fit[0][0] * 0.85:
            return (paint, 0, 0)
        return (paint, fit[0][1], fit[0][2])


def clear_ridges(pts, xy, rgb):
    # Conservative opt-in for unnamed OSM buildings without a registered use.
    # Require colour, width, alignment and phase as separate evidence. Use
    # disjoint sections so a few bright pixels or edge shade cannot dominate.
    size = Polygon(pts)
    if size.area < 560 or size.area < 0.71 * size.minimum_rotated_rectangle.area:
        return None
    delta = np.roll(pts, -1, axis=0) - pts
    axis = delta[np.argmax((delta * delta).sum(axis=1))]
    axis = axis / np.linalg.norm(axis)
    basis = np.array([[-axis[1], axis[0]], axis])
    local = (pts - pts[0]) @ basis.T
    L = np.ptp(local, axis=0)
    q = ((xy - pts[0]) @ basis.T - local.min(axis=0)) / L
    value = rgb @ np.array([0.24, 0.62, 0.14])
    lo, hi = np.quantile(value, [0.08, 0.92])
    if hi - lo < 18 or np.median(value) < 105 or np.median(np.ptp(rgb, axis=1)) > 41:
        return None
    value = value.clip(lo, hi)
    choices = []
    for turn in [0, 1]:
        across = q[:, turn]
        along = q[:, 1 - turn]
        span = L[turn] * 69 / 128
        if span < 11.4 or L[1 - turn] < 19:
            continue
        segments = []
        for j in range(5):
            part = (along >= j / 5) & (along < (j + 1) / 5)
            if part.sum() < 36 or np.ptp(across[part]) < 0.47:
                continue
            coord = across[part]
            u = coord - coord.mean()
            h = value[part] - value[part].mean()
            h -= u * ((u @ h) / (u @ u))
            segments.append((coord, h, max(4.0, h.std())))
        if len(segments) != 5:
            continue
        for n in range(3, 16):
            if not 4.0 <= span / n <= 9.25:
                continue
            for f in np.arange(n - 0.4, n + 0.401, 0.1):
                amps = np.array(
                    [
                        np.mean(np.exp(-2j * math.pi * f * coord) * h) / sd
                        for coord, h, sd in segments
                    ]
                )
                score = abs(amps.mean())
                steady = abs((amps / np.maximum(0.07, abs(amps))).mean())
                power = np.count_nonzero(abs(amps) > 0.285)
                choices.append(
                    (
                        round(float(score), 6),
                        int(n),
                        int(turn),
                        round(float(f), 2),
                        round(float(steady), 4),
                        int(power),
                        round(float(span), 1),
                    )
                )
    if not choices:
        return None
    return max(choices)
