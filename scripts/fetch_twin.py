"""Fetch pinned PLATEAU tiles, GSI elevation, KSJ schools to a local build cache."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys
import requests

root = Path(sys.argv[1])
host = "https://assets.cms.plateau.reearth.io/assets/"
dataset = "47201_naha-shi_city_2020_citygml_7_op_bldg_3dtiles_lod"
lod1 = host + "47/475c4c-bc8a-46aa-a443-332d4be8d1bb/" + dataset + "1/data/"
lod2 = host + "4c/53c8dd-e920-48f6-a493-f52155496a57/" + dataset + "2/data/"
jobs = {
    "schools.zip": "https://nlftp.mlit.go.jp/ksj/gml/data/P29/P29-21/P29-21_47_GML.zip"
}
for n in range(211):
    jobs[f"data/data{n}.b3dm"] = lod1 + f"data{n}.b3dm"
for n in [
    221,
    222,
    223,
    224,
    231,
    232,
    233,
    234,
    319,
    320,
    321,
    322,
    324,
    325,
    326,
    327,
    329,
    330,
    331,
    332,
    334,
    335,
    336,
    337,
]:
    jobs[f"detailed/data{n}.b3dm"] = lod2 + f"data{n}.b3dm"
for x in range(28001, 28013):
    for y in range(13906, 13916):
        jobs[f"heights/{x}-{y}.png"] = (
            f"https://cyberjapandata.gsi.go.jp/xyz/dem5a_png/15/{x}/{y}.png"
        )


def get(key):
    file = root / key
    if file.exists():
        return
    r = requests.get(jobs[key], timeout=90)
    if key.endswith(".png") and r.status_code == 404:
        return
    r.raise_for_status()
    if not r.content.startswith(
        {".png": b"\x89PNG", ".zip": b"PK", ".b3dm": b"b3dm"}[file.suffix]
    ):
        raise ValueError(key)
    file.parent.mkdir(parents=True, exist_ok=True)
    tmp = file.with_suffix(".tmp")
    tmp.write_bytes(r.content)
    tmp.replace(file)


with ThreadPoolExecutor(3) as pool:
    list(pool.map(get, jobs))
