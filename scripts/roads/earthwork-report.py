"""Same-source verification. Read profiles from earthwork-grid.mjs."""
import argparse
import math
import statistics
from pathlib import Path

from elevation_tiles import Elevation


def distribution(values):
    values = sorted(values)
    if not values:
        return "-"
    return "%d %.3f/%.3f/%.3f" % (
        len(values), statistics.median(values),
        values[math.ceil(len(values) * .95) - 1], values[-1])


def compare(grid, profile, east_walk):
    errors = {k: ([], []) for k in ("valid", "inner", "middle", "far", "parking")}
    void = 0
    rises = []
    worst = []
    with profile.open() as rows:
        for line in rows:
            m, d, x, z, old, new = map(float, line.split())
            # Exclude the two engineering spans. These chainages are for
            # this *evaluation*, never a runtime feature or tile filter.
            if east_walk and not 672 <= m <= 1556:
                raise ValueError("Not in walk survey window")
            if not east_walk and (367 <= m <= 657 or 2948 <= m <= 3060):
                continue
            h = grid.sample((x, z), "dem5a_png", 15)
            if h is None:
                void += 1
                if new - old > .25:
                    rises.append((round(new - old, 2), round(m, 1), round(d, 1)))
                continue
            groups = ["valid"]
            if -10 <= d <= 5:
                groups.append("inner")
            elif -35 <= d <= 35:
                groups.append("middle")
                if not east_walk and 1000 < m < 2000 and d >= 10:
                    groups.append("parking")
            else:
                groups.append("far")
            for k in groups:
                errors[k][0].append(abs(old - h))
                errors[k][1].append(abs(new - h))
            if abs(h - new) > 1:
                worst.append((round(abs(h - new), 3), round(m, 1),
                              round(d, 1), h, new))
    print(profile.name, "old / new, n median/P95/worst (m)")
    for k, (before, after) in errors.items():
        print(k, distribution(before), distribution(after))
    print("void", void, "rises > .25 m", len(rises), sorted(rises, reverse=True)[:5])
    print("worst > 1 m", len(worst), sorted(worst, reverse=True)[:6])


parser = argparse.ArgumentParser()
parser.add_argument("cache", type=Path)
parser.add_argument("profiles", nargs="+", type=Path)
parser.add_argument("--fetch-gsi", action="store_true")
parser.add_argument("--east-walk", action="store_true")
args = parser.parse_args()
sampler = Elevation(args.cache, args.fetch_gsi)
for source in args.profiles:
    compare(sampler, source, args.east_walk)
