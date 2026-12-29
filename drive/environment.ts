import {
  CubeUVReflectionMapping,
  DataTexture,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  RGBAFormat,
} from "three";

// Three r180's CubeUV atlas at 128px per face. The mip tail is generated
// offline from the original 1K HDR. Retain half-float radiance (including
// highlights above 1) without building GPU render targets on every visit.
const width = 384,
  height = 512,
  count = width * height;
export function decodeSky(data: Uint8Array) {
  if (data.length !== count * 6) throw Error("Invalid reflection map");
  const pixels = new Uint16Array(count * 4);
  for (let c = 0; c < 3; c++) {
    const offset = c * 2 * count;
    let value = 0;
    for (let i = 0; i < count; i++) {
      value =
        (value + data[offset + i] + (data[offset + count + i] << 8)) & 65535;
      if (value >= 0x7c00) throw Error("Invalid HDR channel");
      pixels[i * 4 + c] = value;
      if (c === 0) pixels[i * 4 + 3] = 0x3c00;
    }
  }
  const texture = new DataTexture(
    pixels,
    width,
    height,
    RGBAFormat,
    HalfFloatType,
  );
  texture.name = "Okinawa daylight reflections";
  texture.mapping = CubeUVReflectionMapping;
  texture.colorSpace = LinearSRGBColorSpace;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

const pending = new Map<boolean, Promise<DataTexture>>();

// A wet sky has its own low-frequency irradiance and glossy highlights.
// Default routes never fetch this optional second probe.
export function readSky(shower = false) {
  const cached = pending.get(shower);
  if (cached) return cached;
  const asset = shower ? "./overcast-pmrem.bin" : "./sky-pmrem.bin";
  const task = fetch(asset)
    .then(async (response) => {
      if (!response.ok || !response.body)
        throw Error("Reflection map unavailable");
      const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
      const texture = decodeSky(
        new Uint8Array(await new Response(stream).arrayBuffer()),
      );
      if (shower) texture.name = "Overcast reflections";
      return texture;
    })
    .catch((e) => {
      pending.delete(shower);
      throw e;
    });
  pending.set(shower, task);
  return task;
}
