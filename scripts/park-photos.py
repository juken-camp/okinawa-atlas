"""Read only planned GSI imagery, one request at a time, outside deployment.

Supply the plan produced by park-audit.mjs --plan. Use existing tiles before
the optional first download. Subsequent checks are local. No browser sends
locations of parks, schools or travellers to external imagery services.
"""
from pathlib import Path
import argparse
import hashlib
from io import BytesIO
import json
import re
import time
import sys
from functools import lru_cache
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from PIL import Image


def photo(data):
    with Image.open(BytesIO(data)) as image:
        if image.format != "JPEG" or image.size != (256, 256):
            raise ValueError("unexpected GSI tile")
        image.load()
    return hashlib.sha256(data).hexdigest()


def location(opts, key):
    return next((p/(key+".jpg") for p in [Path("public/ortho"), *opts.reuse, opts.cache]
                 if (p/(key+".jpg")).is_file()), None)


def samples(opts):
    # Each z17 image is on the same 256 by 256 Web Mercator grid as the
    # fine CHM page. Across seams, only use tiles in the reviewed index.
    # National imagery may change. Stop before writing any outputs rather
    # than fill a partially updated set or treat an omitted tile as black.
    hashes = json.loads(opts.index.read_text())
    if sorted(hashes) != json.loads(opts.plan.read_text()):
        raise ValueError("review the planned coverage")
    for key, expected in hashes.items():
        if expected and photo(location(opts, key).read_bytes()) != expected:
            raise ValueError(f"changed source {key}")

    @lru_cache(maxsize=32)
    def tile(tx, ty):
        key = f"17/{tx}/{ty}"
        if not hashes.get(key):
            return None
        with Image.open(location(opts, key)) as f:
            return f.convert("RGBA").tobytes()

    def pixel(x, y):
        rgba = tile(x//256, y//256)
        if rgba is None:
            return bytes(4)
        pos = ((x % 256) + (y % 256)*256)*4
        return rgba[pos:pos+4]

    for x, y in json.load(sys.stdin):
        sys.stdout.buffer.write(b"".join(pixel(u, v) for v in range(y-3, y+4)
                                         for u in range(x-3, x+4)))


def collect(opts):
    keys = json.loads(opts.plan.read_text())
    # The offline plan contains only public z17 Okinawa blocks.
    if keys != sorted(set(keys)) or len(keys) > 1800:
        raise ValueError("review plan")
    found = {}
    previous = 0.
    count = 0
    for key in keys:
        if not re.fullmatch(r"17/11[0-2]\d{3}/5[456]\d{3}", key):
            raise ValueError(key)
        dest = opts.cache/(key+".jpg")
        missing = dest.with_suffix(".missing")
        existing = location(opts, key)
        if existing is None and missing.exists():
            found[key] = None
            continue
        if not existing:
            if not opts.fetch:
                raise FileNotFoundError(dest)
            if count >= opts.limit:
                print("stopped after", count, "new requests", flush=True)
                return
            dest.parent.mkdir(parents=True, exist_ok=True)
            request = Request(
                "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/" + key + ".jpg",
                headers={"User-Agent": "okinawa-map.jp/park-study (+https://okinawa-map.jp/)"})
            time.sleep(max(0., previous+1.55-time.monotonic()))
            previous = time.monotonic()
            count += 1
            try:
                with urlopen(request, timeout=30) as stream:
                    data = stream.read(2**20)
            except HTTPError as err:
                if err.code not in (404, 410):
                    raise
                missing.write_text(str(err.code))
                found[key] = None
                continue
            photo(data)
            dest.write_bytes(data)
            existing = dest
        found[key] = photo(existing.read_bytes())
        if len(found)%50 == 0:
            print(len(found), key, count, flush=True)
    opts.index.write_text(json.dumps(found, sort_keys=True, indent=2)+"\n")
    print("reviewed", len(found), "missing", list(found.values()).count(None), "new requests", count)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("plan", type=Path)
    parser.add_argument("cache", type=Path)
    parser.add_argument("index", type=Path)
    parser.add_argument("--reuse", type=Path, action="append", default=[])
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument("--limit", type=int, default=1200)
    parser.add_argument("--samples", action="store_true")
    options = parser.parse_args()
    if options.samples:
        samples(options)
    else:
        collect(options)
