"""PLATEAU Naha LOD2, 24 leaf tiles. Store geometry in local map units with a WebP atlas."""

import gzip, io, json, struct, sys
from pathlib import Path
import DracoPy
import numpy as np
from PIL import Image
from pyproj import Transformer

geo = Transformer.from_crs(4978, 4979, always_xy=True)
dest = Path("public/naha")
dest.mkdir(exist_ok=True)
manifest = []
dem = np.cumsum(
    np.frombuffer(
        gzip.decompress(Path("public/naha-dem.bin").read_bytes()), dtype="<i2"
    ).reshape(1280, 1536),
    axis=1,
    dtype="<i2",
)


def decode(path):
    raw = path.read_bytes()
    a, b, c, d = struct.unpack_from("<4I", raw, 12)
    meta = json.loads(raw[28 + a + b : 28 + a + b + c])
    g = raw[28 + a + b + c + d :]
    size = struct.unpack_from("<I", g, 12)[0]
    j = json.loads(g[20 : 20 + size])

    def buffer(i):
        v = j["bufferViews"][i]
        start = 28 + size + v.get("byteOffset", 0)
        return g[start : start + v["byteLength"]]

    im = None
    if j.get("images"):
        assert len(j["images"]) == 1
        im = Image.open(io.BytesIO(buffer(j["images"][0]["bufferView"])))
        im.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
    parts = []
    base = np.full(len(meta["gml_id"]), np.inf)
    for prim in j["meshes"][0]["primitives"]:
        spec = prim["extensions"]["KHR_draco_mesh_compression"]
        mesh = DracoPy.decode(buffer(spec["bufferView"]))

        def attr(name):
            return mesh.get_attribute_by_unique_id(spec["attributes"][name])["data"]

        ids = attr("_BATCHID").ravel()
        xyz = (
            mesh.points[:, [0, 2, 1]] * [1, -1, 1]
            + j["extensions"]["CESIUM_RTC"]["center"]
        )
        lon, lat, h = geo.transform(*xyz.T)
        np.minimum.at(base, ids, h)
        textured = "TEXCOORD_0" in spec["attributes"]
        x = ((lon + 180) / 360 * 2048 - 1752) * 256
        z = ((1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) * 1024 - 868) * 256
        parts.append(
            (ids, x, z, h, attr("TEXCOORD_0") if textured else None, mesh.faces.ravel())
        )
    return meta, base, parts, im


def convert(path):
    meta, base, parts, im = decode(path)
    # Anchor each rigid mesh to local orthometric heights instead of ellipsoid heights.
    sums = np.zeros((len(base), 3))
    for ids, x, z, *_ in parts:
        np.add.at(sums, ids, np.column_stack([x, z, np.ones_like(x)]))
    center = sums[:, :2] / np.maximum(1, sums[:, 2:])
    elevations = dem[
        np.floor((center[:, 1] + 868 * 256) * 8 - 13906 * 128).astype(int),
        np.floor((center[:, 0] + 1752 * 256) * 8 - 28001 * 128).astype(int),
    ]
    points = []
    plain = 0
    for ids, x, z, h, uv, indices in parts:
        if uv is None:
            assert not points
            plain = len(indices)
            uv = np.zeros((len(x), 2))
        above = h - base[ids]
        y = above + np.maximum(0, elevations[ids]) / 10
        y[above < 0.1] -= 1.4
        points.append(np.column_stack([x, z, y + 10, uv])[indices])
    p = np.vstack(points)
    x0, z0 = p[:, :2].min(axis=0)
    p[:, 0] -= x0
    p[:, 1] -= z0
    p = np.rint(p * [8192, 8192, 100, 65535, 65535])
    assert p.min() >= 0 and p.max() <= 65535, (path, p.min(axis=0), p.max(axis=0))
    key = int(path.stem[4:])
    # Field-major order allows gzip to compress adjacent repeated heights and UVs.
    (dest / f"{key}.bin").write_bytes(
        gzip.compress(p.T.astype("<u2").tobytes(), mtime=0)
    )
    if im:
        im.save(dest / f"{key}.webp", quality=87)
    manifest.append(
        [
            key,
            round(x0, 6),
            round(z0, 6),
            round(p[:, 0].max() / 8192, 4),
            round(p[:, 1].max() / 8192, 4),
            plain,
            len(p),
        ]
    )
    return len(meta["gml_id"]), len(p) // 3


if __name__ == "__main__":
    counts = [convert(path) for path in sorted(Path(sys.argv[1]).glob("*.b3dm"))]
    assert len(counts) == 24
    print(np.sum(counts, axis=0))
    Path("roofs.json").write_text(json.dumps(manifest, separators=(",", ":")))
