"""Rebuild nearby school overlays from the same OpenStreetMap snapshot as the paths.

python scripts/school-sites.py /path/to/kyushu.osm.pbf
Dependencies: osmium, shapely. Recheck the way selection, gate restrictions and photos
when changing snapshots. Missing area data must not become an invented perimeter.
"""
import json
import sys
from pathlib import Path
import osmium as osm
from shapely.geometry import Polygon, Point

# School name / campus way reviewed with the prefectural directory, representative
# coordinates, school nodes and GSI aerial tiles. A building is never a campus.
ways = {
    "開邦": 978143051,
    "那覇国際": 104013343,
    "那覇": 53758375,
    "首里": 53764766,
    "首里東": 1004220660,
    "那覇西": 93125669,
    "小禄": 104407162,
    "真和志": 655436268,
    "泊": 104795385,
    "豊見城": 397757060,
    "豊見城南": 1026323349,
    "南風原": 555216086,
    "那覇商業": 53652001,
    "那覇工業": 614091589,
    "沖縄工業": 985663757,
    "球陽": 365852368,
    "普天間": 985702090,
    "宜野湾": 196064077,
    "浦添": 1009197675,
    "陽明": 1017960911,
    "西原": 196248599,
    "北中城": 195679448,
    "北谷": 1175246217,
    "浦添商業": 1037442100,
    "中部商業": 732698557,
    "浦添工業": 1017485733,
    "辺土名": 414755373,
    "名護": 191861075,
    "宜野座": 362191106,
    "北部農林": 416406937,
    "名護商工": 455610088,
    "石川": 712441579,
    "前原": 1138063470,
    "読谷": 315849506,
    "嘉手納": 1148776746,
    "美里": 151066286,
    "コザ": 712441580,
    "美里工業": 555892261,
    "具志川商業": 1064085295,
    "向陽": 1039591322,
    "知念": 483032737,
    "糸満": 1372581744,
    "久米島": 1463731015,
    "南部農林": 1370331175,
    "南部工業": 1023470993,
    "沖縄水産": 943568683,
    "宮古": 718788338,
    "八重山": 714022089,
    "八重山農林": 718289240,
    "宮古工業": 721518506,
    "八重山商工": 99977298,
    "宮古総合実業": 720939621,
    "沖縄尚学": 986106562,
    "興南": 971488133,
    "昭和薬科大学附属": 196473652,
    "沖縄カトリック": 1124283115,
    "仙台育英学園沖縄": 1158955304,
    "エナジックスポーツ高等学院": 1149379951,
    "八洲学園大学国際": 439351062,
    "N": 1164451166,
    "つくば開成国際": 554542231,
    "瑞穂MSC": 1383552115,
    "沖縄中央": 1126062944
}
buildings = {"久米島","宮古","八重山","八重山農林","宮古工業","宮古総合実業","仙台育英学園沖縄","つくば開成国際","瑞穂MSC"}
shared = {"開邦","球陽","沖縄尚学","興南","昭和薬科大学附属","沖縄カトリック"}
# Require a matching school node for both unnamed areas and the shared school
# with a different name. The former Irabu school is identified separately.
evidence = {"具志川商業":1068008851,"南部農林":1068015262,"沖縄カトリック":1068035883}
# Only perimeter nodes explicitly tagged as an entrance or gate. No routing
# recommendation. Skip unreviewed additions and any access restrictions.
approved = {
    "那覇西": [9281753848, 9281753850, 9281753851],
    "沖縄工業": [9112198210],
    "普天間": [9112562046],
    "向陽": [9572878767,9572878765],
}
schools = json.loads(Path("schools.json").read_text())
src = sys.argv[1]
rings, tags = {}, {}
for w in osm.FileProcessor(src,osm.osm.WAY).with_filter(osm.filter.IdFilter(list(ways.values()))):
    assert w.is_closed() and len(w.nodes) >= 4, w.id
    rings[w.id] = [n.ref for n in w.nodes][:-1]
    tags[w.id] = dict(w.tags)

refs = {n for ids in rings.values() for n in ids}.union(evidence.values())
xy, ntags = {}, {}
for n in osm.FileProcessor(src,osm.osm.NODE).with_filter(osm.filter.IdFilter(list(refs))):
    xy[n.id] = [n.location.lon,n.location.lat]
    if n.tags:
        ntags[n.id] = dict(n.tags)

def name(t):
    return t.get("name:ja",t.get("name","")).replace(" ","").replace("　","")

def entry(n, ids):
    t = ntags[n]
    assert t.get("entrance") in {"yes","main"} or t.get("barrier")=="gate", n
    assert all(t.get(k,"yes") in {"yes","permissive","designated"} for k in ["access","foot"]), n
    assert not any(k.endswith(":conditional") for k in t) and t.get("locked")!="yes", n
    return {"node":n,"at":ids.index(n),"label":{"main":"正門","yes":"入口"}.get(t.get("entrance"),"門")}

data = {}
for s in schools:
    key = s["name"]
    if key not in ways:
        continue
    wid = ways[key]
    ids, t = rings[wid],tags[wid]
    ring = [xy[i] for i in ids]
    poly = Polygon(ring)
    assert poly.is_valid and poly.covers(Point(s["lon"],s["lat"])), key
    if key in buildings:
        assert t.get("building") in {"school","yes"}, key
        kind = "建物"
    else:
        assert t.get("amenity")=="school", (key,t)
        kind = "共用校地" if key in shared else "旧校地" if key=="沖縄中央" else "校地"
        if key in evidence:
            n = evidence[key]
            assert poly.covers(Point(xy[n])) and key in name(ntags[n]), key
        else:
            assert ("伊良部高等学校" if key=="沖縄中央" else key) in name(t), (key,t)
    gates = [entry(n,ids) for n in approved.get(key,[])]
    data[key] = {"way":wid,"kind":kind,"ring":ring,"gates":gates}
assert len(data)==len(ways)
Path("school-sites.json").write_text(json.dumps(data,ensure_ascii=False,separators=(",",":"))+"\n")
print(len(data),"footprints including",len(buildings),"buildings, gates:",sum(len(s["gates"]) for s in data.values()))
