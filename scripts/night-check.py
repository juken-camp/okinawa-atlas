"""Regression probes on two fixed eye views, not an estimate of actual occupancy.

Run with scene-gallery's WebKit, PAN=-5 WEATHER=night, width 960 height 540,
route 5w:2321,3220. Supply an old and current directory, or just the latter.
The dashboard/free camera and cropped previews are not valid inputs.
"""
from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

# Glazed bays, adjacent RC plinth, porch and pavement in front of lobby.
probes = {
    "5w-2321-night": {
        "balcony": ((664, 124, 856, 190), 12),
        "downstairs": ((660, 210, 842, 263), 12),
        "post": ((846, 197, 867, 263), None),
    },
    "5w-3220-night": {
        "door": ((626, 194, 714, 276), 15),
        "threshold": ((640, 281, 695, 286), None),
        "unlit": ((832, 206, 918, 258), None),
    },
}


def read(directory, check):
    directory = Path(directory)
    frames = {v["name"]: v for v in json.loads((directory / "stations.json").read_text())}
    views = []
    for name, regions in probes.items():
        v = frames[name]
        assert not v["clipped"] and v["engine"] == "webkit"
        views.append([v[k] for k in ("station", "eye", "heading", "width", "height")])
        image = Image.open(directory / (name + ".jpg")).convert("RGB")
        assert image.size == (960, 540)
        for region, (bounds, target) in regions.items():
            a = np.asarray(image.crop(bounds), dtype=float)
            y = a @ [0.2126, 0.7152, 0.0722]
            mid, high = np.percentile(y, [50, 90])
            gain = np.mean(y > 85) * 100
            white = np.mean(np.max(a, axis=2) > 249) * 100
            print(f"{name[:7]} {region:10} Y50 {mid:5.1f} Y90 {high:5.1f} lit {gain:5.1f}% clipped {white:4.1f}%")
            if check:
                assert white < 2, (name, region, "clipped")
                if target is not None:
                    assert gain > target, (name, region, "dark opening")
                elif region == "threshold":
                    assert 30 < mid < 100, (name, region, "local ground bounce")
                else:
                    assert high < 82, (name, region, "unwanted emissive surface")
    return views


if __name__ == "__main__":
    assert len(sys.argv) in (2, 3)
    prior = read(sys.argv[1], False) if len(sys.argv) > 2 else None
    current = read(sys.argv[-1], True)
    if prior:
        assert prior == current, "different camera, route or frame"
