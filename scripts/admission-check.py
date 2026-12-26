"""Check school/course IDs against the two JUKEN CAMP titles and the official R9 PDF.

python scripts/admission-check.py <koukou-index.html> <nyushi-index.html> <09hijyu4.pdf> [--write]
No personal results or full source pages are copied to the website.
"""
import json
from pathlib import Path
import re
import subprocess
import sys
import unicodedata as ud


def read(file, key):
    text = Path(file).read_text()
    pos = re.search(r"const\s+" + key + r"\s*=\s*", text).end()
    return json.JSONDecoder().raw_decode(text, pos)[0]


def norm(text):
    return ud.normalize("NFKC", text).replace(" ", "").replace("　", "")


def rows(path):
    text = subprocess.check_output(["pdftotext", "-layout", path, "-"]).decode()
    found = {}
    school = ""
    for line in text.splitlines():
        line = ud.normalize("NFKC", line)
        m = re.match(r"^\s*(\d+)\s+(?:\d+\s+(.+?)\s+)?(全日|定時)\s+(.+?)\s+(\d+)\s+(\d+)%\s+([×○◎])\S*\s+([\d:.]+)\s*$", line)
        if not m:
            continue
        num, name, track, course, cap, rate, frame, ratio = m.groups()
        if name:
            school = norm(name)
        key = (school, track, norm(course))
        assert key not in found, key
        found[key] = [int(cap), int(rate), frame, ratio, int(num)]
    assert len(found) == 164 and {v[-1] for v in found.values()} == set(range(1,165)), len(found)
    return found


if __name__ == "__main__":
    programs = [{r["id"]: r for r in read(site, "SCHOOLS")} for site in sys.argv[1:3]]
    r9 = read(sys.argv[1], "R9_PREF")
    other = read(sys.argv[2], "R9_PREF")
    # The two publications carry different dates of editorial review.
    def fields(d):
        return {k: v for k,v in d.items() if k!="checked"}
    assert set(r9)==set(other) and all(fields(row)==fields(other[i]) for i,row in r9.items())
    raw = rows(sys.argv[3])
    schools = json.loads(Path("schools.json").read_text())
    info = {}
    for s in schools:
        for c in s["courses"]:
            key = c["id"]
            assert key not in info
            row = r9[key]
            for title in programs:
                item = title[key]
                assert item["name"] == s["name"] == row["school"], key
                assert c["dept"] == item["dept"], key
                last = item["y"]["2026"]
                assert [last["dev"],last["nai"],last["rI"],row["capacity"],row["percent"]] == c["v"], key
                assert c["special"] == last["rT"], key
                assert item["track"] == row["track"]+"制", key
            title = (row["school"],row["track"],norm(row["program"]))
            assert title in raw, (key,title,[v for v in raw if v[0]==row["school"]])
            values = raw.pop(title)
            assert values[:4] == [*c["v"][3:],row["frame"][0],row["ratio"]], (title,values)
            past = [r[key]["y"].get("2025",{}).get("rI") for r in programs]
            assert past[0] == past[1], (key,past)
            info[key] = dict(no=values[4], track=item["track"], subject=item["department"],
                             course=item["course"], ratio=row["ratio"], frame=values[2], general25=past[0])
    assert not raw and len(info) == len(r9) == 164
    out = Path("programs.json")
    if "--write" in sys.argv:
        out.write_text(json.dumps(info, ensure_ascii=False,indent=2)+"\n")
    assert json.loads(out.read_text()) == info
    print("Verified 164 official rows and 2 related data sets. Capacity:", sum(x["capacity"] for x in r9.values()))
