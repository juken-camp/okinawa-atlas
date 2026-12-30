"""Build local b2 pages from the original lane graph and bridge dimensions.

python3 scripts/roads/bridges.py /path/to/b2
The geometry is an illustration. For sources, dates, assumptions, verification
and omitted structures see docs/roads/BRIDGES.md. No road graph is modified.
"""
import gzip
import hashlib
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

# OSM way identifier, first node on the lane grid (1/128 scene unit), length.
# Physical section in metres facing along increasing chainage:
# traffic lanes combined, shoulders L/R, pavement L/R.
# The last two lists model support intervals and the road profile. Each knot
# gives chainage (m), road level (m), longitudinal grade (%) for a Hermite arc.
# These arcs are estimates, not coordinates taken from a scaled drawing.
SPANS = [
    # 古宇利島 → 屋我地島. The navigation envelope is BELOW the girder.
    (64181932, (9872, -54881), 1960, [6, .75, .5, 0, 3],
     [60] + [80] * 23 + [60],
     [[0, 8, .3], [1030, 11.09, .3], [1230, 14.39, 3],
      [1460, 19.5, 0], [1600, 17.45, -2.9], [1960, 7.01, -2.9]]),
    # 宮古島 → 来間島. Three successive grades after the main channel.
    (168599927, (-502929, 351581), 1690, [5, .75, .5, 0, 1.5],
     [34] + [40] * 24 + [45, 70, 45] + [40] * 13 + [16],
     [[0, 6.515, .3], [695, 8.6, .3], [895, 13.3, 5],
      [1074, 20.35, 0], [1210, 16.85, -5], [1320, 11.35, -5],
      [1480, 8.225, 0], [1640, 11.272, 5], [1690, 13.772, 5]]),
    # 池間島 → 宮古島. The separate short bridge is excluded.
    (165810265, (-505875, 311675), 1425, [5, .75, .5, 0, 1.5],
     [45]+[50]*4+[60]*10+[80]+[60]*5+[50]*4,
     [[0, 8, -1.1], [202, 6.6, 0], [555, 9.35, 1.65],
      [766, 15.06, 3], [885, 17.4, 0], [1005, 15.05, -3],
      [1425, 8, -.45]]),
    # 宮古島 → 伊良部島. Wide shoulders, no added sidewalk.
    (325806590, (-505590, 338261), 3540, [6, 1.25, 1.25, 0, 0],
     [41, 64]+[70]*30+[100, 180, 100]+[70]*13+[45],
     [[0, 5.6, 1.2], [414, 10.4, 0], [610, 8.9, 0],
      [1155, 10, 0], [1760, 8.5, 0], [1995, 14.35, 5],
      [2235, 26.35, 5], [2395, 32.25, 0], [2555, 26.35, -5],
      [2855, 11.35, -5], [2960, 7.8, 0], [3250, 13.4, 0],
      [3540, 6.15, -1.8]]),
    # 本部半島 → 屋我地島, the A1 end of the structural drawing.
    (164326074, (4622, -49347), 315, [6.5, .5, 1, 2, 0],
     [27, 25, 20, 20, 20, 60]+[24]*5+[23],
     [[0, 55.94, -2], [112, 53.7, -2], [172, 51.5, -6],
      [315, 42.92, -6]]),
    # 奥武島 → 屋我地島. Walkways on both sides (not just one).
    (164176885, (11843, -44051), 300, [6.5, .5, .5, 2.5, 2.5],
     [45, 70, 70, 70, 45],
     [[0, 6.695, 3.5], [45, 8.17, 3.5], [115, 10.541, 2],
      [150, 10.9, 0], [185, 10.541, -2], [255, 8.17, -3.5],
      [300, 6.695, -3.5]]),
    # 浜比嘉島 → 平安座島. The source way runs from A2 to A1,
    # opposite pp.31–32. Reverse both spans and vertical stations,
    # and change the sign of the tangents. The walk stays west.
    (481271028, (-2194, 21296), 900, [6, .5, .75, 2.5, 0],
     [41.2]*7+[54.8, 90, 54.8]+[41.2]*10,
     [[0, 6.137, 4.09], [270, 17.18, 4.09], [388.2, 19.6, 0],
      [505, 17.727, -3.2], [900, 5.087, -3.2]]),
    # 本部半島 → 瀬底島. Approach spans include bearing offsets.
    (416330687, (-16443, -45670), 762, [6, .5, .75, 2.5, 0],
     [41, 40, 40.8]+[54.3, 54.3, 55.4]+[141.5]+
     [55.4, 54.3, 54.3]+[40.8, 40, 41, 24.5, 24.4],
     [[0, 7.6, 6.4], [240, 22.96, 6.4], [356, 27.4, 0],
      [500, 24.86, -3.233], [762, 16.39, -3.233]]),
    # 伊計島 → 宮城島.
    (170543818, (3763, 9373), 198.35, [6, .5, .75, 2, 0],
     [36.35, 90, 36, 36],
     [[0, 10, 4.5], [116, 13.45, 0], [198.35, 11, -4.5]]),
    # 伊平屋島 → 野甫島.
    (114362242, (-6711, -118261), 320, [6, .5, .75, 3, 0],
     [55, 70, 70, 70, 55],
     [[0, 9.2, 1.6], [160, 11.55, 0], [320, 9.2, -1.6]]),
    # Two pairs on the Kaichu road. Each record runs WITH traffic.
    # Henza: 4% / R=2,000 m / -4%. Estimated datum from channel
    # clearance, high water and 2.145 m box depth (prefecture p.37).
    *[(way, start, 280, [6.5, .5, .25, 3.5, 0],
       [35, 35, 70, 70, 35, 35],
       [[0, 8.445, 4], [60, 10.845, 4], [140, 12.445, 0],
        [220, 10.845, -4], [280, 8.445, -4]])
      for way, start in [(743286959, (-9548, 20731)), (743286960, (-10070, 20712))]],
    # Yoake: 8.25 m carriageway including shoulder. Shoulder split
    # and gentle crest inferred, total and span layout from pp.33–34.
    *[(way, start, 96.3, [6.5, 1, .75, 3.5, 0],
       [28.15, 40, 28.15],
       [[0, 8.12, 2.32], [48.15, 8.68, 0], [96.3, 8.12, -2.32]])
      for way, start in [(660728463, (-5331, 19785)), (660728468, (-5484, 19891))]],
    # 慶留間島 → 外地島. The 4 m through lane pair is inside the 5 m
    # carriageway, with the 2 m walk on the left facing Fukaji. Estimated
    # datum and crest, tangents and support intervals from pp.13–16.
    (123891237, (-125862, 52886), 240, [4, .5, .5, 2, 0],
     [30, 30, 50, 80, 50],
     [[0, 8.25, 4.5], [112, 13.29, 4.5], [176, 14.197, -1.667],
      [262, 12.763, -1.667]]),
    # 慶留間島 → 阿嘉島.
    (123891404, (-127100, 50814), 530, [5.5, 1, 1.25, 2, 0],
     [33, 33, 36, 36, 64.5, 125, 64.5, 36, 36, 33, 33],
     [[0, 9, 3.4], [265, 16.15, 0], [530, 9, -3.4]]),
]


# Some mapped bridge tags continue past the observed expansion joints.
# Explicit estimates only, in metres from the tagged endpoints. Resolve
# the discrepancy with the two joints, never by fitting an unknown gap.
# Survey method and uncertainty in docs/roads/BRIDGES.md.
APPROACHES = {123891237: (6, 16)}

# Distances measured in the same direction as the section above.
# Ikei starts at A2, the OPPOSITE end to the prefecture's bearing table.
# Rise refers to the chord of the raised arch. For a deck arch, "drops"
# gives the offset between the road and the springing at either end.
ARCHES = {
    170543818: dict(kind="langer", start=36.85, end=125.85, rise=13.5, bays=10),
    416330687: dict(kind="nielsen", start=286.8, end=426.3, rise=20, bays=14),
    164326074: dict(kind="deck", start=43.7, end=253.7, drops=[27.5, 36.0]),
    123891404: dict(kind="balanced", start=138, end=392, drop=12.2, wing=64.5),
}


# Paired lanes share a slab, wall piers and a central plane of stays.
# Tower dimensions are relative to the deck, in structural metres.
TWIN = {}
for west, east, depth, tower in [
    (743286959, 743286960, 2.145,
     dict(rise=45.3, anchor=[10.1, 14.8, 19.3, 23.7, 28, 32.2, 36.3, 40.3],
          offset=11.5, pitch=7)),
    (660728463, 660728468, 1.5, None),
]:
    for way, other in [(east, west), (west, east)]:
        TWIN[way] = dict(mate=other, depth=depth)
        if tower:
            TWIN[way]["tower"] = tower


def source_graph():
    sources = {}
    linked = defaultdict(list)
    for path in sorted(Path("public/lanes").glob("*.bin")):
        u, v = map(int, path.stem.split("-"))
        ox, oz = (u - 3504) * 16384, (v - 1736) * 16384
        raw = gzip.decompress(path.read_bytes())
        rows = json.loads(raw)
        sources[path.stem] = (hashlib.sha256(raw).hexdigest(), len(rows))
        for i, row in enumerate(rows):
            if len(row) < 6 or row[0] < 0 or not row[5] & 1:
                continue
            a = ox + row[1], oz + row[2]
            b = ox + row[3], oz + row[4]
            if a == b:
                continue
            linked[a].append((b, path.stem, i))
            linked[b].append((a, path.stem, i))
    return sources, linked


def build(target):
    sources, graph = source_graph()
    pages = defaultdict(list)
    for way, start, length, section, supports, grade in SPANS:
        assert abs(sum(supports) - length) < .01, (way, sum(supports))
        lead, tail = APPROACHES.get(way, (0, 0))
        total = lead + length + tail
        assert grade[-1][0] == total
        assert len(graph[start]) == 1, (way, start)
        current, prev = start, None
        refs = defaultdict(list)
        line = [[*start, 0]]
        d = 0
        while True:
            adjacent = [e for e in graph[current] if e[0] != prev]
            if not adjacent:
                break
            assert len(adjacent) == 1 and len(line) < 100
            nxt, name, i = adjacent[0]
            refs[name].append([i, len(line)-1])
            # Web Mercator ground scale at the midpoint of the edge.
            z = (current[1] + nxt[1]) / 2 + 1736 * 16384
            size = math.pi * 2 * 6378137 / 67108864
            d += math.dist(current, nxt) * size / math.cosh(math.pi*(1-z/33554432))
            line.append([*nxt, d])
            prev, current = current, nxt
        assert abs((d - lead - tail)/length - 1) < .03, (way, d, length)
        if way in APPROACHES:
            assert way not in TWIN and way not in ARCHES
            assert len(line) >= 3 and 0 < lead < line[1][2] and 0 < tail < d - line[-2][2]
        for item in line:
            item[2] = round(total*item[2]/d, 3)
        for name, rows in refs.items():
            pages[name].append(dict(way=way, rows=rows, line=line, section=section,
                                    supports=supports, grade=grade))
            if way in APPROACHES:
                pages[name][-1]["bearings"] = [lead, lead + length]
            if way in TWIN:
                pages[name][-1]["pair"] = TWIN[way]
            if way in ARCHES:
                pages[name][-1]["arch"] = ARCHES[way]
        print(way, len(line)-1, round(d, 1), length, *sorted(refs))
    if target is None:
        return pages
    from formation import register
    register(pages)
    target.mkdir(exist_ok=True, parents=True)
    for name, records in pages.items():
        packet = [2, *sources[name], records]
        raw = json.dumps(packet, separators=(",", ":")).encode()
        (target/(name + ".bin")).write_bytes(gzip.compress(raw, mtime=0))


if __name__ == "__main__":
    build(Path(sys.argv[1]))
