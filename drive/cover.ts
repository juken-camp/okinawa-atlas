// Z12 tiles of WorldCover. Stored as the original class numbers, not an
// invented material index. Both raster and CPU users address the pixel centre
// by the same projected position. World units start at tile (3504,1736).
export const coverSize = 1024;
export const coverCount = coverSize * coverSize;
export const coverKey = (u: number, v: number) => 3504 + u + "-" + (1736 + v);
export function coverCell(x: number, z: number) {
  return (Math.floor(x * 8) & 1023) + coverSize * (Math.floor(z * 8) & 1023);
}

// Independent weights avoid interpolating numeric class IDs across a field
// edge. RGBA4444 for WebGL 2 uses 2 MiB per tile before mipmaps.
const swatches = new Uint16Array(256);
swatches[10] = swatches[95] = 0xf000; // canopy / mangroves
swatches[20] = swatches[30] = swatches[90] = 0x0f00; // low vegetation
swatches[40] = 0x00f0; // crop
swatches[60] = 0x000f; // bare / sparse
export function coverPixels(src: Uint8Array) {
  if (src.length !== coverCount) throw Error("土地被覆のサイズが不正です");
  const out = new Uint16Array(coverCount);
  for (let i = 0; i < coverCount; i++) out[i] = swatches[src[i]];
  return out;
}

// Return 0 for paved, unknown and open water. Priority goes to the finer
// green signal only where a photograph is actually available. A red or
// harvested cropland pixel is not a prompt to add trees or green shoots.
export function habitat(code: number, coarse: number, detail: number) {
  if (code === 80) return 0;
  if (detail === 0) return 0;
  // On sparse / bare ground a single coarse pixel can mix shallow
  // green water, shadow and sand. Require finer evidence. Mapped woods
  // and independently located crowns are handled by their own layers.
  if (code === 60 && detail < 0) return 0;
  if (code === 40) return 3;
  if (code === 10 || code === 95) return 2;
  if (code === 20 || code === 30 || code === 90) return 1;
  // Weak green in deep shade is useful only with an independent habitat
  // signal. Blue roofs, water or shadowed asphalt cannot start a new grove.
  if (detail === 3) return 0;
  return detail < 0 ? coarse : detail;
}

// 255 = missing photograph. Zero is a real photograph with no usable green.
// 3 means a weak vegetation candidate in a shaded *fine* photograph.
// Use excess green plus neighbourhood texture. Do not treat the same offset
// in the much coarser z14 image as leaves, or walk across missing pixels.
export function photoCover(pixels: Uint8ClampedArray, width = 0) {
  const out = new Uint8Array(pixels.length / 4);
  for (let k = 0; k < out.length; k++) {
    const i = k * 4,
      r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    if (!pixels[i + 3]) out[k] = 255;
    else if (g > 38 && g > r + 4 && g > b + 7 && g < 184)
      out[k] = g < 118 ? 2 : 1;
    else if (
      width &&
      g > 30 &&
      g < 137 &&
      g > r + 7 &&
      g > b - 8 &&
      2 * g - r - b >= 13 &&
      k >= 2 * width &&
      k < out.length - 2 * width &&
      k % width >= 2 &&
      k % width < width - 2
    ) {
      let agrees = 0,
        variation = 0;
      for (let j = 0; j < 4; j++) {
        const n = i + (j < 2 ? 8 : 8 * width) * (j % 2 === 0 ? 1 : -1);
        if (!pixels[n + 3]) continue;
        const v = pixels[n + 1];
        if (2 * v - pixels[n] - pixels[n + 2] > 10) agrees++;
        variation = Math.max(variation, Math.abs(g - v));
      }
      if (agrees >= 3 && variation > 7) out[k] = 3;
    }
  }
  return out;
}

// Local spatial bins protect *interiors* as well as walls. A test against
// the nearest edge alone lets trees emerge through roofs on wide buildings.
export function protectedLand() {
  type Shape = {
    rings: number[][];
    padding: number;
    kind: "parcel" | "building" | "rightOfWay";
  };
  const grid = new Map<number, Shape[]>();
  const bin = (n: number) => Math.floor(n / 16);
  function add(
    rings: number[][],
    padding = 0,
    kind: Shape["kind"] = "parcel",
  ) {
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        x0 = Math.min(x0, ring[i]);
        x1 = Math.max(x1, ring[i]);
        z0 = Math.min(z0, ring[i + 1]);
        z1 = Math.max(z1, ring[i + 1]);
      }
    }
    const shape = { rings, padding, kind };
    for (
      let x = Math.max(-12, bin(x0 - padding));
      x <= Math.min(11, bin(x1 + padding));
      x++
    )
      for (
        let z = Math.max(-12, bin(z0 - padding));
        z <= Math.min(11, bin(z1 + padding));
        z++
      ) {
        const k = x * 32 + z;
        let cell = grid.get(k);
        if (!cell) grid.set(k, (cell = []));
        cell.push(shape);
      }
  }
  function contains(
    x: number,
    z: number,
    mapped = false,
    exactOutline = false,
  ) {
    const cell = grid.get(bin(x) * 32 + bin(z));
    if (!cell) return false;
    for (const { rings, padding: buffer, kind } of cell) {
      // A PLATEAU road envelope can include pavement and planted medians.
      // Only for mapped trees/equipment outside traffic lanes. A tree
      // needs the full canopy buffer. A surveyed cabinet checks the actual
      // outline at <= 25 cm intervals and keeps a separate facade standoff.
      if (kind === "rightOfWay" && mapped) continue;
      const padding = mapped && exactOutline ? Math.min(buffer, 0.62) : buffer;
      let inside = false;
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const u = ring[j],
            v = ring[j + 1],
            dx = ring[i] - u,
            dz = ring[i + 1] - v;
          if (v > z !== ring[i + 1] > z && x < u + (dx * (z - v)) / dz)
            inside = !inside;
          if (padding) {
            if (within(x - u, z - v, dx, dz, padding)) return true;
          }
        }
      }
      if (inside) return true;
    }
    return false;
  }
  function within(x: number, z: number, dx: number, dz: number, r: number) {
    const t = Math.min(1, Math.max(0, (x * dx + z * dz) / (dx * dx + dz * dz || 1)));
    return (x - t * dx) ** 2 + (z - t * dz) ** 2 < r * r;
  }
  // A sparse set of photo/CHM peaks, checked only after contains() has
  // rejected building interiors and lots. Do not treat an adjacent
  // parking lot, wall or right-of-way as evidence of a building.
  function nearBuilding(x: number, z: number, r = 32) {
    for (let u = Math.max(-12, bin(x - r)); u <= Math.min(11, bin(x + r)); u++)
      for (let v = Math.max(-12, bin(z - r)); v <= Math.min(11, bin(z + r)); v++) {
        const cell = grid.get(u * 32 + v);
        if (!cell) continue;
        for (const shape of cell) {
          if (shape.kind !== "building") continue;
          for (const ring of shape.rings) {
            for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
              const a = ring[j], b = ring[j + 1];
              if (within(x - a, z - b, ring[i] - a, ring[i + 1] - b, r)) return true;
            }
          }
        }
      }
    return false;
  }
  return { add, contains, nearBuilding };
}
