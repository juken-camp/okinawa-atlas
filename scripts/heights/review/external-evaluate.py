"""Check non-Naha OSM records against medians learned only from Naha.

Use --precomputed to work from summary feature rows without raw source geometries.
The prospective subset is disjoint from every previous z14 calibration or test cell.
"""

from pathlib import Path
import argparse
import collections
import csv
import gzip
import json
from models import get, fit, predict, report, save


def load_matches(prefix, calibration, precomputed):
    outname = f"{prefix}-matches.csv.gz"
    cities = Path(f"{prefix}-towns.json")
    if precomputed:
        return get(outname), json.loads(cities.read_text())

    from measures import matches, eligible

    rows = json.load(gzip.open(f"{prefix}-ways.json.gz"))
    training = {(int(v["tx"]), int(v["ty"])) for v in calibration}
    training14 = {(x // 2, y // 2) for x, y in training}
    if prefix == "prospective":
        initial = json.load(gzip.open("external-ways.json.gz"))
        previous = {tuple(int(p) // 2 for p in k.split("-")) for k in initial}
        future = {tuple(int(p) // 2 for p in k.split("-")) for k in rows}
        assert not (previous | training14) & future and len(future) == len(rows)

    labels = {}
    seen = set()
    with gzip.open(outname, "wt") as out:
        writer = csv.writer(out, lineterminator="\n")
        writer.writerow(
            [
                "tx",
                "ty",
                "code",
                "area",
                "compact",
                "iou",
                "level",
                "vertices",
                "height",
                "floors",
                "town",
                "disjoint15",
                "disjoint14",
            ]
        )
        for key, candidates in sorted(rows.items()):
            tx, ty = map(int, key.split("-"))
            for features, (way, h, n, _, city) in matches(key, candidates, 0.65):
                if not eligible(*features):
                    continue
                code, area, compact, iou, level, vertices = features
                assert city != "那覇市" and way not in seen
                seen.add(way)
                writer.writerow(
                    [
                        tx,
                        ty,
                        code,
                        round(area, 5),
                        round(compact, 6),
                        round(iou, 7),
                        level,
                        vertices,
                        h or 0,
                        n or 0,
                        labels.setdefault(city, len(labels)),
                        int((tx, ty) not in training),
                        int((tx // 2, ty // 2) not in training14),
                    ]
                )
    cities.write_text(json.dumps(labels, ensure_ascii=False, indent=1))
    return get(outname), labels


def evaluate(prefix, calibration, precomputed):
    d, labels = load_matches(prefix, calibration, precomputed)
    params = fit(calibration)
    if prefix == "prospective":
        assert d["disjoint14"].all() and not d["height"].any()
    rows = []
    summaries = {}
    for source in ("height", "levels_proxy"):
        target = d["height"] if source == "height" else 3.3 * d["floors"]
        origin = (target > 0) & (
            (d["height"] == 0) if source == "levels_proxy" else True
        )
        if not origin.any():
            continue
        for scope in ("all", "disjoint15", "disjoint14", "without_largest_town"):
            valid = origin.copy()
            if scope.startswith("disjoint"):
                valid &= d[scope] > 0
            if scope == "without_largest_town":
                full = d["town"][origin & (d["iou"] >= 0.80)]
                if not len(full):
                    continue
                main = collections.Counter(full).most_common(1)[0][0]
                valid &= d["town"] != main
            for cutoff in (0.65, 0.8, 0.9):
                ok = valid & (d["iou"] >= cutoff)
                if not ok.any():
                    continue
                key = f"osm_{source}_iou{cutoff}"
                selected = d[ok]
                preds = predict(selected, params)
                rows.extend(report(selected, preds, target[ok], key, scope))
                towns = {
                    city: int((selected["town"] == i).sum())
                    for city, i in labels.items()
                    if (selected["town"] == i).any()
                }
                summaries[key + "_" + scope] = dict(
                    ways=len(selected),
                    cities=towns,
                    tiles=len(set(zip(selected["tx"], selected["ty"]))),
                    above30=int((target[ok] >= 30).sum()),
                    codes={
                        str(k): int((selected["code"] == k).sum()) for k in (3101, 3102)
                    },
                )
    save(f"{prefix}-validation.csv", rows)
    Path(f"{prefix}-summary.json").write_text(
        json.dumps(summaries, ensure_ascii=False, indent=1)
    )
    for key, values in summaries.items():
        if "iou0.8_all" in key:
            print(prefix, key, values)
    for r in rows:
        if (
            r["run"].endswith("iou0.8")
            and r["group"] == "disjoint14"
            and r["subset"] == "all"
        ):
            print(
                *(
                    r[k]
                    for k in (
                        "run",
                        "subset",
                        "method",
                        "n",
                        "mae",
                        "bias",
                        "p90ae",
                        "over_3m3_pct",
                        "under_3m3_pct",
                    )
                )
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--precomputed", action="store_true")
    args = parser.parse_args()
    calibration = get("calibration.csv.gz")
    for prefix in ("external", "prospective"):
        evaluate(prefix, calibration, args.precomputed)
