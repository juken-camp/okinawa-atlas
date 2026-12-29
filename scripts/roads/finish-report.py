"""Compare world-aligned WebGL squares from finish-check.mjs.

Use the luminance of the browser bytes (0..255, not linear radiance).
Detect visible repetitions by correlating detail at ~3 m displacement,
irrespective of the projection angle. No reference images are read here.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def grain(path):
    rgb = np.asarray(Image.open(path).convert("RGB"), dtype=np.float64)
    y = rgb @ [0.2126, 0.7152, 0.0722]
    n = len(y)
    assert y.shape == (n, n)
    # Suppress wheel paths and broad light changes with a 34 cm box.
    r = int(round(0.17 * n / 9))
    a = np.pad(y, r, mode="reflect")
    s = np.pad(a, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    k = 2 * r + 1
    fine = y - (s[k:, k:] - s[k:, :-k] - s[:-k, k:] + s[:-k, :-k]) / k**2
    # Linear correlation via zero padding. Normalize each translation
    # by the energy in the two *overlapping* regions only.
    def cross(x, z):
        def wave(a):
            return np.fft.rfft2(a, s=(2 * n, 2 * n), axes=(0, 1))

        return np.fft.fftshift(np.fft.irfft2(wave(x) * wave(z).conj()))

    dot = cross(fine, fine)
    power = cross(fine**2, np.ones_like(y))
    ri, ci = np.indices(dot.shape)
    dist = np.hypot(ri - n, ci - n) * (9 / n)
    def peak(lo, hi):
        pick = (dist >= lo) & (dist <= hi)
        values = dot[pick] / np.sqrt(power[pick] * power[-ri[pick], -ci[pick]])
        best = values.argmax()
        return round(float(values[best]), 4), round(float(dist[pick][best]), 3)
    # The previous shader used a 6.35 m scan and extra rotated passes.
    # Do not compare only around the *new* nominal 3 m period.
    return (round(float(fine.std()), 3), peak(2.91, 3.09)[0],
            peak(6.20, 6.50)[0], peak(1.35, 6.60))


def run(root):
    for temp in ("dry", "rain"):
        data = [json.loads((root / f"{p}.json").read_text())["data"]
                for p in ("urban", "coast", "west")]
        baseline = [d[temp+"-along"] for d in data]
        n = sum(a["n"] for a in baseline)
        report = {"run": root.name, "mode": temp, "n": n}
        report["Y"] = round(sum(a["mean"] for a in baseline) / len(data), 3)
        for view in ("shift", "back", "side"):
            values = [d[f"{temp}-{view}"]["diff"] for d in data]
            report[view] = {
                "mae": round(sum(v["mean"] for v in values) / len(values), 5),
                "over8": sum(v["pixels"] for v in values),
            }
        details = [grain(root / f"{name}-{temp}-along.png")
                   for name in ("urban", "coast", "west")]
        report["detail"] = [v[0] for v in details]
        report["repeat"] = [v[1] for v in details]
        report["old_repeat"] = [v[2] for v in details]
        report["strongest"] = [v[3] for v in details]
        if temp == "dry":
            edge = root / "edge.json"
            if edge.exists():
                report["origin"] = json.loads(edge.read_text())["data"]["dry-rebase"]["diff"]
        print(json.dumps(report))


if __name__ == "__main__":
    for directory in sys.argv[1:]:
        run(Path(directory))
