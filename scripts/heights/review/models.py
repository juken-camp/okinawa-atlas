"""Spatially blocked evaluation. Fit each fold using only other blocks. See REPORT.md for exploratory choices."""

from pathlib import Path
import csv, json
import numpy as np

AREA = {3: [85, 305], 4: [85, 155, 305], 5: [85, 155, 305, 650]}
SHAPE = [0.50, 0.70]
BASE = ["area85_305", "firm9.9"]
MODELS = BASE + [
    "area5_pooled",
    "firm3",
    "firm4",
    "firm5",
    "firm5_shape",
    "both3",
    "both4",
    "both5",
    "both5_shape",
    "firm_blend3",
    "both_blend3",
]
MIN_ROWS = 40


def get(name):
    return np.atleast_1d(
        np.genfromtxt(name, delimiter=",", names=True, dtype=float, encoding="utf-8")
    )


def fit(data):
    h = data["height"]
    code = data["code"]
    area = data["area"]
    comp = data["compact"]

    def stats(ok, fallback=None):
        n = int(ok.sum())
        okmedian = float(np.round(np.median(h[ok]), 1)) if n >= MIN_ROWS else fallback
        assert okmedian is not None
        return {"n": n, "height": okmedian, "borrowed": n < MIN_ROWS}

    out = {}
    for k, edges in AREA.items():
        ids = np.searchsorted(edges, area, side="right")
        shape = np.searchsorted(SHAPE, comp, side="right")
        for cls in [0, 3101, 3102] if k == 5 else [3101, 3102]:
            ok = (code == cls) if cls else (code > 0)
            group = stats(ok)
            group["bands"] = []
            for i in range(k):
                mask = ok & (ids == i)
                band = stats(mask, group["height"])
                if k == 5 and cls:
                    band["compactness"] = [
                        stats(mask & (shape == s), band["height"]) for s in range(3)
                    ]
                group["bands"].append(band)
            out[f"{k}_{cls}"] = group
    return out


def predict(data, params):
    code = data["code"]
    area = data["area"]
    comp = data["compact"]
    shape = np.searchsorted(SHAPE, comp, side="right")
    base = np.where(area < 85, 3.3, np.where(area < 305, 6.6, 9.9))
    pred = {"area85_305": base, "firm9.9": np.where(code == 3102, 9.9, base)}
    for k, edges in AREA.items():
        ids = np.searchsorted(edges, area, side="right")
        if k == 5:
            pred["area5_pooled"] = np.array(
                [s["height"] for s in params["5_0"]["bands"]]
            )[ids]
        for use_shape in [False, True] if k == 5 else [False]:
            both = base.copy()
            for cls in (3101, 3102):
                entries = params[f"{k}_{cls}"]["bands"]
                ok = code == cls
                if use_shape:
                    table = np.array(
                        [[s["height"] for s in row["compactness"]] for row in entries]
                    )
                    both[ok] = table[ids[ok], shape[ok]]
                else:
                    table = np.array([s["height"] for s in entries])
                    both[ok] = table[ids[ok]]
            label = str(k) + ("_shape" if use_shape else "")
            pred["both" + label] = both
            pred["firm" + label] = np.where(code == 3102, both, base)
    # Exploratory transfer scenarios fixed before opening the additional area sample.
    # A half-step from the conservative 3102 anchor towards local medians.
    mixed = np.floor((pred["firm9.9"] + pred["both3"]) * 5 + 0.500000001) / 10
    pred["firm_blend3"] = np.where(code == 3102, mixed, base)
    pred["both_blend3"] = mixed
    return pred


def metrics(yhat, h):
    err = yhat - h
    a = np.abs(err)

    def f(v):
        return float(np.round(v, 4))

    return dict(
        n=len(h),
        ref_mean=f(h.mean()),
        prediction_mean=f(yhat.mean()),
        mae=f(a.mean()),
        bias=f(err.mean()),
        rmse=f(np.mean(err**2) ** 0.5),
        medae=f(np.median(a)),
        p90ae=f(np.quantile(a, 0.9)),
        over_pct=f((err > 0.01).mean() * 100),
        under_pct=f((err < -0.01).mean() * 100),
        over_3m3_pct=f((err > 3.300001).mean() * 100),
        under_3m3_pct=f((err < -3.300001).mean() * 100),
    )


def subsets(rows):
    code, area = rows["code"], rows["area"]
    yield "all", code > 0
    for cls in (3101, 3102):
        yield str(cls), code == cls
        for i, mask in enumerate((area < 85, (area >= 85) & (area < 305), area >= 305)):
            yield f"{cls}_size{i+1}", (code == cls) & mask


def report(rows, yhat, target, split, group, subset="all"):
    for key, sel in subsets(rows):
        if sel.any() and (
            subset == "all" or subset == "main" and key in ("all", "3101", "3102")
        ):
            for m in MODELS:
                yield dict(
                    run=split,
                    group=group,
                    subset=key,
                    method=m,
                    **metrics(yhat[m][sel], target[sel]),
                )


def blocked(data, z, halo=False):
    step = 2 ** (15 - z)
    g = (data["tx"].astype(int) // step) * 65536 + data["ty"].astype(int) // step
    totals = {m: np.zeros(len(data)) for m in MODELS}
    seen = np.zeros(len(data), int)
    groups = []
    for fold in np.unique(g):
        sub = g == fold
        train = ~sub
        if halo:
            x = (fold // 65536) * step
            y = (fold % 65536) * step
            train &= ~(
                (data["tx"] >= x - 1)
                & (data["tx"] <= x + step)
                & (data["ty"] >= y - 1)
                & (data["ty"] <= y + step)
            )
        params = fit(data[train])
        preds = predict(data[sub], params)
        for m in MODELS:
            totals[m][sub] = preds[m]
        seen[sub] += 1
        groups.append((f"{fold//65536}-{fold%65536}", sub))
    assert np.all(seen == 1)
    return totals, groups


def save(file, rows):
    rows = list(rows)
    assert rows
    with open(file, "w", encoding="utf-8", newline="") as out:
        w = csv.DictWriter(out, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)


def compare():
    data = get("calibration.csv.gz")
    params = fit(data)
    Path("deployment-table.json").write_text(
        json.dumps(
            dict(
                training="Naha PLATEAU FY2020, GSI vector, IoU>=0.8; descriptive only",
                area_cutoffs_m2=AREA,
                compactness_cutoffs=SHAPE,
                min_support=MIN_ROWS,
                compactness="4*pi*area/perimeter^2",
                table=params,
            ),
            indent=1,
        )
    )
    all_metrics = []
    by_tile = []
    for z, cutoff, halo in (
        (14, 0.8, False),
        (12, 0.8, False),
        (14, 0.9, False),
        (14, 0.8, True),
    ):
        keep = data["iou"] >= cutoff
        rows = data[keep]
        pred, groups = blocked(rows, z, halo)
        run = f"naha_z{z}_iou{cutoff}" + ("_buffer" if halo else "")
        print(run, len(rows), len(groups), flush=True)
        all_metrics.extend(report(rows, pred, rows["height"], run, "pooled"))
        for name, k in groups:
            by_tile.extend(
                report(
                    rows[k],
                    {m: v[k] for m, v in pred.items()},
                    rows[k]["height"],
                    run,
                    name,
                    "main",
                )
            )
    save("validation.csv", all_metrics)
    save("validation-folds.csv", by_tile)
    for r in all_metrics:
        if r["subset"] in ("all", "3101", "3102") and r["run"] == "naha_z14_iou0.8":
            print(
                *(
                    r[k]
                    for k in (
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
    compare()
