"""Supply missing footprints within 450 m of a school using GSI experimental
vector tiles from scripts/gsi-lots.mjs, with OSM geometry taking precedence.
Inputs are processed offline. No location or map API is needed by the client.

python scripts/gsi-supplement.py <gsi-lots-dir> <street-detail-dir> <paths-dir>
"""
import gzip
import json
import math
import struct
import sys
from collections import defaultdict, Counter
from pathlib import Path
import numpy as np
import shapely as sh

source, osm = map(Path, sys.argv[1:3])
output=Path("public/streets")
output.mkdir(parents=True, exist_ok=True)
catalog=json.loads((source/"schools.json").read_text())
targets=json.loads((source/"targets.json").read_text())
kind=json.loads(Path("detail-kinds.json").read_text()).index("gsi")
index=json.loads((osm/"index.json").read_text())
keys=set(index)
added=defaultdict(bytearray)
counts=Counter()


def pairs(points):
    return list(zip(points[::2],points[1::2]))


def unsigned(out,n):
    assert n>=0
    while n>=128:
        out.append(128 | (n & 127))
        n >>= 7
    out.append(n)


def vector(out,signed):
    unsigned(out,2*signed if signed>=0 else -1-2*signed)


def write_record(ordinal,poly):
    # 4096 z15 units correspond to 8192 units of the detail format.
    # A separate type and reserved local ids prevent attribution to OSM.
    pts=[(round(x*2),round(y*2)) for x,y in list(poly.exterior.coords)[:-1]]
    xs,ys=zip(*pts)
    ids=[f"{i}-{j}" for i in range(min(xs)//16384,max(xs)//16384+1)
         for j in range(min(ys)//16384,max(ys)//16384+1)]
    if not all(k in keys for k in ids):
        return False
    for key in ids:
        i,j=map(int,key.split("-"))
        b=added[key]
        b.append(kind)
        unsigned(b,2**46+ordinal)
        vector(b,0)
        unsigned(b,len(pts))
        x=i*16384
        y=j*16384
        for p,q in pts:
            vector(b,p-x)
            vector(b,q-y)
            x,y=p,q
        counts[key]+=1
    return True


# All intermediate coordinates use one global grid. About 0.27 m per unit.
schools={k:sh.Point(x*4096,y*4096) for k,x,y,m in catalog}
areas=[schools[k].buffer(450*4096/m,quad_segs=48) for k,x,y,m in catalog]
region=sh.union_all(areas)
sh.prepare(region)
buildings=[]
streets=[]
for build,coords in json.load(gzip.open(source/"osm.json.gz")):
    if build and len(coords)>=6:
        a=sh.Polygon(pairs(coords))
        buildings.append(a if a.is_valid else a.buffer(0))
    elif not build:
        streets.append(sh.LineString(pairs(coords)))
print("OSM buildings",len(buildings),"road lines",len(streets),flush=True)
features=[]
border=[]
for key in targets:
    x,y=[int(s)*4096 for s in key.split("-")]
    cell=sh.box(x,y,x+4096,y+4096)
    for code,rings in json.load(gzip.open(source/(key+".json.gz"))):
        if code not in (3101,3102,3103) or len(rings[0])<6:
            continue
        # Large courtyards must not be drawn as solid roofs.
        if len(rings)>1:
            continue
        p=sh.Polygon([(x+a,y+b) for a,b in pairs(rings[0])])
        if p.is_empty or not p.is_valid or not region.intersects(p):
            continue
        u,v,r,b=p.bounds
        if u>x and v>y and r<x+4096 and b<y+4096:
            features.append(p)
        else:
            border.append(p.intersection(cell))
# Rejoin cut polygons at tile boundaries. Reject any unresolved cut at the
# limit of the downloaded area, instead of inventing a straight outer wall.
limit=sh.union_all([sh.box(i*4096,j*4096,(i+1)*4096,(j+1)*4096)
                    for i,j in (map(int,k.split("-")) for k in targets)]).boundary
sh.prepare(limit)
for p in sh.get_parts(sh.union_all(border,grid_size=1)):
    if p.geom_type=="Polygon" and not p.interiors and p.is_valid and not limit.intersects(p):
        features.append(p)
candidates=np.array([p for p in features if p.area>150 and region.covers(p.representative_point())],dtype=object)
# Prefer any nearby OSM building or mapped road. In particular, do not put an
# older GSI footprint over a current walking route. Guard distances are
# conservative filtering parameters, not survey tolerances.
blocked=np.zeros(len(candidates),dtype=bool)
for items,d in ((buildings,3.2),(streets,1.6)):
    i,j=sh.STRtree(items).query(candidates,predicate="dwithin",distance=d)
    blocked[i]=True
kept=[]
for i,poly in enumerate(candidates[~blocked]):
    if write_record(i,poly):
        kept.append(poly)
print("GSI candidates",len(candidates),"excluded",int(blocked.sum()),"added",len(kept),"cells",len(added),flush=True)
bt=sh.STRtree(buildings)
gt=sh.STRtree(kept)
data={}
for (k,_,_,_),bounds in zip(catalog,areas):
    before=len(bt.query(bounds,predicate="intersects"))
    extra=len(gt.query(bounds,predicate="intersects"))
    data[k]=[before,extra]
print("Affected schools",sum(b>0 for a,b in data.values()),"of",len(data),"examples",
      {n:data[n] for n in ["shuri","nago","futenma","miyako","yaeyama","kumejima"]},flush=True)
(source.parent/"schools-audit.json").write_text(json.dumps(data,indent=1))
# Independently test all directed edges in paths.py, including the
# approaches missing from the map layer. A 0.36-unit cut is ~0.1 metres.
def verify_route_clearance(kept):
    candidates=np.array(kept,dtype=object)
    tree=sh.STRtree(candidates)
    hits=set()
    count=0
    for i in range(4):
        g=np.frombuffer(gzip.decompress((Path(sys.argv[3])/f'foot-{i}.bin').read_bytes()),'<i4')
        n,m=map(int,g[:2])
        points=g[2:2+n*2].reshape((-1,2))/1e6
        points[:,0]=(points[:,0]+180)/360*2**27
        points[:,1]=(1-np.arcsinh(np.tan(np.radians(points[:,1])))/np.pi)*2**26
        o=g[2+2*n:3+3*n]
        a=np.repeat(np.arange(n),np.diff(o));b=g[3+3*n:]
        for j in range(0,m,80000):
            end=min(j+80000,m)
            seg=sh.linestrings(np.stack([points[a[j:end]],points[b[j:end]]],axis=1))
            src,p=tree.query(seg,predicate="intersects")
            for k,l in zip(src,p):
                if sh.length(sh.intersection(seg[k],candidates[l]))>.36:hits.add(int(l))
            count+=len(seg)
    print("Edges",count,"hits",len(hits))
    if len(hits):
        p=next(iter(hits))
        print(candidates[p].centroid)
    if hits:
        raise ValueError('GSI footprints conflict with the walking graph. Review before publishing.')

verify_route_clearance(kept)
for k in index:
    data=(osm/(k+".bin")).read_bytes()
    if counts[k]:
        raw=gzip.decompress(data)
        magic,x,y,n=struct.unpack_from("<4sHHI",raw)
        assert magic==b"ODV1"
        geom=struct.pack("<4sHHI",magic,x,y,n+counts[k])+raw[12:]+added[k]
        data=gzip.compress(geom,compresslevel=9,mtime=0)
    (output/(k+".bin")).write_bytes(data)
Path("detail-index.json").write_text((osm/"index.json").read_text())
print("total bytes",sum((output/(k+".bin")).stat().st_size for k in index))
