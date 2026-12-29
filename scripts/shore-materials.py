"""Select coast cells near existing lanes for an offline GSI surface study.
Run from the repository root with NumPy and Shapely 2.
    python scripts/shore-materials.py plan CACHE
    WORK=CACHE node scripts/coast-tiles.mjs --download
    python scripts/shore-materials.py pack CACHE OUTPUT
The map grid, way positions and projected units match drive/plot-layer.ts.
"""

import gzip, json, math, sys
from pathlib import Path
from collections import Counter
import numpy as np
import shapely as sh

keys = sorted(json.load(open("map-index.json")))


def read(group, k):
    f = Path("public") / group / (k + ".bin")
    return json.loads(gzip.decompress(f.read_bytes())) if f.exists() else []


def coast(k):
    return [r[1:] for r in read("wayside", k) if r[0] == "coast"]


def near(k, group, d=1):
    u, v = map(int, k.split("-"))
    for a in range(u - d, u + d + 1):
        for b in range(v - d, v + d + 1):
            j = f"{a}-{b}"
            if j in keys:
                for row in read(group, j):
                    yield a, b, row


def desired():
    wanted = Counter()
    per = Counter()
    for k in keys:
        u, v = map(int, k.split("-"))
        coasts = coast(k)
        if not coasts:
            continue
        a, b = (u - 3504) * 8832, (v - 1736) * 8832
        db = []
        for x, y, line in near(k, "lanes"):
            if len(line) < 5:
                continue
            _, c, d, e, f = line[:5]
            C, D, E, F = [
                q * 69 / 128 + 8832 * dz
                for q, dz in ((c, x - u), (d, y - v), (e, x - u), (f, y - v))
            ]
            if (
                min(C, E) > 9152
                or max(C, E) < -320
                or min(D, F) > 9152
                or max(D, F) < -320
            ):
                continue
            db.append([(C + a, D + b), (E + a, F + b)])
        if not db:
            continue
        ls = sh.linestrings(db)
        qs = sh.linestrings(np.reshape(coasts, (-1, 2, 2)))
        tree = sh.STRtree(ls)
        hit = tree.query(qs, predicate="dwithin", distance=267)[0]
        for j in np.unique(hit):
            c, d, e, f = coasts[j]
            n = max(1, math.ceil(math.hypot(e - c, f - d) / 46))
            for i in range(n + 1):
                x = 3504 * 4 + (c + (e - c) * i / n) / 2208
                z = 1736 * 4 + (d + (f - d) * i / n) / 2208
                for a in range(int(x - 0.013), int(x + 0.013) + 1):
                    for b in range(int(z - 0.013), int(z + 0.013) + 1):
                        wanted[f"{a}-{b}"] += 1
        per[k] = len(np.unique(hit))
    print(
        len(keys),
        len(per),
        sum(per.values()),
        len(wanted),
        Counter(int(math.log10(n)) for n in wanted.values()),
    )
    return dict(sorted(wanted.items()))


def fingerprint(rows):
    result = 2166136261
    for row in rows:
        for n in row:
            result = (result ^ math.floor(n * 10 + 0.5)) * 16777619 & 0xFFFFFFFF
    return result


def read_gsi(folder):
    table = json.load(open(folder / "plan.json"))
    sums = {}
    lines = []
    marks = []
    sand = []
    deck = []
    for k in sorted(table):
        saved = folder / "raw" / (k + ".gz")
        if not saved.exists():
            raise ValueError(f"No tile {k}")
        key, digest, rows = json.loads(gzip.decompress(saved.read_bytes()))
        if k != key or len(digest) != 64:
            raise ValueError(k)
        sums[k] = digest
        x, z = map(int, k.split("-"))
        for code, kind, extent, rings in rows:
            if not rings:
                continue
            base = np.array([x - 3504 * 4, z - 1736 * 4]) * 2208
            for points in rings:
                a = base + np.reshape(points, (-1, 2)) * (2208 / extent)
                if kind == 1 and code == 7601:
                    marks.extend(a)
                if kind == 2 and code in (5101, 5102, 5103, 5411):
                    for p, q in zip(a[:-1], a[1:]):
                        u, v = q - p
                        if u * u + v * v >= 0.04:
                            lines.append([*p, *q, 3 if code == 5411 else code - 5100])
                if kind == 3 and code in (7403, 5411) and len(a) >= 3:
                    poly = sh.Polygon(a)
                    if poly.is_valid and poly.area >= 0.5:
                        (sand if code == 7403 else deck).append(poly)
                    # Only the outer ring describes the filled area.
                    break
    return np.asarray(lines), marks, sand, deck, sums


def coast_study(folder, output):
    from hashlib import sha256
    from collections import defaultdict

    gsi, marks, sand, deck, sums = read_gsi(folder)
    osm_sand = []
    for k, shapes in json.loads(
        gzip.decompress(Path("public/shores.bin").read_bytes())
    ).items():
        u, v = map(int, k.split("-"))
        for ring in shapes:
            if len(ring) < 6:
                continue
            a = (
                np.array([u - 3504, v - 1736]) * 8832
                + np.reshape(ring, (-1, 2)) * 8832 / 4096
            )
            p = sh.Polygon(a)
            if p.is_valid and p.area >= 5:
                osm_sand.append(p)
    source = {k: coast(k) for k in keys}
    data = np.asarray([r for seq in source.values() for r in seq], dtype=float)
    edges = data.reshape((-1, 2, 2))
    spans = np.linalg.norm(edges[:, 1] - edges[:, 0], axis=1)
    # Resolve long straight shore segments in roughly ten-metre intervals.
    pieces = np.clip(np.ceil(spans / 10), 1, 40).astype(int)
    ids = np.repeat(np.arange(len(spans)), pieces)
    first = np.cumsum(pieces) - pieces
    u = (np.arange(len(ids)) - first[ids] + 0.5) / pieces[ids]
    pos = edges[ids, 0, :] * (1 - u[:, None]) + edges[ids, 1, :] * u[:, None]

    def tangents(a):
        d = a[:, 1] - a[:, 0]
        return d / np.maximum(np.linalg.norm(d, axis=1)[:, None], 0.01)

    directions = tangents(edges)
    p = sh.points(pos)

    def close(things, dist):
        found = np.zeros(len(p), dtype=bool)
        if len(things):
            a, _ = sh.STRtree(things).query(p, "dwithin", distance=dist)
            found[a] = True
        return found

    # Match by distance and direction. Do not shift any part of the OSM
    # footprint, or label another coastline across a narrow channel.
    cand = gsi[:, :4].reshape((-1, 2, 2))
    g = sh.linestrings(cand)
    tree = sh.STRtree(g)
    m, src = tree.query(p, "dwithin", distance=7.0)
    d = sh.distance(p[m], g[src])
    dot = np.abs(np.sum(directions[ids[m]] * tangents(cand)[src], axis=1))
    score = d + 8 * (1 - dot)
    valid = (dot >= 0.81) & (d <= 6.5)
    order = np.lexsort((src, score, m))
    order = order[valid[order]]
    i = order[np.r_[True, np.diff(m[order]) != 0]]
    kind = np.zeros(len(ids), dtype=np.uint8)
    kind[m[i]] = gsi[src[i], 4]
    # Code 1 is unclassified terrain. A gravel symbol supports a
    # transition near the symbol, not a measured beach boundary.
    # The symbols are set inland, with a median spacing of several
    # metres. Use only the general part of a surveyed coastline. Never
    # override a rock or a quay based on distance to a symbol.
    near_sand = close(sh.points(marks), 18.0)
    kind[(kind == 1) & near_sand] = 4
    kind[(kind <= 1) & close(sand, 3.0)] = 4
    kind[((kind <= 1) | (kind == 4)) & close(osm_sand, 4.25)] = 5
    kind[(kind <= 1) & close(deck, 2.0)] = 3
    kind[kind == 1] = 0

    # An older revetment can end before a newly extended pier. Only carry
    # its finish onto a narrow convex U-end when BOTH long sides also run
    # beside a recorded engineered edge. Keep this inference distinct.
    join = defaultdict(list)
    leave = defaultdict(list)
    for j, (x, z, X, Z) in enumerate(data):
        join[X, Z].append(j)
        leave[x, z].append(j)
    hard = sh.STRtree(g[gsi[:, 4] == 3])
    hard_dir = tangents(cand)[gsi[:, 4] == 3]
    extensions = 0

    def corroborated(j):
        line = sh.LineString(edges[j])
        hits = hard.query(line, "dwithin", distance=19.0)
        if not len(hits):
            return False
        return np.any(abs(hard_dir[hits] @ directions[j]) > 0.94)

    def turns(a, b):
        x, y = directions[a]
        u, v = directions[b]
        return x * v - y * u < -0.92

    # The shoulder of a narrow pier often steps out once before it
    # joins the mainland. Continue at most two short segments back,
    # constrained by the opposite root and the recorded embankment.
    def toe(start, opposite, reverse, width):
        k = start
        travelled = 0.0
        for _ in range(2):
            candidates = (join if reverse else leave)[tuple(edges[k, int(not reverse)])]
            if len(candidates) != 1:
                return
            k = candidates[0]
            travelled += spans[k]
            if travelled > min(34, 1.8 * width):
                return
            lo = first[k]
            part = kind[lo : lo + pieces[k]]
            if np.any((part != 0) & (part != 3)):
                return
            end = edges[k, int(not reverse)]
            mid = edges[k].mean(axis=0)
            if np.linalg.norm(end - opposite) > min(30, 1.42 * width):
                return
            if not len(hard.query(sh.Point(mid), "dwithin", distance=17)):
                return
            part[part == 0] = 6

    for j in np.flatnonzero((spans >= 3.0) & (spans < 30.0)):
        left = join[tuple(edges[j, 0])]
        right = leave[tuple(edges[j, 1])]
        if len(left) != 1 or len(right) != 1:
            continue
        a, b = left[0], right[0]
        if min(spans[a], spans[b]) < max(spans[j] * 1.68, 24):
            continue
        if max(spans[a], spans[b]) > 180 or directions[a] @ directions[b] > -0.965:
            continue
        if not turns(a, j) or not turns(j, b):
            continue
        if not corroborated(a) or not corroborated(b):
            continue
        # Keep recorded rock, sand and direct quay classifications.
        for num in (a, j, b):
            part = kind[first[num] : first[num] + pieces[num]]
            if np.any(part == 0):
                extensions += 1
            part[part == 0] = 6
        toe(a, edges[b, 1], True, spans[j])
        toe(b, edges[a, 0], False, spans[j])

    # Bridge a tiny survey break only when both adjacent edges are
    # sand and there is also a local gravel symbol. No recursive growth.
    for j in np.flatnonzero((spans > 0) & (spans <= 8)):
        if kind[first[j]] or not near_sand[first[j]]:
            continue
        left, right = join[tuple(edges[j, 0])], leave[tuple(edges[j, 1])]
        if len(left) == len(right) == 1:
            a, b = left[0], right[0]
            if (
                kind[first[a] + pieces[a] - 1] in (4, 5)
                and kind[first[b]] in (4, 5)
                and directions[a] @ directions[b] > 0.4
            ):
                kind[first[j]] = 7

    print(
        "OSM edges and samples",
        len(data),
        len(kind),
        "GSI lines/marks",
        len(g),
        len(marks),
        "source counts",
        Counter(map(int, kind)),
        "extensions",
        extensions,
    )
    table = {}
    checked = {}
    offset = 0
    for k, r in source.items():
        n = len(r)
        if not n:
            continue
        a = first[offset]
        columns = pieces[offset : offset + n]
        sample = kind[a : a + sum(columns)]
        offset += n
        if not sample.any():
            continue
        # Store one run per source edge. A single digit covers a whole
        # uniform edge. Empty strings are unknown, not flat grey quays.
        attrs = []
        for c, num in zip(np.cumsum(columns) - columns, columns):
            part = sample[c : c + num]
            if np.all(part == part[0]):
                attrs.append(str(part[0]) if part[0] else "")
            else:
                attrs.append("".join(map(str, part)))
        table[k] = [fingerprint(r), ",".join(attrs)]
        checked[k] = [n, len(sample), int(np.count_nonzero(sample))]
    raw = json.dumps([1, table], separators=(",", ":")).encode()
    blob = gzip.compress(raw, compresslevel=9, mtime=0)
    output.mkdir(exist_ok=True, parents=True)
    (output / "shore-materials.bin").write_bytes(blob)
    audit = {
        "source": sums,
        "shorePaths": len(data),
        "sampleCount": len(kind),
        "classes": {str(i): int(np.count_nonzero(kind == i)) for i in range(8)},
        "sections": checked,
        "bytes": len(blob),
        "digest": sha256(raw).hexdigest(),
    }
    (output / "audit.json").write_text(
        json.dumps(audit, sort_keys=True, indent=2) + "\n"
    )
    print(len(table), "active districts", len(blob), "bytes", audit["digest"])


if __name__ == "__main__":
    job = sys.argv[1]
    dest = Path(sys.argv[2])
    dest.mkdir(exist_ok=True, parents=True)
    if job == "plan":
        result = desired()
        (dest / "plan.json").write_text(json.dumps(result, indent=2) + "\n")
    elif job == "pack":
        coast_study(dest, Path(sys.argv[3]))
    else:
        raise ValueError(job)
