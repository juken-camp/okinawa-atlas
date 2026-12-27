"""Small offline subset of GSI seamlessphoto. Keep individual original tiles."""

import json, math, concurrent.futures, requests, subprocess
from pathlib import Path


def tile(p, z):
    return (
        int((p["lon"] + 180) / 360 * 2**z),
        int(
            (1 - math.asinh(math.tan(math.radians(p["lat"]))) / math.pi) * 2 ** (z - 1)
        ),
    )


# Include previously archived, valid high-resolution views as well as
# the PLATEAU coverage. Rebuilding must never discard existing school tiles.
root = Path("public/ortho")
keys = {str(path.relative_to(root).with_suffix("")) for path in root.glob("*/*/*.jpg")}
# Read the actual set of tiles needed by the site's Three.js camera.
views = set(json.loads(subprocess.check_output(["node","scripts/photo-viewports.mjs"])))
keys.update(views)
centres = set()
for p in json.load(open("schools.json")):
    for z in (14, 15, 16, 17, 18):
        x, y = tile(p, z)
        centres.add(f"{z}/{x}/{y}")
        radius = 1 if z in (14, 15, 17, 18) else 0
        for i in range(x - radius, x + radius + 1):
            for j in range(y - radius, y + radius + 1):
                keys.add(f"{z}/{i}/{j}")
# z18 is about 54 cm/pixel here. Limit it to campus centres and
# reviewed entrances. Wider scenes keep the surrounding parent tiles.
for site in json.load(open("school-sites.json")).values():
    for gate in site["gates"]:
        lon, lat = site["ring"][gate["at"]]
        x, y = tile({"lon": lon, "lat": lat}, 18)
        for i in range(x-1, x+2):
            for j in range(y-1, y+2):
                keys.add(f"18/{i}/{j}")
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
# Some sea tiles are absent even at z14. For the initial school
# view, require the original tile or a cached ancestor at most 2 levels up.
available = set(valid)
for key in sorted(views - available):
    z, x, y = map(int, key.split("/"))
    for offset in (1, 2):
        parent = f"{z-offset}/{x >> offset}/{y >> offset}"
        if parent in available or get(parent):
            available.add(parent)
            break
    else:
        raise ValueError("Missing image and local parents: " + key)
valid = sorted(available)
print(len(valid), "local GSI photos")
print("Missing viewport tiles",len(views.difference(valid)),sorted(views.difference(valid))[:10])
if centres.difference(valid):
    raise ValueError("Missing school-centre photos: " + str(sorted(centres.difference(valid))))
Path("ortho.json").write_text(json.dumps(valid, separators=(",", ":")))
