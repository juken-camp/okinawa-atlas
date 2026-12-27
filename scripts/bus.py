"""Generate continuous directed route sections from Geofabrik Kyushu OSM PBF (ODbL)."""
import osmium as o,json,sys,math
f=sys.argv[1]
routes=[]
for r in o.FileProcessor(f,o.osm.RELATION).with_filter(o.filter.TagFilter(('route','bus'))):
    if r.tags.get('name') and r.tags.get('to'):
        routes.append((dict(r.tags),[m.ref for m in r.members if m.type=='n' and m.role in ('platform','stop')],[m.ref for m in r.members if m.type=='w' and not m.role]))
refs=set(i for _,_,ways in routes for i in ways)
ways={w.id:[n.ref for n in w.nodes] for w in o.FileProcessor(f,o.osm.WAY).with_filter(o.filter.IdFilter(list(refs)))}
refs=set(i for _,nodes,_ in routes for i in nodes)
refs.update(i for w in ways.values() for i in w)
points={}
for n in o.FileProcessor(f,o.osm.NODE).with_filter(o.filter.IdFilter(list(refs))):
    x,y=n.location.lon,n.location.lat
    if 122<x<129 and 24<y<27.1:points[n.id]=(round(x,6),round(y,6),n.tags.get('name'))
out=[]
for t,nodes,ids in routes:
    stops=[points[i] for i in nodes if i in points and points[i][2]]
    if len(stops)<2 or len(ids)<2:continue
    sections=[]
    for i,key in enumerate(ids):
        w=ways.get(key,[])
        if not w or not all(n in points for n in w):continue
        if sections and sections[-1][-1] in (w[0],w[-1]):
            sections[-1].extend((w if w[0]==sections[-1][-1] else w[::-1])[1:])
        else:
            nxt=ways.get(ids[i+1],[]) if i+1<len(ids) else []
            sections.append(w[::-1] if w[0] in nxt else w[:])
    for section in sections:
        path=[points[n][:2] for n in section]
        ss=[]
        for x,y,name in stops:
            d,j=min((math.hypot((u-x)*100000,(v-y)*111000),j) for j,(u,v) in enumerate(path))
            if d<45 and (not ss or j>ss[-1][1]):ss.append([name,j,x,y])
        if len(ss)>1:
            out.append(dict(line=(t.get('ref','')+' '+t['name']).strip(),stops=ss,path=path))
print(len(out),sum(len(r['stops']) for r in out))
import gzip
from pathlib import Path
Path("public/bus.bin").write_bytes(gzip.compress(json.dumps(out,ensure_ascii=False,separators=(",",":")).encode(),mtime=0))
