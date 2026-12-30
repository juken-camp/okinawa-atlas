"""Conservative 2D street-map supplements from published GSI drive footprints.
Run from the project root with python scripts/street-gsi.py --write SCRATCH
or --check SCRATCH. Reads the project assets offline. Requires Node 24,
NumPy and Shapely >=2.1. See docs/street-gsi.md.
"""

from pathlib import Path
from hashlib import sha256
import gzip, math, json, collections, gc, sys, base64, subprocess, struct
import numpy as np, shapely as s

if len(sys.argv) != 3 or sys.argv[1] not in ("--check", "--write"):
    raise SystemExit("Specify --write or --check, and a scratch directory.")
repo = Path(".")
work = Path(sys.argv[2])
subprocess.run(["node", "scripts/street-gsi-input.mjs", str(work)], check=True)
D = 0.265  # conservative ticks to metres at 24–27 degrees N


def read(path):
    return json.load(gzip.open(path))


def cached(name):
    return read(work / (name + ".json.gz"))


def polygons(rings, scale=1):
    sizes = np.array([len(r) // 2 for r in rings], np.int32)
    coords = np.array([v for r in rings for v in r], np.float64).reshape(-1, 2) * scale
    return s.polygons(
        s.linearrings(coords, indices=np.repeat(np.arange(len(sizes)), sizes))
    )


def centers(ps):
    box = s.bounds(ps)
    return (box[:, :2] + box[:, 2:]) / 2


def owner(cx, cy):
    return f"{int(cx//8192)+14016}-{int(cy//8192)+6944}"


def keys(ps):
    return [owner(x, y) for x, y in centers(ps)]


def repair(ps):
    invalid = ~s.is_valid(ps)
    if invalid.any():
        ps[invalid] = s.envelope(ps[invalid])
    return ps


def remove(name, mask):
    removed = int((mask & keep).sum())
    keep[mask] = False
    report["removed"][name] = removed
    print(name, removed, int(keep.sum()), flush=True)


def prohibit(name, geom, d):
    if len(geom) == 0:
        return
    ids = np.flatnonzero(keep)
    tr = s.STRtree(geom)
    if np.isscalar(d):
        i, j = tr.query(ps[ids], predicate="dwithin", distance=d)
    else:
        i, j = tr.query(ps[ids], predicate="dwithin", distance=float(np.max(d)))
        ok = s.dwithin(ps[ids[i]], geom[j], d[j])
        i = i[ok]
    bad = np.zeros(len(ps), bool)
    bad[ids[i]] = True
    remove(name, bad)


def edge_guard():
    # The app's walking decoder also includes approaches absent from the drawing.
    walked = 0
    ix = np.flatnonzero(keep)
    tree = s.STRtree(ps[ix])
    blocked = np.zeros(len(ps), bool)
    for file in range(4):
        raw = (work / f"walk-{file}.dat").read_bytes()
        x = np.frombuffer(raw, dtype="=i4")
        n, m = map(int, x[:2])
        xy = x[2 : 2 + 2 * n].reshape(-1, 2)
        degree = np.diff(x[2 + 2 * n : 3 + 3 * n])
        dst = x[3 + 3 * n :]
        assert len(dst) == m and degree.sum() == m
        walked += m
        coords = xy.astype(float) / 1e6
        coords[:, 0] = ((coords[:, 0] + 180) / 360 * 32768 - 28032) * 4096
        coords[:, 1] = (
            (1 - np.arcsinh(np.tan(np.radians(coords[:, 1]))) / np.pi) * 16384 - 13888
        ) * 4096
        src = np.repeat(np.arange(n), degree)
        for start in range(0, m, 60000):
            interval = slice(start, start + 60000)
            segments = s.linestrings(
                np.stack([coords[src[interval]], coords[dst[interval]]], axis=1)
            )
            i, j = tree.query(segments, predicate="dwithin", distance=1.0 / D)
            blocked[ix[j]] = True
    print("directed walk edges", walked, flush=True)
    report["walk_edges"] = walked
    remove("walk", blocked)


def load():
    raw = cached("candidates")
    coordinates = []
    codes = []
    rows = []
    for key, group in raw.items():
        u, v = map(int, key.split("-"))
        off = ((u - 3504) * 32768, (v - 1736) * 32768)
        for idx, (code, coords) in enumerate(group):
            assert 1 <= min(coords) and max(coords) <= 32766
            codes.append(code)
            coordinates.append([a + off[i % 2] for i, a in enumerate(coords)])
            rows.append((key, idx))
    return polygons(coordinates), np.array(codes), rows


def prior(group):
    p = polygons(cached(group), 0.5)
    if group != "schools":
        initial.update(keys(p))
    prohibit(group, repair(p), 1 / D if group != "schools" else 4 / D)


def lines(path):
    rs = read(path)
    sizes = [len(r) // 2 for width, r in rs]
    widths = np.array([w for w, r in rs])
    coords = np.array([x for w, r in rs for x in r], float).reshape(-1, 2) * 0.5
    return (
        s.linestrings(coords, indices=np.repeat(np.arange(len(sizes)), sizes)),
        (widths * 0.5 + 0.75) / D,
    )


def cells():
    info = json.load(open(repo / "detail-index.json"))
    known = set(info)
    edge = s.bounds(ps)
    # Require each 14-tile touched by the ring, including its boundary, to be available.
    covered = np.array(
        [
            all(owner(x, y) in known for x in [x1, x2] for y in [y1, y2])
            for x1, y1, x2, y2 in edge
        ],
        bool,
    )
    remove("missing_14", ~covered)
    seam = np.array([owner(x1, y1) != owner(x2, y2) for x1, y1, x2, y2 in edge])
    report["seams_before"] = int((seam & keep).sum())
    # For this survey reject inter-tile records altogether. No duplicate id or boundary tricks.
    remove("z14_seam", seam)
    affected = s.STRtree(ps)
    centers = cached("centers")
    schools = s.points([[x, y] for slug, x, y, m in centers])
    i, j = affected.query(
        schools,
        predicate="dwithin",
        distance=np.array([455 / m for slug, x, y, m in centers]),
    )
    b = np.zeros(len(ps), bool)
    b[j] = True
    remove("school_455", b)


def classify():
    rem = np.flatnonzero(keep)
    subset = ps[rem]
    geo = s.transform(
        subset,
        lambda xy: np.stack(
            [
                ((xy[:, 0] / 4096 + 28032) / 32768) * 360 - 180,
                np.degrees(
                    np.arctan(np.sinh(np.pi * (1 - (xy[:, 1] / 4096 + 13888) / 16384)))
                ),
            ],
            axis=1,
        ),
    )
    district = read(repo / "public/districts.bin")
    areas = s.STRtree([s.Polygon(a[2][0], a[2][1:]).buffer(0) for a in district])
    i, j = areas.query(geo, predicate="within")
    count = np.bincount(i, minlength=len(rem))
    cities = np.full(len(rem), "未確定", dtype=object)
    for r, q in zip(i, j):
        if count[r] == 1:
            cities[r] = district[q][0]
    print("cities", collections.Counter(cities).most_common(5), flush=True)
    remove("uncertain_city", np.isin(np.arange(len(ps)), rem[cities == "未確定"]))
    return dict(zip(rem, cities))


ps, code, rows = load()
keep = np.ones(len(ps), bool)
initial = collections.Counter()
report = {"total": len(ps), "removed": {}}
remove("bad_geometry", ~s.is_valid(ps) | ~np.isin(code, [3101, 3102]))
cells()
for k in ["schools", "supplement", "osm"]:
    prior(k)
    gc.collect()
g = polygons(cached("grounds"), 0.5)
prohibit("grounds", repair(g), 1 / D)
del g
markers = cached("markers")
if markers:
    prohibit("markers", s.points(np.array(markers) * 0.5), 2 / D)
for kind in cached("line-types"):
    path = work / f"lines-{kind}.json.gz"
    geom, margin = lines(path)
    prohibit(path.name.split(".")[0], geom, margin)
    del geom, margin
gc.collect()
edge_guard()
ii, jj = s.STRtree(ps).query(ps, predicate="dwithin", distance=0.5 / D)
bad = np.zeros(len(ps), bool)
bad[ii[ii != jj]] = True
remove("neighbour_0_5", bad)
cities = classify()
tiles = keys(ps)
counts = collections.Counter()
by_city = collections.defaultdict(collections.Counter)
for i in np.flatnonzero(keep):
    k = tiles[i]
    counts[k] += 1
    bucket = by_city[cities[i]]
    bucket["n"] += 1
    bucket[str(code[i])] += 1
    if not initial[k]:
        bucket["no_building_tile"] += 1
    if initial[k] < 25:
        bucket["below25_tile"] += 1
report["accepted"] = int(keep.sum())
report["tiles"] = len(counts)
report["by_city"] = dict(by_city)
report["by_tile"] = {
    k: dict(base=initial[k], more=n) for k, n in sorted(counts.items())
}
report["first"] = {
    k: dict(
        tiles=sum(initial[t] < k for t in counts),
        buildings=sum(n for t, n in counts.items() if initial[t] < k),
    )
    for k in [1, 5, 25, 100, 250, 500, 1000]
}
report["codes"] = dict(collections.Counter(str(c) for c in code[keep]))
print(report["first"], report["codes"], flush=True)
assert report["accepted"] + sum(report["removed"].values()) == report["total"]


# Preserve the published record order. Combining the complete original file and
# mask in a single SHA-256 binds every bit to exactly one approved sequence.
def emit(name, value):
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n"
    path = Path(name)
    if sys.argv[1] == "--write":
        path.write_text(text)
    elif path.read_text() != text:
        raise SystemExit(f"Unexpected survey output: {path}")
    return len(text.encode())


districts = {}
for i, (k, j) in enumerate(rows):
    entry = districts.setdefault(k, [0, 0, bytearray()])
    assert entry[0] == j
    entry[0] += 1
    if j % 8 == 0:
        entry[2].append(0)
    if keep[i]:
        entry[1] += 1
        entry[2][j // 8] |= 1 << (j % 8)


# The existing OKB1 encoder writes n/type/front and two u16 coordinates,
# followed by 1–3 varint bytes per signed tick delta. This index records only
# boundaries. Geometry always goes through the production readSettlement.
def selection(data, candidates, mask):
    spans = []
    offset = 12
    for j, (code, ring) in enumerate(candidates):
        begin = offset
        offset += 7
        for i in range(2, len(ring)):
            delta = ring[i] - ring[i - 2]
            u = (delta << 1) ^ (delta >> 31)
            offset += 1 + int(u >= 128) + int(u >= 16384)
        if not (mask[j // 8] & (1 << (j % 8))):
            continue
        tile = (ring[1] // 8192) * 4 + ring[0] // 8192
        if not spans or spans[-1][0] != tile:
            spans.append([tile, j, 0, begin, 0])
        spans[-1][2] = j + 1 - spans[-1][1]
        spans[-1][4] = offset - spans[-1][3]
    assert offset == len(gzip.decompress(data))
    return b"".join(struct.pack("<BHHII", *s) for s in spans)


candidates = cached("candidates")

index = {}
for k, (n, total, mask) in sorted(districts.items()):
    if not total:
        continue
    data = (repo / "public" / "settlements" / f"{k}.bin").read_bytes()
    spans = selection(data, candidates[k], mask)
    index[k] = [
        n,
        len(data),
        total,
        sha256(data + mask + spans).hexdigest(),
        base64.b64encode(mask).decode(),
        base64.b64encode(spans).decode(),
    ]
# One bit per occupied z16 subtile in the selected z14. Cover full bounds.
grid = collections.defaultdict(int)
for i, (x0, y0, x1, y1) in zip(np.flatnonzero(keep), s.bounds(ps[keep])):
    key = tiles[i]
    assert key == owner(x0, y0) == owner(x1, y1)
    for v in range(int(y0 // 2048) % 4, int(y1 // 2048) % 4 + 1):
        for u in range(int(x0 // 2048) % 4, int(x1 // 2048) % 4 + 1):
            grid[key] |= 1 << (4 * v + u)
stamps = cached("stamps")
small = {k: mask for k, mask in sorted(grid.items())}
guard = {k: stamps[k] for k in small}
report["source_hashes_digest"] = sha256(
    json.dumps(cached("hashes"), sort_keys=True).encode()
).hexdigest()
report["grid_bytes"] = emit("detail-gsi-grid.json", small)
report["index_bytes"] = emit("detail-gsi.json", {"districts": index, "guards": guard})
report["districts"] = len(index)
print("size", report["grid_bytes"], report["index_bytes"], flush=True)
(work / "coverage.json").write_text(json.dumps(report, ensure_ascii=False, indent=1))
