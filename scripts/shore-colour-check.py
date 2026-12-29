"""Regression check for broad water colour, not photorealism or depth.

See docs/street-scene.md. Offline: use --trips to pass stations to the browser
runner, then supply one or more output directories. Frozen reference medians
from the GSI seamless photo z16 (2026-12-29 acquisition); the app uses z14.
"""

from pathlib import Path
import math, json, re, sys
from PIL import Image
import numpy as np

# Each box was selected on the same 345 x 194 overview, away from
# sun glitter / land / foam / labels. Values are medians in display sRGB.
checks = {
    "f": {
        "trip": ["24.765343,125.281965", "24.764666,125.282362"],
        "window": [212, 20, 286, 43],
        "camera": [-269967.765, 119.833, 185667.19],
        "heading": 212,
        "reference": [126.0, 159.0, 132.0],
    },
    "g": {
        "trip": ["24.832078,125.150548", "24.832151,125.150140"],
        "window": [196, 18, 238, 66],
        "camera": [-283218.249, 115.309, 178243.765],
        "heading": 341,
        "reference": [151.0, 155.0, 127.0],
    },
    "m": {
        "trip": ["24.351632,124.142826", "24.351388,124.143464"],
        "window": [211, 12, 291, 55],
        "camera": [-384428.712, 117.602, 231351.157],
        "heading": 172,
        "reference": [112.0, 146.0, 132.0],
    },
    "b": {
        "trip": ["26.649822,127.983132", "26.650067,127.983009"],
        "window": [259, 28, 328, 80],
        "camera": [1436.762, 120.398, -24566.432],
        "heading": 35,
        "reference": [124.0, 136.0, 111.0],
    },
    "j": {
        "trip": ["26.259951,127.946091", "26.260952,127.945227"],
        "window": [159, 6, 256, 33],
        "camera": [-2322.986, 119.805, 19152.214],
        "heading": 22,
        "reference": [144.0, 148.0, 140.0],
    },
    "t": {
        "trip": ["26.507591,127.875414", "26.507922,127.874744"],
        "window": [207, 5, 279, 34],
        "camera": [-9423.257, 121.481, -8573.105],
        "heading": 0,
        "reference": [130.0, 169.0, 168.0],
    },
    "p": {
        "trip": ["26.176045,127.290881", "26.176777,127.291707"],
        "window": [190, 24, 290, 58],
        "camera": [-68078.174, 123.486, 28562.179],
        "heading": 105,
        "reference": [67.0, 111.0, 93.0],
    },
    "i": {
        "trip": ["26.479135,127.989886", "26.479927,127.989172"],
        "window": [195, 19, 308, 51],
        "camera": [2085.558, 131.137, -5419.604],
        "heading": 21,
        "reference": [157.0, 139.0, 104.0],
    },
    "d": {
        "trip": ["26.211939,127.662152", "26.211997,127.661363"],
        "window": [148, 33, 240, 52],
        "camera": [-30849.477, 115.403, 24583.945],
        "heading": 334,
        "reference": [73.0, 121.0, 130.0],
    },
}


def check(folders):
    samples = {}
    for folder in folders:
        for v in json.loads((folder / "stations.json").read_text()):
            if v["name"][1:] != "w-5000-sun":
                continue
            key = v["name"][0]
            if key in checks:
                assert key not in samples
                samples[key] = (v, folder / (v["name"] + ".jpg"))
    errors = []
    for key, t in checks.items():
        v, path = samples[key]
        assert v["engine"] == "webkit" and v["station"] == "5000"
        assert int(re.search(r"(\d+)°", v["heading"])[1]) == t["heading"]
        assert (
            math.dist(v["eye"], t["camera"]) < 0.1
        ), "new camera or route, inspect reference"
        assert v["stats"]["groundColour"] == "region"
        assert not v["clipped"]
        with Image.open(path) as image:
            assert image.size == (960, 540)
            x, y, X, Y = t["window"]
            crop = image.crop(
                (
                    round(x * 960 / 345),
                    round(y * 540 / 194),
                    round(X * 960 / 345),
                    round(Y * 540 / 194),
                )
            )
            med = np.median(np.asarray(crop.convert("RGB")).reshape(-1, 3), axis=0)
        delta = math.dist(med, t["reference"])
        print(v["address"], list(map(float, med)), round(delta, 2))
        errors.append(delta)
    print("mean", round(np.mean(errors), 2), "max", round(max(errors), 2))
    if np.mean(errors) > 20 or max(errors) > 36:
        raise SystemExit("inspect broad water colour and masks at these viewpoints")


if __name__ == "__main__":
    if sys.argv[1:] == ["--trips"]:
        print(
            json.dumps({k: r["trip"] for k, r in checks.items()}, separators=(",", ":"))
        )
    elif len(sys.argv) > 1:
        check([Path(p) for p in sys.argv[1:]])
    else:
        raise SystemExit("provide gallery directories or --trips")
