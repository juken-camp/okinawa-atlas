"""Cache a bounded local set of seamless photographs. Run after aerial.py.
One z17 tile per school plus the example route corridors. Respect existing data.
"""

from pathlib import Path
import json, math, re, time, subprocess


def project(x, y):
    return (x + 180) / 360 * 131072, (
        1 - math.asinh(math.tan(math.radians(y))) / math.pi
    ) * 65536


keys = set(json.loads(Path("ortho.json").read_text()))
selected = set()


def select(x, y):
    selected.add(f"17/{int(x)}/{int(y)}")


for s in json.loads(Path("schools.json").read_text()):
    select(*project(s["lon"], s["lat"]))

points = [
    project(float(x), float(y))
    for x, y in re.findall(
        r'point\("[^"]+", (1\d+\.\d+), (2\d\.\d+)\)', Path("travel.ts").read_text()
    )
]
for i, j in [(0, 1), (2, 3), (0, 4), (5, 6), (7, 8), (9, 10), (11, 12), (13, 14)]:
    a, b = points[i], points[j]
    for n in range(61):
        x = a[0] + (b[0] - a[0]) * n / 60
        y = a[1] + (b[1] - a[1]) * n / 60
        for dx, dy in [(0, 0), (0.17, 0), (-0.17, 0), (0, 0.17), (0, -0.17)]:
            select(x + dx, y + dy)
assert len(selected - keys) < 160
print("new", len(selected - keys), flush=True)
for key in sorted(selected - keys):
    path = Path(f"public/ortho/{key}.jpg")
    if not path.exists():
        r = subprocess.run(
            [
                "curl",
                "-fsSL",
                "--max-time",
                "15",
                f"https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{key}.jpg",
            ],
            capture_output=True,
        )
        if (
            not r.returncode
            and r.stdout[:2] == b"\xff\xd8"
            and r.stdout[-2:] == b"\xff\xd9"
        ):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(r.stdout)
        else:
            print("missing", key, r.stderr[:90], flush=True)
        time.sleep(0.8)
    if path.exists():
        keys.add(key)
print("total", len(keys))
Path("ortho.json").write_text(json.dumps(sorted(keys), separators=(",", ":")))
