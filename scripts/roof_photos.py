"""Pick a fixed set of GSI seamlessphoto tiles by building density.
All input files stay in the offline work folder. No requests from a client.
Run roof-tags.py for the same CACHE first.
python scripts/roof_photos.py CACHE [--download]
"""

import json, subprocess, sys, time, io, hashlib, gzip
from collections import Counter
from pathlib import Path
from PIL import Image


def rows():
    js = r"""
    import {readSettlement} from "./drive/settlements.ts"
    import {readFileSync as f} from "node:fs"
    import {gunzipSync} from "node:zlib"
    const survey=JSON.parse(f("drive/settlements.json"))
    const unpack=(p,k)=>gunzipSync(f("public/"+p+"/"+k+".bin"))
    for(const k of JSON.parse(f("map-index.json")).sort()){
      const v=survey[k]?readSettlement(Uint8Array.from(unpack('settlements',k)).buffer,k,survey[k],()=>{}):[];
      console.log(JSON.stringify([k,JSON.parse(unpack('blocks',k)),JSON.parse(unpack('frontage',k))[1],v]))
    }"""
    p = subprocess.Popen(
        ["node", "--input-type=module", "-e", js], stdout=subprocess.PIPE
    )
    for line in p.stdout:
        yield json.loads(line)
    if p.wait():
        raise ValueError("incomplete building input")


def plan(cache):
    # The shape alone cannot indicate a colour. Where there is a real
    # recorded pitch and no colour, inspect the highest usable zoom too.
    _, tags = json.loads(gzip.decompress((cache / "tags.json.gz").read_bytes()))
    plateau = json.load(open("scripts/plateau-audit.json"))
    local = set(json.load(open("ortho.json")))
    extra = {}
    for key, *sets in rows():
        x, y = map(int, key.split("-"))
        coverage = Counter()
        pitched = {
            tuple(r)
            for r, t in tags[key]
            if t.get("roof:shape")
            in ("hipped", "gabled", "pyramidal", "2 faces (pitched)")
            and not t.get("roof:colour")
            and not t.get("roof:color")
            and len(r) == 8
        }
        prefix = plateau.get(key, {}).get("rows", 0)
        if pitched:
            for _, *r in sets[0][prefix:]:
                if tuple(r) not in pitched:
                    continue
                for z in (18, 17):
                    w = 1 << (26 - z)
                    i, j = int(min(r[::2]) // w), int(min(r[1::2]) // w)
                    if max(r[::2]) > (i + 1) * w or max(r[1::2]) > (j + 1) * w:
                        continue
                    tile = f"{z}/{x*(16384//w)+i}/{y*(16384//w)+j}"
                    if tile not in local:
                        extra[tile] = extra.get(tile, 0) + 1
                    break
        for batch in sets:
            for h, *r in batch:
                if h > 12:
                    continue
                a, b = r[::2], r[1::2]
                lo, hi, miny, maxy = min(a), max(a), min(b), max(b)
                if not (12 <= hi - lo < 80 and 12 <= maxy - miny < 80):
                    continue
                if lo // 512 != hi // 512 or miny // 512 != maxy // 512:
                    continue
                u, v = 32 * x + int(lo // 512), 32 * y + int(miny // 512)
                if (
                    f"17/{u}/{v}" in local
                    or f"18/{64*x+int((lo+hi)//512)}/{64*y+int((miny+maxy)//512)}"
                    in local
                ):
                    continue
                coverage[u, v] += 1
        # At most three independent residential clusters per z12 area.
        selected = []
        for (u, v), n in sorted(coverage.items(), key=lambda a: (-a[1], a[0])):
            if n < 6 or len(selected) >= 3:
                break
            if any(abs(i - u) + abs(j - v) < 3 for i, j in selected):
                continue
            selected.append((u, v))
            extra[f"17/{u}/{v}"] = n
    return dict(sorted(extra.items()))


def check(data):
    with Image.open(io.BytesIO(data)) as im:
        if im.size != (256, 256) or im.format != "JPEG":
            raise ValueError("format")
        im.load()


def fetch(cache, targets):
    from urllib.request import Request, urlopen
    from urllib.error import HTTPError

    done = {}
    last = 0
    for k in targets:
        path = cache / (k + ".jpg")
        if not path.exists():
            time.sleep(max(0, 1.15 - (time.monotonic() - last)))
            last = time.monotonic()
            req = Request(
                "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/" + k + ".jpg",
                headers={
                    "User-Agent": "okinawa-map.jp/roof-study (+https://okinawa-map.jp/)"
                },
            )
            try:
                with urlopen(req, timeout=20) as f:
                    data = f.read()
            except HTTPError as e:
                if e.code not in (404, 410):
                    raise
                print(k, e.code, flush=True)
                continue
            check(data)
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(data)
        data = path.read_bytes()
        check(data)
        done[k] = hashlib.sha256(data).hexdigest()
        if len(done) % 12 == 0:
            print(len(done), k, flush=True)
    (cache / "photos.json").write_text(json.dumps(done, indent=2) + "\n")
    print("downloaded or reused", len(done), flush=True)


if __name__ == "__main__":
    cache = Path(sys.argv[1])
    cache.mkdir(exist_ok=True, parents=True)
    targets = plan(cache)
    (cache / "candidates.json").write_text(json.dumps(targets, indent=2) + "\n")
    print(
        "coverage",
        len(targets),
        sum(targets.values()),
        "outline candidates",
        flush=True,
    )
    if "--download" in sys.argv:
        fetch(cache, targets)
