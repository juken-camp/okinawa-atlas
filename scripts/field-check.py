"""Measure repeating artefacts in fixed *aerial* screenshots, not realism.

Run python scripts/field-check.py SHOTS [SHOTS...] after scene-gallery.mjs with
WebKit 960 x 540, AERIAL=1, default sun on 4w:6200 and 6c:4700. No resampling.
"""

from pathlib import Path
import sys
import numpy as np
from PIL import Image, ImageFilter

# Unobstructed regions away from the coast, route, walkers, and controls.
checks = {
    "6c-4700-sun": ((28, 151, 407, 513), 0.32),
    "4w-6200-sun": ((11, 17, 147, 311), 0.30),
}


def repetition(path, box):
    im = Image.open(path).convert("L")
    assert im.size == (960, 540), "wrong viewport"
    crop = im.crop(box)
    pixels = np.asarray(crop, float)
    assert pixels.mean() > 35 and pixels.std() > 2.0, "missing or flat surface"
    residual = pixels - np.asarray(crop.filter(ImageFilter.GaussianBlur(1.4)))
    correlation = np.fft.ifft2(
        np.abs(np.fft.fft2(residual - residual.mean())) ** 2
    ).real
    yy, xx = np.indices(correlation.shape)
    radius = np.hypot(np.minimum(xx, crop.width - xx), np.minimum(yy, crop.height - yy))
    return float(correlation[(radius >= 6) & (radius <= 52)].max() / correlation[0, 0])


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit("pass a directory with both fixed aerial views")
    ok = True
    for folder in sys.argv[1:]:
        for name, (rect, threshold) in checks.items():
            score = repetition(Path(folder) / (name + ".jpg"), rect)
            print(f"{folder} {name}: {score:.3f}  limit {threshold:.2f}")
            ok &= score < threshold
    if not ok:
        raise SystemExit("inspect repeated ground detail")
