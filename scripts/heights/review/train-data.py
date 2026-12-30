"""Join official PLATEAU Naha heights to GSI polygons; no nearby analogues."""

import csv, collections
from prepare import iterate
from measures import matches, eligible, gzip

groups = collections.defaultdict(list)
for x, y, h, c, tx, ty in iterate():
    groups[(tx, ty)].append(
        (
            [
                int(v * 2 + ((x * 8 - tx) if not (i % 2) else (y * 8 - ty)) * 4096)
                for i, v in enumerate(c)
            ],
            h,
        )
    )
selected = {str(tx) + "-" + str(ty) for (tx, ty), g in groups.items() if len(g) >= 120}
print(
    "tile count",
    len(selected),
    "PLATEAU candidates",
    sum(len(v) for v in groups.values() if len(v) >= 120),
)
count = collections.Counter()
with gzip.open("calibration.csv.gz", "wt", encoding="utf8") as file:
    w = csv.writer(file, lineterminator="\n")
    w.writerow(
        ["tx", "ty", "code", "area", "compact", "iou", "level", "vertices", "height"]
    )
    for (tx, ty), g in sorted(groups.items()):
        key = f"{tx}-{ty}"
        if key not in selected:
            continue
        for features, (h,) in matches(key, g, 0.8):
            code, area, compact, iou, level, n = features
            if not eligible(*features):
                continue
            w.writerow(
                (
                    tx,
                    ty,
                    code,
                    round(area, 5),
                    round(compact, 6),
                    round(iou, 7),
                    level,
                    n,
                    h,
                )
            )
            count[code] += 1
print("settlement geometry, IoU>=0.8", count, flush=True)
