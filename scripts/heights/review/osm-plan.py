"""Test away from Naha. Choose cells by support, never by the observed value or agreement."""

from measures import ROOT, M, json, gzip, np, sh, math, Path
from locations import xy
import collections

districts = json.load(gzip.open(ROOT / "public/districts.bin"))
cities = [r[0] for r in districts]
bounds = sh.STRtree([sh.Polygon(r[2][0], r[2][1:]).buffer(0) for r in districts])
groups = collections.defaultdict(list)
counts = collections.Counter()
for i, h, n, b, v in json.load(gzip.open("osm-tags.json.gz")):
    g = sh.Polygon(v)
    if not g.is_valid:
        continue
    hit = bounds.query(g, predicate="within")
    if len(hit) != 1:
        continue
    city = cities[hit[0]]
    if city == "那覇市":
        continue
    c = [xy(x, y, 15) for x, y in v]
    tx, ty = [math.floor((min(a) + max(a)) / 2) for a in zip(*c)]
    r = [(x - (tx if j == 0 else ty)) * 4096 for pt in c for j, x in enumerate(pt)]
    a = sh.Polygon(np.array(r).reshape(-1, 2)).area * M * M
    if not 14 <= a <= 2900:
        continue
    key = f"{tx}-{ty}"
    groups[key].append([r, i, h, n, b, city])
    counts[city] += 1
print(
    "Outside Naha municipal full footprint",
    len(counts),
    "municipalities",
    len(groups),
    "tiles",
    sum(counts.values()),
    "ways",
    "metres",
    sum(bool(p[2]) for s in groups.values() for p in s),
    flush=True,
)
print("Dominant sources", counts.most_common(10), flush=True)
baseline = {
    line.split()[1]
    for f in ("samples.txt", "calibrate.txt")
    for line in open(Path(__file__).parent / f)
}


def url(k):
    return (
        "https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/15/"
        + k.replace("-", "/")
        + ".pbf"
    )


have = {k for k in groups if url(k) in baseline}
info = lambda k: (
    sum(1 for r in groups[k] if r[2]),
    sum(1 for r in groups[k] if r[3]),
    collections.Counter(r[5] for r in groups[k]).most_common(1)[0][0],
)
before = [r for k in sorted(have) for r in groups[k]]
print(
    "Existing sample",
    len(have),
    "ways",
    len(before),
    "heights",
    sum(bool(r[2]) for r in before),
    flush=True,
)
# Cover every outside-Naha cell with a direct metre tag, independent of its value.
# Add six more well-supported cells for the floor-count control, at most one per city.
new = sorted(k for k in groups if k not in have and info(k)[0])
picked = set()
for k in sorted(groups, key=lambda k: (-info(k)[1], k)):
    if len(picked) >= 6:
        break
    h, n, city = info(k)
    if k in have or k in new or city in picked or not n:
        continue
    new.append(k)
    picked.add(city)
with open("external.txt", "w") as out:
    for k in new:
        print("out-" + k + ".pbf", url(k), "1100000", file=out)
allkeys = sorted(have | set(new))
with open("external-plan.tsv", "w") as out:
    print("tile", "m", "levels", "main_city", "additional", sep="\t", file=out)
    for k in allkeys:
        print(k, *info(k), int(k in new), sep="\t", file=out)
with gzip.open("external-ways.json.gz", "wt") as f:
    json.dump(
        {k: groups[k] for k in allkeys}, f, separators=(",", ":"), ensure_ascii=False
    )
print(
    "Additional sample",
    len(new),
    "heights",
    sum(info(k)[0] for k in new),
    "levels",
    sum(info(k)[1] for k in new),
    flush=True,
)

# Additional, geographically disjoint sample used only after the blend was defined.
used14 = {tuple(int(v) // 2 for v in k.split("-")) for k in allkeys}
for tile_url in baseline:
    if tile_url.endswith(".pbf"):
        left, right = tile_url[:-4].split("/")[-2:]
        used14.add((int(left) // 2, int(right) // 2))
preferred = set()
extra = []
original = collections.Counter(info(k)[2] for k in allkeys)
for k in sorted(groups, key=lambda k: (original[info(k)[2]] >= 2, -info(k)[1], k)):
    if len(extra) >= 12:
        break
    h, n, city = info(k)
    if city in preferred or n < 8 or k in allkeys:
        continue
    cell = tuple(int(v) // 2 for v in k.split("-"))
    if cell in used14:
        continue
    used14.add(cell)
    preferred.add(city)
    extra.append(k)
with open("prospective.txt", "w") as out:
    for k in extra:
        print("extra-" + k + ".pbf", url(k), "1100000", file=out)
with gzip.open("prospective-ways.json.gz", "wt") as f:
    json.dump(
        {k: groups[k] for k in extra}, f, separators=(",", ":"), ensure_ascii=False
    )
print(
    "Prospective support",
    len(extra),
    "cells",
    [(k, info(k)) for k in extra],
    flush=True,
)
