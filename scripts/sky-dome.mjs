// Bake daylight and sunset into one longitude-aligned dome texture.
// CC0 Poly Haven: kloofendal_48d_partly_cloudy_puresky (4K) and
// qwantani_sunset_puresky (2K). This is illustrative weather, not an
// Okinawa photograph. Decoder is the same as for the PMREM lighting.
// node scripts/sky-dome.mjs DAY.hdr SUNSET.hdr OUT.webp
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { FloatType } from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
const [day, sunset, out] = process.argv.slice(2);
const W = 2048,
  H = W / 4;
const pixels = Buffer.alloc(W * H * 2 * 3);
const encode = (v) =>
  Math.round(
    Math.min(
      1,
      Math.max(0, 1.055 * Math.pow(Math.max(0, v), 1 / 2.4) - 0.055),
    ) * 255,
  );
// Compress the clear sky as well as clouds while the HDR channels are
// still available. A single luminance curve let blue clip over whole
// directions before the street haze and the sun bloom were even drawn.
// The smooth shoulder tends to white without a hard RGB clamp.
function daylight(v) {
  // A short shoulder retains the separation between sky and sunlit
  // cloud at the horizon. Vary tone only in the preprocessed panorama.
  return v / Math.hypot(1, v);
}
function pack(path, base, exposure, white) {
  const input = readFileSync(path);
  const { data, width, height } = new HDRLoader()
    .setDataType(FloatType)
    .parse(
      input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength),
    );
  const down = width / W;
  if (!Number.isInteger(down) || down < 1 || height !== width / 2)
    throw new Error("Use 2K or 4K equirectangular HDR");
  // Align the brightest texel with the center meridian. The lighting
  // transform rotates this to the same direction as cast shadows.
  let sun = 0;
  for (let j = 1; j < (width * height) / 2; j++)
    if (data[4 * j] > data[4 * sun]) sun = j;
  const dx = (sun % width) - width / 2;
  console.log(
    path,
    "azimuth (turns)",
    dx / width,
    "elevation",
    90 - (180 * (Math.floor(sun / width) + 0.5)) / height,
  );
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let r = 0,
        g = 0,
        b = 0;
      for (let j = 0; j < down; j++)
        for (let k = 0; k < down; k++) {
          const i =
            4 *
            ((y * down + j) * width + ((x * down + k + dx + width) % width));
          r += data[i] * white[0];
          g += data[i + 1];
          b += data[i + 2] * white[1];
        }
      const norm = exposure / (down * down);
      const q = 3 * ((base + y) * W + x);
      if (base === 0) {
        const spread = Math.max(0, b - r) * norm;
        const sky = Math.min(1, spread * 1.3);
        pixels[q] = encode(daylight(r * norm * (1 - 0.1 * sky)));
        pixels[q + 1] = encode(daylight(g * norm * (1 - 0.055 * sky)));
        pixels[q + 2] = encode(daylight(b * norm));
        continue;
      }
      const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) * norm;
      // Preserve chroma at the horizon, then roll off cloud highlights.
      const m = ((1 - Math.exp(-l)) * norm) / Math.max(l, 1e-6);
      const detail = Math.min(0.98, 0.23 * Math.max(0, l - 0.84));
      pixels[q] = encode(r * m * (1 - detail) + detail);
      pixels[q + 1] = encode(g * m * (1 - detail) + detail);
      pixels[q + 2] = encode(b * m * (1 - detail) + detail);
    }
}
pack(day, 0, 1.43, [0.77, 1.15]);
pack(sunset, H, 0.99, [1, 0.75]);
execFileSync(
  "convert",
  ["-size", W + "x" + H * 2, "-depth", "8", "rgb:-", "-quality", "93", out],
  { input: pixels },
);
