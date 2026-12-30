#!/usr/bin/env python3
"""Build the optional, regional boarding data from reviewed local GTFS. See docs/bus-days.md."""

import argparse
import csv
import datetime as dt
import gzip
import hashlib
import io
import json
import math
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]


def rows(z, what):
    key = what + ".txt"
    if key not in z.namelist():
        return []
    if z.getinfo(key).file_size > 64_000_000:
        raise ValueError("Unexpected GTFS file size: " + key)
    with io.TextIOWrapper(z.open(key), encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def by_id(records, id):
    out = {r[id]: r for r in records}
    if not all(out) or len(out) != len(records):
        raise ValueError("Missing or duplicate ID: " + id)
    return out


def service_days(z, start, end):
    week = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    days = defaultdict(set)
    for r in by_id(rows(z, "calendar"), "service_id").values():
        lo = max(dt.date.fromisoformat(r["start_date"]), start)
        hi = min(dt.date.fromisoformat(r["end_date"]), end)
        for offset in range((hi - lo).days + 1):
            d = lo + dt.timedelta(days=offset)
            if r[week[d.weekday()]] == "1":
                days[r["service_id"]].add(d)
    for r in rows(z, "calendar_dates"):
        d = dt.date.fromisoformat(r["date"])
        if not start <= d <= end:
            continue
        flags = days[r["service_id"]]
        if r["exception_type"] == "1":
            flags.add(d)
        elif r["exception_type"] == "2":
            flags.discard(d)
        else:
            raise ValueError("Unknown date exception")
    return days


def match_stops(path, points):
    # A loop can visit the same point twice. Match each passenger stop
    # in order, to the published polyline only, never a connecting line.
    scaled = [(x * 1e5, y * 111000) for x, y in path]
    best = [(-1, 0, ())]
    for lon, lat in points:
        x, y = lon * 1e5, lat * 111000
        nearby = []
        for i, ((a, b), (c, d)) in enumerate(zip(scaled, scaled[1:])):
            if not min(a, c) - 45 < x < max(a, c) + 45 or not min(b, d) - 45 < y < max(b, d) + 45:
                continue
            dx, dy = c - a, d - b
            if dx == dy == 0:
                continue
            t = min(1, max(0, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)))
            dist = math.hypot(a + dx * t - x, b + dy * t - y)
            if dist < 45:
                nearby.append((i + t, dist))
        if not nearby:
            return None, "gap"
        limit = min(d for _, d in nearby) + 8
        valid = []
        for j, d in nearby:
            if d > limit:
                continue
            prev = min((p for p in best if p[0] < j), key=lambda p: p[1], default=None)
            if prev:
                valid.append((j, prev[1] + d * d, prev[2] + (j,)))
        if not valid:
            return None, "order"
        best = valid
    return min(best, key=lambda p: p[1])[2], None


def align(path, positions):
    # Split only existing shape segments. Never add a shortcut between stops.
    # The actual boarding points remain the unmodified GTFS stop positions.
    coords = []
    index = {}
    for pos in sorted(set(range(len(path))) | set(positions)):
        i = int(pos)
        t = pos - i
        point = path[i]
        if t:
            point = tuple(a + (b - a) * t for a, b in zip(point, path[i + 1]))
        point = tuple(round(v, 6) for v in point)
        if not coords or point != coords[-1]:
            coords.append(point)
        index[pos] = len(coords) - 1
    return coords, [index[p] for p in positions]


def coord(row, kind):
    return (float(row[kind + "_lon"]), float(row[kind + "_lat"]))


def encode_path(path):
    # Differences of integer microdegrees, preserving the original order.
    x = y = 0
    data = []
    for lon, lat in path:
        u, v = round(lon * 1e6), round(lat * 1e6)
        data.extend((u - x, v - y))
        x, y = u, v
    return data


def check_times(ordered):
    # The picker is a Japanese civil date. A future feed with overnight
    # service needs a separate review before a service date can be used.
    last = 0
    for row in ordered:
        for key in ("arrival_time", "departure_time"):
            h, m, s = map(int, row[key].split(":"))
            now = 3600 * h + 60 * m + s
            if not (0 <= h < 24 and 0 <= m < 60 and 0 <= s < 60 and now >= last):
                raise ValueError("Recheck service day and order for " + row["trip_id"])
            last = now


def collect(z, provider, edition, dataset):
    agency_id = provider["id"]
    (agency,) = rows(z, "agency")
    (info,) = rows(z, "feed_info")
    if (
        agency["agency_id"] != agency_id
        or agency["agency_name"] != provider["name"]
        or agency["agency_timezone"] != "Asia/Tokyo"
    ):
        raise ValueError("Recheck the agency and time zone")
    first, last = [dt.date.fromisoformat(info["feed_" + k + "_date"]) for k in ("start", "end")]
    if not first <= edition <= last or (last - edition).days > 366:
        raise ValueError("Recheck the feed validity period")
    active = service_days(z, edition, last)
    # Operator bulletins may make some source records unreliable. Only
    # subtract dates, never substitute a schedule from a different day.
    excluded = set()
    reviewed = set()
    for notice in provider.get("notices", []):
        start, end = [dt.date.fromisoformat(notice[k]) for k in ("start", "end")]
        if (
            not edition <= start <= end <= last
            or not notice.get("url", provider["url"]).startswith("https://")
            or not notice["note"]
        ):
            raise ValueError(f"Review operator bulletin for {agency_id}")
        for i in range((end - start).days + 1):
            day = start + dt.timedelta(days=i)
            if day in reviewed:
                raise ValueError(f"Overlapping bulletins for {agency_id}")
            reviewed.add(day)
            if notice.get("exclude"):
                excluded.add(day)
    for dates in active.values():
        dates.difference_update(excluded)
    allowed = set(provider["routes"].split(","))
    routes = by_id(rows(z, "routes"), "route_id")
    # This version is intentionally limited to reviewed fixed-route services.
    if not allowed <= routes.keys() or any(
        routes[k]["route_type"] != "3" or routes[k].get("route_desc") for k in allowed
    ):
        raise ValueError("Review changed route IDs, descriptions or modes")
    stops = by_id(rows(z, "stops"), "stop_id")
    trips = by_id(rows(z, "trips"), "trip_id")
    visits = defaultdict(list)
    for row in rows(z, "stop_times"):
        visits[row["trip_id"]].append(row)
    shape_pts = defaultdict(list)
    for row in rows(z, "shapes"):
        shape_pts[row["shape_id"]].append((int(row["shape_pt_sequence"]), coord(row, "shape_pt")))

    stats = Counter()
    patterns = defaultdict(set)
    for tid, trip in trips.items():
        rid = trip["route_id"]
        dates = active.get(trip["service_id"])
        if rid not in allowed or not dates:
            continue
        ordered = sorted(visits[tid], key=lambda t: int(t["stop_sequence"]))
        check_times(ordered)
        # Never union a pickup on one trip with a drop-off on another.
        parts = tuple(
            (t["stop_id"], t.get("pickup_type") or "0", t.get("drop_off_type") or "0") for t in ordered
        )
        if len(ordered) != len(set(int(t["stop_sequence"]) for t in ordered)):
            raise ValueError("Ambiguous stop order")
        patterns[rid, trip["shape_id"], parts].update(dates)

    src = len(dataset["providers"])
    indexes = {}
    used = set()
    accepted = set()
    for (rid, sid, parts), dates in sorted(patterns.items()):
        stats["input"] += 1
        if not sid or len(shape_pts[sid]) < 2:
            stats["shape"] += 1
            continue
        if any(p not in ("0", "1") or d not in ("0", "1") for k, p, d in parts):
            stats["reservation"] += 1
            continue
        if not any(
            p == "0" and any(d == "0" for _, _, d in parts[i + 1 :]) for i, (_, p, _) in enumerate(parts)
        ):
            stats["permission"] += 1
            continue
        if len(set(i for i, _ in shape_pts[sid])) != len(shape_pts[sid]):
            raise ValueError("Ambiguous shape point order")
        path = [v for _, v in sorted(shape_pts[sid])]
        points = [coord(stops[k], "stop") for k, _, _ in parts]
        pos, reason = match_stops(path, points)
        if reason:
            stats[reason] += 1
            continue
        hop = max(math.hypot((a - x) * 1e5, (b - y) * 111000) for (a, b), (x, y) in zip(path, path[1:]))
        if hop > 1500:
            stats["jump"] += 1
            continue
        path, pos = align(path, pos)
        if len(set(pos)) != len(pos):
            stats["overlap"] += 1
            continue
        rows_out = []
        for j, (key, p, d), (lon, lat) in zip(pos, parts, points):
            name = stops[key]["stop_name"].strip()
            if not name or stops[key].get("location_type") not in ("", "0", None):
                raise ValueError("Not a named boarding stop")
            if p == d == "1":
                continue
            # 1 is no boarding, 2 is no alighting. Absent means both allowed.
            mark = int(p) + 2 * int(d)
            rows_out.append([name, j, lon, lat] + ([mark] if mark else []))
            used.add(key)
        shape_key = tuple(path)
        if shape_key not in indexes:
            indexes[shape_key] = len(dataset["paths"])
            dataset["paths"].append(encode_path(path))
        route = routes[rid]
        short = route["route_short_name"].strip()
        long = route["route_long_name"].strip().replace("那覇バスターナミル", "那覇バスターミナル")
        title = " ".join(filter(None, [short if short not in long else "", long]))
        if not title:
            raise ValueError("Missing route name")
        mask = ["0"] * ((last - edition).days + 1)
        for d in dates:
            mask[(d - edition).days] = "1"
        mask = "".join(mask)
        if mask not in dataset["days"]:
            dataset["days"].append(mask)
        dataset["lines"].append(
            [src, rid, title, indexes[shape_key], dataset["days"].index(mask), rows_out]
        )
        accepted.add(rid)
        stats["ok"] += 1
    if not accepted:
        raise ValueError(f"No usable routes for {agency_id}")
    out = {k: v for k, v in provider.items() if k in ("id", "name", "url", "brand", "caution", "notices")}
    out["end"] = last.isoformat()
    out["lines"] = len(accepted)
    out["stops"] = len(used)
    dataset["providers"].append(out)
    print(provider["brand"], len(accepted), len(used), dict(stats), "omitted", sorted(allowed - accepted))


def compact(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()


def build(folder, check):
    catalog = json.loads((BASE / "scripts/bus-providers.json").read_text(encoding="utf-8"))
    edition = dt.date.fromisoformat(catalog["edition"])
    root = BASE / "public/bus-days"
    if not check:
        root.mkdir(parents=True, exist_ok=True)

    def emit(file, content):
        if check:
            if file.read_bytes() != content:
                raise ValueError(f"Regenerate {file}")
        else:
            file.write_bytes(content)

    manifest = dict(edition=catalog["edition"], files=[])
    # Preserve the actual agency names, feed validity and source in the
    # distributed data as well as a human-readable attribution alongside it.
    notice = f"""このアプリは以下の著作物を改変して利用しています。
GTFSオープンデータ（バス）、特定非営利活動法人OTTOP・下記の情報提供者
クリエイティブ・コモンズ・ライセンス 表示4.0国際
https://creativecommons.org/licenses/by/4.0/deed.ja
OTTOPの配信元 https://www.ottop.org/gtfs-opendata
配信元の詳細 https://api3.ottop.org/agencies
旧規約の配信元　一般社団法人沖縄オープンラボラトリ（OOL）
取得日　{edition}（日本時間）
停留所・系統・停車順・乗降制限・設定日・路線形状の一部を抽出し、
表示名の整理、路線図上の位置合わせ、座標の丸めと圧縮を行いました。
年末年始に公式告知と異なる設定日を除外し、注意事項を追記しました。
正確性・運行の保証はありません。運行日や時刻は各事業者にご確認ください。
事業者別の原資料（配信元ID、事業者名、対象期間の末日、事業者等の案内）

"""
    for area in range(4):
        batch = dict(
            format=1, edition=edition.isoformat(), area=area, providers=[], paths=[], days=[], lines=[]
        )
        for provider in catalog["providers"]:
            if provider["area"] != area:
                continue
            file = folder / ("provider-" + provider["id"] + ".zip")
            if hashlib.sha256(file.read_bytes()).hexdigest() != provider["sha256"]:
                raise ValueError(f"Unreviewed source {file}")
            with zipfile.ZipFile(file) as z:
                collect(z, provider, edition, batch)
        for src in batch["providers"]:
            notice += f"{src['id']}  {src['name']}  {src['end']}\n{src['url']}\n"
        end = max(p["end"] for p in batch["providers"])
        key = hashlib.sha256(compact(batch)).hexdigest()[:16]
        manifest["files"].append(dict(key=key, end=end))
        data = compact(dict(key=key, **batch))
        destination = root / f"{area}-{key}.bin"
        if check:
            if gzip.decompress(destination.read_bytes()) != data:
                raise ValueError(f"Regenerate {destination}")
        else:
            emit(destination, gzip.compress(data, compresslevel=7, mtime=0))
    emit(root / "NOTICE.txt", notice.encode())
    emit(BASE / "bus-editions.json", (json.dumps(manifest, indent=2) + "\n").encode())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="Directory of locally reviewed GTFS ZIPs")
    parser.add_argument("--check", action="store_true", help="Compare with the published datasets")
    args = parser.parse_args()
    build(args.folder, args.check)
