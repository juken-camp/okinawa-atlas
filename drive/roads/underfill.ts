import { dressWalkBanks } from "./walk-bank.ts";
import { dressBanks } from "./approach-banks.ts";
import type { BufferGeometry } from "three";
import type { Details } from "./details.ts";

type Height = (x: number, z: number) => number;

// A side road can be flat at the original ground level but sit above
// the trimmed hill of a neighbouring approach. Mark only those parts
// of the 306 m detail window crossed by an actual cut.
function footprint(paths: number[][], ox: number, oz: number) {
  const side = 48,
    mask = new Uint8Array(side * side);
  const cell = (x: number, c: number) => Math.floor((x - c) * 8) + side / 2;
  for (const line of paths)
    for (let i = 4; i < line.length; i += 4) {
      if (!line[i + 3]) continue;
      const half = (line[i + 3] * 0.5 + 8) / 69;
      const x = cell(Math.min(line[i], line[i - 4]) - half, ox),
        z = cell(Math.min(line[i + 1], line[i - 3]) - half, oz);
      const X = Math.min(
          side - 1,
          cell(Math.max(line[i], line[i - 4]) + half, ox),
        ),
        Z = Math.min(
          side - 1,
          cell(Math.max(line[i + 1], line[i - 3]) + half, oz),
        );
      if (x > X || z > Z || X < 0 || Z < 0) continue;
      for (let j = Math.max(0, z); j <= Z; j++)
        mask.fill(1, j * side + Math.max(0, x), j * side + X + 1);
    }
  return (x: number, z: number) => mask[cell(z, oz) * side + cell(x, ox)] === 1;
}

// The foreground ribbon has a continuous foundation of its own. The
// other carriageway and graded driveways have just a triangle surface.
// Carry their exact final tessellation (including relaxed crossfall)
// through to the exposed rim, and close it below the coarse soil mesh.
export function underfill(
  batch: Details,
  mesh: BufferGeometry | undefined,
  height: Height,
  cuts: number[][] = [],
  water?: Height,
) {
  const fills = (mesh?.userData.fillRanges ?? []) as number[];
  const roof = mesh?.userData.boreRoof as
    | { spans: number[]; cap: Set<number> }
    | undefined;
  const spans = roof ? fills.concat(roof.spans) : fills;
  const faces = mesh?.userData.groundFaces as number[] | undefined;
  if ((!spans.length && !faces?.length) || !mesh?.index) return 0;
  const pos = mesh.attributes.position;
  const ids = mesh.index;
  const map = new Map<number, number>();
  const depths = new Map<number, number>();
  const ends = new Map<number, [number, number]>();
  let count = 0;
  function drop(i: number) {
    let d = depths.get(i);
    if (d === undefined) {
      d = (pos.getY(i) - height(pos.getX(i), pos.getZ(i))) * 69;
      depths.set(i, d);
    }
    return d;
  }
  function top(i: number) {
    let index = map.get(i);
    if (index === undefined) {
      index = batch.position.length / 3;
      batch.vertex(
        (pos.getX(i) - batch.ox) * 69,
        pos.getY(i) * 69 - 0.059,
        (pos.getZ(i) - batch.oz) * 69,
        0x5d5d56,
      );
      map.set(i, index);
    }
    return index;
  }
  function edge(a: number, b: number) {
    const key = Math.min(a, b) * 2 ** 26 + Math.max(a, b);
    if (!ends.delete(key)) ends.set(key, [a, b]);
  }
  for (let j = 0; j < spans.length; j += 2)
    for (let k = spans[j]; k < spans[j + 1]; k += 3) {
      const a = ids.getX(k),
        b = ids.getX(k + 1),
        c = ids.getX(k + 2);
      const hi = Math.max(drop(a), drop(b), drop(c)),
        lo = Math.min(drop(a), drop(b), drop(c));
      // A driveway follows the bank at one end and can run through a
      // cut at the other. An original ground above it is not support.
      // The viewed corridor is already cut through unmodified ground.
      // Always close the underside while the chambers overlap.
      if (
        hi < 0.095 &&
        (lo > 0.04 || hi < -0.32) &&
        !roof?.cap.has(a) &&
        !roof?.cap.has(b) &&
        !roof?.cap.has(c)
      )
        continue;
      batch.faces.push(top(a), top(b), top(c));
      edge(a, b);
      edge(b, c);
      edge(c, a);
      count++;
    }
  // Split the side normals from the top. A pale aggregate lip receives
  // daylight over the darker, more weathered foot of the wall.
  function wall(i: number) {
    const x = (pos.getX(i) - batch.ox) * 69,
      z = (pos.getZ(i) - batch.oz) * 69;
    const y = pos.getY(i) * 69;
    const j = batch.position.length / 3;
    batch.vertex(x, y - 0.033, z, 0x65625a);
    batch.vertex(x, y - 0.16, z, 0x9a9480);
    const depth = roof?.cap.has(i) ? 0.4 : Math.max(0.4, drop(i) + 0.38);
    batch.vertex(x, y - depth, z, 0x605e4c);
    return j;
  }
  for (const [a, b] of ends.values()) {
    const first = wall(a);
    batch.strip(first, wall(b), 3);
    if (
      !roof?.cap.has(a) &&
      !roof?.cap.has(b) &&
      Math.max(drop(a), drop(b)) > 1.2 &&
      Math.min(drop(a), drop(b)) > 0.05
    )
      batch.fillWalls.push(first);
  }
  if (mesh.userData.approachBanks) dressBanks(batch, mesh);
  if (mesh.userData.walkBeds) dressWalkBanks(batch, mesh.userData.walkBeds);
  if (!faces?.length) return count;
  ends.clear();
  // At a cutting the unmodified hill is ABOVE the street, but the cut
  // lies below it. Do not stretch a skirt from the original terrain.
  // Only the near part of the detail batch needs the extra triangles.
  const cx = batch.ox + 0.5,
    cz = batch.oz + 0.5;
  const shell = mesh.userData.shellFaces as Set<number> | undefined;
  const dryLinks = mesh.userData.dryLinks as Set<number> | undefined;
  const pins = mesh.userData.approachPins as Set<number> | undefined;
  let nearCut: ReturnType<typeof footprint> | undefined;
  for (const face of faces) {
    const approach = face < 0,
      k = approach ? ~face : face;
    const a = ids.getX(k),
      b = ids.getX(k + 1),
      c = ids.getX(k + 2);
    // The batch origin snaps by 69 m. Keep a confirmed dry seat
    // intact when that snap would cull just its last triangle.
    if (
      (pos.getX(a) - cx) ** 2 + (pos.getZ(a) - cz) ** 2 > (153 / 69) ** 2 &&
      !mesh.userData.bearingFaces?.has(k)
    )
      continue;
    const lo = Math.min(drop(a), drop(b), drop(c));
    const hi = Math.max(drop(a), drop(b), drop(c));
    // A shared bridge-end pin is eligible only when the original land
    // actually reaches that end. A high free vertex on land must not
    // disqualify a seated pin. Never close a separate elevated level.
    if (
      // On a confirmed dry continuation between the same two pavements
      // a coarsened coastal cell can miss the whole approach. The faces
      // still have to lie completely above dry land, never over water.
      (hi > 4.5 &&
        // Only the terminal, ground-level continuation between a
        // verified bearing and the trip end may exceed the DEM guard.
        !mesh.userData.bearingFaces?.has(k) &&
        !(
          hi < 11 &&
          lo > 0.45 &&
          dryLinks?.has(k) &&
          [a, b, c].every((i) => pos.getY(i) * 69 - drop(i) > 0.65)
        )) ||
      (approach &&
        (lo < -2.5 ||
          (hi > 0.32 &&
            (!pins || [a, b, c].some((i) => pins.has(i) && drop(i) > 0.32)))))
    )
      continue;
    // Plain asphalt follows the terrain at 6.55 cm. Skip unmodified,
    // level sheets where the cut cannot expose a significant rim.
    if (
      lo > 0.04 &&
      hi < 0.09 &&
      Math.max(pos.getY(a), pos.getY(b), pos.getY(c)) -
        Math.min(pos.getY(a), pos.getY(b), pos.getY(c)) <
        0.00095 &&
      !(nearCut ??= footprint(cuts, cx, cz))(
        (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3,
        (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3,
      )
    )
      continue;
    batch.faces.push(top(a), top(b), top(c));
    if (shell?.has(k)) {
      count++;
      continue;
    }
    edge(a, b);
    edge(b, c);
    edge(c, a);
    count++;
  }
  // Reuse the edge vertices but leave their normals split from the top.
  map.clear();
  function foundation(i: number) {
    const old = map.get(i);
    if (old !== undefined) return old;
    const x = (pos.getX(i) - batch.ox) * 69,
      z = (pos.getZ(i) - batch.oz) * 69;
    const y = pos.getY(i) * 69;
    const n = batch.position.length / 3;
    // Meet the slab exactly. Even a 3 mm stand-off left a dark slit
    // when looking up the edge of a climbing street. The 1.32 m return
    // covers the 24.5 cm cut plus crossfall over a fine grid diagonal.
    batch.vertex(x, y, z, 0x93907f);
    // A water cut can reach the corner of an adjoining 3.45 m cell.
    // Double the return in this strip, stopping below mean sea level
    // on low land. Only ground faces enter this loop, never a span.
    const d = water?.(pos.getX(i), pos.getZ(i)) ?? -Infinity;
    const base =
      d >= -13 && d <= 2.5 ? Math.max(1.32, Math.min(y + 0.19, 2.64)) : 1.32;
    batch.vertex(x, y - Math.max(base, drop(i) + 0.38), z, 0x535548);
    map.set(i, n);
    return n;
  }
  for (const [a, b] of ends.values())
    batch.strip(foundation(a), foundation(b), 2);
  return count;
}
