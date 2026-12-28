"""Bake a periodic coastal slope field and a separate octave of landscape variation.

Impression of wind and sea state, not a surveyed or forecast water surface.
The two partial derivatives come from a common wind-driven spectrum. Filter
the tails where wavelengths would approach the pixel pitch. Reuse with
rotated integer wavevectors for interference without seams across districts.
Run from project root with NumPy and Pillow.
"""

from pathlib import Path
from PIL import Image
import numpy as np

side = 256
rng = np.random.default_rng(621472)
x, z = np.meshgrid(np.fft.fftfreq(side) * side, np.fft.fftfreq(side) * side)
k = np.hypot(x, z)
safe = np.maximum(k, 1)


def filtered(amplitude):
    a = np.fft.fft2(rng.standard_normal((side, side))) * amplitude
    a[0, 0] = 0
    return a


def bake(f, rms):
    a = np.fft.ifft2(f).real
    return np.clip(np.rint(127.5 + a * (rms / a.std())), 1, 254).astype("uint8")


# Phillips spectrum. A short fetch, with some isotropic chop. The texture
# is flipped at upload, so +z in the shader is -y in this image.
alignment = (x * 0.8 + z * 0.6) / safe
amp = np.exp(-0.5 * ((6 / safe) ** 2 + (k / 62) ** 2))
wind = filtered(amp * np.sqrt(0.17 + 0.83 * alignment**2) / safe**2)
grain = filtered(np.exp(-0.5 * ((2 / safe) ** 2 + (k / 39) ** 2)) / safe**1.38)
rgb = np.stack(
    (bake(1j * x * wind, 34), bake(-1j * z * wind, 29), bake(grain, 42)), axis=2
)
out = Path("public/street/island-field.webp")
Image.fromarray(rgb).save(out, method=6, lossless=True)
print(out, out.stat().st_size)
