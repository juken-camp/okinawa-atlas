"""Offline estimates from GSI seamlessphoto pixels inside known buildings.
python scripts/roof-observations.py CACHE OUTPUT
Start with roof_photos.py and roof-tags.py. See docs/street-scene.md.
"""

import gzip
import json
import math
import sys
from collections import Counter
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
import numpy as np
from PIL import Image, ImageColor
import shapely as sh
from roof_photos import rows, plan

cache, output = map(Path, sys.argv[1:3])
output.mkdir(exist_ok=True, parents=True)
local = set(json.load(open("ortho.json")))
extra = json.load(open(cache / "photos.json"))
targets = plan(cache)
if set(extra) != set(targets):
    raise ValueError("stale or incomplete supplement")
photo = local | set(extra)
pbf, labels = json.loads(gzip.decompress((cache / "tags.json.gz").read_bytes()))
plateau = json.load(open("scripts/plateau-audit.json"))
used = {}
stats = Counter()


@lru_cache(maxsize=20)
def image(k):
    path = (cache if k in extra else Path("public/ortho")) / (k + ".jpg")
    digest = sha256(path.read_bytes()).hexdigest()
    if k in extra and extra[k] != digest:
        raise ValueError(k)
    used[k] = digest
    with Image.open(path) as im:
        if im.size != (256, 256):
            raise ValueError(k)
        return np.asarray(im.convert("RGB"))


def tint(rgb):
    # Quantise to avoid pretending the JPEG is calibrated reflectance.
    r, g, b = (int(min(244, max(46, round(x / 5) * 5))) for x in rgb)
    return r << 16 | g << 8 | b


def mapped(t, key):
    name = t.get(key + ":colour") or t.get(key + ":color")
    if name:
        try:
            return tint(ImageColor.getrgb(name.lower()))
        except ValueError:
            pass
    return -1


def cross_light(poly, x, y, yy):
    """Test whether the long ridge separates two distinctly lit bands.
    This is a proxy for a change of plane, never a height measurement."""
    pts = np.asarray(poly.exterior.coords)[:-1]
    if len(pts) != 4 or len(yy) < 22:
        return False
    edges = np.roll(pts, -1, axis=0) - pts
    widths = np.linalg.norm(edges, axis=1)
    if widths.min() < 9 or widths.max() > 52:
        return False
    u = edges[widths.argmax()] / widths.max()
    v = np.array([-u[1], u[0]])
    points = np.column_stack((x, y)) - pts.mean(axis=0)
    # Ignore a narrow band at the centre and require reasonably complete
    # samples on both sides. A single coloured rooftop object is insufficient.
    d = points @ v
    a = yy[d < -widths.min() * 0.065]
    b = yy[d > widths.min() * 0.065]
    if min(len(a), len(b)) < max(7, len(yy) * 0.22):
        return False
    contrast = abs(np.median(a) - np.median(b))
    mad = np.median(abs(a - np.median(a))) + np.median(abs(b - np.median(b)))
    return bool(contrast > max(9, 1.12 * mad))


def sample(p, u, v):
    xmin, ymin, xmax, ymax = p.bounds
    for z in [18, 17, 16, 15]:
        step = 2 ** (18 - z)
        if min(xmax - xmin, ymax - ymin) < step * 4:
            break
        x, y = math.floor((xmin + xmax) / (512 * step)), math.floor(
            (ymin + ymax) / (512 * step)
        )
        k = f"{z}/{u*(64//step)+x}/{v*(64//step)+y}"
        if k not in photo:
            continue
        if (
            xmin < x * 256 * step
            or ymin < y * 256 * step
            or xmax > (x + 1) * 256 * step
            or ymax > (y + 1) * 256 * step
        ):
            continue
        # Work in the same coordinates as the survey. Use native pixel
        # centres after a 1.31 pixel or ~1.35 metre inset, whichever is larger.
        target = p.buffer(-max(step * 1.31, 2.5), join_style="mitre")
        if target.area < step * step * 11:
            continue
        dx = max(1, round((xmax - xmin) / step / 28))
        dy = max(1, round((ymax - ymin) / step / 28))
        tx, ty = np.meshgrid(
            np.arange(math.floor(xmin / step), math.ceil(xmax / step), dx),
            np.arange(math.floor(ymin / step), math.ceil(ymax / step), dy),
        )
        valid = sh.contains_xy(target, (tx + 0.5) * step, (ty + 0.5) * step)
        if valid.sum() < 12:
            continue
        rgb = image(k)[ty[valid] - y * 256, tx[valid] - x * 256, :3].astype(float)
        yy = rgb @ np.array([0.24, 0.65, 0.11])
        # Deep shadows, clipped whites, vegetation and cross-building edges.
        take = (
            (yy >= 72)
            & (yy <= 246)
            & (rgb[:, 1] <= (rgb[:, 0] + rgb[:, 2]) * 0.525 + 7)
        )
        if take.sum() < max(12, 0.79 * len(rgb)):
            return
        rgb = rgb[take]
        r, g, b = np.median(rgb, axis=0)
        lum = 0.24 * r + 0.65 * g + 0.11 * b
        if (
            lum < 100
            or np.sum(np.max(np.abs(rgb - [r, g, b]), axis=1) < 36) < len(rgb) * 0.65
        ):
            return
        red = r > g * 1.155 and r > g + 17 and r > b * 1.16 and r >= 119 and g >= b - 6
        if red:
            red_pixels = (rgb[:, 0] > rgb[:, 1] * 1.12) & (rgb[:, 0] > rgb[:, 2] * 1.13)
            if red_pixels.mean() < 0.75:
                return
            fold = z >= 17 and cross_light(
                p,
                (tx[valid][take] + 0.5) * step,
                (ty[valid][take] + 0.5) * step,
                yy[take],
            )
            return (
                z,
                tint(np.array([r, g, b]) * 0.68 + np.array([191, 99, 68]) * 0.32),
                True,
                fold,
            )
        if b - r > 19 or max(r, g, b) - min(r, g, b) > 32 or lum < 112:
            return
        tone = (lum - 165) * 0.66 + 178
        return (
            z,
            tint(tone + np.array([2, 1, -2]) + (0.67 * (np.array([r, g, b]) - lum))),
            False,
            False,
        )


def fingerprint(batch):
    # Only a compatibility guard for rolling deployments. Full source and
    # output checksums live in the audit, along with the input file lists.
    value = 2166136261
    for row in batch:
        value = (value ^ len(row)) * 16777619 & 0xFFFFFFFF
        for n in row:
            value = (value ^ math.floor(n * 100 + 0.5)) * 16777619 & 0xFFFFFFFF
    return value


def record(tag, observed, h, p, is_plateau):
    wall = mapped(tag, "building")
    paint = mapped(tag, "roof")
    z = 0
    red = fold = False
    shape = tag.get("roof:shape")
    form = {
        "flat": 1,
        "hipped": 2,
        "gabled": 3,
        "pyramidal": 4,
        "2 faces (pitched)": 3,
    }.get(shape, 5 if shape else 0)
    if paint >= 0:
        stats["recordedRoofColour"] += 1
    elif observed:
        z, paint, red, fold = observed
        stats[f"photo{z}"] += 1
        if red:
            stats["redTint"] += 1
    if wall >= 0:
        stats["recordedWallColour"] += 1
    if form:
        stats["recordedShape"] += 1
    material = tag.get("roof:material")
    # Never add an inferred pitch to a PLATEAU building, a known level
    # roof, or a roof with a mapped surface type. Keep narrow, steep-sided
    # and complex roofs flat if the plan cannot support a simple ridge.
    if (
        not form
        and not is_plateau
        and not material
        and not tag.get("roof:levels")
        and fold
        and h <= 10
    ):
        form = 6
        stats["foldCandidate"] += 1
    if paint < 0 and not form and not material and wall < 0:
        return
    if form in (2, 3, 4, 6) and (
        tag.get("roof:direction") or not p.is_valid or len(p.exterior.coords) != 5
    ):
        form = 5
    if material == "roof_tiles":
        stats["taggedTiles"] += 1
    bits = (
        form
        | (int(material == "roof_tiles" or red) << 3)
        | (int(material == "metal sheet") << 4)
        | (int(tag.get("roof:orientation") == "across") << 5)
    )
    return [paint, bits | (z << 6), wall]


def pack(key, g, batch):
    u, v = map(int, key.split("-"))
    prefix = plateau.get(key, {}).get("rows", 0)
    tags = {}
    if g == 0:
        for ring, detail in labels[key]:
            t = tuple(ring)
            tags[t] = None if t in tags else detail
    out = []
    for i, (h, *ring) in enumerate(batch):
        stats["examined"] += 1
        ps = g == 0 and i < prefix
        detail = tags.get(tuple(ring)) or {} if not ps else {}
        if detail:
            stats["exactTagMatches"] += 1
        p = sh.Polygon(list(zip(ring[::2], ring[1::2])))
        observed = sample(p, u, v) if p.is_valid and p.area >= 54 else None
        r = record(detail, observed, h, p, ps)
        if r is None:
            continue
        out.extend([i, *r])
        stats[["blocks", "frontage", "settlements"][g]] += 1
        if ps:
            stats["plateauTint"] += 1
        stats["saved"] += 1
    return [len(batch), fingerprint(batch), out] if out else None


result = {}
for key, *groups in rows():
    packed = [pack(key, i, group) for i, group in enumerate(groups)]
    if not any(packed):
        continue
    raw = json.dumps([1, key, *packed], separators=(",", ":")).encode()
    blob = gzip.compress(raw, compresslevel=9, mtime=0)
    (output / (key + ".bin")).write_bytes(blob)
    count = sum(len(data[2]) // 4 for data in packed if data)
    result[key] = {
        "count": count,
        "bytes": len(blob),
        "sha256": sha256(raw).hexdigest(),
    }
    print(key, count, len(blob), flush=True)
audit = {
    "sourcePbf": pbf,
    "photoSet": sha256(
        json.dumps(used, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest(),
    "photoTilesUsed": len(used),
    "additionalInput": extra,
    "missingTiles": sorted(set(targets) - set(extra)),
    "stats": dict(sorted(stats.items())),
    "files": result,
}
(output / "audit.json").write_text(json.dumps(audit, indent=2, sort_keys=True) + "\n")
(output / "index.json").write_text(
    json.dumps({k: v["count"] for k, v in result.items()}, indent=2) + "\n"
)
print(
    stats, len(result), "districts", sum(v["bytes"] for v in result.values()), "bytes"
)
