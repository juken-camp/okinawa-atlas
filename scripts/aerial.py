"""Small offline subset of GSI seamlessphoto. Keep individual original tiles."""

import json, math, sys, concurrent.futures, requests
from pathlib import Path


def tile(p, z):
    return (
        int((p["lon"] + 180) / 360 * 2**z),
        int(
            (1 - math.asinh(math.tan(math.radians(p["lat"]))) / math.pi) * 2 ** (z - 1)
        ),
    )


keys = set()
for p in json.load(open("schools.json")):
    x, y = tile(p, 14)
    for i in range(x - 1, x + 2):
        for j in range(y - 1, y + 2):
            keys.add(f"14/{i}/{j}")
for x in range(28002, 28012):
    for y in range(13907, 13914):
        keys.add(f"15/{x}/{y}")
# Higher zoom for PLATEAU core around Kokusai-dori.
for x in range(56008, 56018):
    for y in range(27816, 27824):
        keys.add(f"16/{x}/{y}")
for x in range(112018, 112033):
    for y in range(55634, 55645):
        keys.add(f"17/{x}/{y}")


def get(k):
    path = Path("public/ortho/" + k + ".jpg")
    if path.exists():
        return k
    try:
        r = requests.get(
            "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/" + k + ".jpg",
            timeout=20,
        )
        if r.ok and r.content.startswith(b"\xff\xd8"):
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(r.content)
            return k
    except requests.RequestException:
        pass


with concurrent.futures.ThreadPoolExecutor(3) as pool:
    valid = sorted(filter(None, pool.map(get, sorted(keys, reverse=True))))
print(len(valid), len(keys))
Path("ortho.json").write_text(json.dumps(valid, separators=(",", ":")))
