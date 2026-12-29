"""Show three consecutive views at the sites flagged by temporal.mjs.

DETAIL=1 node scripts/roads/temporal.mjs A B > REPORT
python3 scripts/roads/pulse-chart.py REPORT 1 B COURSE FRAME OUT [MATCHED]
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

report, sequence, directory, course, frame, out = sys.argv[1:7]
match = Path(sys.argv[7]) / course if len(sys.argv) > 7 else None
probes = [p for p in json.loads(Path(report).read_text())["pulses"]
          if p["id"] == course and p["run"] == int(sequence)
          and p["frame"] == int(frame)]
if not probes:
    raise ValueError("No pulses at this frame")

# Crop all three at the union of their flagged pixels. Nearest-neighbour
# enlargement makes it possible to inspect the individual JPEG pixels.
all_points = [xy for p in probes for xy in p["uv"]]
xs, ys = zip(*all_points)
folder = Path(directory) / course
a = int(min(xs)) - 32
b = int(min(ys)) - 26
right = int(max(xs)) + 28
bottom = int(max(ys)) + 18
scale = min(5, max(1, 310 // (right - a)))
w, h = (right - a) * scale, (bottom - b) * scale
start = 21 if match else 0
if match:
    poses = [json.loads((p / "stats.json").read_text())["rows"] for p in (folder, match)]
    for i in range(int(frame)-1, int(frame)+2):
        for key in ("camera", "euler", "fov", "buffer"):
            if poses[0][i][key] != poses[1][i][key]:
                raise ValueError(f"Different {key} in frame {i}")
sheet = Image.new("RGB", (start + 3 * w + 8, 2 * h + 27), "#122536")
draw = ImageDraw.Draw(sheet)
for k in range(3):
    name = f"frame-{int(frame) + k - 1:03}"
    with Image.open(folder / (name + ".jpg")) as raw:
        tile = raw.crop((a, b, right, bottom)).resize(
            (w, h), Image.Resampling.NEAREST)
    x0 = start + k * (w + 4)
    draw.text((x0 + 6, 4), f"{course}   {name}   x{scale}", fill="white")
    sheet.paste(tile, (x0, 23))
    if match:
        with Image.open(match / (name + ".jpg")) as raw:
            tile = raw.crop((a, b, right, bottom)).resize(
                (w, h), Image.Resampling.NEAREST)
        draw.text((5, 23 + h//2), "A", fill="white")
        draw.text((5, 27 + h + h//2), "B", fill="white")
    sheet.paste(tile, (x0, 27 + h))
    for p in probes:
        u, v = p["uv"][k]
        x = x0 + (u - a + 0.5) * scale
        y = 27 + h + (v - b + 0.5) * scale
        box = (x - 2, y - 2, x + 2, y + 2)
        if match:
            draw.ellipse((x-3, y-h-7, x+3, y-h-1), outline="#ffab44")
            draw.ellipse((x-3, y-3, x+3, y+3), outline="#ffab44")
            continue
        draw.ellipse(box, fill="#f7e958", outline="#982e11")
sheet.save(out, quality=90)
