"""Convert MLIT N03 prefecture archive to simplified municipality outlines."""
import json,sys,zipfile,gzip
from shapely.geometry import shape,mapping
with zipfile.ZipFile(sys.argv[1]) as z:
 data=json.loads(z.read(next(n for n in z.namelist() if n.endswith(".geojson"))))
out=[]
for f in data['features']:
 name=f['properties']['N03_004']
 if not name or name=="所属未定地":continue
 poly=shape(f['geometry'])
 if poly.area<0.000002:continue
 p=poly.simplify(.00018)
 out.append([name,[round(x,5) for x in p.bounds],[[[round(x,5),round(y,5)] for x,y in ring] for ring in mapping(p)['coordinates']]])
with gzip.GzipFile("public/districts.bin","wb",mtime=0) as dest:dest.write(json.dumps(out,ensure_ascii=False,separators=(",",":")).encode())
print(len(out),len(set(a[0] for a in out)))
