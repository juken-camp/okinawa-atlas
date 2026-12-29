"""Offline DEM5A input for earthwork.mjs. Do not serve these samples."""
import argparse
import json
from pathlib import Path
import sys

from elevation_tiles import Elevation

cmd = argparse.ArgumentParser()
cmd.add_argument("cache", type=Path)
cmd.add_argument("--fetch-gsi", action="store_true")
args = cmd.parse_args()
grid = Elevation(args.cache, args.fetch_gsi)
# Scene coordinates are on the z11 tile grid. A z15 pixel is 1/16 of
# a scene unit. Elevation.sample expects 1/128 units at pixel centres.
points = json.load(sys.stdin)
json.dump([grid.sample((x * 8 + 4, z * 8 + 4), "dem5a_png", 15)
           for x, z in points], sys.stdout)
