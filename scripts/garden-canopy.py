"""Rebuild garden PC02 evidence from reviewed z17 GSI photos and CHM.

Run at the repository root. Only the fine photo grid chooses CHM blocks.
Do not import any park peaks, street, building or OSM geometry here.
The scene must still mask parks, campuses, roads, water and buildings.
"""

import argparse
from collections import defaultdict
import gzip
import hashlib
import json
import os
from pathlib import Path
import runpy
import struct
import subprocess
import sys

import numpy as np

chm = runpy.run_path("scripts/park-canopy.py")
baseline = chm["BASELINE"]


def read(name):
    return json.loads(Path(name).read_bytes())


def save(path, value):
    path.write_text(json.dumps(value, sort_keys=True, indent=2) + "\n")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def photo_keys():
    local = {k for k in read("ortho.json") if k.startswith("17/")}
    review = read("scripts/garden-photos.json")
    extra = review["extra"]
    if set(extra) & local or extra != sorted(set(extra)) or len(extra) > 64:
        raise ValueError("review local and supplementary photos")
    # Fail before any network access if a reviewed key has moved or changed.
    # The supplemental handoff carries only source keys. Their hashes already
    # live in the park, parking lot and roof studies.
    archive = [
        read("scripts/park-photos.json"),
        read("scripts/parking-photos.json"),
        read("scripts/roof-finish-audit.json")["additionalInput"],
    ]
    expected = {k: digest(Path("public/ortho", k + ".jpg").read_bytes()) for k in local}
    for k in extra:
        stamps = {index[k] for index in archive if index.get(k)}
        if len(stamps) != 1:
            raise ValueError(f"unknown or changed source {k}")
        expected[k] = stamps.pop()
    manifest = json.dumps(expected, sort_keys=True, indent=2) + "\n"
    if digest(manifest.encode()) != review["photosSha256"]:
        raise ValueError("review the GSI photo index")
    return sorted(expected), review


def blocks(keys):
    plans = defaultdict(lambda: defaultdict(set))
    atlas = set(baseline["KEYS"])
    for key in keys:
        level, tx, ty = map(int, key.split("/"))
        i, j = tx // 32, ty // 32
        if level != 17 or f"{i}-{j}" not in atlas:
            raise ValueError(key)
        sheet = baseline["key9"](i, j)
        for dx in (0, 128):
            for dz in (0, 128):
                plans[sheet][ty * 256 + dz].add(tx * 256 + dx)
    return plans


def pack(matched, dest, index):
    # Compact only strong witnesses. No site or road geometry is written.
    manifest = {}
    dest.mkdir(parents=True, exist_ok=True)
    for key, (n, _, checksum) in read(matched / "sources.json").items():
        raw = gzip.decompress((matched / (key + ".bin")).read_bytes())
        i, j = map(int, key.split("-"))
        if (
            digest(raw) != checksum
            or len(raw) != 12 + n * 5
            or struct.unpack_from("<4sHHI", raw) != (b"PC02", i, j, n)
        ):
            raise ValueError(key)
        words = np.frombuffer(raw, "<u4", n, 12)
        flags = np.frombuffer(raw, "u1", n, 12 + n * 4)
        height = (words >> 2) & 15
        colour = flags >> 4
        neighbours = flags & 15
        keep = (
            (height >= 3)  # code 3 to 11 represents 4 to 12 m
            & (height <= 11)
            & ((words & 3) >= 1)
            & (colour >= 1)
            & (colour <= 3)
            & (neighbours >= 4)
            & (neighbours <= 8)
        )
        count = int(keep.sum())
        if not count:
            continue
        data = struct.pack("<4sHHI", b"PC02", i, j, count)
        data += words[keep].tobytes() + flags[keep].tobytes()
        encoded = gzip.compress(data, 9, mtime=0)
        (dest / (key + ".bin")).write_bytes(encoded)
        manifest[key] = [count, len(encoded), digest(data)]
    save(dest / "sources.json", manifest)
    save(index, {key: entry[0] for key, entry in manifest.items()})
    print(
        "pages",
        len(manifest),
        "peaks",
        sum(e[0] for e in manifest.values()),
        "compressed bytes",
        sum(e[1] for e in manifest.values()),
    )


def build(opts):
    work = opts.work
    work.mkdir(parents=True, exist_ok=True)
    keys, review = photo_keys()
    plan, cache, hashes = work / "plan.json", work / "gsi", work / "photos.json"
    plans = blocks(keys)
    save(plan, keys)
    # Use the existing GSI checker. Without --fetch-photos this is offline.
    args = [sys.executable, "scripts/park-photos.py", plan, cache, hashes]
    reuse = [item for root in opts.reuse for item in ("--reuse", root)]
    if opts.fetch_photos:
        args += ["--fetch", "--limit", str(len(review["extra"]))]
    subprocess.run(args + reuse, check=True)
    if digest(hashes.read_bytes()) != review["photosSha256"]:
        raise ValueError("GSI photograph changed; review the entire edition")
    if opts.fetch_heights:
        chm["fetch"](opts.sources)
    raw, matched = work / "raw", work / "matched"
    chm["extract"](opts.sources, raw, plans)
    # Reuse the park decoder, photographic test and quality checks only.
    # --build consumes the supplied PC01 and z17 set, without a park mask.
    subprocess.run(
        [
            "node",
            "scripts/park-audit.mjs",
            "--build",
            raw,
            matched,
            work / "matched.json",
            plan,
            cache,
            hashes,
            *reuse,
        ],
        check=True,
        env=dict(os.environ, PYTHON=sys.executable),
    )
    pack(matched, work / "garden-canopy", work / "garden-crowns.json")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--sources", type=Path, required=True)
    parser.add_argument("--reuse", type=Path, action="append", default=[])
    parser.add_argument("--fetch-heights", action="store_true")
    parser.add_argument("--fetch-photos", action="store_true")
    build(parser.parse_args())
