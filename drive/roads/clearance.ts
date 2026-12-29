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
    return 2.94;
  const height = 4.1 + ((seed >>> 13) % 50) * 0.123;
  const base = [0.036, 0.12, 0.09][seed % 3];
  return Math.max(
    2.94,
    (height * (0.45 + (seed % 11) * 0.011)) / (1 - 2 * base) + 0.08,
  );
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
};
export function clearance(
  samples: Station[],
  walk: boolean,
  near: Graph["nearLane"],
  bank?: (x: number, z: number) => boolean,
  cut?: (s: Station) => boolean,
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
    list.push({
      x,
      z,
      bore,
      cut: !bore && !!cut?.(s),
      travel: Math.abs(s.offset) + (walk ? 0.48 : 1.04),
    });
  }
  return (a: number, b: number, r: number) => {
    if (near(a, b, r)) return true;
    const vegetation = r >= 1 && r < 2;
    if (!vegetation && !tunnel) return false;
    if (vegetation && bank?.(a, b)) return true;
    const x = a * 69,
      z = b * 69,
      id = cell(x, z);
    const radius = vegetation ? foliage(x, z) : r;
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
        }
      }
    // Between the 10.35 m bed and its 16.56 m toe, a high cut can
    // climb several metres between two adjacent 3.45 m soil samples.
    // Keep decorative roots off that face including one half-cell.
    return steep && nearest > 8.5 ** 2;
  };
}
