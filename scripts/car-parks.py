"""Build separate public and OSM parking indexes. No changes to roads or drive decorations.

Use the Kyushu extract of 2026-12-17 and committed municipal checksums. To refresh
only the CSV cache pass --download. Python 3.12, pyosmium, Shapely 2 and Node 24.
"""

import argparse
import csv
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess

import osmium as osm
from shapely import (
    from_wkb,
    make_valid,
    Point,
    Polygon,
    LineString,
    STRtree,
    prepare,
    union_all,
    get_parts,
)
from amenities import districts, text, write, read

SOURCES = Path(__file__).with_name("parking-sources.json")
OPEN = {"yes", "official", "permissive", "designated", "public"}
RESTRICTED = re.compile(
    r"契約|月[極決]|来客|利用客専用|関係者|職員|教職員|従業|宿泊者|専用|立入|閉鎖|廃止|改修中|工事中|タクシー|taxi|reserved|permit.only|private|rental.only|customer.only|residents.only",
    re.I,
)
CONDITIONS = ("access", "vehicle", "motor_vehicle", "motorcar")


def public_access(t):
    return all(
        t.get(k, "yes") in OPEN and not t.get(k + ":conditional") for k in CONDITIONS
    ) and not any(
        t.get(k)
        for k in (
            "abandoned",
            "disused",
            "construction",
            "proposed",
            "demolished",
            "military",
        )
    )


def usable(t):
    if not public_access(t) or t.get("maxstay") == "0":
        return False
    if t.get("parking") not in {
        None,
        "surface",
        "multi-storey",
        "rooftop",
        "underground",
    }:
        return False
    # No public access flatly inferred from fee, name, entrance or a rendered
    # parking symbol. A permissive tag alone proved noisy for monthly lots.
    access = t.get("access")
    if not access or (access == "permissive" and t.get("fee") not in ("yes", "no")):
        return False
    return not any(
        RESTRICTED.search(text(v))
        for k, v in t.items()
        if k.split(":")[0]
        in {
            "name",
            "note",
            "description",
            "operator",
            "short_name",
            "alt_name",
            "access",
        }
    )


def restricted(pbf):
    areas = []
    factory = osm.geom.WKBFactory()
    processor = (
        osm.FileProcessor(str(pbf))
        .with_locations("sparse_mem_array")
        .with_areas()
        .with_filter(osm.filter.EntityFilter(osm.osm.AREA))
        .with_filter(
            osm.filter.TagFilter(
                ("landuse", "military"),
                ("military", "base"),
                ("military", "training_area"),
                ("aeroway", "military"),
                ("access", "military"),
            )
        )
    )
    for a in processor:
        geom = from_wkb(bytes.fromhex(factory.create_multipolygon(a)))
        if geom.bounds[1] > 27.95:
            continue
        areas.append(make_valid(geom))

    return union_all(areas)


def osm_inputs(file, borders):
    coast = union_all([p.buffer(0.00045) for p in borders.values()])
    prepare(coast)
    lots, entries, drives = [], [], []
    proc = osm.FileProcessor(str(file), osm.osm.NODE | osm.osm.WAY).with_locations(
        "sparse_mem_array"
    )
    for o in proc.with_filter(
        osm.filter.TagFilter(
            ("amenity", "parking"),
            ("amenity", "parking_entrance"),
            ("highway", "service"),
        )
    ):
        way = o.is_way()
        if way and len(o.nodes) < 2:
            continue
        l = o.nodes[0].location if way else o.location
        if not l.valid() or l.lat > 27.92 or not coast.covers(Point(l.lon, l.lat)):
            continue
        t = dict(o.tags)
        if not public_access(t):
            continue
        geom = (
            [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if way
            else [(l.lon, l.lat)]
        )
        if way and len(geom) != len(o.nodes):
            continue
        if t.get("amenity") == "parking":
            if not usable(t):
                continue
            if way and (len(geom) < 4 or geom[0] != geom[-1]):
                continue
            g = Polygon(geom) if way else Point(geom[0])
            if not g.is_valid:
                continue
            lots.append((o.id if way else -o.id, t, g))
        elif t.get("amenity") == "parking_entrance" and not way:
            if (
                t.get("entrance") not in {None, "yes", "main"}
                or "exit" in t.get("name", "").lower()
            ):
                continue
            entries.append(Point(geom[0]))
        elif (
            way
            and t.get("highway") == "service"
            and t.get("area") != "yes"
            and t.get("service") not in ("drive-through", "emergency_access")
        ):
            # Intersections with a public access lane are candidates, never
            # surveyed gates. Do not direct entry via an outbound one-way.
            direct = t.get(
                "oneway:motorcar", t.get("oneway:motor_vehicle", t.get("oneway", "no"))
            )
            if direct not in {"no", "false", "0", "-1", "yes", "1", "true"}:
                continue
            if direct == "-1":
                geom.reverse()
            if direct in {"no", "false", "0"}:
                drives.append(LineString(geom[::-1]))
            drives.append(LineString(geom))
    print(
        "OSM",
        proc.header.get("osmosis_replication_timestamp"),
        len(lots),
        len(entries),
        len(drives),
    )
    return lots, entries, drives


def access_point(g, entries, drives):
    if g.geom_type == "Point":
        return g, "pin", None
    centre = g.centroid if g.contains(g.centroid) else g.representative_point()

    def closest(options):
        return min(options, key=lambda p: (centre.distance(p), p.x, p.y))

    # A mapped entrance in the footprint. No propagation from a nearby lot.
    hits = [entries.geometries[i] for i in entries.query(g, predicate="covers")]
    if hits:
        # An OSM parking_entrance can mark an exit. Look for the
        # permitted direction along the *connected* lane on the outer side.
        incoming, outgoing, unknown = [], [], []
        for p in hits:
            inward = outward = False
            for i in drives.query(p, predicate="dwithin", distance=0.000001):
                line = drives.geometries[i]
                offset = line.project(p)
                step = 0.00002
                if offset > step and not g.covers(line.interpolate(offset - step)):
                    inward = True
                if offset < line.length - step and not g.covers(
                    line.interpolate(offset + step)
                ):
                    outward = True
            if inward:
                incoming.append(p)
            if outward:
                outgoing.append(p)
            if not (inward or outward):
                unknown.append(p)
        if incoming or unknown:
            enter = closest(incoming or unknown)
            leave = closest(outgoing) if outgoing else None
            return enter, "entry", leave
    approx, outward = [], []
    for i in drives.query(g):
        path = drives.geometries[i]
        if not path.crosses(g):
            continue
        for p in get_parts(path.intersection(g.exterior)):
            if p.geom_type != "Point":
                continue
            u = path.project(p)
            if (
                0.000012 < u < path.length - 0.000012
                and not g.covers(path.interpolate(u - 0.000012))
                and g.contains(path.interpolate(u + 0.000012))
            ):
                approx.append(p)
            elif (
                0.000012 < u < path.length - 0.000012
                and g.contains(path.interpolate(u - 0.000012))
                and not g.covers(path.interpolate(u + 0.000012))
            ):
                outward.append(p)
    if approx:
        return closest(approx), "crossing", closest(outward) if outward else None
    return centre, "area", None


def count(v):
    return int(v) if v and v.isdigit() and 0 < int(v) <= 9999 else 0


def extra_exit(a, b):
    if b is None or a.distance(b) < 0.00003:
        return (0, 0)
    return (round(b.x, 6), round(b.y, 6))


def landmarks():
    """OSM place points only. A place is a spatial hint, not the operator."""
    kinds = {
        "公園",
        "図書館",
        "港",
        "ビーチ",
        "展望台",
        "駅",
        "史跡",
        "公共施設",
        "郵便局",
        "商業施設",
        "観光",
        "コンビニ",
        "スーパー",
        "文化施設",
        "博物館",
        "病院",
        "バス停",
        "空港",
    }
    items = [
        (name, lon, lat)
        for name, lon, lat, kind, *_ in read("destinations")
        if kind in kinds
        and 2 <= len(name) <= 24
        and not re.search(r"[<>\\|]|駐車場", name)
    ]
    tree = STRtree([Point(lon * 100000, lat * 111000) for _, lon, lat in items])

    def nearby(pt):
        center = Point(pt.x * 100000, pt.y * 111000)
        hits = tree.query(center, predicate="dwithin", distance=150)
        if not len(hits):
            return ""
        return min((center.distance(tree.geometries[i]), items[i][0]) for i in hits)[1]

    return nearby


def osm_rows(file, borders):
    hint = landmarks()
    lots, entries, drives = osm_inputs(file, borders)
    gates, paths = STRtree(entries), STRtree(drives)
    # A permissive tag on an interior lot does not grant public entry
    # to a restricted site. Emit only the remaining parking points.
    exclude = restricted(file)
    prepare(exclude)
    for i, t, g in lots:
        if exclude.intersects(g):
            continue
        p, kind, leave = access_point(g, gates, paths)
        if not g.buffer(0.000001).covers(p):
            raise ValueError("Point outside site", i)
        label = text(t.get("name:ja") or t.get("name"))
        names = " ".join(
            sorted(
                {
                    text(t.get(k))
                    for k in ("name", "name:en", "brand", "short_name", "name:ja_rm")
                }
                - {"", label}
            )
        )
        fee = {"yes": 1, "no": 0}.get(t.get("fee"), -1)
        hours = "24時間" if t.get("opening_hours") == "24/7" else ""
        status = "条件付き" if t.get("access") == "permissive" else ""
        details = {
            "multi-storey": "立体",
            "underground": "地下",
            "rooftop": "屋上",
        }.get(t.get("parking"), "")
        if t.get("park_ride") == "yes":
            details += " パーク＆ライド"
        yield [
            i,
            label,
            names,
            round(p.x, 6),
            round(p.y, 6),
            kind,
            fee,
            count(t.get("capacity")),
            count(t.get("capacity:disabled")),
            hours,
            status,
            details.strip(),
            *extra_exit(p, leave),
            hint(p),
        ]


def civic_rows(folder, download, borders):
    for info in json.loads(SOURCES.read_text()):
        local = info["city"] == "沖縄市"
        source = folder / (info["city"] + ".csv")
        if download and not source.exists():
            raw = subprocess.run(
                [
                    "curl",
                    "--fail",
                    "--location",
                    "--proto",
                    "=https",
                    "--retry",
                    "2",
                    "-sS",
                    "--max-time",
                    "45",
                    info["file"],
                ],
                stdout=subprocess.PIPE,
                check=True,
            ).stdout
            if sha256(raw).hexdigest() != info["sha256"]:
                raise ValueError("Changed source", info["file"])
            source.write_bytes(raw)
        if sha256(source.read_bytes()).hexdigest() != info["sha256"]:
            raise ValueError("Wrong version", source)
        with source.open(encoding=info["encoding"], newline="") as f:
            rows = list(csv.reader(f))
        if len(rows) != (7 if local else 4):
            raise ValueError(source)
        for r in rows[1:]:
            if local:
                code = int(r[63])
                # The public-parking list includes several lots for facility users.
                # Only the central public facility is listed for general comparison.
                name = ("沖縄市役所 " if code <= 3 else "") + r[64]
                alias = r[65] + " " + r[2] + " " + r[18]
                lat, lon, cap = r[68], r[69], r[73]
                fee = -1
                notes = r[67]
                hours = "月〜木 10時〜翌0時・金〜日 閉門なし" if code == 4 else ""
                status = (
                    ""
                    if code == 4
                    else "施設利用時に要確認" if code != 5 else "施設利用者限定"
                )
                features = (
                    "マタニティ区画あり"
                    if code == 2
                    else "一部は共用車用" if code == 3 else ""
                )
            else:
                if r[9] != "営業中":
                    continue
                code = int(r[1][-2:])
                name = r[3]
                alias = r[4] + " " + r[5] + " " + r[12]
                lat, lon, cap = r[18], r[19], r[38]
                fee = {"有料": 1, "無料": 0}[r[33]]
                notes = r[8]
                hours = r[30].strip() + "〜" + r[31].strip().replace("25:", "翌1:")
                if hours == "00:00〜24:00":
                    hours = "24時間"
                status = ""
                features = r[41] if r[41] != "なし" else ""
                features = re.sub(
                    r"設備\d+台", "", features.replace("自動販売機", "自販機")
                )
            x, y = round(float(lon), 6), round(float(lat), 6)
            if not borders["沖縄市" if local else r[14]].covers(Point(x, y)):
                raise ValueError(name)
            disabled = sum(
                int(k)
                for k in re.findall(
                    "(?:車椅子|身障者)(?:用)?(?:駐車場|スペース)?([0-9]+)台", notes
                )
            )
            yield [
                ("city" if local else "pref") + str(code),
                text(name),
                text(alias),
                x,
                y,
                "civic",
                fee,
                count(cap),
                disabled,
                hours,
                status,
                "・".join(text(features).split(";")),
            ]


def address(rows, borders):
    rows = list(rows)
    script = """
    import {readFileSync} from 'node:fs';
    import {gunzipSync} from 'node:zlib';
    import {towns} from './drive/street-guide.ts';
    import {districtName} from './district-name.ts';
    const identify=towns(JSON.parse(gunzipSync(readFileSync('public/guide-towns.bin'))));
    console.log(JSON.stringify(JSON.parse(readFileSync(0)).map(([lon,lat])=>{
      const p=identify({lon,lat});return p?[p.city,districtName(p)]:["",""]
    })))
    """
    res = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        check=True,
        input=json.dumps([[r[3], r[4]] for r in rows]),
        text=True,
        capture_output=True,
    )
    for r, (city, town) in zip(rows, json.loads(res.stdout), strict=True):
        pt = Point(r[3], r[4])
        if city not in borders or not borders[city].buffer(0.00045).covers(pt):
            city = next(
                (name for name, p in borders.items() if p.buffer(0.00045).covers(pt)),
                "",
            )
            town = ""
        if not city:
            raise ValueError(r)
        if len(r) == 12:
            r.extend([0, 0])
        r[12:12] = [city, town]
    return rows


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("pbf", type=Path)
    cli.add_argument("cache", type=Path)
    cli.add_argument("--download", action="store_true")
    cli.add_argument("--dest", type=Path, default=Path("public"))
    args = cli.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    args.dest.mkdir(parents=True, exist_ok=True)
    borders = districts()
    for b in borders.values():
        prepare(b)
    civic = address(civic_rows(args.cache, args.download, borders), borders)
    local = address(osm_rows(args.pbf, borders), borders)
    write(args.dest, "municipal-parking", civic)
    write(args.dest, "parking-access", local)
