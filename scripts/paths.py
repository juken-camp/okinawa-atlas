"""Build regional pedestrian networks. Run from the repository root with pyosmium."""
import sys, math, json, gzip, struct
from collections import defaultdict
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

car="--car" in sys.argv
if car:allowed=(allowed-{"footway","pedestrian","steps","path"})|{"motorway","motorway_link"}
def access(tags):
    base=tags.get("access","yes")
    return tags.get("motorcar",tags.get("motor_vehicle",tags.get("vehicle",base))) if car else tags.get("foot",base)
blocked=set()
for n in osmium.FileProcessor(sys.argv[1],osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("barrier","access","foot","motor_vehicle","motorcar","vehicle")):
    if n.location.valid() and 23<n.location.lat<28 and 122<n.location.lon<130:
        if access(n.tags) in ("no","private","military") or n.tags.get("barrier") in (("wall","fence","block","bollard","cycle_barrier","bus_trap","sump_buster") if car else ("wall","fence","block")):blocked.add(n.id)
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
    if w.tags.get("area")=="yes" or not car and w.tags.get("motorroad")=="yes":continue
    if access(w.tags) not in ("yes","permissive","designated","official"):continue
    if w.tags.get("service") in ("driveway","parking_aisle","drive-through") or w.tags.get("construction"):continue
    if not car and w.tags.get("sidewalk")=="no" and h in ("primary","trunk","trunk_link","primary_link"):continue
    g=graphs[i]
    name=w.tags.get("name:ja",w.tags.get("name",""))
    if not name and w.tags.get("ref","").isdigit() and h in ("trunk","primary","secondary"):
        network=w.tags.get("network","")
        if network=="JP:national":name="国道"+w.tags["ref"]+"号"
    previous=None
    gap=0
    direction=w.tags.get("oneway:foot","no")
    if car:
        direction=w.tags.get("oneway:motor_vehicle",w.tags.get("oneway","yes" if h=="motorway" or w.tags.get("junction")=="roundabout" else "no"))
        name=""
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
    with gzip.GzipFile(f"public/{'car' if car else 'foot'}-{i}.bin","wb",mtime=0) as out:
        out.write(struct.pack("<II",len(g),len(edges[i])))
        for _,x,y in g.values():out.write(struct.pack("<ii",x,y))
        total=0
        for a in adj:
            out.write(struct.pack("<I",total))
            total+=len(a)
        out.write(struct.pack("<I",total))
        for a in adj:out.write(struct.pack("<%dI"%len(a),*sorted(a)))
    print(i,len(g),len(edges[i]),flush=True)
if car:sys.exit(0)
with gzip.GzipFile("public/road-labels.bin","wb",mtime=0) as out:out.write(json.dumps(roads,ensure_ascii=False,separators=(",",":")).encode())
print("labels",len(roads))
