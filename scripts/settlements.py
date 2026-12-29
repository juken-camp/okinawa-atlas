"""Select settlement areas and filter GSI vector outlines for the street scene.

Run from the project root after drive-footprints.py. No live location is used.
python scripts/settlements.py plan CACHE
WORK=CACHE node scripts/settlement-tiles.mjs --download
python scripts/settlements.py pack CACHE OUTPUT
python scripts/settlements.py check CACHE OUTPUT
Requires numpy and Shapely 2.1+, and node 24 with the project dependencies.
"""

import argparse, gzip, json, math, os, struct, subprocess
from collections import Counter, defaultdict
from pathlib import Path
from hashlib import sha256
import numpy as np
import shapely as sh

keys = sorted(json.loads(Path("map-index.json").read_text()))
metre = 69 / 256  # one integer tick at GSI MVT z15 extent 4096
span = 32768  # 8 source cells in a z12 district


def read(name, key):
    return json.loads(gzip.decompress(Path("public", name, key + ".bin").read_bytes()))


def plan(cache):
    # Estimate gaps at z15 from WorldCover built area and the area of
    # existing buildings. Roads, parking and aprons also count as built, so
    # this proxy only decides where to inspect an independent official source.
    built = Counter()
    segments = Counter()
    urban = {}
    for key in keys:
        x, y = map(int, key.split("-"))
        raw = np.frombuffer(
            gzip.decompress(Path("public", "land", key + ".bin").read_bytes()),
            dtype="u1",
        )
        total = (raw.reshape(8, 128, 8, 128) == 50).sum(axis=(1, 3))
        for v in range(8):
            for u in range(8):
                urban[f"{x*8+u}-{y*8+v}"] = int(total[v, u])
        for _, *xy in read("blocks", key) + read("frontage", key)[1]:
            k = f"{x*8+math.floor(xy[0]/2048)}-{y*8+math.floor(xy[1]/2048)}"
            twice = abs(
                sum(
                    xy[j] * xy[j - 1] - xy[j + 1] * xy[j - 2]
                    for j in range(0, len(xy), 2)
                )
            )
            built[k] += min(4000, 0.5 * twice * 0.539**2)
        for kind, x0, z0, *_ in read("lanes", key):
            if kind > 0:
                segments[f"{x*8+math.floor(x0/2048)}-{y*8+math.floor(z0/2048)}"] += 1
    result = {}
    # Include smaller settlements when the existing stock leaves an
    # artificial-cover deficit, retaining the old core threshold only
    # as a tie breaker at a cell seam.
    for k in sorted(urban):
        if segments[k] < 6 or urban[k] < 60:
            continue
        score = urban[k] - built[k] / (0.36 * 74)
        if score > 0:
            result[k] = round(score)
    (cache / "plan.json").write_text(json.dumps(result))
    print(sum(v > 0 for v in result.values()), "selected cells")


def load(cache, partial):
    plan = json.loads((cache / "plan.json").read_bytes())
    school = os.getenv("SCHOOL_CACHE")
    districts = defaultdict(list)
    missing = []
    inputs = {}
    for name, score in sorted(plan.items()):
        if score <= 0:
            continue
        x, y = map(int, name.split("-"))
        file = cache / "raw" / (name + ".json.gz")
        if not file.exists() and school:
            file = Path(school) / (name + ".json.gz")
        if not file.exists():
            missing.append(name)
            continue
        districts[f"{x//8}-{y//8}"].append((x, y, file, score > 250))
        inputs[name] = sha256(gzip.decompress(file.read_bytes())).hexdigest()
    if missing and not partial:
        raise SystemExit(f"{len(missing)} missing inputs, first {missing[:6]}")
    print(
        "Sources",
        len(inputs),
        "districts",
        len(districts),
        "missing",
        len(missing),
        flush=True,
    )
    return districts, inputs


def shapes(parts):
    if not parts:
        return np.array([], dtype=object)
    lens = np.array([len(r) // 2 for r in parts], dtype=np.int32)
    coords = np.array([x for r in parts for x in r], dtype=float).reshape(-1, 2)
    return sh.polygons(
        sh.linearrings(coords, indices=np.repeat(np.arange(len(parts)), lens))
    )


def outlines(records, stats):
    # The 80-tick buffer in a GSI tile duplicates neighbours. Retain a
    # complete polygon only in the owner cell of its bounding box centre.
    # Avoid district crossings so the fallback survives partial tile loads.
    rows = []
    for x, y, file, dense in records:
        offset = (x % 8 * 4096, y % 8 * 4096)
        for code, poly in json.loads(gzip.decompress(file.read_bytes())):
            stats["source"] += 1
            if len(poly) != 1 or code not in (3101, 3102, 3103):
                stats["complex"] += 1
                continue
            a = poly[0]
            if (
                a[:2] != a[-2:]
                or not 8 <= len(a) <= 152
                or min(a) <= -80
                or max(a) >= 4176
            ):
                stats["clipped"] += 1
                continue
            xs, ys = a[::2], a[1::2]
            if not (0 <= min(xs) + max(xs) < 8192 and 0 <= min(ys) + max(ys) < 8192):
                stats["other_owner"] += 1
                continue
            row = [c + offset[i % 2] for i, c in enumerate(a[:-2])]
            if min(row) < 1 or max(row) >= span - 1:
                stats["edge"] += 1
                continue
            rows.append((code, row, dense))
    return rows


def barriers(widths):
    # One metre scale for streets and city geometry. Use world coordinates
    # even when an existing obstacle belongs to another tile.
    walls = []
    parks = []
    lines = []
    margins = []
    for key in keys:
        x, z = map(int, key.split("-"))
        offset = ((x - 3504) * span, (z - 1736) * span)

        def world(v):
            return [offset[k % 2] + 2 * c for k, c in enumerate(v)]

        n, extras, styles, lots, *_ = read("frontage", key)
        existing = read("blocks", key)
        assert n == len(existing) and len(styles) == n + len(extras)
        walls.extend(world(f[1:]) for f in existing + extras if len(f) >= 7)
        parks.extend(world(a) for a in lots if len(a) >= 6)
        for row in read("lanes", key):
            k = row[0]
            if k <= 0:
                continue
            flags = row[5] if len(row) > 5 else 0
            width = widths[k % 10][flags]
            lines.append(world(row[1:5]))
            # Leave room for eaves, side projections and the camera.
            margins.append((width / 2 + (0.98 if width >= 3 else 0.6)) / metre)

    def tree(parts):
        a = shapes(parts)
        parts.clear()
        return sh.STRtree(a)

    return [
        ("existing", tree(walls), 0.53 / metre),
        ("parking", tree(parks), 0.34 / metre),
        (
            "corridor",
            sh.STRtree(sh.linestrings(np.asarray(lines).reshape(-1, 2, 2))),
            np.asarray(margins),
        ),
    ]


def face(row, x, z):
    # Orient the *illustrative* entry towards nearby street geometry.
    # No inference of a store, operator, or specific entrance location.
    winding = (
        1
        if sum(
            row[i - 2] * row[i + 1] - row[i] * row[i - 1] for i in range(0, len(row), 2)
        )
        > 0
        else -1
    )
    best = 0
    index = -1
    for k in range(0, len(row), 2):
        ax, az = row[k : k + 2]
        j = (k + 2) % len(row)
        dx = row[j] - ax
        dz = row[j + 1] - az
        width = math.hypot(dx, dz)
        if width < 4 / metre:
            continue
        px = x - ax - dx * 0.5
        pz = z - az - dz * 0.5
        d = math.hypot(px, pz)
        if d < 0.5 or d > 32 / metre:
            continue
        facing = winding * (px * dz - pz * dx) / (width * d)
        if facing < 0.53:
            continue
        score = facing / (1 + 0.02 * d * metre) + min(21, width * metre) * 0.009
        if score > best:
            best = score
            index = k // 2
    return index


def encode(key, selection):
    header = struct.pack("<4sHHI", b"OKB1", *map(int, key.split("-")), len(selection))
    out = bytearray(header)
    for code, levels, front, ring in selection:
        assert 0 <= code - 3101 <= 2 and 1 <= levels <= 3
        out.extend([len(ring) // 2, (code - 3101) * 4 + levels, front + 1])
        out.extend(struct.pack("<HH", *ring[:2]))
        for j in range(2, len(ring)):
            v = ring[j] - ring[j - 2]
            u = (v << 1) ^ (v >> 31)
            while u > 127:
                out.append(128 | (u & 127))
                u >>= 7
            out.append(u)
    return gzip.compress(bytes(out), mtime=0)


def filter_rows(key, source, indices, stats):
    ox, oz = map(int, key.split("-"))
    ox = (ox - 3504) * span
    oz = (oz - 1736) * span
    src = shapes([r for _, r, _ in source])
    if not len(src):
        return []
    area = sh.area(src) * metre**2
    apply = sh.is_valid(src) & (area >= 17) & (area <= 2400)
    stats["geometry"] += int((~apply).sum())
    coords = sh.get_coordinates(src)
    coords[:, 0] += ox
    coords[:, 1] += oz
    polygons = sh.set_coordinates(src.copy(), coords)
    # Reject candidates against the *published* vector layers, including
    # adjacent cells. Prefer a gap to a house in a travel lane or parking bay.
    for kind, tree, margin in indices:
        ids = np.flatnonzero(apply)
        if not len(ids):
            return []
        limit = margin.max() if kind == "corridor" else margin
        a, b = tree.query(polygons[ids], predicate="dwithin", distance=limit)
        if kind == "corridor":
            close = sh.dwithin(polygons[ids[a]], tree.geometries[b], margin[b])
            a = a[close]
        removed = np.unique(ids[a])
        apply[removed] = False
        stats[kind] += len(removed)
    ids = np.flatnonzero(apply)
    if not len(ids):
        return []
    items = polygons[ids]
    a, b = sh.STRtree(items).query(items, predicate="dwithin", distance=0.32 / metre)
    # A narrow seam may place neighbouring outlines within 32 cm.
    # Prefer the core settlement over a marginal cell. Equal tiers
    # still reject both, avoiding an arbitrary overlap at tile edges.
    core = np.asarray([source[k][2] for k in ids])
    removed = np.unique(ids[a[(a != b) & (core[a] <= core[b])]])
    apply[removed] = False
    stats["pairs"] += len(removed)
    ids = np.flatnonzero(apply)
    result = []
    lines = indices[-1][1]
    near = lines.query_nearest(
        sh.centroid(polygons[ids]), max_distance=44 / metre, all_matches=True
    )
    # The smallest input segment index wins ties at corners.
    refs = {}
    for i, j in zip(*near):
        item = ids[i]
        if item not in refs or refs[item] > j:
            refs[item] = j
    idlist = np.array(sorted(refs), dtype=int)
    hits = {}
    if len(idlist):
        roads = lines.geometries[[refs[k] for k in idlist]]
        steps = sh.shortest_line(sh.centroid(polygons[idlist]), roads)
        hits = dict(zip(idlist, sh.get_coordinates(sh.get_point(steps, 1))))
    for i in ids:
        code, row, _ = source[i]
        levels = 3 if area[i] >= 305 else 2 if area[i] >= 85 else 1
        edge = -1
        if i in hits:
            x, z = hits[i]
            edge = face(row, x - ox, z - oz)
        stats["facing"] += int(edge >= 0)
        stats["saved"] += 1
        result.append((code, levels, edge, row))
    return result


def pack(args):
    districts, inputs = load(args.cache, args.partial)
    if args.district:
        districts = {k: districts[k] for k in args.district}
    js = """
import {crossWidth} from './drive/street-profile.ts'
console.log(JSON.stringify(Array.from({length:10},(_,i)=>Array.from({length:1024},(_,flags)=>crossWidth(i,flags)))))
"""
    widths = json.loads(
        subprocess.check_output(["node", "--input-type=module", "-e", js])
    )
    print("Building geometric index", flush=True)
    indices = barriers(widths)
    stats = Counter()
    meta = {}
    if not args.dest:
        raise SystemExit("Choose an output directory.")
    for key, files in sorted(districts.items()):
        assert key in keys
        src = outlines(files, stats)
        chosen = filter_rows(key, src, indices, stats)
        if not chosen:
            continue
        assert len(chosen) <= 75000
        data = encode(key, chosen)
        path = args.dest / (key + ".bin")
        if args.action == "check":
            assert data == path.read_bytes(), f"Different geometry: {key}"
        else:
            args.dest.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        meta[key] = [len(chosen), len(data), sha256(data).hexdigest()]
        print(key, len(src), len(chosen), len(data), flush=True)
    report = dict(stats=stats, inputs=inputs, files=meta)
    audit = args.dest / "audit.json"
    if args.action == "check":
        assert json.loads(audit.read_text()) == report
        assert json.loads((args.dest / "index.json").read_text()) == {
            k: v[0] for k, v in meta.items()
        }
    else:
        audit.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
        (args.dest / "index.json").write_text(
            json.dumps({k: v[0] for k, v in meta.items()}, indent=2) + "\n"
        )
    print("total bytes", sum(s[1] for s in meta.values()), len(meta), "files")
    print(dict(stats))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["plan", "pack", "check"])
    parser.add_argument("cache", type=Path)
    parser.add_argument("dest", nargs="?", type=Path)
    parser.add_argument("--district", action="append")
    parser.add_argument("--partial", action="store_true", help="diagnostic output only")
    args = parser.parse_args()
    if args.action == "plan":
        args.cache.mkdir(parents=True, exist_ok=True)
        plan(args.cache)
    else:
        pack(args)
