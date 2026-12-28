"""Supplement the map's place names with facilities and multilingual names.

python scripts/destinations.py /path/to/kyushu.osm.pbf
Requires pyosmium and shapely 2.x. Data © OpenStreetMap contributors, ODbL.
Way anchors represent the feature, not a verified pedestrian/vehicle entrance.
"""
from collections import Counter
import gzip
import json
from pathlib import Path
import sys

import osmium as osm
from shapely import Polygon, Point, union_all, prepare

names = ("name:ja", "name", "name:en", "name:ja-Hira", "name:ja_kana",
         "name:ja-Latn", "name:ja_rm", "name:ko", "name:zh", "name:zh-Hant",
         "alt_name", "official_name", "short_name", "brand", "brand:en")
amenities = {
    "car_rental": "レンタカー", "fuel": "ガソリンスタンド", "bicycle_rental": "レンタサイクル",
    "parking": "駐車場", "charging_station": "EV充電", "parking_entrance": "駐車場",
    "restaurant": "飲食店", "food_court": "飲食店", "fast_food": "飲食店",
    "cafe": "カフェ", "ice_cream": "カフェ", "pharmacy": "薬局",
    "hospital": "病院", "clinic": "クリニック", "doctors": "クリニック",
    "bank": "銀行", "ferry_terminal": "港", "bus_station": "バス停",
    "cinema": "映画館", "arts_centre": "文化施設", "theatre": "文化施設",
    "community_centre": "公共施設", "townhall": "公共施設", "library": "図書館",
    "post_office": "郵便局", "police": "警察", "place_of_worship": "寺社・礼拝所",
    "marketplace": "市場", "public_bath": "温浴施設",
    "university": "大学", "college": "学校", "school": "学校",
}
shops = {
    "mall": "商業施設", "department_store": "商業施設", "convenience": "コンビニ",
    "supermarket": "スーパー", "bakery": "パン屋", "chemist": "ドラッグストア",
    "gift": "お土産", "laundry": "ランドリー", "books": "書店",
}
leisure = {
    "park": "公園", "garden": "公園", "stadium": "競技場", "marina": "港",
    "sports_centre": "スポーツ施設", "water_park": "プール", "beach_resort": "ビーチ",
    "nature_reserve": "自然公園", "golf_course": "ゴルフ場",
}
tourism = {
    "aquarium": "水族館", "museum": "博物館", "gallery": "美術館", "zoo": "動物園",
    "viewpoint": "展望台", "information": "観光案内", "theme_park": "テーマパーク",
    "attraction": "観光", "camp_site": "キャンプ場", "hotel": "宿泊", "resort": "宿泊",
    "apartment": "宿泊", "hostel": "宿泊", "guest_house": "宿泊", "motel": "宿泊",
}


def category(t):
    if t.get('access') in ('no', 'private', 'military') or t.get("military"):
        return
    if t.get('building') in ('construction', 'ruins') or t.get('construction'):
        return
    if t.get('aeroway') in ('aerodrome', 'terminal'):
        return '空港'
    if t.get('railway') == 'station':
        return '駅'
    if t.get('natural') == 'beach':
        return 'ビーチ'
    if t.get('highway') == 'services':
        return '休憩施設'
    if t.get('historic') in ('castle', 'ruins', 'archaeological_site', 'memorial'):
        return '史跡'
    for key, table in [('amenity', amenities), ('tourism', tourism), ('leisure', leisure), ('shop', shops)]:
        if t.get(key) in table:
            return table[t[key]]
    if t.get('shop') and t['shop'] not in ('no', 'vacant', 'closed', 'yes', 'abandoned'):
        return '商店'


def read(pbf):
    with gzip.open("public/districts.bin") as data:
        coast = union_all([Polygon(r[0], r[1:]).buffer(.0015)
                           for n, _, r in json.load(data)
                           if n not in ('与那国町', '南大東村', '北大東村', '多良間村')])
    prepare(coast)
    source = osm.FileProcessor(pbf, osm.osm.NODE | osm.osm.WAY).with_locations('sparse_mem_array')
    for e in source.with_filter(osm.filter.KeyFilter('name', 'name:ja', 'name:en')):
        way = e.is_way()
        if way and (len(e.nodes) < 4 or not e.is_closed()):
            continue
        ll = e.nodes[0].location if way else e.location
        if not ll.valid() or ll.lat > 27.73 or ll.lon < 123.40 or ll.lon > 128.49:
            continue
        tags = dict(e.tags)
        kind = category(tags)
        if not kind:
            continue
        if way:
            coords = [(node.lon, node.lat) for node in e.nodes if node.location.valid()]
            if len(coords) != len(e.nodes):
                continue
            point = Polygon(coords).representative_point()
        else:
            point = Point(ll.lon, ll.lat)
        if not coast.contains(point):
            continue
        label = tags.get('name:ja') or tags.get('name') or tags.get('name:en')
        if not label or len(label) > 90:
            continue
        aliases = list(dict.fromkeys(v.strip() for k in names for v in tags.get(k, '').split(';')
                                     if 1 < len(v.strip()) <= 92 and v.strip() != label))
        yield [label, round(point.x, 6), round(point.y, 6), kind, " ".join(aliases)]


if __name__ == "__main__":
    records = sorted(read(sys.argv[1]))
    assert len(records) > 8000
    content = json.dumps(records, ensure_ascii=False, separators=(',', ':')).encode()
    Path("public/destinations.bin").write_bytes(gzip.compress(content, mtime=0))
    print(len(records), 'features,', sum(bool(r[4]) for r in records), 'with aliases')
    print(Counter(r[3] for r in records))
