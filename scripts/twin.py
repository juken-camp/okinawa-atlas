"""Build local terrain and education layers from GSI DEM5A and MLIT P29."""

from pathlib import Path
import json, gzip, zipfile, sys, math
import numpy as np
from PIL import Image

root = Path(sys.argv[1])
if len(list((root / "heights").glob("*.png"))) < 112:
    raise ValueError("Incomplete Naha DEM")
dem = np.full((1280, 1536), -32768, dtype="<i2")
for f in (root / "heights").glob("*.png"):
    x, y = map(int, f.stem.split("-"))
    pixels = np.asarray(Image.open(f), dtype=np.float64)[:, :, :3]
    data = pixels @ np.array([65536, 256, 1])
    data[data >= 2**23] -= 2**24
    data[data < -10000] = np.nan
    # One 2x2 mean per sample. Decimeters, row differences, no-data sentinel.
    z = np.nanmean(data.reshape(128, 2, 128, 2), axis=(1, 3))
    i = (y - 13906) * 128
    j = (x - 28001) * 128
    dem[i : i + 128, j : j + 128] = np.nan_to_num(np.rint(z / 10), nan=-32768)
print("DEM", np.sum(dem != -32768), dem.max())
dem[:, 1:] = np.diff(dem, axis=1)
Path("public/naha-dem.bin").write_bytes(gzip.compress(dem.tobytes(), mtime=0))
features = json.load(zipfile.ZipFile(root / "schools.zip").open("P29-21_47.geojson"))[
    "features"
]
schools = []
coverage = json.load(open("tiles.json"))
for f in features:
    p = f["properties"]
    if p["P29_003"] not in [16001, 16002, 16005, 16006, 16007, 16012]:
        continue
    lon, lat = f["geometry"]["coordinates"]
    if not any(
        x <= (lon + 180) / 360 * 2048 < x + w / 256
        and y
        <= (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) * 1024
        < y + h / 256
        for x, y, w, h in coverage
    ):
        continue
    schools.append([p["P29_004"], lon, lat])
print("schools", len(schools))
Path("education.json").write_text(
    json.dumps(schools, ensure_ascii=False, separators=(",", ":"))
)
