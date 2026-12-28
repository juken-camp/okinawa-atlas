"""Read Okinawa representative cross-sections. Validation only, no joins into assets.
python3 scripts/roads/census.py /private/path/kasyo47.csv
Source and meanings in docs/roads/SOURCES.md (R3, tables 38–39).
"""
import csv
import hashlib
import itertools
from pathlib import Path
from statistics import median
import sys

f = Path(sys.argv[1])
if hashlib.sha256(f.read_bytes()).hexdigest() != (
    "5f835319609e847b34ea30f9a826c95398ff1c47058a8d7c7d2033a71dd55c79"
):
    raise ValueError("Different census edition. Check the field definitions first.")
with f.open(encoding="cp932", newline="") as file:
    reader = csv.reader(file)
    names = next(reader)
    rows = list(reader)
if names[114] != "幅員構成／車道幅員（ｍ）" or names[122] != "車線数":
    raise ValueError("Census columns")
assert len(rows) == 1102 and all(len(row) == len(names) for row in rows)


def summary(a):
    """Equal weight per section, not per kilometre."""
    values = sorted(float(r[114]) for r in a if r[114].strip())
    if not values:
        return "-"
    return (len(values), values[(len(values) - 1) // 4],
            median(values), values[(len(values) - 1)*3 // 4])


def classes(key):
    for group, items in itertools.groupby(sorted(rows, key=key), key=key):
        a = list(items)
        print(group, len(a), summary(a))


classes(lambda r: int(r[3]))
classes(lambda r: (int(r[3]), int(r[122] or 0)))
print("Section, road, from, to, lanes, width incl. sides, "
      "roadway incl. median/shoulder, lanes+stopping, median, footways")
for row in rows:
    if (row[3], row[4], row[18]) in {
        ("3", "58", "47326"), ("6", "50", "47201")
    } or (row[3], row[4]) == ("6", "247"):
        print(*(row[i] for i in [0, 5, 9, 14, 122, *range(112, 118)]), sep=" | ")
