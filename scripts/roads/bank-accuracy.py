"""Compare walking decks to the nearby DEM, including uncertainty at the shore.
Use DETAIL=1 data from bank-walk.mjs. The eastbound ground survey is based on
the same tiles. This is a consistency check, not independent validation.
"""
import argparse
import json
import math
from pathlib import Path
from statistics import median

from elevation_tiles import Elevation


def distribution(values):
    if not values:
        return "-"
    ordered = sorted(values)
    return "%d %.3f/%.3f/%.3f" % (len(ordered), median(ordered),
        ordered[math.ceil(.95 * len(ordered))-1], ordered[-1])


def report(cache, source):
    with source.open() as rows:
        for line in rows:
            q = json.loads(line)
            if not q["id"].endswith("-walk"):
                continue
            seen, errors, missing, far = {}, [], 0, []
            for m, x, z, deck, *_ in q["profile"]:
                h = cache.sample((x, z), "dem5a_png", 15)
                if h is None:
                    missing += 1
                    continue
                error = abs(deck - .138 - h)
                errors.append(error)
                if error > .5:
                    far.append((round(error, 3), m, h))
                # Mean absolute error in each nominal five-metre bin.
                seen.setdefault(m//5, []).append(error)
            print(source.name, q["id"], "void", missing,
                  "samples", distribution(errors),
                  "5m bins", distribution([sum(s)/len(s) for s in seen.values()]),
                  "above 50 cm", len(far), sorted(far, reverse=True)[:3])


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("cache", type=Path)
    cli.add_argument("files", nargs="+", type=Path)
    cli.add_argument("--fetch-gsi", action="store_true")
    args = cli.parse_args()
    grid = Elevation(args.cache, args.fetch_gsi)
    for path in args.files:
        report(grid, path)
