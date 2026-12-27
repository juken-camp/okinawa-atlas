"""Prepare the 2022 national bus-stop reference. CC BY 4.0, MLIT Japan.

python scripts/ksj-stops.py P11-22_47_GML.zip
https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-P11-2022.html
Use this edition only. The 2010 edition has different licence terms.
"""
import gzip
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile

with ZipFile(sys.argv[1]) as f:
    source=f.read("P11-22_47_GML/P11-22_47.xml")
root=ET.fromstring(source)
locations={}
for p in root.findall("{*}Point"):
    lat,lon=map(float,p.findtext("{*}pos").split())
    locations[p.get("{http://schemas.opengis.net/gml/3.2.1}id")]=(round(lon,7),round(lat,7))

stops=[]
for stop in root.findall("{*}BusStop"):
    key=stop.get("{http://schemas.opengis.net/gml/3.2.1}id")
    point=stop.find("{*}loc").get("{http://www.w3.org/1999/xlink}href").removeprefix("#")
    lon,lat=locations[point]
    name=stop.findtext("{*}bsn").strip()
    operator=stop.findtext("{*}boc","").strip()
    lines=list(dict.fromkeys(v.text.strip() for v in stop.findall("{*}bri/{*}brn") if v.text))
    assert key and name and 23<lat<29 and 122<lon<132,(key,name,lon,lat)
    stops.append([key,name,lon,lat,operator,lines])
assert len(stops)==len({s[0] for s in stops})==2874
content=json.dumps(stops,ensure_ascii=False,separators=(",",":")).encode()
Path("public/p11-22.bin").write_bytes(gzip.compress(content,mtime=0))
print(len(stops),"reference stops")
