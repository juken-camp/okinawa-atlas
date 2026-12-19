"""Compare bus way segments against the compressed road tiles in either direction."""
from functools import lru_cache
from itertools import pairwise, product
import gzip
import json
import math


def xy(point):
    lon, lat = point
    return ((lon + 180) / 360 * 4096,
            (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) * 2048)


@lru_cache(128)
def segments(u, v):
    with gzip.open(f'public/lanes/{u}-{v}.bin') as archive:
        return {tuple(row[1:]) for row in json.load(archive) if row[0] > 0}


def matches(a, b):
    u, v = [int((x + y) / 2) for x, y in zip(a, b)]
    ends = tuple(round((x - y) * 16384) for x, y in zip(a + b, (u, v, u, v)))
    mesh = segments(u, v)
    if ends in mesh or ends[2:] + ends[:2] in mesh:
        return True
    # Bus coordinates were first rounded to microdegrees. Allow one tile unit
    # per axis for a point crossing a rounding boundary (about 0.54 m).
    return any(e in mesh or e[2:] + e[:2] in mesh
               for e in product(*(range(x - 1, x + 2) for x in ends)))


with open('public/bus.json') as source:
    count = 0
    for line in json.load(source):
        for a, b in pairwise(map(xy, line['path'])):
            if not matches(a, b):
                raise ValueError((line['line'], a, b))
            count += 1
    print(f'{count} bus segments matched')
