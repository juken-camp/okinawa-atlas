"""Reuse existing school map GSI polygons in street scenes without new requests.

Run after gsi-supplement.py. No downloads, commercial service or API key.
The optional fifth element in a frontage file stores how many rows this
process appended, so the next run can always start from the original geometry.
Requires Node 24 and Shapely 2. Run from the project root:
  python scripts/drive-footprints.py                 # dry run
  python scripts/drive-footprints.py --write
  python scripts/drive-footprints.py --check
"""

from collections import Counter, defaultdict
import argparse
import gzip
import json
import math
from pathlib import Path
import subprocess

import numpy as np
import shapely as sh


def read(directory, key):
    return json.loads(gzip.decompress(Path(f"public/{directory}/{key}.bin").read_bytes()))


def candidates():
    # Share the display decoder (including duplicate edge records) and the
    # width table used by the current renderer. Coordinates below use 128
    # units per world unit like the original drive building files.
    js = """
    import fs from "node:fs"
    import {gunzipSync} from "node:zlib"
    import {decodeStreets} from "./street-source.ts"
    import {crossWidth} from "./drive/street-profile.ts"
    const rows=new Map()
    for(const key of JSON.parse(fs.readFileSync("detail-index.json"))){
        const bytes=gunzipSync(fs.readFileSync("public/streets/"+key+".bin"))
        for(const r of decodeStreets(key,Uint8Array.from(bytes).buffer)){
            if(r.kind==="gsi"&&!rows.has(r.id))rows.set(r.id,Array.from(r.points,x=>x*128))
        }
    }
    const widths=Array.from({length:10},(_,w)=>Array.from({length:1024},(_,flags)=>crossWidth(w,flags)))
    process.stdout.write(JSON.stringify([Array.from(rows.values()),widths]))
    """
    return json.loads(subprocess.check_output(["node", "--input-type=module", "-e", js]))


def origin(key):
    i, j = map(int, key.split("-"))
    return (i - 3504)*16384, (j - 1736)*16384


def owner(x, y):
    return f"{3504 + math.floor(x/16384)}-{1736 + math.floor(y/16384)}"


def polygon(points, x=0, y=0):
    p = sh.Polygon([(x+a, y+b) for a, b in zip(points[::2], points[1::2])])
    return p if p.is_valid else p.buffer(0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--write", action="store_true")
    action.add_argument("--check", action="store_true")
    args = parser.parse_args()
    keys = json.loads(Path("map-index.json").read_text())
    source, widths = candidates()
    regions = set(keys)
    metres = 69/128
    shapes = [polygon(row) for row in source]
    eligible = np.array([p.is_valid and p.geom_type == "Polygon" and not p.interiors
                         and 17 <= p.area*metres**2 <= 1800
                         and owner(row[0], row[1]) in regions
                         for p, row in zip(shapes, source)])
    stats = Counter(total=len(shapes), size_or_geometry=int((~eligible).sum()))
    prepared = {}
    keys_with_candidates = set()
    # Cover neighbouring cells too, so an adjacent district's large building
    # or a roadway crossing the boundary cannot be accidentally overbuilt.
    for i in eligible.nonzero()[0]:
        x, y = source[i][:2]
        keys_with_candidates.update(owner(x+dx, y+dy) for dx in (-2000,0,2000)
                                    for dy in (-2000,0,2000))

    def exclude(obstacles, margin, reason):
        if not obstacles:
            return
        idx = np.nonzero(eligible)[0]
        blocked = sh.STRtree([shapes[i] for i in idx]).query(
            obstacles, predicate="dwithin", distance=margin)[1]
        excluded = np.unique(idx[blocked])
        eligible[excluded] = False
        stats[reason] += len(excluded)

    for key in keys:
        data = read("frontage", key)
        base, extra, styles, parking = data[:4]
        if len(data) > 4:
            n = data[4]
            assert 0 < n <= len(extra) and styles[-n:] == [0]*n
            extra = extra[:-n]
            styles = styles[:-n]
        assert len(styles) == base + len(extra)
        prepared[key] = [base, extra, styles, parking]
        if key not in keys_with_candidates:
            continue
        x, y = origin(key)
        existing = read("blocks", key)
        assert len(existing) == base
        exclude([polygon(r[1:], x, y) for r in existing+extra], .55/metres, "existing")
        exclude([polygon(r, x, y) for r in parking], .30/metres, "parking")
        # Estimate clearance from the same flags and width table as the
        # junction renderer. This is a conservative filter, not a survey.
        lines, margins = [], []
        for row in read("lanes", key):
            if row[0] <= 0:
                continue
            k, a, b, c, d = row[:5]
            flags = row[5] if len(row)>5 else 0
            lines.append([(x+a,y+b),(x+c,y+d)])
            margins.append((widths[k%10][flags]/2 + .35)/metres)
        if lines:
            exclude(list(sh.linestrings(lines)), np.asarray(margins), "road")

    # Do not insert two overlapping GSI candidates. Exclude both members
    # of an ambiguous pair, irrespective of tile enumeration order.
    idx = np.nonzero(eligible)[0]
    subset = [shapes[i] for i in idx]
    a, b = sh.STRtree(subset).query(subset, predicate="intersects")
    duplicate = np.unique(idx[a[a != b]])
    eligible[duplicate] = False
    stats["ambiguous"] = len(duplicate)
    rows = defaultdict(list)
    for i in np.nonzero(eligible)[0]:
        ring = source[i]
        key = owner(*ring[:2])
        x, y = origin(key)
        area = shapes[i].area * metres**2
        # GSI footprints don't imply observed floor counts or a shop.
        h = 3.3 if area < 85 else 6.6 if area < 305 else 9.9
        coords = [v - (x if j%2==0 else y) for j,v in enumerate(ring)]
        rows[key].append([h, *(int(n) if int(n)==n else n for n in coords)])
    changes = 0
    for key, out in prepared.items():
        if rows[key]:
            out[1].extend(rows[key])
            out[2].extend([0]*len(rows[key]))
            out.append(len(rows[key]))
        old = read("frontage", key)
        if old == out:
            continue
        changes += 1
        if args.write:
            raw = json.dumps(out,separators=(",",":")).encode()
            file = Path(f"public/frontage/{key}.bin")
            file.write_bytes(gzip.compress(raw,compresslevel=9,mtime=0))
    stats.update(included=int(eligible.sum()),changed_tiles=changes,
                 tiles=sum(bool(v) for v in rows.values()))
    print(json.dumps(stats))
    if changes and args.check:
        raise SystemExit("Regenerate the school-area supplements after reviewing source changes.")


if __name__ == "__main__":
    main()
