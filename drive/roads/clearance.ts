import { BRIDGE } from "../street-profile.ts";
import type { Station } from "./openings.ts";
import type { Graph } from "./network.ts";

// The scenery API passes a root radius, not the extent of the textured
// planes. Only the plants in wild.ts use this intermediate size class.
// The primary planting lattice is world-anchored. Match its jitter and
// height envelope without loading land cover, allocating trees, or changing
// its random sequence. Secondary low clumps reach at most 2.9 m.
// Keep this small adapter in sync if the plant atlas or spacing changes.
function foliage(x: number, z: number) {
  const i = Math.floor((x + 0.001) / 6),
    j = Math.floor((z + 0.001) / 6);
  const seed = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0;
  if (
    Math.abs(x - i * 6 - ((seed >>> 9) % 49) * 0.1) > 0.01 ||
    Math.abs(z - j * 6 - ((seed >>> 22) % 49) * 0.1) > 0.01
  )
    return;
  const height = 4.1 + ((seed >>> 13) % 50) * 0.123;
  const base = [0.036, 0.12, 0.09][seed % 3];
  const radius =
    (height * (0.45 + (seed % 11) * 0.011)) / (1 - 2 * base) + 0.08;
  return { height, radius, twist: seed % 997 };
}

// The same XY on a different level must not reserve surface space. Include
// the liner only where this route actually travels through the bore. For
// ordinary roads protect the moving eye/body too, including a side walk.
// Bounds in scene metres. A 21 m cell covers a half carriageway + lining +
// corner of the largest canopy. Store each station just once.
const cell = (x: number, z: number) =>
  Math.floor(x / 21) * 65536 + Math.floor(z / 21);
type Space = {
  x: number;
  z: number;
  bore: number;
  travel: number;
  cut: boolean;
  floor: number;
  pathX: number;
  pathZ: number;
};
export function clearance(
  samples: Station[],
  walk: boolean,
  near: Graph["nearLane"],
  bank?: (x: number, z: number) => boolean,
  levels?: {
    ground: (x: number, z: number) => number;
    deck: (s: Station) => number;
  },
  posts?: [number, number][],
) {
  const cells = new Map<number, Space[]>();
  let tunnel = false;
  for (const s of samples) {
    const x = s.x * 69,
      z = s.z * 69,
      k = cell(x, z);
    let list = cells.get(k);
    if (!list) cells.set(k, (list = []));
    const bore = (s.link?.kind ?? 0) > 10 ? s.width * 0.5 + 0.87 : 0;
    if (bore) tunnel = true;
    const floor = levels?.deck(s) ?? 0;
    list.push({
      x,
      z,
      bore,
      cut: !bore && !!levels && (levels.ground(s.x, s.z) - floor) * 69 > 1.8,
      floor: floor * 69,
      pathX: x + s.dz * s.offset,
      pathZ: z - s.dx * s.offset,
      travel: Math.abs(s.offset) + (walk ? 0.48 : 1.04),
    });
  }
  return (a: number, b: number, r: number) => {
    if (near(a, b, r)) return true;
    // Plot walls use this radius too. Match only a reserved pole base,
    // with tolerance for the host's origin shift and unit conversion.
    if (r === 0.4 && posts?.length)
      for (const [x, z] of posts)
        if (Math.abs(a * 69 - x) < 1e-6 && Math.abs(b * 69 - z) < 1e-6)
          return true;
    const vegetation = r >= 1 && r < 2;
    if (!vegetation && !tunnel) return false;
    if (vegetation && bank?.(a, b)) return true;
    const x = a * 69,
      z = b * 69,
      id = cell(x, z);
    const crown = vegetation ? foliage(x, z) : undefined;
    const radius = vegetation ? Math.max(2.94, crown?.radius ?? 0) : r;
    let root: number | undefined;
    // A nearby flyover can clear the trunk but intersect the crown.
    // Keep the original root test for street furniture and low verges.
    if (vegetation && near(a, b, radius, (e) => !!(e.bits & BRIDGE)))
      return true;
    let nearest = 18.5 ** 2,
      steep = false;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const group = cells.get(id + i * 65536 + j);
        if (!group) continue;
        for (const s of group) {
          if (!s.bore && !vegetation) continue;
          const d2 = (s.x - x) ** 2 + (s.z - z) ** 2;
          if (vegetation && d2 < nearest) {
            nearest = d2;
            steep = s.cut;
          }
          const reach = s.bore
            ? s.bore + radius * (vegetation && radius > 2.94 ? Math.SQRT2 : 1)
            : s.travel + radius;
          // Cover the worst half-step between samples, including at a mouth.
          if (d2 < reach * reach + 0.81) return true;
          // The top face of the canopy is a slightly tilted square.
          // On a raised road its corners can meet the traveller even
          // when every vertical card clears the path. Keep trees below
          // or above the swept body, and don't enlarge its root disc.
          if (
            !s.bore &&
            crown &&
            levels &&
            d2 < (s.travel + crown.radius * Math.SQRT2) ** 2 + 0.81
          ) {
            root ??= levels.ground(a, b) * 69;
            const dh = root + crown.height * 0.7 - s.floor;
            const margin = crown.radius * 0.12 + 0.15;
            if (dh < -margin || dh > 1.86 + margin) continue;
            const cos = Math.cos(crown.twist),
              sin = Math.sin(crown.twist);
            const dx = s.pathX - x,
              dz = s.pathZ - z;
            const u = Math.max(0, Math.abs(cos * dx + sin * dz) - crown.radius);
            const v = Math.max(0, Math.abs(cos * dz - sin * dx) - crown.radius);
            if (u * u + v * v < (walk ? 0.48 : 1.04) ** 2 + 0.81) return true;
          }
        }
      }
    // Between the 10.35 m bed and its 16.56 m toe, a high cut can
    // climb several metres between two adjacent 3.45 m soil samples.
    // Keep decorative roots off that face including one half-cell.
    return steep && nearest > 8.5 ** 2;
  };
}
