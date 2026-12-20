"""Bake a local metre-scale cut of PLATEAU LOD2 using the same decoder as roofs.py.
Run from repository root with paths to OSM rows and the raw Naha b3dm directory."""

import sys, json, math, gzip
from pathlib import Path
import numpy as np
from PIL import Image
from shapely.geometry import LineString, box, Polygon, MultiPoint
from shapely.ops import unary_union
from roofs import decode, dem

out = Path("public/kokusai")
out.mkdir(exist_ok=True)
rows = json.load(open(sys.argv[1]))
ways = {i: p for i, t, p in rows if t.get("name") == "国際通り" and t.get("highway")}
route = LineString([q for i in [1005199584, 1005199588, 1005199589] for q in ways[i]])


def world(lon, lat):
    return np.array(
        [
            ((lon + 180) / 360 * 2048 - 1752) * 256,
            ((1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) * 1024 - 868) * 256,
        ]
    )


o = world(*route.coords[0])
f = world(*route.coords[-1]) - o
f /= np.linalg.norm(f)
mat = np.array([[-f[1], f[0]], f])


def local(p):
    return ((world(*np.asarray(p).T).T - o) * 69) @ mat.T


def xy(x, s):
    return (np.array([x, s]).T @ mat) / 69 + o


road = LineString(local(route.coords))


def rx(s):
    return round(float(np.interp(s, *np.array(road.coords).T[::-1])), 3)


def elev(s):
    x, z = xy(rx(s), s)
    return (
        dem[
            int((z + 868 * 256) * 8 - 13906 * 128),
            int((x + 1752 * 256) * 8 - 28001 * 128),
        ]
        / 10
    )


axis = list(range(-100, 821, 5))
profile = np.array(
    [round(np.mean([elev(s + i) for i in range(-16, 17, 4)]), 2) for s in axis]
)


def y(s):
    return np.interp(s, axis, profile)


def coord(s):
    x, z = xy(rx(s), s)
    return dict(
        lon=((1752 + x / 256) / 2048) * 360 - 180,
        lat=math.degrees(math.atan(math.sinh((1 - (868 + z / 256) / 1024) * math.pi))),
    )


data = dict(
    origin=o.tolist(),
    angle=math.atan2(-f[0], -f[1]),
    profile=[[rx(s), round(float(h), 2)] for s, h in zip(axis, profile)],
    branches=[],
    signals=[],
    buildings=[],
    walls=[],
    trees=[],
    parking=[],
)
Path("kokusai-route.json").write_text(
    json.dumps([coord(s) for s in range(60, 561, 5)], separators=(",", ":"))
)
clip = box(-125, -85, 125, 740)


def rounded(a):
    return np.asarray(a).round(2).tolist()


for i, t, p in rows:
    if len(p) == 1:
        x, s = local(p)[0]
        if abs(x - rx(s)) < 9 and -20 < s < 670:
            if t.get("highway") == "traffic_signals":
                data["signals"].append(round(s, 2))
            if t.get("natural") == "tree":
                data["trees"].append(rounded([x, s]))
    elif (
        t.get("amenity") == "parking"
        and p[0] == p[-1]
        and clip.contains(LineString(local(p)))
    ):
        data["parking"].append(rounded(local(p)))
    elif (
        i not in ways
        and t.get("highway")
        in [
            "tertiary",
            "primary",
            "secondary",
            "residential",
            "unclassified",
            "service",
            "living_street",
            "pedestrian",
        ]
        and not t.get("tunnel")
    ):
        ls = LineString(local(p)).intersection(clip)
        if ls.geom_type == "LineString" and ls.length > 1:
            data["branches"].append(
                [int(t.get("lanes", "1").split(";")[0] or 1), rounded(ls.coords)]
            )
# Rigid PLATEAU buildings. Attribute each triangle to its source feature, retain original roof and facade UV.
triangles = []
hulls = []
for path in sorted(Path(sys.argv[2]).glob("*.b3dm")):
    meta, base, parts, im = decode(path)
    tile = int(path.stem[4:])
    for ids, x, z, h, uv, indices in parts:
        u, s = (np.column_stack([x - o[0], z - o[1]]) * 69 @ mat.T).T
        alt = h - base[ids]
        for idx in np.unique(ids):
            mask = ids == idx
            a, b = u[mask].mean(), s[mask].mean()
            if not (-145 < a < 145 and -88 < b < 733):
                continue
            corners = indices[mask[indices]]
            hulls.append(MultiPoint(np.column_stack([u[mask], s[mask]])).convex_hull)
            r = alt[corners]
            floor = y(b)
            tex = uv[corners] if uv is not None else np.zeros((len(r), 2))
            gid = meta["gml_id"][int(idx)]
            xyz = np.column_stack(
                [u[corners], r + floor - (r < 0.15) * 1.35, -s[corners]]
            )
            data["buildings"].append([gid, tile, len(corners), uv is not None])
            triangles.append(np.column_stack([xyz, tex, r]))
            if abs(a) > 48:
                continue
            for tri in np.column_stack([u[corners], s[corners], r]).reshape(-1, 3, 3):
                low = tri[tri[:, 2] < 0.18, :2]
                if len(low) != 2 or tri[:, 2].max() < 2:
                    continue
                dx, ds = low[1] - low[0]
                width = math.hypot(dx, ds)
                cx, cs = low.mean(axis=0)
                if (
                    width < 2.8
                    or abs(ds) < abs(dx) * 1.3
                    or not 6 < abs(cx - rx(cs)) < 17
                ):
                    continue
                if (cx - a) * (cx - rx(cs)) > 2:
                    continue
                data["walls"].append(rounded([cx, cs, dx, ds, floor, r.max()]))
# In gaps (notably Hotel Collective), add OSM footprints only if they are
# clear of the PLATEAU meshes and of the carriageway. Prefer tagged parts.


occupied = unary_union(hulls)
parts = []
shells = []
for i, t, p in rows:
    if len(p) < 4 or p[0] != p[-1] or not ("building" in t or "building:part" in t):
        continue
    poly = Polygon(local(p))
    if (
        not poly.is_valid
        or not clip.contains(poly)
        or poly.area < 25
        or poly.distance(road) < 5.4
    ):
        continue
    if poly.intersection(occupied).area > poly.area * 0.025:
        continue
    row = (i, t, poly)
    if "building:part" in t:
        parts.append(row)
    else:
        shells.append(row)
data["infill"] = []
for i, t, poly in parts + shells:
    if poly.intersection(occupied).area > poly.area * 0.025:
        continue
    try:
        height = (
            float(t["height"])
            if "height" in t
            else 3.7 * float(t.get("building:levels", 2))
        )
    except ValueError:
        continue
    if not 3 < height < 80:
        continue
    data["infill"].append(
        [i, round(height, 2), "height" in t, rounded(poly.exterior.coords[:-1])]
    )
    occupied = occupied.union(poly)
print("OSM additions", len(data["infill"]))

q = np.vstack(triangles)
prefix = np.rint(q * [100, 100, 100, 65535, 65535, 100] + [30000, 1000, 50000, 0, 0, 0])
# Distances exceed 655m in z, store at 2cm.
prefix[:, 2] = np.rint(q[:, 2] * 50 + 47000)
assert prefix.min() >= 0 and prefix.max() <= 65535, (prefix.min(0), prefix.max(0))
(out / "city.bin").write_bytes(gzip.compress(prefix.T.astype("<u2").tobytes(), mtime=0))
(out / "city.json").write_text(json.dumps(data, separators=(",", ":")))
# GSI orthophotos in local street coordinates
tiles = {}
pixels = np.zeros((1664, 640, 3), dtype=np.uint8)
for j in range(len(pixels)):
    x, z = xy(np.linspace(-160, 159.5, 640), np.full(640, j * 0.5 - 90)).T
    u, v = np.floor((x + 1752 * 256) * 64).astype(int), np.floor(
        (z + 868 * 256) * 64
    ).astype(int)
    for a, b in set(zip(u // 256, v // 256)):
        if (a, b) not in tiles:
            tiles[a, b] = np.asarray(
                Image.open(f"public/ortho/17/{a}/{b}.jpg").convert("RGB")
            )
        m = (u // 256 == a) & (v // 256 == b)
        pixels[j, m] = tiles[a, b][v[m] % 256, u[m] % 256]
Image.fromarray(pixels).save(out / "ortho.webp", quality=88)
print(
    len(q) // 3,
    "triangles",
    len(set(b[0] for b in data["buildings"])),
    "buildings",
    len(data["walls"]),
    "wall segments",
    data["signals"],
    len(data["trees"]),
    len(data["parking"]),
    profile[::15],
)
