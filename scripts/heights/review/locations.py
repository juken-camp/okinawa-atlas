from math import asinh, tan, radians, pi


def xy(lon, lat, z):
    n = 2**z
    return ((lon + 180) / 360 * n, (1 - asinh(tan(radians(lat))) / pi) * n / 2)
