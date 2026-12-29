"""Geolonia Japanese Addresses (CC BY 4.0). Preserve neighbourhood names."""

import argparse
import gzip
import json
import re
from collections import defaultdict
from pathlib import Path
import subprocess
import urllib.parse


def fetch(name, cache):
    if cache:
        return json.loads((cache / (name.split("/")[-1] + ".json")).read_bytes())
    url = "https://geolonia.github.io/japanese-addresses/api/" + urllib.parse.quote(name) + ".json"
    return json.loads(subprocess.check_output(["curl", "-fsSL", "--retry", "2", url]))


def centroids(cache):
    # Keep v1's coordinates. Where available, use v2's spelling of the
    # combined name. Some cities, e.g. Nanjo, supply the same area both as
    # a single field and as two fields. Prefer the row with the full name.
    with gzip.open("public/addresses/index.bin") as f:
        known = {(city, area.replace("字", "")): area
                 for city, area, *_ in json.load(f)["towns"] if "字" in area}
    cities = fetch("ja", cache)["沖縄県"]
    assert len(cities) == 41
    for city in cities:
        records = fetch("ja/沖縄県/" + city, cache)
        complete = {r["town"].replace("字", "") for r in records
                    if not r.get("koaza") and r["lng"] and r["lat"]}
        for row in records:
            if not row["lng"] or not row["lat"]:
                continue
            area = row["town"].replace("（大字なし）", "")
            if small := row.get("koaza"):
                key = (area + small).replace("字", "")
                if key in complete:
                    continue
                area = known.get((city.split("郡")[-1], key), area + small)
            if area:
                yield [city + area, row["lng"], row["lat"]]


def supplement(existing, cache):
    """Missing named points only. Check v2 against the 2020 CODH town
    boundaries in the 3D guide. Neither source describes parcel entrances."""
    import shapely

    def label(name):
        area = name.split("郡")[-1].replace("字", "")
        return re.sub(r"[一二三四五六七八九十]+丁目$", "", area)

    present = {label(n) for n, *_ in existing}
    with gzip.open("public/addresses/index.bin") as f:
        index = json.load(f)
    missing = {c + n: (c, n) for c, n, _, chome, *_ in index["towns"]
               if not chome and label(c + n) not in present}
    regions = defaultdict(list)
    with gzip.open("public/guide-towns.bin") as f:
        for city, name, rings in json.load(f):
            if city + name not in missing:
                continue
            paths = [list(zip(r[::2], r[1::2])) for r in rings]
            regions[city + name].append(shapely.Polygon(paths[0], paths[1:]))
    for full in sorted(regions):
        city, area = missing[full]
        files = list(cache.glob("*" + city + ".json.gz"))
        if len(files) != 1:
            raise ValueError("Check city cache for " + city)
        with gzip.open(files[0]) as f:
            data = json.load(f)
        assert data["meta"]["updated"] == index["built"]
        rows = [r for r in data["data"] if r.get("point")]
        same = [r for r in rows if r.get("oaza_cho") == area and not r.get("koaza")]
        # Require the koaza to be unambiguous within the same city.
        if not same and "字" in area:
            part = area.split("字")[-1]
            if sum(c == city and n.split("字")[-1] == part for c, n, *_ in index["towns"]) != 1:
                continue
            same = [r for r in rows if not r.get("oaza_cho") and r.get("koaza") == part]
        if len(same) != 1:
            continue
        x, y = (round(v * 1e6) for v in same[0]["point"])
        if not any(shape.contains(shapely.Point(x, y)) for shape in regions[full]):
            # A point from a different area must not stand in for a town.
            # Use an interior point only for a single unambiguous polygon.
            if len(regions[full]) != 1:
                continue
            p = regions[full][0].representative_point()
            x, y = round(p.x), round(p.y)
            assert regions[full][0].contains(shapely.Point(x, y))
            print("computed town reference (2020 CODH polygon)", full)
        else:
            print("v2 representative confirmed in polygon", full)
        yield [files[0].name[:-8] + area, x / 1e6, y / 1e6]


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--cache", type=Path, help="v1 ja.json and {city}.json files")
    p.add_argument("--v2-cache", type=Path, help="Address-points JSON cache for additional verified areas")
    p.add_argument("--dest", type=Path, default=Path("addresses.json"))
    args = p.parse_args()
    result = list(centroids(args.cache))
    if args.v2_cache:
        result += list(supplement(result, args.v2_cache))
    assert len({r[0] for r in result}) == len(result) > 1200
    args.dest.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
    print(len(result), "unique neighbourhoods")
