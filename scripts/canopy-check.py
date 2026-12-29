"""Check the visible crown, underleaf and tree line in Sashiki, Nanjō.

Use scene-gallery with the WebKit default 960x540, PROBE=1, PAN=-5, OPAQUE=1,
TRIPS='{"a":["26.163624,127.772037","26.164421,127.772259"]}',
WEATHER=night,sun and aw:3441,4400. Optionally supply a prior directory
before the current one. These are display-space regression probes, not
measurements of local lighting, vegetation or photographic similarity.
Use the same daylight-green sample in each pair. At least 85% of each
close-up and half the mixed tree line must still be foliage candidates.
"""

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def check(folder, validate):
    frames = {v["name"]: v for v in json.loads((folder / "stations.json").read_text())}
    views = []
    for station, part, bounds, min_cover in [
        ("3441", "crown", (541, 83, 695, 159), 0.85),
        ("3441", "inner", (638, 168, 706, 220), 0.85),
        ("4400", "distant", (0, 193, 163, 244), 0.50),
    ]:
        for time in ("sun", "night"):
            name = f"aw-{station}-{time}"
            v = frames[name]
            assert not v["clipped"] and v["engine"] == "webkit"
            view = [v[k] for k in ("station", "eye", "heading", "width", "height")]
            if time == "sun":
                views.append(view)
            else:
                assert view == views[-1], (station, "different day and night cameras")
            image = Image.open(folder / (name + ".jpg")).convert("RGB")
            assert v["station"] == station
            assert image.size == (v["width"], v["height"]) == (960, 540)
            crop = np.asarray(image.crop(bounds), dtype=float)
            if time == "sun":
                # A roof and lit windows show through the distant canopy.
                # Pick green pixels by daylight only. Never reselect by the
                # night colour, which would hide bright, desaturated edges.
                mask = crop[:, :, 1] > np.maximum(crop[:, :, 0], crop[:, :, 2])
                cover = float(mask.mean())
                assert cover >= min_cover, (name, part, "lost canopy", cover)
            rgb = crop[mask]
            y = rgb @ [0.2126, 0.7152, 0.0722]
            green = np.mean(rgb[:, 1] - .5 * (rgb[:, 0] + rgb[:, 2]))
            lo, mid, hi = np.percentile(y, [10, 50, 90])
            bright = np.mean(y > 52) * 100
            print(f"{time:5} {part:7} Y10/50/90 {lo:4.1f}/{mid:4.1f}/{hi:5.1f} "
                  f"green excess {green:4.1f} bright {bright:4.1f}% area {cover:.1%}")
            if not validate:
                continue
            msg = (name, part)
            assert not v['buffer']['alpha'], 'transparent page behind the canopy'
            if time == "night":
                if part == "distant":
                    assert 3 < mid < 15 and bright < 6, msg
                else:
                    assert 8 < mid < 27 and 4 < green < 19 and hi - lo > 5, msg
            elif part == "crown":
                assert 55 < mid < 100 and hi - lo > 60, msg
                top = mid
            elif part == "inner":
                assert 28 < mid < top - 15, msg
            else:
                assert 23 < mid < 65 and hi - lo > 45, msg
    return views


if __name__ == "__main__":
    assert len(sys.argv) in (2, 3)
    before = check(Path(sys.argv[1]), False) if len(sys.argv) > 2 else None
    after = check(Path(sys.argv[-1]), True)
    if before:
        assert before == after, "different cameras or frames"
