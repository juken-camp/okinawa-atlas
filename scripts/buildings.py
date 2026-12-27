"""Export small street-level footprints from the Geofabrik Kyushu extract."""
import gzip,json,math,osmium,sys,re
from pathlib import Path
tiles={key:[] for key in json.load(open("map-index.json"))}
def number(value,default):
    m=re.match(r'^([0-9.]+) *m?$',value)
    try:return float(m.group(1)) if m else default
    except ValueError:return default
for w in osmium.FileProcessor(sys.argv[1],osmium.osm.NODE|osmium.osm.WAY).with_locations("sparse_mem_array").with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter("building")):
    if len(w.nodes)<4 or not w.is_closed() or w.tags.get('building') in ('no','roof','construction','ruins'):continue
    loc=w.nodes[0].location
    if not loc.valid() or not 23<loc.lat<28 or not 122<loc.lon<130:continue
    pts=[((n.lon+180)/360*4096,(1-math.asinh(math.tan(math.radians(n.lat)))/math.pi)*2048) for n in w.nodes if n.location.valid()][:-1]
    if len(pts)<3:continue
    u,v=(int(sum(c)/len(c)) for c in zip(*pts))
    key=f'{u}-{v}'
    if key not in tiles:continue
    ring=[(round((x-u)*16384),round((y-v)*16384)) for x,y in pts]
    area=abs(sum(x*ring[i-1][1]-y*ring[i-1][0] for i,(x,y) in enumerate(ring)))*.14
    if area<15:continue
    h=number(w.tags.get('height',''),3.3*number(w.tags.get('building:levels',''),1 if area<65 else 2 if area<350 else 3))
    tiles[key].append([min(95,max(3,round(h))),*[c for p in ring for c in p]])
Path(".geodata/blocks").mkdir(parents=True,exist_ok=True)
for k,rows in tiles.items():
    Path(f'.geodata/blocks/{k}.bin').write_bytes(gzip.compress(json.dumps(rows,separators=(',',':')).encode(),mtime=0))
print(sum(map(len,tiles.values())), sorted([(len(v),k) for k,v in tiles.items()],reverse=True)[:10])
