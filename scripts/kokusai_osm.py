import osmium, json, sys

rows = []
for obj in osmium.FileProcessor(
    sys.argv[1], osmium.osm.NODE | osmium.osm.WAY
).with_locations("sparse_mem_array"):
    if obj.is_node():
        loc = obj.location
        if not obj.tags:
            continue
    else:
        if not obj.nodes:
            continue
        loc = obj.nodes[0].location
    if loc.valid() and 127.676 < loc.lon < 127.696 and 26.21 < loc.lat < 26.222:
        rows.append(
            [
                obj.id,
                dict(obj.tags),
                (
                    [(loc.lon, loc.lat)]
                    if obj.is_node()
                    else [(n.lon, n.lat) for n in obj.nodes if n.location.valid()]
                ),
            ]
        )
json.dump(rows, open(sys.argv[2], "w"), ensure_ascii=False)
