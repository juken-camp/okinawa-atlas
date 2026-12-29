import type { BufferGeometry } from "three";
import type { Details } from "./details.ts";

type Height = (x: number, z: number) => number;

// The foreground ribbon has a continuous foundation of its own. The
// other carriageway and graded driveways have just a triangle surface.
// Carry their exact final tessellation (including relaxed crossfall)
// through to the exposed rim, and close it below the coarse soil mesh.
export function underfill(
  batch: Details,
  mesh: BufferGeometry | undefined,
  height: Height,
) {
  const spans = mesh?.userData.fillRanges as number[] | undefined;
  if (!spans?.length || !mesh?.index) return 0;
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
      if (Math.max(drop(a), drop(b), drop(c)) < 0.095) continue;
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
    batch.vertex(x, y - Math.max(0.4, drop(i) + 0.38), z, 0x605e4c);
    return j;
  }
  for (const [a, b] of ends.values()) batch.strip(wall(a), wall(b), 3);
  return count;
}
