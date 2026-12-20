"""Prepare CC0 Poly Haven produce. Inputs are the unpacked glTF 1k folders."""

import json
from pathlib import Path
import subprocess
import sys

root = Path(sys.argv[1]).resolve()
out = Path(__file__).resolve().parents[1] / "public/kokusai"
for name in ["food_lime_01", "food_apple_01", "food_lychee_01", "wicker_basket_01"]:
    folder = root / name
    data = json.loads((folder / (name + ".gltf")).read_text())
    for key in ["images", "textures", "materials", "samplers"]:
        del data[key]
    m = data["meshes"][0]["primitives"][0]
    del m["material"]
    m["attributes"].pop("TANGENT", None)
    temp = folder / "geometry.gltf"
    temp.write_text(json.dumps(data))
    ratio = "0.05" if "basket" in name else "0.028"
    subprocess.run(
        [
            "gltfpack",
            "-i",
            str(temp),
            "-o",
            str(out / (name + ".glb")),
            "-si",
            ratio,
            "-kv",
            "-sa",
            "-noq",
        ],
        check=True,
    )
    subprocess.run(
        [
            "convert",
            str(folder / "textures" / (name + "_diff_1k.jpg")),
            "-resize",
            "512x512" if "basket" in name else "256x256",
            "-quality",
            "85",
            str(out / (name + ".webp")),
        ],
        check=True,
    )
