"""Naha FY2020 PLATEAU LOD1 3D Tiles -> merged ODbL street tiles.
--shelter-survey OUT.json audits the published PLATEAU prefix without writing tiles.
Run buildings.py first for the original merge. Requires DracoPy, numpy, shapely, pyproj.
"""

import json, struct, gzip, sys, hashlib
from pathlib import Path
import DracoPy
import numpy as np
from pyproj import Transformer
from shapely import Polygon, STRtree, polygons, coverage_union_all, get_parts

transform = Transformer.from_crs(4978, 4979, always_xy=True)
base = Path(sys.argv[1])
survey = "--shelter-survey" in sys.argv[2:]
shelters = {}
survey_rows = {}


def read(path):
    data = path.read_bytes()
    a, b, c, d = struct.unpack_from("<4I", data, 12)
    meta = json.loads(data[28 + a + b : 28 + a + b + c])
    if survey:
        for index, gid in enumerate(meta["gml_id"]):
            cls = meta["bldg:class"][index]
            if cls not in {"普通無壁舎", "堅ろう無壁舎"}:
                continue
            # These are batch-table attributes, not classifications from height.
            fields = ("uro:BuildingDetailAttribute_uro:buildingStructureType", "uro:lod1HeightType")
            info = [cls, *(meta[k][index] for k in fields)]
            if shelters.setdefault(gid, info) != info:
                raise ValueError(f"{gid}: inconsistent metadata")
    heights = meta.get("bldg:measuredHeight")
    if isinstance(heights, dict):
        heights = np.frombuffer(
            data,
            dtype="<f8",
            count=len(meta["gml_id"]),
            offset=28 + a + b + c + heights["byteOffset"],
        )
    glb = data[28 + a + b + c + d :]
    size = struct.unpack_from("<I", glb, 12)[0]
    model = json.loads(glb[20 : 20 + size])
    origin = model["extensions"]["CESIUM_RTC"]["center"]
    for prim in model["meshes"][0]["primitives"]:
        spec = prim["extensions"]["KHR_draco_mesh_compression"]
        buf = model["bufferViews"][spec["bufferView"]]
        start = 28 + size + buf.get("byteOffset", 0)
        mesh = DracoPy.decode(glb[start : start + buf["byteLength"]])
        ids = mesh.get_attribute_by_unique_id(spec["attributes"]["_BATCHID"])[
            "data"
        ].ravel()
        lon, lat, z = transform.transform(
            *(mesh.points[:, [0, 2, 1]] * [1, -1, 1] + origin).T
        )
        pts = (
            np.stack(
                [
                    (lon + 180) / 360 * 4096,
                    (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) * 2048,
                ],
                1,
            )
            * 16384
        )
        faces = mesh.faces
        # Horizontal top triangles. Quantize common edges before dissolving them.
        roof = faces[np.ptp(z[faces], axis=1) < 0.05]
        if not len(roof):
            continue
        order = np.argsort(ids[roof[:, 0]])
        roof = roof[order]
        groups, starts = np.unique(ids[roof[:, 0]], return_index=True)
        for i, tri in zip(groups, np.split(roof, starts[1:])):
            p = np.round(pts[tri], 2)
            u = p[:, 1] - p[:, 0]
            v = p[:, 2] - p[:, 0]
            p = p[(u[:, 0] * v[:, 1] - v[:, 0] * u[:, 1]) < -0.001]
            if not len(p):
                continue
            h = float(heights[i] or 0) or float(
                np.ptp(z[mesh.faces[ids[mesh.faces[:, 0]] == i]])
            )
            try:
                footprint = coverage_union_all(polygons(p)).buffer(0).simplify(0.28)
                for j, part in enumerate(get_parts(footprint)):
                    if part.area >= 6:
                        yield (meta["gml_id"][i], j), part, max(2, round(h, 1))
            except Exception as exc:
                print(
                    "Skipped invalid polygon", meta["gml_id"][i], exc, file=sys.stderr
                )
                continue


items = {}
if len(list(base.glob("*.b3dm"))) != 211:
    raise ValueError("Naha LOD1 requires 211 source tiles")
for file in sorted(base.glob("*.b3dm")):
    for gid, shape, h in read(file):
        items[gid] = (shape, h)
tiles = {}
all_shapes = []
for (gid, part), (shape, h) in items.items():
    points = np.rint(np.array(shape.exterior.coords[:-1])).astype(int)
    points = points[(points != np.roll(points, 1, axis=0)).any(axis=1)]
    if len(points) < 3:
        continue
    x, y = points.mean(0).astype(int) // 16384
    tiles.setdefault((x, y), []).append(
        [h, *(points - [x * 16384, y * 16384]).ravel().tolist()]
    )
    if gid in shelters:
        survey_rows.setdefault(f"{x}-{y}", []).append(
            [len(tiles[(x, y)]) - 1, gid, part, *shelters[gid]]
        )
    all_shapes.append(shape)
print(len(items), len(all_shapes), flush=True)
# In audit mode never overwrite a city tile. Check the complete ordered
# prefix (including its heights) against a fresh decode of the source B3DMs.
audit = survey or "--audit" in sys.argv[2:]
manifest = {}
tree = STRtree(all_shapes)
for (x, y), rows in tiles.items():
    file = Path("public" if survey else ".geodata") / f"blocks/{x}-{y}.bin"
    osm = json.loads(gzip.decompress(file.read_bytes()))
    if audit:
        if osm[:len(rows)] != rows:
            raise ValueError(f"{file}: PLATEAU prefix differs from the original tiles")
        manifest[file.stem] = {
            "rows": len(rows),
            "sha256": hashlib.sha256(file.read_bytes()).hexdigest(),
        }
        print(file, len(rows), "verified", flush=True)
        continue
    keep = []
    for row in osm:
        p = Polygon(np.array(row[1:]).reshape(-1, 2) + [x * 16384, y * 16384]).buffer(0)
        if not len(tree.query(p, predicate="intersects")):
            keep.append(row)
    print(file, len(rows), len(osm), len(keep))
    file.write_bytes(
        gzip.compress(json.dumps(rows + keep, separators=(",", ":")).encode(), mtime=0)
    )


if survey:
    if manifest != json.loads(Path("scripts/plateau-audit.json").read_bytes()):
        raise ValueError("Published blocks differ from the verified inputs")
    result = Path(sys.argv[sys.argv.index("--shelter-survey") + 1])
    result.write_text(json.dumps(survey_rows, ensure_ascii=False, sort_keys=True) + "\n")
    print("Open-sided structures", sum(map(len, survey_rows.values())))
elif audit:
    Path("scripts/plateau-audit.json").write_text(
        json.dumps(manifest, sort_keys=True, indent=2) + "\n"
    )
