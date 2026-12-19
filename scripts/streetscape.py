"""Generate neighborhood roads and traffic controls from Geofabrik Kyushu."""
import gzip,json,math,osmium,sys
from pathlib import Path
tiles={key:[] for key in json.load(open("map-index.json"))}
def xy(n):
    return ((n.lon+180)/360*4096,(1-math.asinh(math.tan(math.radians(n.lat)))/math.pi)*2048)
def store(k,a,b):
    u,v=[int((x+y)/2) for x,y in zip(a,b)]
    key=f'{u}-{v}'
    if key in tiles:
        row=[k]+[round((x-y)*16384) for x,y in zip(a+b,(u,v,u,v))]
        tiles[key].append(row if k>0 else row[:3])
def within(n):
    return n.valid() and 23<n.lat<28 and 122<n.lon<130
for w in osmium.FileProcessor(sys.argv[1],osmium.osm.NODE|osmium.osm.WAY).with_locations("sparse_mem_array").with_filter(osmium.filter.KeyFilter("highway")):
    k=w.tags.get('highway')
    if w.is_node():
        if k in ('traffic_signals','crossing') and within(w.location):
            p=xy(w.location)
            store(-1 if k=='traffic_signals' or w.tags.get('crossing')=='traffic_signals' else -2,p,p)
        continue
    if len(w.nodes)<2 or not within(w.nodes[0].location):continue
    width={'motorway':9,'trunk':8,'primary':8,'secondary':7,'tertiary':6,'residential':5,'service':3,'living_street':4,'unclassified':5,'road':4}.get(k.split('_link')[0])
    if not width:continue
    if w.tags.get("tunnel")=="yes":width+=10
    prev=None
    for n in w.nodes:
        if not n.location.valid():prev=None;continue
        p=xy(n.location)
        if prev:store(width,prev,p)
        prev=p
Path("public/lanes").mkdir(exist_ok=True)
for k,rows in tiles.items():
    Path(f'public/lanes/{k}.bin').write_bytes(gzip.compress(json.dumps(rows,separators=(',',':')).encode(),mtime=0))
print([sum(1 for rows in tiles.values() for r in rows if r[0]==i) for i in (-1,-2)],sum(map(len,tiles.values())))
