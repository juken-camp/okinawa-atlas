"""Offline GSI height sampling. Coordinates in 1/128 of an atlas unit."""
import subprocess
from PIL import Image

LEFT, TOP = 1752 * 256, 868 * 256


class Elevation:
    def __init__(self, cache, fetch_gsi=False):
        self.tiles = {}
        self.cache = cache
        self.fetch_gsi = fetch_gsi
        cache.mkdir(exist_ok=True, parents=True)

    def dem(self, mode, zoom, x, y):
        key = mode, zoom, x, y
        if key in self.tiles:
            return self.tiles[key]
        name = "%s_%d_%d_%d.png" % key
        dest = self.cache / name
        if not dest.exists():
            if not self.fetch_gsi:
                raise FileNotFoundError(name)
            url = "https://cyberjapandata.gsi.go.jp/xyz/%s/%d/%d/%d.png" % key
            res = subprocess.run(["curl", "-sS", "--compressed", "--max-time", "40",
                                  "-w", "%{http_code}", url],
                                 stdout=subprocess.PIPE, check=True).stdout
            if res[-3:] not in (b"200", b"404", b"410"):
                raise ValueError((name, res[-3:]))
            data = res[:-3] if res[-3:] == b"200" else b""
            if data and not data.startswith(b"\x89PNG"):
                raise ValueError(name)
            dest.write_bytes(data)
        pic = None
        if dest.stat().st_size:
            with Image.open(dest) as im:
                if im.size != (256, 256):
                    raise ValueError(name)
                pic = im.convert("RGB")
        self.tiles[key] = pic
        return pic


    def sample(self, point, mode, zoom):
        # Pixel centres. Signed centimetres, 0x800000 is a void.
        x, y = ((v / 128 + d) * (2 ** (zoom - 11)) - .5
                for v, d in zip(point, (LEFT, TOP)))
        weight = total = 0
        for u in (int(x), int(x) + 1):
            for v in (int(y), int(y) + 1):
                w = (1 - abs(u - x)) * (1 - abs(v - y))
                if w < 1e-8:
                    continue
                im = self.dem(mode, zoom, u // 256, v // 256)
                if im is None:
                    continue
                r, g, b = im.getpixel((u % 256, v % 256))
                z = r * 65536 + g * 256 + b
                if z == 8388608:
                    continue
                total += w * (z - (16777216 if z > 8388608 else 0)) * .01
                weight += w
        if weight >= .55:
            return round(total / weight, 2)
