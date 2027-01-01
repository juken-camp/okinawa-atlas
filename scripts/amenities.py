"""Build two independent local catalogues. Run in the root with Python 3,
pyosmium, Shapely 2.x and Node 24. See docs/places.md for offline regeneration.
Only a build with --download accesses the municipal data catalogue.
"""

import argparse
from collections import Counter, defaultdict
import csv
import gzip
from hashlib import sha256
import json
import math
from pathlib import Path
import re
import subprocess
import unicodedata

import osmium as osm
from shapely import Point, Polygon, prepare, union_all

SOURCES = Path(__file__).with_name("toilet-sources.json")
REVIEW = Path(__file__).with_name("toilet-review.json")
OTHER_ISLANDS = {"与那国町", "北大東村", "南大東村", "多良間村"}
BLOCKED = re.compile(r"閉鎖|使用不可|休止|工事|廃止|改修|使えない|利用不可|撤去|休業|立入|故障|関係者|利用できない")
SPOTS = {
    "toilets": "トイレ", "vending_machine": "自販機", "post_box": "ポスト",
    "drinking_water": "水飲み場", "bench": "ベンチ", "atm": "ATM",
}
PUBLIC = {None, "", "yes", "public", "permissive", "designated"}


def text(value):
    return " ".join(unicodedata.normalize("NFKC", value or "").strip(' "').split())


def read(name):
    with gzip.open("public/" + name + ".bin", "rt", encoding="utf-8") as f:
        return json.load(f)


def write(dest, name, rows):
    raw = json.dumps(sorted(rows), ensure_ascii=False, separators=(",", ":"))
    data = gzip.compress(raw.encode(), mtime=0)
    (dest / (name + ".bin")).write_bytes(data)
    print(name, len(rows), len(data), "bytes")


def districts():
    shapes = defaultdict(list)
    for name, _, rings in read("districts"):
        if name not in OTHER_ISLANDS:
            shapes[name].append(Polygon(rings[0], rings[1:]))
    return {name: union_all(poly) for name, poly in shapes.items()}


def toilets(folder, borders, download):
    """Okinawa DPF, CC BY 4.0. Records describe a facility, not a cubicle."""
    # See docs/toilet-review.md. Source IDs may be blank and row order
    # can change. Match the complete reviewed record, never just a name.
    held = {tuple(row) for row in json.loads(REVIEW.read_text())}
    for source in json.loads(SOURCES.read_text()):
        city = source["city"]
        path = folder / (city + ".csv")
        if download and not path.exists():
            if not source["file"].startswith("https://data.bodik.jp/"):
                raise ValueError(city)
            folder.mkdir(parents=True, exist_ok=True)
            data = subprocess.check_output(["curl", "-fsSL", "--retry", "2",
                                            "--max-time", "60", source["file"]])
            if sha256(data).hexdigest() != source["sha256"]:
                raise ValueError(f"Review the new dataset before importing {city}")
            path.write_bytes(data)
        if sha256(path.read_bytes()).hexdigest() != source["sha256"]:
            raise ValueError(f"Wrong edition of {city}")
        with path.open(encoding="utf-8-sig", newline="") as f:
            records = list(csv.DictReader(f))
        by_position = defaultdict(list)
        reasons = Counter()
        wall = borders[city]
        for row in records:
            name = text(row["名称"])
            try:
                lon, lat = (round(float(row[k]), 6) for k in ("経度", "緯度"))
            except (ValueError, TypeError):
                reasons["missing"] += 1
                continue
            # Some published coordinates look like packed degrees and
            # minutes. Do not guess units or move a point onto nearby land.
            if not name or row["地方公共団体名"] != "沖縄県" + city or not (
                123.4 < lon < 128.49 and 24 < lat < 27.73 and
                wall.distance(Point(lon, lat)) <= 0.00032
            ):
                reasons["outside"] += 1
                continue
            by_position[lon, lat].append(row)
        count = 0
        for (lon, lat), group in by_position.items():
            if len(group) > 1:
                # Repeated coordinates for distinct facilities include
                # whole complexes and even unrelated parks. Skip all of them.
                reasons["shared"] += len(group)
                continue
            row = group[0]
            if BLOCKED.search(str(row)):
                reasons["restricted"] += 1
                continue
            key = (city, text(row["名称"]), text(row.get("所在地_連結表記")), lon, lat)
            if key in held:
                held.remove(key)
                reasons["unconfirmed"] += 1
                continue
            flag = (int(row.get("車椅子使用者用トイレ有無") == "有")
                    + 2 * int(row.get("乳幼児用設備設置トイレ有無") == "有"))
            count += 1
            yield [text(row["名称"]), lon, lat, city, text(row["設置位置"]),
                   flag, text(row.get("名称_カナ"))]
        print(city, "accept", count, "of", len(records), dict(reasons))
    # Do not let an edited row slip back into search on a source update.
    if held:
        raise ValueError(f"Review changed municipal records before importing: {sorted(held)}")


def reference(lon, lat, grid):
    # A short spatial hint only. Never infer ownership or street address.
    candidates = []
    a, b = int(lon * 1000), int(lat * 1000)
    for u in range(a - 1, a + 2):
        for v in range(b - 1, b + 2):
            for name, x, y in grid.get((u, v), []):
                d = math.hypot((x - lon) * 100000, (y - lat) * 111000)
                if d <= 70:
                    candidates.append((d, name))
    return min(candidates)[1] if candidates else ""


def facing(tag):
    names = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split()
    if tag in names:
        return names.index(tag) * 22.5
    if tag and re.fullmatch(r"[0-9]{1,3}", tag) and int(tag) <= 360:
        return int(tag) % 360
    return -1


def details(kind, tags):
    """Only affirmative tags. A zero field describes missing information."""
    if kind == "bench":
        back = {"yes": 1, "no": 2}.get(tags.get("backrest"), 0)
        substance = {"wood": 1, "concrete": 2, "stone": 3, "metal": 4,
                     "plastic": 5}.get(tags.get("material"), 0)
        seats = tags.get("seats", "")
        n = int(seats) if re.fullmatch(r"[1-8]", seats) else 0
        return back | substance << 2 | n << 5
    if kind == "post_box":
        return int(tags.get("post_box:type") in ("lamp", "aperture", "wall"))
    if kind == "vending_machine":
        # A brand name is neither a licence to use its logo nor a colour.
        return {"red": 1, "white": 2, "#ffffff": 2, "blue": 3,
                "yellow": 4, "gray": 5, "grey": 5}.get(tags.get("colour"), 0)
    return 0


def amenities(file, borders):
    """Geofabrik snapshot © OpenStreetMap contributors, ODbL 1.0."""
    grid = defaultdict(list)
    for name, lon, lat, kind, *_ in read("destinations"):
        if kind in {"公園", "図書館", "港", "ビーチ", "展望台", "駅", "史跡", "公共施設",
                    "郵便局", "銀行", "商業施設", "観光", "コンビニ", "スーパー", "文化施設"}:
            if 2 <= len(name) <= 26 and not re.search(r"[<>\\|]", name):
                grid[int(lon * 1000), int(lat * 1000)].append((name, lon, lat))

    coast = union_all([g.buffer(.00045) for g in borders.values()])
    prepare(coast)
    nodes = osm.FileProcessor(str(file), osm.osm.NODE).with_filter(
        osm.filter.TagFilter(*[("amenity", tag) for tag in SPOTS]))
    seen = set()
    for p in nodes:
        if not p.location.valid():
            continue
        lon, lat = round(p.location.lon, 6), round(p.location.lat, 6)
        if not (123.4 < lon < 128.49 and 24 < lat < 27.73):
            continue
        tags = p.tags
        k = tags["amenity"]
        if tags.get("access") not in PUBLIC or tags.get("foot") not in PUBLIC:
            continue
        if any(tags.get(t) not in (None, "no") for t in (
            "military", "construction", "disused", "demolished", "abandoned",
            "access:conditional", "seasonal", "temporary", "locked", "indoor",
        )):
            continue
        if tags.get("level") not in (None, "0") or tags.get("opening_hours") in ("off", "closed"):
            continue
        if k == "vending_machine" and tags.get("vending") not in (
            "coffee", "drinks", "drinks;coffee", "coffee;drinks"
        ):
            continue
        if k == "drinking_water" and tags.get("drinking_water") not in (None, "yes"):
            continue
        if k == "toilets" and tags.get("toilets:access") not in PUBLIC:
            continue
        if not coast.contains(Point(lon, lat)) or (lon, lat) in seen:
            continue
        flag = 0
        if k == "toilets":
            flag = int(tags.get("wheelchair") in ("yes", "designated"))
            flag += 2 * int(tags.get("changing_table") == "yes")
        seen.add((lon, lat))
        row = [SPOTS[k], lon, lat, flag, reference(lon, lat, grid),
               facing(tags.get("direction"))]
        if k in {"vending_machine", "post_box", "bench"}:
            row.extend([-1, details(k, tags)])
        yield row


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path, nargs="?")
    parser.add_argument("--municipal-only", action="store_true",
                        help="Omit the PBF and rebuild only municipal-restrooms.bin")
    parser.add_argument("csv_folder", type=Path)
    parser.add_argument("--download", action="store_true")
    parser.add_argument("--dest", type=Path, default=Path("public"))
    args = parser.parse_args()
    if args.municipal_only != (args.pbf is None):
        parser.error("Pass PBF and CSV_FOLDER, or --municipal-only CSV_FOLDER")
    areas = districts()
    municipal = list(toilets(args.csv_folder, areas, args.download))
    if not args.municipal_only:
        rows = list(amenities(args.pbf, areas))
        nodes = json.loads(subprocess.check_output(
            ["node", "scripts/fixture-aspect.mjs"],
            input=json.dumps(rows).encode("utf-8")))
        print(Counter(p[0] for p in nodes))
    args.dest.mkdir(parents=True, exist_ok=True)
    write(args.dest, "municipal-restrooms", municipal)
    if not args.municipal_only:
        write(args.dest, "amenities", nodes)
