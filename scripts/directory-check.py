"""Verify the prefectural school directory. Usage: python scripts/directory-check.py 202609_03.pdf [--write]"""
import json
from pathlib import Path
import re
import subprocess
import sys
from unicodedata import normalize

directory=json.loads(Path("contacts.json").read_text())
schools=json.loads(Path("schools.json").read_text())
text=subprocess.check_output(["pdftotext","-layout",sys.argv[1],"-"]).decode()
rows=[line for line in text.splitlines() if re.search(r"9\d{2}-\d{4}\s+098",line)]
assert len(rows)==80
seen={}
for i,line in enumerate(rows):
    header,postcode,tel,_=re.split(r"(9\d{2}-\d{4})\s+(0980?-\d{2,3}-\d{4})",line)
    prefix=normalize("NFKC",header).replace(" ","").replace("字","").replace("二丁目6番17号","2-6-17")
    s,=(s for s in schools if directory[s["name"]]["phone"]==tel)
    name=s["name"]
    assert name in prefix and s["address"].split("郡")[-1].removeprefix("沖縄県").replace("字","") in prefix,name
    assert postcode==directory[name]["postal"],name
    if "private" in s:
        assert s["private"]["phone"]==tel
    # The R8 table lists 58 full-time, 7 part-time and 2 correspondence
    # public entries then 6 full-time and 7 correspondence private entries.
    track="全日制" if i<58 or 67<=i<73 else "定時制" if i<65 else "通信制"
    values=re.findall(r"[\d,]+"," ".join(line.split("@")[-1].split())[-18:])
    assert len(values) in (2,3)
    count=int(values[1].replace(",",""))
    assert track not in seen.setdefault(name,{})
    seen[name][track]=count
assert len(directory)==len(seen)==len(schools)==71
for private,total in [(True,27192),(False,40710)]:
    assert sum(sum(seen[s["name"]].values()) for s in schools if ("private" in s)==private)==total
for k,v in seen.items():
    if "--write" in sys.argv:
        directory[k]["enrollment"]=v
    assert directory[k]["enrollment"]==v,k
if "--write" in sys.argv:
    Path("contacts.json").write_text(json.dumps(directory,ensure_ascii=False,indent=2)+"\n")
print("Verified 71 schools, 80 published track entries and 67,902 students")
