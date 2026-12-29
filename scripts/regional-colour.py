"""Plan the regional GSI colour cache. Offline, from repository root.
Run the coast plan first. Release images are only added in the pack step.
"""

import json, gzip, sys, hashlib
from pathlib import Path
from roof_photos import fetch, check


def targets(cache):
    keys = set(
        "14/" + k.replace("-", "/")
        for k in json.loads((cache / "plan.json").read_bytes())
    )
    for k in json.loads(Path("map-index.json").read_bytes()):
        rx, rz = map(int, k.split("-"))
        lanes = Path("public/lanes") / (k + ".bin")
        if not lanes.is_file():
            continue
        for r in json.loads(gzip.decompress(lanes.read_bytes())):
            if len(r) < 5:
                continue
            for x, z in (r[1:3], r[3:5]):
                if 0 <= x < 16384 and 0 <= z < 16384:
                    keys.add(f"14/{4*rx+x//4096}/{4*rz+z//4096}")
    available = set(json.loads(Path("ortho.json").read_bytes()))
    # Coast planning includes a margin in neighbouring districts, some
    # of which are intentionally absent from the 3D client's index.
    areas = set(json.loads(Path("map-index.json").read_bytes()))

    def in_area(key):
        _, i, j = map(int, key.split("/"))
        return f"{i//4}-{j//4}" in areas

    return sorted(k for k in keys - available if in_area(k))


def group(cache, output, preview):
    import io
    from PIL import Image
    import subprocess
    import numpy as np

    # One z12 cell is exactly 4x4 z14 tiles. Source pixels are not
    # interpolated between cells. The alpha channel is a coverage mask.
    old = set(json.loads(Path("ortho.json").read_bytes()))
    selected = set(targets(cache))
    work = cache / "tones"
    hashes = {} if preview else json.loads((work / "photos.json").read_bytes())
    out = output / "ground-colour"
    out.mkdir(exist_ok=True, parents=True)
    inventory = {}
    sources = {}
    missing = []
    samples = []
    errors = []
    for key in sorted(json.loads(Path("map-index.json").read_bytes())):
        u, v = map(int, key.split("-"))
        pixels = np.zeros((1024, 1024, 4), dtype=np.uint8)
        mask = 0
        prior = 0
        size = 0
        ids = []
        for j in range(4):
            for i in range(4):
                name = f"14/{u*4+i}/{v*4+j}"
                if name not in old and name not in selected:
                    continue
                path = (Path("public/ortho") if name in old else work) / (name + ".jpg")
                if not path.exists():
                    if not preview and (name in hashes or name in old):
                        raise FileNotFoundError(path)
                    missing.append(name)
                    continue
                raw = path.read_bytes()
                check(raw)
                digest = hashlib.sha256(raw).hexdigest()
                if not preview and name not in old and hashes.get(name) != digest:
                    raise ValueError("unexpected source " + name)
                sources[name] = digest
                with Image.open(io.BytesIO(raw)) as im:
                    tile = np.asarray(im.convert("RGB"))
                block = pixels[j * 256 : (j + 1) * 256, i * 256 : (i + 1) * 256]
                block[:, :, :3] = tile
                block[:, :, 3] = 255
                mask |= 1 << (j * 4 + i)
                prior += int(name in old)
                size += len(raw)
                ids.append((i, j))
        if not ids:
            continue
        # Lossy compression applies only to the three colour channels.
        # Check the uncompressed alpha mask and average RGB error per tile.
        encoded = subprocess.run(
            [
                "convert",
                "-size",
                "1024x1024",
                "-depth",
                "8",
                "rgba:-",
                "-strip",
                "-define",
                "webp:method=4",
                "-quality",
                "80",
                "webp:-",
            ],
            input=pixels.tobytes(),
            capture_output=True,
            check=True,
        ).stdout
        with Image.open(io.BytesIO(encoded)) as im:
            restored = np.asarray(im.convert("RGBA"))
        if not np.array_equal(pixels[:, :, 3], restored[:, :, 3]):
            raise ValueError("coverage mismatch " + key)
        for i, j in ids:
            y, x = j * 256, i * 256
            diff = (
                pixels[y : y + 256, x : x + 256, :3].astype(float)
                - restored[y : y + 256, x : x + 256, :3]
            )
            errors.append(float(np.mean(abs(diff))))
            if errors[-1] > 5:
                raise ValueError((key, i, j, errors[-1]))
        samples.append(len(encoded))
        (out / (key + ".webp")).write_bytes(encoded)
        inventory[key] = [
            mask,
            prior,
            size,
            len(encoded),
            hashlib.sha256(encoded).hexdigest(),
        ]
    if not sources:
        raise ValueError("empty")
    if not preview and selected != ((set(sources) - old) | set(missing)):
        raise ValueError("missing coverage record")
    manifest = {
        "zoom": 14,
        "layer": "seamlessphoto",
        "compression": "WebP 80",
        "coverage": "bit 4*y+x, from northwest",
        "candidates": len(selected),
        "additional": len(set(sources) - old),
        "unavailable": sorted(missing),
        "sources": sources,
        "cells": inventory,
        "bytes": sum(samples),
        "meanError": round(float(np.mean(errors)), 4),
        "maxTileError": round(max(errors), 4),
    }
    (output / "regional-colour-audit.json").write_text(
        json.dumps(manifest, sort_keys=True, indent=2) + "\n"
    )
    (output / "ground-colour.json").write_text(
        json.dumps(
            {k: v[0] for k, v in inventory.items()},
            sort_keys=True,
            separators=(",", ":"),
        )
        + "\n"
    )
    print(
        "cells",
        len(inventory),
        "observations",
        len(sources),
        "old",
        sum(v[1] for v in inventory.values()),
        "new",
        manifest["additional"],
        "absent",
        len(missing),
    )
    print(
        "bytes",
        sum(samples),
        "largest",
        max(samples),
        "mean RGB error",
        manifest["meanError"],
        "worst tile",
        manifest["maxTileError"],
    )


if __name__ == "__main__":
    cache = Path(sys.argv[1])
    work = cache / "tones"
    work.mkdir(exist_ok=True, parents=True)
    chosen = targets(cache)
    print(len(chosen), "additional z14 candidates")
    if "--pack" in sys.argv:
        group(
            cache, Path(sys.argv[sys.argv.index("--pack") + 1]), "--preview" in sys.argv
        )
        sys.exit(0)
    (work / "wanted.json").write_text(json.dumps(chosen, indent=2) + "\n")
    if "--download" in sys.argv:
        fetch(work, chosen)
