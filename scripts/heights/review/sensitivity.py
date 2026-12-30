"""Auxiliary checks for nominal floor height, sample imbalance, and transfer coverage.

All intervals are descriptive. They are not estimates of survey accuracy.
"""

from models import get, fit, predict, report, save, MODELS
import csv
import json
import numpy as np

params = fit(get("calibration.csv.gz"))
runs = []
geography = []
coverage = []
metrics = list(csv.DictReader(open("validation-folds.csv")))
for scope in sorted({r["run"] for r in metrics}):
    for sub in ("all", "3101", "3102"):
        folds = [r for r in metrics if r["run"] == scope and r["subset"] == sub]
        ref = {
            r["group"]: float(r["mae"]) for r in folds if r["method"] == "area85_305"
        }
        for model in MODELS:
            group = [r for r in folds if r["method"] == model]
            mae = np.array([float(r["mae"]) for r in group])
            delta = np.array([float(r["mae"]) - ref[r["group"]] for r in group])
            geography.append(
                dict(
                    run=scope,
                    subset=sub,
                    method=model,
                    blocks=len(group),
                    n_min=min(int(r["n"]) for r in group),
                    n_max=max(int(r["n"]) for r in group),
                    mae_macro=round(float(mae.mean()), 4),
                    lowest=mae.min(),
                    highest=mae.max(),
                    better_than_area=int((delta < 0).sum()),
                    worse_than_area=int((delta > 0).sum()),
                )
            )
save("spatial-summary.csv", geography)

stock = json.load(open("settlement-impact.json"))["groups"]
for prefix in ("external", "prospective"):
    data = get(f"{prefix}-matches.csv.gz")
    keep = (
        (data["height"] == 0)
        & (data["floors"] > 0)
        & (data["disjoint14"] == 1)
        & (data["iou"] >= 0.80)
    )
    sample = data[keep]
    for per_floor in (3.0, 3.25, 3.3, 3.6):
        pred = predict(sample, params)
        runs.extend(
            report(sample, pred, sample["floors"] * per_floor, prefix, str(per_floor))
        )
    for code in (3101, 3102):
        for index, (lo, hi) in enumerate(((17, 85), (85, 305), (305, 2401))):
            sub = sample[
                (sample["code"] == code)
                & (sample["area"] >= lo)
                & (sample["area"] < hi)
            ]
            n = stock[str(code)]["levels"][index]
            coverage.append(
                dict(
                    source=prefix,
                    code=code,
                    band=index + 1,
                    stock=n,
                    stock_share_pct=round(
                        n / sum(g["total"] for g in stock.values()) * 100, 4
                    ),
                    sample=len(sub),
                    municipalities=len(set(sub["town"])),
                    proxy_floor_median=(
                        float(np.median(sub["floors"])) if len(sub) else ""
                    ),
                )
            )
save("proxy-sensitivity.csv", runs)
save("sample-support.csv", coverage)

# Nominal heights at exactly 85 and 305 m² must use the upper bin.
points = np.array(
    [(code, a, 0.6) for code in (3101, 3102) for a in (40, 85, 305)],
    dtype=[("code", "f8"), ("area", "f8"), ("compact", "f8")],
)
preds = predict(points, params)
counts = np.array([v for code in ("3101", "3102") for v in stock[code]["levels"]])
data = dict(areas="17–<85 / 85–<305 / 305–2400", stock=counts.tolist(), strategies={})
for model in ("area85_305", "firm9.9", "firm3", "firm_blend3", "both3", "both_blend3"):
    delta = preds[model] - preds["area85_305"]
    data["strategies"][model] = dict(
        heights_3101=preds[model][:3].tolist(),
        heights_3102=preds[model][3:].tolist(),
        changed=int(counts[np.abs(delta) > 0.001].sum()),
        mean_shift_m=round(float(np.average(delta, weights=counts)), 4),
    )
with open("stock-impact.json", "w") as fh:
    json.dump(data, fh, ensure_ascii=False, indent=1)
