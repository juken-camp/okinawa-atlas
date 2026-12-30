"""Re-run the Okinawa height comparison without changing application files.

Default mode needs only Python + NumPy and the included anonymous feature tables.
An optional full rebuild uses pinned Atlas binaries, GSI MVT and OSM extracts.
"""

import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
SOURCE = json.loads((HERE / "source-versions.json").read_text())
TILES = json.loads((HERE / "gsi-manifest.json").read_text())


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def verify_file(path, expected):
    if not path.is_file() or digest(path) != expected:
        raise SystemExit(f"Missing or changed file: {path}")


def verify_table(name, folder="inputs"):
    def content(file):
        return (
            gzip.decompress(file.read_bytes())
            if file.suffix == ".gz"
            else file.read_bytes()
        )

    if content(Path(name)) != content(HERE / folder / name):
        raise SystemExit(f"Table does not match: {name}")


def ensure_tiles(cache, fetch, naha_only):
    if fetch:
        cache.mkdir(parents=True, exist_ok=True)
    last = 0.0
    for item in TILES:
        if naha_only and not item["calibration"]:
            continue
        name = item["file"]
        url = item["url"]
        expected_url = (
            "https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/15/"
            + item["tile"].replace("-", "/")
            + ".pbf"
        )
        if url != expected_url or name != Path(name).name:
            raise SystemExit("Unexpected manifest entry")
        target = cache / name
        if fetch and not target.exists():
            time.sleep(max(0, last + 1.1 - time.monotonic()))
            last = time.monotonic()
            req = Request(
                url,
                headers={
                    "Accept-Encoding": "identity",
                    "User-Agent": "OkinawaAtlas height review (GSI open data)",
                },
            )
            with urlopen(req, timeout=25) as response:
                body = response.read(item["size"] + 1)
            if hashlib.sha256(body).hexdigest() != item["sha256"]:
                raise SystemExit(f"Source version changed, no data written: {url}")
            with target.open("xb") as out:
                out.write(body)
        verify_file(target, item["sha256"])


def execute(name, *args):
    command = ["node"] if name.endswith(".mjs") else [sys.executable, "-B"]
    subprocess.run(command + [str(HERE / name), *args], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path, help="New output directory")
    parser.add_argument(
        "--atlas", type=Path, help="Original Atlas root, with public/blocks"
    )
    parser.add_argument(
        "--tiles", type=Path, help="GSI cache containing files from gsi-manifest.json"
    )
    parser.add_argument(
        "--fetch", action="store_true", help="Allow downloading missing pinned PBFs"
    )
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--osm-source", type=Path, help="Pinned Geofabrik Kyushu .osm.pbf file"
    )
    group.add_argument(
        "--osm-cache", type=Path, help="Existing osm-tags.json.gz from osm-extract.py"
    )
    parser.add_argument(
        "--stock", action="store_true", help="Recompute baseline settlement inventory"
    )
    args = parser.parse_args()
    if (args.fetch or args.osm_source or args.osm_cache) and not args.tiles:
        parser.error("Provide --tiles for a raw rebuild")
    if (args.tiles or args.stock) and not args.atlas:
        parser.error("Provide --atlas for a raw rebuild or --stock")
    if args.out.exists():
        parser.error("The output path must not exist yet")
    if not __debug__:
        parser.error("Run without -O so all input checks are enabled")
    out = args.out.resolve()
    atlas = args.atlas.resolve() if args.atlas else None
    cache = args.tiles.resolve() if args.tiles else None
    osm_source = args.osm_source.resolve() if args.osm_source else None
    osm_cache = args.osm_cache.resolve() if args.osm_cache else None
    raw_osm = bool(osm_source or osm_cache)

    for flag in (
        "OPENBLAS_NUM_THREADS",
        "OMP_NUM_THREADS",
        "OSMIUM_POOL_THREADS",
        "MKL_NUM_THREADS",
    ):
        os.environ[flag] = "1"
    if atlas:
        os.environ["ATLAS_ROOT"] = str(atlas)
        for name, sha in SOURCE["repository"]["files"].items():
            if (
                (cache and name == "scripts/plateau-audit.json")
                or (raw_osm and name == "public/districts.bin")
                or (
                    args.stock
                    and name.startswith(("public/settlements/", "drive/settlements."))
                )
            ):
                verify_file(atlas / name, sha)
    if cache:
        os.environ["GSI_CACHE"] = str(cache)
        ensure_tiles(cache, args.fetch, not raw_osm)
    if osm_source:
        verify_file(osm_source, SOURCE["osm"]["sha256"])

    out.mkdir(parents=True)
    os.chdir(out)
    for file in (HERE / "inputs").iterdir():
        if (cache and file.name == "calibration.csv.gz") or (
            args.stock and file.name == "settlement-impact.json"
        ):
            continue
        if raw_osm and file.name.startswith(("external-", "prospective-")):
            continue
        shutil.copyfile(file, file.name)
    if cache:
        execute("decode.mjs", *([] if raw_osm else ["--naha"]))
        execute("train-data.py")
        verify_table("calibration.csv.gz")
    if raw_osm:
        if osm_source:
            execute("osm-extract.py", str(osm_source))
        else:
            shutil.copyfile(osm_cache, "osm-tags.json.gz")
        tags = gzip.decompress(Path("osm-tags.json.gz").read_bytes())
        if hashlib.sha256(tags).hexdigest() != SOURCE["osm"]["osm_tags_gunzip_sha256"]:
            raise SystemExit("OSM cache does not match")
        execute("osm-plan.py")
        for prefix in ("external", "prospective"):
            chosen = set(json.load(gzip.open(prefix + "-ways.json.gz")))
            if chosen != {t["tile"] for t in TILES if t[prefix]}:
                raise SystemExit(f"Unexpected {prefix} cell plan")
    execute("models.py")
    if args.stock:
        execute("settlement-impact.mjs")
        verify_table("settlement-impact.json")
    execute("external-evaluate.py", *([] if raw_osm else ["--precomputed"]))
    if raw_osm:
        for prefix in ("external", "prospective"):
            verify_table(prefix + "-matches.csv.gz")
            verify_table(prefix + "-towns.json")
    execute("sensitivity.py")
    for expected in sorted((HERE / "reference").iterdir()):
        verify_table(expected.name, "reference")
    print("Verified every output against the reference files.", out, flush=True)


if __name__ == "__main__":
    main()
