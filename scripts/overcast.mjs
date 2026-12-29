// Poly Haven's Kloofendal Overcast Pure Sky, Greg Zaal, CC0.
// One equirectangular orientation for the dome, windows and diffuse + glossy
// lighting. The lower hemisphere is a local approximation for ground bounce.
// No foreground from the HDRI is composited into the Okinawa street scene.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { FloatType, DataUtils } from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";

export function bakeShower(filename, out) {
  const input = readFileSync(filename);
  const { width, height, data } = new HDRLoader()
    .setDataType(FloatType)
    .parse(
      input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength),
    );
  if (width !== 2048 || height !== 1024)
    throw new Error("Expected the 2k equirectangular overcast HDR");
  const W = 1024,
    H = 512;
  const filtered = new Uint16Array(4 * W * H);
  const dome = Buffer.alloc(3 * width * height);
  const srgb = (value) => {
    const v = Math.max(0, Math.min(value, 1));
    return Math.round(
      255 * (v < 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055),
    );
  };
  const colour = [0, 0, 0];
  let peak = 0;
  for (let i = 1; i < (width * height) / 2; i++) {
    if (data[4 * i + 1] > data[4 * peak + 1]) peak = i;
  }
  const offset = (peak % width) - width / 2;
  // Keep the cloud structure but soften the strongest blues. Under the
  // horizon use a subdued medium grey street and wall fill, independent
  // of the terrain under this particular camera.
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const mean = [0, 0, 0];
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 2; i++) {
          const s = x * 2 + i,
            t = y * 2 + j;
          const pixel = 4 * (t * width + ((s + offset + width) % width));
          const luminance =
            data[pixel] * 0.21 +
            data[pixel + 1] * 0.72 +
            data[pixel + 2] * 0.07;
          const altitude = (height * 0.5 - t - 0.5) / (height * 0.5);
          for (let c = 0; c < 3; c++) {
            const source = data[pixel + c] * [1.05, 1, 0.932][c];
            colour[c] =
              altitude > 0
                ? 0.83 * source + 0.17 * luminance
                : [0.115, 0.119, 0.12][c] + 0.18 * Math.exp(altitude * 21);
          }
          const Y = colour[0] * 0.21 + colour[1] * 0.72 + colour[2] * 0.07;
          const rolloff = (1 - Math.exp(-Y * 0.97)) / Math.max(0.001, Y);
          for (let c = 0; c < 3; c++) {
            mean[c] += colour[c] * 0.25;
            dome[3 * (t * width + s) + c] = srgb(colour[c] * rolloff);
          }
        }
      for (let c = 0; c < 4; c++)
        filtered[4 * (y * W + x) + c] = DataUtils.toHalfFloat(
          c === 3 ? 1 : mean[c],
        );
    }
  execFileSync(
    "convert",
    [
      "-size",
      width + "x" + height,
      "-depth",
      "8",
      "rgb:-",
      "-quality",
      "90",
      out,
    ],
    { input: dome },
  );
  return Buffer.from(filtered.buffer);
}
