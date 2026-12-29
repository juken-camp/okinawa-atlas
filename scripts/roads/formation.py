"""Read the two carriageways of a causeway from confirmed bridge bearings.

The westbound line uses the eastbound grade. Do not sample both legs of
the divided road and then claim a second survey for validation. Ground
values come from GSI DEM5A at zoom 15, not a survey of the pavement.
"""
from collections import defaultdict
import gzip
import hashlib
import json
import math
from pathlib import Path
import statistics
import subprocess

GRID = 69 / 128
SOURCE = Path(__file__).with_name("formation-heights.json")
# Reference bridge, which end to leave, optional other end of the bank.
# At each open end, stop before the carriageways merge or enter town.
LINKS = [(743286960, 0, None), (743286960, 1, 660728468),
         (660728468, 1, None)]


def roads(tile):
    u, v = map(int, tile.split("-"))
    dx, dz = (u-3504)*16384, (v-1736)*16384
    raw = gzip.decompress(Path("public/lanes", tile + ".bin").read_bytes())
    graph = defaultdict(list)
    for i, r in enumerate(json.loads(raw)):
        if len(r) < 6 or r[0] != 8 or r[5] != 70:
            continue  # same road class, two lanes, lit, one-way, no BRIDGE
        a = r[1]+dx, r[2]+dz
        b = r[3]+dx, r[4]+dz
        if a == b:
            continue
        graph[a, 1].append((b, i))
        graph[b, -1].append((a, i))
    return graph, hashlib.sha256(raw).hexdigest()


def trace(graph, bridge, end, target):
    sign = 1 if end else -1
    line = bridge["line"][::sign]
    a, b = tuple(line[-2][:2]), tuple(line[-1][:2])
    stop = target and tuple(target["line"][::sign][0][:2])
    path, rows, length = [[*b, 0]], [], 0
    for _ in range(80):
        if target and b == stop:
            return dict(rows=rows, line=path)
        if len(graph[b, sign]) != 1:
            break
        (c, idx), = graph[b, sign]
        dot = (b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])
        if idx in rows or dot < .89*math.dist(a,b)*math.dist(b,c):
            break
        length += math.dist(b, c)*GRID
        path.append([*c, round(length, 3)])
        rows.append(idx)
        a, b = b, c
    # Both outside traces must end at exactly the same ground node.
    # Reaching the minimum length alone is not evidence of a merge.
    if not target and length >= 820:
        return dict(rows=rows, line=path)
    raise ValueError((bridge["way"], end, b, "no unique continuation"))


def at(line, m):
    for a, b in zip(line, line[1:]):
        if m <= b[2]:
            t = (m-a[2])/(b[2]-a[2])
            return tuple(x+(y-x)*t for x, y in zip(a[:2], b[:2]))
    return tuple(line[-1][:2])


def sample(cache, path, to_bridge):
    # About 40 m between controls. A median over 16 m suppresses isolated
    # low raster values near the edge of the embankment. Keep clear of
    # the bearings. There the bridge profile has priority over the DEM.
    length = path[-1][2]
    count = round(length/40)
    values = []
    for k in range(1, count if to_bridge else count+1):
        m = length*k/count
        hs = [cache.sample(at(path, m+off), "dem5a_png", 15)
              for off in (-8, -4, 0, 4, 8) if m+off <= length+.001]
        if None in hs or max(hs)-min(hs) > 1.15:
            raise ValueError((path[0], k, hs))
        values.append(round(100*statistics.median(hs)))
    return values


def curve(path, bridge, end, other, samples):
    length = path["line"][-1][2]
    start = bridge["grade"][-1 if end else 0]
    knots = [[0, start[1], start[2]*(1 if end else -1)]]
    n = len(samples)+int(bool(other))
    # Same 0.138 m allowance as the original road profile.
    for i, value in enumerate(samples, 1):
        knots.append([round(length*i/n, 3), round(value*.01+.138, 3), 0])
    if other:
        finish = other["grade"][0 if end else -1]
        knots.append([length, finish[1], finish[2]*(1 if end else -1)])
    # Shape-preserving tangent at the reference samples.
    for a, b, c in zip(knots, knots[1:], knots[2:]):
        u = (b[1]-a[1])/(b[0]-a[0])
        v = (c[1]-b[1])/(c[0]-b[0])
        if u*v > 0:
            b[2] = round(200*u*v/(u+v), 3)
    path["grade"] = knots


def register(pages, cache=None, out=SOURCE):
    saved = {} if cache else json.loads(SOURCE.read_text())
    for tile, records in pages.items():
        spans = {a["way"]: a for a in records}
        if not any(way in spans for way, _, _ in LINKS):
            continue
        graph, digest = roads(tile)
        def mate(a):
            return spans[a["pair"]["mate"]]
        for way, end, dest in LINKS:
            bridge, other = spans[way], spans.get(dest)
            if dest and other is None:
                raise ValueError("Incomplete pair of bridges")
            a = trace(graph, bridge, end, other)
            b = trace(graph, mate(bridge), 1-end, other and mate(other))
            if not other and a["line"][-1][:2] != b["line"][-1][:2]:
                raise ValueError(("ends", a["line"][-1], b["line"][-1]))
            # Tie the reusable controls to both the lane file and the exact
            # measured line. Changed geometry requires an explicit resample.
            key = f"{way}/{end}"
            stamp = hashlib.sha256((digest+json.dumps(a["line"])).encode()).hexdigest()
            if cache:
                values = sample(cache, a["line"], other)
                saved[key] = dict(source=stamp, cm=values)
            if saved[key]["source"] != stamp:
                raise ValueError("Stale bank heights")
            values = saved[key]["cm"]
            for road, sign, target, path in [
                (bridge, end, other, a),
                (mate(bridge), 1-end, other and mate(other), b)
            ]:
                curve(path, road, sign, target, values)
                path["end"] = sign
                if target:
                    path["to"] = target["way"]
                road.setdefault("banks", []).append(path)
            print("bank", key, len(values),
                  *[(len(p["rows"]),p["line"][-1][2]) for p in [a,b]])
        # Read only the original walk network. Keep its source fingerprint
        # separate from the lane checksum and the sampled elevation rows.
        sources = {name: hashlib.sha256(Path("public", name).read_bytes()).hexdigest()
                   for name in ("walk-0.bin", "walk-info-0.bin")}
        if cache:
            saved["footways"] = sources
        elif sources != saved.get("footways"):
            raise ValueError("Changed walk graph. Recheck paths against the embankments.")
        banks = [b for road in records for b in road.get("banks", [])]
        result = subprocess.run(
            ["node", "scripts/roads/bank-paths.mjs"],
            input=json.dumps([b["line"] for b in banks]),
            stdout=subprocess.PIPE, text=True, check=True)

        all_paths = json.loads(result.stdout)
        for bank, walking in zip(banks, all_paths, strict=True):
            paths = walking['segments']
            lines = []
            for x, z, m, X, Z, M in paths:
                # Convert 1/256 scene units to the packet's 1/128 scale.
                a, b = [x/2, z/2, m], [X/2, Z/2, M]
                if not lines or lines[-1][-1] != a:
                    lines.append([a])
                lines[-1].append(b)
            if lines:
                bank["paths"] = lines
                if walking["entries"]:
                    bank["entries"] = [
                        [[x/2, z/2, m] for x, z, m in entry]
                        for entry in walking["entries"]
                    ]
                print("paths", len(paths), sum(r[-1][2] - r[0][2] for r in lines))
    if cache:
        with out.open("x") as f:
            f.write(json.dumps(saved, separators=(",", ":"))+"\n")


if __name__ == "__main__":
    import argparse
    from bridges import build
    from elevation_tiles import Elevation
    command = argparse.ArgumentParser()
    command.add_argument("cache", type=Path)
    command.add_argument("out", type=Path)
    command.add_argument("--fetch-gsi", action="store_true")
    args = command.parse_args()
    register(build(None), Elevation(args.cache, args.fetch_gsi), args.out)
