"""Build regional pedestrian networks. Run from the repository root with pyosmium."""
import sys, math, json, gzip, struct
from collections import Counter
import osmium
from pathlib import Path
regions=json.loads(Path("tiles.json").read_text())
allowed=set("residential footway pedestrian living_street service steps path tertiary secondary primary trunk unclassified road tertiary_link secondary_link primary_link trunk_link".split())
def region(x,y):
    u=(x+180)/360*2048
    v=(1-math.asinh(math.tan(math.radians(y)))/math.pi)*1024
    for i,(a,b,w,h) in enumerate(regions):
        if a<=u<a+w/256 and b<=v<b+h/256:return i
    return None

dest=Path(sys.argv[2])
dest.mkdir(exist_ok=True,parents=True)
flags={}
info=[{} for _ in regions]
# An optional, edge-aligned guide, independent of the routing cost.
# Preserve unknowns: untagged lighting or pavements are not negative evidence.
context=[{} for _ in regions]
street_ids=[{"":0} for _ in regions]
def street_context(tags,h):
    sidewalk=tags.get("sidewalk","")
    if h=="steps":kind=2
    elif tags.get("footway")=="crossing":kind=3
    elif h in ("pedestrian","footway"):kind=1
    elif sidewalk in ("left","right","both","yes") or any(tags.get(k)=="yes" for k in ("sidewalk:both","sidewalk:left","sidewalk:right")):kind=4
    elif sidewalk=="separate" or tags.get("sidewalk:both")=="separate":kind=6
    elif sidewalk in ("no","none") or tags.get("sidewalk:both")=="no" or (tags.get("sidewalk:left")=="no" and tags.get("sidewalk:right")=="no"):kind=5
    else:kind=0
    lit=tags.get("lit")
    surface=tags.get("surface")
    if surface in ("unpaved","gravel","dirt","ground","grass","sand","earth","mud"):kind|=8
    if lit=="yes":kind|=16
    elif lit=="no":kind|=32
    return kind

def access(tags):
    base=tags.get("access","yes")
    return tags.get("foot",base)
blocked=set()
for n in osmium.FileProcessor(sys.argv[1],osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("barrier","access","foot","highway","crossing","railway")):
    if n.location.valid() and 23<n.location.lat<28 and 122<n.location.lon<130:
        if access(n.tags) in ("no","private","military") or n.tags.get("barrier") in ("wall","fence","block"):blocked.add(n.id)
        crossing=n.tags.get("highway")=="crossing" or n.tags.get("railway")=="level_crossing"
        signal=n.tags.get("highway")=="traffic_signals" or n.tags.get("crossing")=="traffic_signals" or n.tags.get("crossing:signals")=="yes"
        if crossing or signal:flags[n.id]=16*crossing+32*signal
print("barriers",len(blocked),flush=True)
graphs=[{} for _ in regions]
edges=[set() for _ in regions]
roads=[]
for w in osmium.FileProcessor(sys.argv[1],osmium.osm.NODE|osmium.osm.WAY).with_locations("sparse_mem_array").with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter("highway")):
    if len(w.nodes)<2:continue
    loc=w.nodes[0].location
    if not loc.valid() or not 23<loc.lat<28 or not 122<loc.lon<130:continue
    i=region(loc.lon,loc.lat)
    if i is None:continue
    h=w.tags["highway"]
    if h not in allowed:continue
    if w.tags.get("area")=="yes" or w.tags.get("motorroad")=="yes":continue
    if access(w.tags) not in ("yes","permissive","designated","official"):continue
    if w.tags.get("service") in ("driveway","parking_aisle","drive-through") or w.tags.get("construction"):continue
    if w.tags.get("sidewalk")=="no" and h in ("primary","trunk","trunk_link","primary_link"):continue
    g=graphs[i]
    name=w.tags.get("name:ja",w.tags.get("name",""))
    if not name and w.tags.get("ref","").isdigit() and h in ("trunk","primary","secondary"):
        network=w.tags.get("network","")
        if network=="JP:national":name="国道"+w.tags["ref"]+"号"
    value=street_context(w.tags,h)
    item=(street_ids[i].setdefault(name,len(street_ids[i])),value)
    previous=None
    gap=0
    direction=w.tags.get("oneway:foot","no")
    bits=(1 if h=="steps" else 0) | (2 if w.tags.get("bridge","no")!="no" or w.tags.get("tunnel","no")!="no" else 0) | (4 if h in ("pedestrian","footway") or w.tags.get("sidewalk") in ("yes","left","right","both") else 0) | (8 if w.tags.get("footway")=="crossing" else 0)
    for n in w.nodes:
        if not n.location.valid() or n.ref in blocked:
            previous=None
            continue
        x,y=n.location.lon,n.location.lat
        if n.ref not in g:g[n.ref]=(len(g),round(x*1e6),round(y*1e6))
        a=g[n.ref][0]
        if previous is not None:
            if direction!="-1":edges[i].add((previous,a))
            if direction not in ("yes","1","true"):edges[i].add((a,previous))
            if item!=(0,0):
                saved=context[i]
                # A conflicting pair of way tags is not reliable. Clear
                # ambiguous data rather than picking an arbitrary name.
                old=saved.get((previous,a),item)
                saved[(previous,a)]=saved[(a,previous)]=item if old==item else (0,0)
            if bits:
                info[i][(previous,a)]=bits
                info[i][(a,previous)]=bits
            if name:
                gap+=math.hypot((x-x0)*100000,(y-y0)*111000)
                if gap>=160 or (gap>=38 and n.ref==w.nodes[-1].ref):
                    roads.append([name,round((x+x0)/2,5),round((y+y0)/2,5),"道路"])
                    gap=0
        previous,x0,y0=a,x,y
for i,g in enumerate(graphs):
    # Header, integer microdegree coordinates, CSR offsets and destinations.
    adj=[[] for _ in g]
    for a,b in edges[i]:adj[a].append(b)
    with gzip.GzipFile(dest/f"foot-{i}.bin","wb",mtime=0) as out:
        out.write(struct.pack("<II",len(g),len(edges[i])))
        for _,x,y in g.values():out.write(struct.pack("<ii",x,y))
        total=0
        for a in adj:
            out.write(struct.pack("<I",total))
            total+=len(a)
        out.write(struct.pack("<I",total))
        for a in adj:out.write(struct.pack("<%dI"%len(a),*sorted(a)))
    node=bytes(flags.get(ref,0) for ref in g)
    attrs=bytes(info[i].get((j,k),0) for j,a in enumerate(adj) for k in sorted(a))
    meta=context[i]
    ids=street_ids[i]
    assert len(ids)<65536
    street=bytearray()
    types=bytearray()
    for a,group in enumerate(adj):
        for b in sorted(group):
            key,value=meta.get((a,b),(0,0))
            street+=struct.pack("<H",key)
            types.append(value)
    names=json.dumps(list(ids),ensure_ascii=False,separators=(",",":")).encode()
    content=b"WCTX"+struct.pack("<II",len(g),len(types))+street+types+names
    (dest/f"walk-info-{i}.bin").write_bytes(gzip.compress(content,mtime=0))
    print("guide",i,len(ids)-1,"named edges",sum(bool(k) for k in memoryview(street).cast("H")),Counter(v&7 for v in types),"unpaved",sum(bool(v&8) for v in types),"lit",sum(bool(v&16) for v in types),"unlit",sum(bool(v&32) for v in types),flush=True)
    (dest/f"attributes-{i}.bin").write_bytes(gzip.compress(node+attrs,mtime=0))
    print(i,len(g),len(edges[i]),'cross/signal',sum(x>0 for x in node),'steps',sum(x&1 for x in attrs),flush=True)
with gzip.GzipFile(dest/"road-labels.bin","wb",mtime=0) as out:out.write(json.dumps(roads,ensure_ascii=False,separators=(",",":")).encode())
print("labels",len(roads))
