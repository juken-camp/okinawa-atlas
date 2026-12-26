"""ESA WorldCover 2021 v200, CC BY 4.0. Static 1024² classification grids.

Run from the repository root with GDAL + numpy:
    /usr/bin/python3 scripts/landcover.py /tmp/worldcover
See public/kokusai/credits.txt. Nearest samples, no interpolated class codes.
Source GeoTIFFs stay out of the repository. No web requests from the client
except for the site's local files, no coordinates sent to an outside service.
"""
from pathlib import Path
import gzip
import hashlib
import json
import sys
import urllib.request

from osgeo import gdal
import numpy as np

gdal.UseExceptions()
cache = Path(sys.argv[1])
cache.mkdir(exist_ok=True, parents=True)
out = Path("public/land")
out.mkdir(exist_ok=True)
base = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map"
digests = {
    "N24E123": "4b5c44f0ae50fd16efe4bc61e78bed6bff5624edc7ed108a7dbd354140fba3f9",
    "N24E126": "98d9b5fcef9ad4f7626cd3ff8ec04f4cd37e8191e8d3a5d5fa3c9daacbfdf7e6",
    "N27E126": "14dac81fdc7036b37c3401ce922f9d6434e650e7c4beace6c0f088e741b7dc7a",
}
files = {}
for name, digest in digests.items():
    path = cache / f"{name}.tif"
    if not path.exists():
        urllib.request.urlretrieve(
            f"{base}/ESA_WorldCover_10m_2021_v200_{name}_Map.tif", path
        )
    assert hashlib.sha256(path.read_bytes()).hexdigest() == digest, name
    files[name] = gdal.Open(str(path))

size = 1024
axis = (np.arange(size, dtype=float) + 0.5) / size
stats = np.zeros(256, dtype=np.int64)
keys = json.loads(Path("map-index.json").read_text())
for key in keys:
    x, y = map(int, key.split("-"))
    longitude = (x + axis) * (360 / 4096) - 180
    latitude = np.rad2deg(np.arctan(np.sinh(np.pi * (1 - (y + axis) / 2048))))
    samples = np.full((size,size), 255, dtype=np.uint8)
    for src in files.values():
        left, dx, _, top, _, dy = src.GetGeoTransform()
        cols = np.floor((longitude - left) / dx).astype(int)
        rows = np.floor((latitude - top) / dy).astype(int)
        col = np.flatnonzero((cols >= 0) & (cols < src.RasterXSize))
        row = np.flatnonzero((rows >= 0) & (rows < src.RasterYSize))
        if not len(row) or not len(col):
            continue
        u, v = cols[col], rows[row]
        raster = src.ReadAsArray(int(u[0]), int(v[0]), int(u[-1] - u[0] + 1), int(v[-1] - v[0] + 1))
        samples[np.ix_(row, col)] = raster[np.ix_(v - v[0], u - u[0])]
    assert not np.any(samples == 255), key
    stats += np.bincount(samples.ravel(), minlength=256)
    (out / (key + ".bin")).write_bytes(gzip.compress(samples.tobytes(), compresslevel=6, mtime=0))

print(len(keys), "tiles", {i: int(n) for i, n in enumerate(stats) if n})
print(sum((out / (k + ".bin")).stat().st_size for k in keys), "bytes")
