"""Build optional Latin spelling / postal code lookups without point data.

Geolonia Japanese Addresses v2 (CC BY 4.0) and Japan Post KEN_ALL_ROME.
These are spelling aliases only. Never assign coordinates from a postal code.
Use the same municipality JSON cache as address-points.py, not a web API at runtime.
"""

from collections import defaultdict, Counter
from pathlib import Path
import argparse
import csv
import gzip
import io
import json
import re
import runpy
import zipfile


def key(s):
    return re.sub(r"大字|字|\s", "", s)


def latin(s):
    return re.sub(r"[\s'-]", "", s.lower())


def post_codes(path):
    areas = defaultdict(set)
    with zipfile.ZipFile(path) as z, z.open("KEN_ALL_ROME.CSV") as f:
        for code, pref, city, part, _, _, name in csv.reader(io.TextIOWrapper(f, encoding="cp932")):
            if pref != "沖縄県" or "（" in part or "以下に記載がない場合" in part:
                continue
            assert re.fullmatch(r"90[0-7]\d{4}", code)
            areas[city.split("　")[-1], key(part)].add((code, latin(name)))
    return areas


# When neither source has a spelling, use a search key transcribed from
# that area's kana only. Do not infer which public entrances exist.
transcribed = {
    "アザシモセイド": "shimoseido",
    "アザクニナオ": "kuninao",
    "アザヒガシ": "higashi",
    "アザノグニ": "noguni",
    "アザノザト": "nozato",
    "アザナカハラ": "nakahara",
    "アザアニヤ": "aniya",
    "イラブ": "irabu",
    "アザカラカワ": "karakawa",
    "アザダクジヤク": "dakujiyaku",
    "アザウクダ": "ukuda",
    "アザウドンシチ": "udonshichi",
    "アザモリネ": "morine",
    "アザマエシマ": "maeshima",
    "アザマキバル": "makibaru",
    "アザオヤシ": "oyashi",
    "アザナガタ": "nagata",
}


def generate(cache, post, download, destination):
    points = runpy.run_path(str(Path(__file__).with_name("address-points.py")))
    cache.mkdir(exist_ok=True, parents=True)
    with gzip.open("public/addresses/index.bin") as f:
        current = json.load(f)
    names = defaultdict(set)
    postal = post_codes(post)
    counties = {}
    pref = points["PREF"]
    retrieve = points["retrieve"]
    for entry in json.loads(retrieve(cache, pref + ".json", download))["data"]:
        city = entry["city"]
        counties[city] = entry.get("county_r", "").split("-")[0].lower()
        file = entry.get("county", "") + city + ".json"
        data = json.loads(retrieve(cache, pref + "/" + file, download))
        assert data["meta"]["updated"] == current["built"], city
        for row in data["data"]:
            town = row.get("oaza_cho", "")
            name = row.get("oaza_cho_r", "")
            if not (town and name):
                continue
            if row.get("koaza"):
                if not row.get("koaza_r"):
                    continue
                town += row["koaza"]
                name += row["koaza_r"]
            names[city, town, row.get("chome_n", 0)].add(latin(name))

    areas = defaultdict(set)
    codes = {}
    stats = Counter()
    for city, area, kana, chome, *_ in current["towns"]:
        k = city, key(area)
        base = names[city, area, chome]
        if base:
            stats["Geolonia"] += 1
            areas[k].update(base)
        if len(postal[k]) == 1:
            code, alt = next(iter(postal[k]))
            codes[k] = code
            if not base:
                stats["postalOnly"] += 1
            elif alt not in base:
                stats["alternate"] += 1
            areas[k].add(alt)
        if not base and len(postal[k]) != 1:
            stats["transcribed"] += 1
            areas[k].add(transcribed[kana])

    # Include places represented only by a town point, e.g. Kumejima.
    with Path("addresses.json").open() as f:
        for full, x, y in json.load(f):
            if not points["supported"](x, y):
                continue
            text = full.split("郡")[-1]
            city = next(c for c in counties if text.startswith(c))
            k = city, key(re.sub(r"[一二三四五六七八九十]+丁目$", "", text[len(city):]))
            if len(postal[k]) == 1:
                code, name = next(iter(postal[k]))
                codes[k] = code
                areas[k].add(name)

    output = []
    for city, county in sorted(counties.items()):
        labels = []
        for pair in sorted(areas):
            if pair[0] != city:
                continue
            terms = areas[pair]
            assert all(re.fullmatch("[a-z]+", w) for w in terms), (pair, terms)
            labels.append([pair[1], " ".join(sorted(terms)), codes.get(pair, "")])
        if labels:
            output.append([city, county, labels])
    raw = json.dumps(output, ensure_ascii=False, separators=(",", ":")).encode()
    data = gzip.compress(raw, mtime=0)
    print(dict(stats), "numbered rows.", len(output), "municipalities,", len(areas),
          "areas,", len(set(codes.values())), "postal codes,", len(data), "bytes")
    destination.write_bytes(data)


if __name__ == "__main__":
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument("cache", type=Path)
    arg.add_argument("post", type=Path)
    arg.add_argument("--download", action="store_true")
    arg.add_argument("--dest", type=Path, default=Path("public/address-labels.bin"))
    args = arg.parse_args()
    generate(args.cache, args.post, args.download, args.dest)
