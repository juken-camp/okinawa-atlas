"""Build an offline address index for the four route areas.
Data: Geolonia Japanese Addresses v2 (CC BY 4.0), based on Digital Agency ABR.
Only the build step contacts the data source. The browser queries static assets.
"""
import argparse
from collections import Counter
import hashlib
import heapq
import csv
import gzip
import json
from pathlib import Path
import subprocess
import time
import urllib.parse

import shapely  # 2.x

ROOT = "https://japanese-addresses-v2.geoloniamaps.com/api/ja/"
PREF = "沖縄県"


def retrieve(cache, name, download):
    path = cache / (name.split("/")[-1] + ".gz")
    if path.exists():
        return gzip.decompress(path.read_bytes())
    if not download:
        raise FileNotFoundError(path)
    url = ROOT + urllib.parse.quote(name)
    time.sleep(0.35)
    result = subprocess.run(
        ["curl", "-fsSL", "--max-time", "70", "--retry", "2", url],
        stdout=subprocess.PIPE, check=True)
    data = result.stdout
    if name.endswith(".json"):
        assert "data" in json.loads(data)
    else:
        assert b"=END=" in data[:1000000]
    path.write_bytes(gzip.compress(data, compresslevel=2, mtime=0))
    return data


def sources(cache, download):
    for city in json.loads(retrieve(cache, PREF + ".json", download))["data"]:
        name = city.get("county", "") + city["city"]
        prefix = PREF + "/" + name
        meta = json.loads(retrieve(cache, prefix + ".json", download))
        kinds = {k for row in meta["data"] for k in row.get("csv_ranges", {})}
        files = {kind: retrieve(cache, prefix + "-" + kind + ".txt", download)
                 for kind in sorted(kinds)}
        yield city, meta, files


# These four envelopes are the route graph bounds in map-state.ts.
def supported(x, y):
    return (127.08 < x < 128.49 and 25.76 < y < 27.73
            or 126.50 < x < 126.99 and 26.20 < y < 26.49
            or 124.99 < x < 125.65 and 24.59 < y < 25.06
            or 123.40 < x < 124.55 and 24.00 < y < 24.75)


def varint(out, n):
    assert 0 <= n < 2**30
    while n > 127:
        out.append(128 + n % 128)
        n //= 128
    out.append(n)


def encode(rows):
    last_a = last_b = last_x = last_y = 0
    out = bytearray()
    for (a, b, c), (x, y) in sorted(rows.items()):
        if a != last_a:
            last_b = 0
        varint(out, a - last_a)
        varint(out, b - last_b)
        varint(out, c)
        for diff in (x - last_x, y - last_y):
            varint(out, 2 * diff if diff >= 0 else -2 * diff - 1)
        last_a, last_b, last_x, last_y = a, b, x, y
    return out


def boundaries():
    # Parts of the source include points assigned to another island. Check
    # against the same municipal polygons used on the map. Allow ~120 m for
    # geometry simplification and coastal landfill, but not distant locations.
    groups = {}
    with gzip.open("public/districts.bin") as data:
        for city, _, rings in json.load(data):
            poly = shapely.Polygon(rings[0], rings[1:])
            groups.setdefault(city, []).append(poly.buffer(.0012))
    return {k: shapely.union_all(v) for k, v in groups.items()}


def collect(city, meta, files, stats, district):
    for t in meta["data"]:
        area = t.get("oaza_cho", "") + t.get("koaza", "")
        kana = t.get("oaza_cho_k", "") + t.get("koaza_k", "")
        # Parcel numbers often refer to an entirely different location from
        # the same block + house number. Never mix them in residential areas.
        residential = bool(t.get('rsdt'))
        kind = "住居表示" if residential else "地番"
        r = t.get("csv_ranges", {}).get(kind)
        if not area or not r:
            continue
        raw = files[kind][r['start']:r['start'] + r['length']]
        reader = csv.reader(raw.decode().splitlines())
        assert next(reader) == [kind, area + t.get('chome', '')]
        assert next(reader) == (['blk_num', 'rsdt_num', 'rsdt_num2', 'lng', 'lat']
                                if residential else ['prc_num1', 'prc_num2', 'prc_num3', 'lng', 'lat'])
        rows = {}
        duplicates = set()
        for a, b, c, x, y in reader:
            if not x or not y:
                stats['no_position'] += 1
                continue
            x, y = round(float(x) * 1e5), round(float(y) * 1e5)
            if not supported(x / 1e5, y / 1e5):
                stats['outside'] += 1
                continue
            if not a.isdigit() or b and not b.isdigit() or c and not c.isdigit():
                stats['non_numeric'] += 1
                continue
            key = (int(a), int(b or 0), int(c or 0))
            if key[0] == 0 or b and key[1] == 0 or c and (key[1] == 0 or key[2] == 0):
                stats['zero_number'] += 1
                continue
            if key in rows and rows[key] != (x, y):
                duplicates.add(key)
            rows[key] = (x, y)
        for key in duplicates:
            del rows[key]
        stats['ambiguous'] += len(duplicates)
        if rows:
            valid = shapely.contains_xy(district, [x / 1e5 for x, y in rows.values()],
                                        [y / 1e5 for x, y in rows.values()])
            stats['outside_municipality'] += len(rows) - int(valid.sum())
            rows = {k: v for (k, v), keep in zip(rows.items(), valid) if keep}
        if rows:
            stats[kind] += len(rows)
            yield ([city['city'], area, kana, t.get('chome_n', 0), int(residential)], encode(rows))


def generate(cache, download, dest):
    dest.mkdir(parents=True, exist_ok=True)
    stats = Counter()
    districts = boundaries()
    towns, cities, builds = [], set(), set()
    for city, meta, files in sources(cache, download):
        builds.add(meta["meta"]["updated"])
        towns.extend(collect(city, meta, files, stats, districts[city["city"]]))
        cities.add(city["city"])
    assert len(cities) == 41 and len(builds) == 1
    assert stats['住居表示'] > 220000 and stats['地番'] > 1450000
    # Balance the batches by size, mixing distant towns. A request URL
    # never carries a query string, municipality, coordinates or house number.
    batches = [bytearray() for _ in range(18)]
    heap = [(0, i) for i in range(len(batches))]
    index = []
    for details, data in sorted(towns, key=lambda t: (-len(t[1]), *t[0])):
        start, i = heapq.heappop(heap)
        index.append([*details, i, start, len(data)])
        batches[i].extend(data)
        heapq.heappush(heap, (len(batches[i]), i))
    names = []
    size = 0
    for buf in batches:
        body = gzip.compress(bytes(buf), compresslevel=8, mtime=0)
        name = hashlib.sha256(body).hexdigest()[:12]
        names.append(name)
        (dest / (name + '.bin')).write_bytes(body)
        size += len(body)
    stats['municipalities'] = len({t[0] for t in index})
    stats['towns'] = len(index)
    table = dict(built=builds.pop(), counts=stats, parts=names, towns=sorted(index))
    raw = json.dumps(table, ensure_ascii=False, separators=(',', ':')).encode()
    (dest / 'index.bin').write_bytes(gzip.compress(raw, mtime=0))
    print(stats, size, 'bytes', flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--download", action="store_true")
    parser.add_argument("--dest", type=Path, default=Path("public/addresses"))
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    generate(args.cache, args.download, args.dest)