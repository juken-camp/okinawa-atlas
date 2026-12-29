"""Pack CC0 Poly Haven material measurements into one WebGL2 layer array.

Use Python 3.12+, NumPy and Pillow. Input files are 1k JPGs listed in the
lock file. No requests from the renderer. XYZ normals are reconstructed from
XY. The measured luminance ratio preserves the local roof/facade colour.
"""

from argparse import ArgumentParser
from pathlib import Path
from hashlib import sha256
import numpy as np
from PIL import Image
import io
import json
import urllib.request

root = Path(__file__).resolve().parents[1]
manifest = Path(__file__).with_name("weather-sheets.json")
target = root / "public" / "surfaces.webp"


def layer(path, file, fetch):
    p = path / file["name"]
    if not p.exists() and fetch:
        request = urllib.request.Request(
            file["url"],
            headers={
                "User-Agent": "OkinawaMap surface baker (https://okinawa-map.jp/)"
            },
        )
        with urllib.request.urlopen(request, timeout=45) as response:
            b = response.read(4 * 1024 * 1024)
        if sha256(b).hexdigest() != file["sha256"]:
            raise ValueError("Changed file " + p.name)
        p.write_bytes(b)
    if sha256(p.read_bytes()).hexdigest() != file["sha256"]:
        raise ValueError("Wrong file " + p.name)
    with Image.open(p) as img:
        if img.size != (1024, 1024):
            raise ValueError(img.size)
        return np.asarray(img.convert("RGB")).astype(np.float32) / 255


def shrink(v):
    # Filter in measurement space, never in gamma-encoded colour space.
    v = v.reshape((256, 4, 256, 4, 3)).mean(axis=(1, 3))
    return np.uint8(np.rint(255 * v[::-1].clip(0, 1)))


def bake(path, info, fetch):
    tex = np.empty((16, 256, 256, 3), np.uint8)
    for i, surface in enumerate(info["layers"]):
        base, normal, arm = (layer(path, f, fetch) for f in surface["files"])
        red, green, blue = base.transpose(2, 0, 1)
        luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue
        ao, rough, metal = arm.transpose(2, 0, 1)
        # Respect the observed material variation; wash out the global tint
        # (e.g. a red donor panel) before applying paint observed on Okinawa.
        light = (luma / max(0.16, np.median(luma))) ** 2.0
        light *= (ao / max(0.4, ao.mean())) ** 1.21
        warmth = red - 0.36 * green - 0.64 * blue
        if surface["id"] == "rusty_painted_metal":
            oxide = 0.18 + 2.7 * (np.median(warmth) - warmth)
        elif surface["id"] == "blue_plaster_weathered":
            oxide = 2.9 * (warmth - np.median(warmth)) + 0.09
        else:
            oxide = 3.9 * (warmth - np.median(warmth)) + 0.07
        tex[2 * i] = shrink(np.stack([light * 0.49, oxide.clip(0, 1), metal], axis=2))
        tex[2 * i + 1] = shrink(
            np.stack([normal[:, :, 0], normal[:, :, 1], rough], axis=2)
        )
    # Each source layer is a row of three greyscale planes to prevent
    # chroma subsampling from corrupting sharp normals, AO or material edges.
    atlas = (
        tex.transpose(0, 1, 3, 2)
        .reshape(8, 2, 256, 768)
        .transpose(0, 2, 1, 3)
        .reshape(2048, 1536)
    )
    buf = io.BytesIO()
    Image.fromarray(atlas).save(buf, format="WEBP", quality=84, method=6, exact=True)
    b = buf.getvalue()
    decoded = (
        np.asarray(Image.open(io.BytesIO(b)))[:, :, 0]
        .reshape(8, 256, 2, 768)
        .transpose(0, 2, 1, 3)
        .reshape(16, 256, 3, 256)
        .transpose(0, 1, 3, 2)
    )
    average = np.abs(decoded.astype("i") - tex).mean(axis=(1, 2))
    print(
        "package bytes",
        len(b),
        "max layer mean channel error",
        average.max(axis=0).round(2),
    )
    if average.max() > 11 or len(b) >= 280000:
        raise ValueError("Material encoding budget exceeded")
    return b


if __name__ == "__main__":
    cli = ArgumentParser(description=__doc__)
    cli.add_argument("cache", type=Path)
    cli.add_argument("--download", action="store_true")
    cli.add_argument("--write", action="store_true")
    args = cli.parse_args()
    args.cache.mkdir(exist_ok=True, parents=True)
    info = json.loads(manifest.read_text())
    packed = bake(args.cache, info, args.download)
    if args.write:
        target.write_bytes(packed)
        info["sha256"] = sha256(packed).hexdigest()
        manifest.write_text(json.dumps(info, indent=2, ensure_ascii=False) + "\n")
    if target.read_bytes() != packed or sha256(packed).hexdigest() != info["sha256"]:
        raise ValueError("Mismatched WebP or encoder version")
