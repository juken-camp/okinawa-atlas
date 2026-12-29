import catalog from "./earthwork-index.json" with { type: "json" };
import { withEarthwork, type EarthworkPage } from "./earthwork-field.ts";
import { matchingPage } from "./supplement.ts";
import { MathUtils } from "three";

type Height = (x: number, z: number) => number;
type Point = { x: number; z: number };
const entries: Record<
  string,
  { area: number; bounds: number[]; sha256: string }
> = catalog;

// The raised land beside a road and its vehicles, walls and vegetation
// must all use the same datum. A distinct sampler is committed once per
// visit. Never change a live street scene if a late page arrives.
export function decodeEarthwork(
  id: string,
  packet: unknown,
): EarthworkPage | undefined {
  const spec = entries[id];
  if (
    !spec ||
    !Array.isArray(packet) ||
    (packet.length !== 4 && packet.length !== 5) ||
    packet[0] !== 1 ||
    packet[1] !== id ||
    packet[2] !== spec.area
  )
    return;
  const rows = packet[3];
  if (!Array.isArray(rows) || !rows.length || rows.length > 8192) return;
  const [left, top, right, bottom] = spec.bounds;
  const width = right - left + 1;
  const length = width * (bottom - top + 1);
  if (length < 1 || length > 2048 * 2048) return;
  // Zero is a void. A known point with no correction is still a valid
  // interpolation neighbour. Height corrections are in units of 5 cm.
  const values = new Uint8Array(length);
  let last = -1;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 3) return;
    const [z, x] = row;
    if (
      !Number.isSafeInteger(x) ||
      !Number.isSafeInteger(z) ||
      x < left ||
      x + row.length - 3 > right ||
      z < top ||
      z > bottom
    )
      return;
    let k = (z - top) * width + x - left;
    if (k <= last) return;
    for (let j = 2; j < row.length; j++) {
      const v = row[j];
      if (!Number.isSafeInteger(v) || v < 0 || v > 254) return;
      values[k++] = v + 1;
    }
    last = k - 1;
  }
  const page: EarthworkPage = (x, z) => {
    const u = x * 16 - 0.5 - left,
      v = z * 16 - 0.5 - top;
    if (u <= -1 || v <= -1 || u >= width || v >= bottom - top + 1) return 0;
    const i = Math.floor(u),
      j = Math.floor(v);
    let sum = 0,
      weight = 0;
    for (let a = i; a <= i + 1; a++) {
      if (a < 0 || a >= width) continue;
      for (let b = j; b <= j + 1; b++) {
        if (b < 0 || b > bottom - top) continue;
        const value = values[b * width + a];
        if (!value) continue;
        const w = (1 - Math.abs(u - a)) * (1 - Math.abs(v - b));
        sum += w * (value - 1);
        weight += w;
      }
    }
    if (weight <= 0.64) return 0;
    return (
      (sum * MathUtils.smoothstep(weight, 0.64, 0.86)) / (weight * 20 * 69)
    );
  };
  if (packet.length === 5) {
    const p = packet[4];
    if (
      !Array.isArray(p) ||
      p.length !== 4 ||
      p[0] !== 2 ||
      typeof p[1] !== "string" ||
      !/^[0-9a-f]{64}$/.test(p[1]) ||
      !Number.isSafeInteger(p[2]) ||
      p[2] <= 0 ||
      !Array.isArray(p[3]) ||
      !p[3].length ||
      p[3].length > 32
    )
      return;
    page.profile = { id, packet: p };
  }
  return page;
}

// Reject distant islands and entire routes outside a page before I/O.
// Use segment boxes so sparsely sampled routes can cross a page too.
function intersects(path: Point[], bounds: number[]) {
  const [a, b, c, d] = bounds;
  return path.some(({ x, z }, k) => {
    const p = path[k - 1] ?? path[k];
    return (
      Math.max(x, p.x) * 16 >= a - 24 &&
      Math.min(x, p.x) * 16 <= c + 24 &&
      Math.max(z, p.z) * 16 >= b - 24 &&
      Math.min(z, p.z) * 16 <= d + 24
    );
  });
}
async function read(id: string, signal: AbortSignal) {
  const r = await fetch("./roads/f1/" + id + ".bin", { signal });
  if (!r.ok || !r.body) return;
  const bytes = await r.arrayBuffer();
  if (
    bytes.byteLength > 65536 ||
    signal.aborted ||
    !(await matchingPage(bytes, entries[id].sha256))
  )
    return;
  const data = await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).json();
  return decodeEarthwork(id, data);
}
export function earthworkTiles(area: number, path: Point[]) {
  return Object.keys(entries).filter(
    (id) => area === entries[id].area && intersects(path, entries[id].bounds),
  );
}
export async function streetEarthwork(
  base: Height,
  area: number,
  path: Point[],
  limitMs = 650,
): Promise<Height> {
  if (path.length < 2) return base;
  const ids = earthworkTiles(area, path);
  if (!ids.length) return base;
  const controller = new AbortController();
  const deadline = performance.now() + limitMs;
  const timeout = new Promise<undefined>((resolve) =>
    controller.signal.addEventListener("abort", () => resolve(undefined), {
      once: true,
    }),
  );
  const timer = setTimeout(() => controller.abort(), limitMs);
  try {
    const pages = await Promise.race([
      Promise.all(ids.map((id) => read(id, controller.signal))),
      timeout,
    ]);
    if (!pages || pages.some((p) => !p) || performance.now() > deadline)
      return base;
    return withEarthwork(
      base,
      pages.map((page) => page!),
    );
  } catch {
    return base;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
