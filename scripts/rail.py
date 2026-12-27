"""Read Yui Rail station-to-station facts from the 19 official fare tables.
Inputs: Kyushu OSM PBF, directory of routemap/{station}/?t=fare saved as {station}.html
No third-party service receives user locations. See docs/data.md for refresh notes.
"""
import osmium as o
from pathlib import Path
import re, math,sys,json,html
directory=Path(sys.argv[2])
pbf=sys.argv[1]
stations="那覇空港 赤嶺 小禄 奥武山公園 壺川 旭橋 県庁前 美栄橋 牧志 安里 おもろまち 古島 市立病院前 儀保 首里 石嶺 経塚 浦添前田 てだこ浦西".split()
slugs="nahakuko akamine oroku onoyama tsubogawa asahibashi kenchomae miebashi makishi asato omoromachi furujima shiritsubyouin gibo syuri ishimine kyoduka urasoemaeda tedakouranishi".split()
route=9637967
for r in o.FileProcessor(pbf,o.osm.RELATION).with_filter(o.filter.IdFilter([route])):
    stops=[a.ref for a in r.members if a.type=='n' and a.role=='stop']
    tracks=[a.ref for a in r.members if a.type=='w' and not a.role]
assert len(stops)==len(stations)==19
ways={w.id:[a.ref for a in w.nodes] for w in o.FileProcessor(pbf,o.osm.WAY).with_filter(o.filter.IdFilter(tracks))}
nodes=set(stops)|set(a for w in ways.values() for a in w)
points={n.id:[round(n.location.lon,6),round(n.location.lat,6),n.tags.get("name:ja",n.tags.get("name"))] for n in o.FileProcessor(pbf,o.osm.NODE).with_filter(o.filter.IdFilter(list(nodes)))}
path=[]
for i,k in enumerate(tracks):
    refs=ways[k]
    if not path:
        nxt=ways[tracks[1]]
        if refs[0] in (nxt[0],nxt[-1]):refs=refs[::-1]
    elif path[-1]==refs[-1]:refs=refs[::-1]
    if path:assert path[-1]==refs[0]
    path.extend(refs if not path else refs[1:])
landmarks={p[0]:p for p in json.loads(Path("landmarks.json").read_text()) if p[3]=="rail"}
rows=[]
for i,ref in enumerate(stops):
    lon,lat,label=points[ref]
    name=stations[i]+"駅"
    assert ref in path,(ref,name)
    assert not rows or path.index(ref)>rows[-1][1]
    assert not label or name==label or name==label+"駅",(i,label,name)
    _,x,y,*_=landmarks[name]
    assert math.hypot((lon-x)*100000,(lat-y)*111000)<140
    rows.append([name,path.index(ref),lon,lat])
print('track',len(path),'nodes',len(rows),'stops',flush=True)
fares=[]
for i,key in enumerate(slugs):
    page=(directory/(key+".html")).read_text()
    table=page.split("通学定期</th>")[-1].split("</table>")[0]
    found={}
    for row in re.findall(r'<tr[^>]*>(.*?)</tr>',table,re.S):
        cells=[re.sub(r'<[^>]*>','',v.split('<br')[0]).strip() for v in re.findall(r'<t[hd][^>]*>(.*?)</t[hd]>',row,re.S)]
        if not cells or not cells[0].endswith("駅"):continue
        j=stations.index(cells[0][:-1])
        if j==i:continue
        assert len(cells)==10,(key,cells)
        single,time,one,three,six=[int(cells[k].replace(",","")) for k in (1,2,7,8,9)]
        assert 100<=single<=800 and 0<time<60 and 1000<=one<=23000 and one<three<six
        found[j]=[single,time,one,three]
    assert len(found)==18,(key,len(found))
    fares.append([found.get(j) for j in range(19)])
for i,line in enumerate(fares):
    for j,v in enumerate(line):
        if i!=j:
            rev=fares[j][i]
            assert v==rev,(stations[i],stations[j],v,rev)
print("validated",sum(sum(x is not None for x in line) for line in fares),"fares")
Path("rail.json").write_text(json.dumps(dict(slugs=slugs,path=[points[r][:2] for r in path],stops=rows,fares=fares),ensure_ascii=False,separators=(',',':'))+"\n")

# A search result for a station must resolve to the very same stop as a
# transfer. Even a 1 m mismatch could create a spurious minute of walking.
display = json.loads(Path("landmarks.json").read_text())
xy = {s[0]: s[2:] for s in rows}
for item in display:
    if item[3] == "rail" and item[0] in xy:
        item[1:3] = xy[item[0]]
Path("landmarks.json").write_text(json.dumps(display, ensure_ascii=False, indent=1) + "\n")
