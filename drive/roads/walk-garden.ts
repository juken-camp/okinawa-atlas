import { MathUtils, type BufferGeometry, type Vector3 } from "three";
import {
  BRIDGE,
  LIT,
  NO_WALK,
  SIDEWALK,
  UNPAVED,
  vergePlan,
} from "../street-profile.ts";

const cell = (x: number, z: number) =>
  Math.floor(x / 6) * 65536 + Math.floor(z / 6);
type Step = { x: number; z: number; y: number };

// Low forks of the illustrative tree and kokusai/tree rotations. Inward
// reach at head height for a neutral scale, its variation in props.ts,
// and the position of the fork along the road, in metres.
const forks = [
  [1.11, 0.13, -0.94],
  [1.31, 0.13, -0.61],
  [1.62, 0.11, -0.75],
  [1.37, 0.09, -0.27],
  [1.7, 0.06, -0.3],
  [1.51, 0.06, 0.15],
];

function lowFork(i: number, seed: number, w: number, bits: number) {
  if (bits & (BRIDGE | UNPAVED | NO_WALK) || (w < 4.5 && !(bits & SIDEWALK)))
    return;
  // scenery.ts omits side +1 when walking. A shared slot must never
  // suppress a lamp or bed if the host classifies this verge differently.
  const k = (i * 113 + 341 + seed - 2) % 17;
  if (k % 3 !== 0) return;
  const city = vergePlan("urban", bits, w, -1, i, seed);
  const park = vergePlan("park", bits, w, -1, i, seed);
  if (city.light || city.bed || park.light || park.bed) return;
  if (city.tree || park.tree) return forks[k / 3];
}

// A decorative service pole has a base radius of at most 19 cm.
// Match the mapped-support clearance (27 cm body, 13 cm spare),
// accounting for the half-step between the existing samples.
function blocksPost(
  body: Map<number, Step[]>,
  x: number,
  z: number,
  y: number,
) {
  const id = cell(x, z);
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++) {
      const near = body.get(id + a * 65536 + b);
      if (!near) continue;
      for (const s of near)
        if (
          s.y + 1.81 >= y - 0.29 &&
          s.y <= y + 9.91 &&
          (x - s.x) ** 2 + (z - s.z) ** 2 < 0.59 ** 2 + 0.25 ** 2
        )
          return true;
    }
  return false;
}

// The scenery exclusion set is read on a separate two-metre lattice.
// In a walking trip the host already leaves the left side free, but the
// mapped pavement can be on the right. Reserve only slots a pedestrian
// can actually reach. This is separate from graph mouths, paint and tags.
export function reserveFootpath(
  g: BufferGeometry,
  at: (t: number) => Vector3,
  length: number,
  focus: number,
  excluded: Set<number>,
) {
  const { look, deck, under, tags } = g.userData;
  const { roadWidth, offsetM } = g.attributes;
  const count = roadWidth.count / 2 - 1;
  if (!look || !count || length <= 0) return;
  const body = new Map<number, Step[]>();
  // Include the path through a return bend, even if the trunk appears
  // on a different edge. Use the same interpolated eye as tour.ts.
  const begin = Math.max(0, Math.floor(focus - 471));
  const end = Math.min(length, Math.ceil(focus + 621));
  for (let s = begin; s <= end; s += 0.5) {
    const t = s / length,
      i = t * count;
    const p = at(t),
      v = at(t + look)
        .sub(at(t - 0.55 * look))
        .normalize();
    const side = MathUtils.lerp(
      offsetM.getX(2 * Math.floor(i)),
      offsetM.getX(2 * Math.ceil(i)),
      i % 1,
    );
    const x = p.x * 69 + v.z * side,
      z = p.z * 69 - v.x * side;
    const id = cell(x, z);
    let list = body.get(id);
    if (!list) body.set(id, (list = []));
    list.push({ x, z, y: deck(t) * 69 });
  }
  // Half-width 27 cm, with clearance for turns and half a sample.
  // On a footpath there can be three low walls spaced 1.58 m apart.
  // By a road the bed is 1.104 m further out than the lamp or tree.
  function occupied(
    x: number,
    z: number,
    y: number,
    dx: number,
    dz: number,
    side: number,
    path: boolean,
    fork?: number[],
  ) {
    const reach = fork
      ? fork[0] + fork[1] * Math.sin((x * 179 + z * 117) / 69) + 0.27
      : 0;
    const id = cell(x, z);
    for (let u = -1; u <= 1; u++)
      for (let v = -1; v <= 1; v++) {
        const list = body.get(id + u * 65536 + v);
        if (!list) continue;
        for (const s of list) {
          if (s.y + 1.81 < y || s.y > y + 7) continue;
          const a = s.x - x,
            b = s.z - z;
          const across = (a * dz - b * dx) * side;
          const along = Math.abs(a * dx + b * dz);
          if (path) {
            if (Math.abs(across) <= 1.13 && along <= 2.89) return true;
          } else {
            if (Math.abs(across) <= 1.05 && along <= 1.12) return true;
            // Body length, a half-step and up to 40 cm of variation.
            if (
              fork &&
              across < 0 &&
              -across <= reach &&
              Math.abs(a * dx + b * dz - fork[2]) <= 0.9 &&
              s.y + 1.81 >= y + 1.17 &&
              s.y + 0.14 <= y + 1.81
            )
              return true;
            if (
              Math.abs(across - 1.104) <= 0.96 &&
              along <= 1.44 &&
              s.y - y < 1.1
            )
              return true;
          }
        }
      }
    return false;
  }
  const posts: [number, number][] = [];
  const start = at(0);
  const seed = Math.abs(
    (Math.round(start.x * 69) * 17) ^ Math.round(start.z * 69),
  );
  const first = Math.ceil(Math.max(0, focus - 260) / 2);
  const last = Math.floor(Math.min(length, focus + 360) / 2);
  for (let i = first; i <= last; i++) {
    const t = (i * 2) / length,
      j = Math.round(t * count);
    if (under[j]) continue;
    const w = roadWidth.getX(j * 2),
      bits = tags[j] || 0;
    const path = w < 2.6;
    if (
      path
        ? i % 4 !== 0 || bits & BRIDGE
        : w < 4.5 && !(bits & (LIT | SIDEWALK))
    )
      continue;
    const p = at(t);
    // Match the 32 m lattice and tangent in service-lines.ts exactly.
    // Keep only conflicting coordinates, never the whole body grid.
    if (i % 16 === 0 && w >= 4.5 && w <= 7 && !(bits & BRIDGE)) {
      const f = at(t + 1 / length)
        .sub(at(t - 1 / length))
        .normalize();
      const off = w * 0.5 + 1.21;
      const x = p.x * 69 - f.z * off,
        z = p.z * 69 + f.x * off;
      if (blocksPost(body, x, z, deck(t) * 69)) posts.push([x, z]);
    }
    const d = at((i * 2 + 2) / length).sub(p);
    if (d.lengthSq() < 1e-9) continue;
    d.normalize();
    const radius = path
      ? 0.045 * 69
      : w * 0.5 +
        (bits & (NO_WALK | UNPAVED) || (w < 4.5 && !(bits & SIDEWALK))
          ? 0.38
          : 1.43);
    for (let side = -1; side <= (path ? 1 : -1); side += 2) {
      const slot = i * 3 + side;
      if (excluded.has(slot)) continue;
      if (
        occupied(
          p.x * 69 + d.z * side * radius,
          p.z * 69 - d.x * side * radius,
          deck(t) * 69,
          d.x,
          d.z,
          side,
          path,
          path ? undefined : lowFork(i, seed, w, bits),
        )
      )
        excluded.add(slot);
    }
  }
  return posts;
}
