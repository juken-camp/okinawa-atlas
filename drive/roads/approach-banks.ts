import type { BufferGeometry } from "three";
import { BRIDGE } from "../street-profile.ts";
import {
  distanceSquared,
  otherEnd,
  type Link,
  type Graph,
  type Node,
} from "./network.ts";
import type { Details } from "./details.ts";

type Height = (x: number, z: number) => number;
type Ranges = Map<Link, [number, number] | undefined>;
type Row = { i: number; dx: number; dz: number; toe: number };
type Point = { i: number; x: number; z: number; y: number; s: number };

// Only the isolated ground links marked by landward, in bridge-to-land
// order. Extract the actual two rims after the grade and adaptive split.
export function approachBanks(
  mesh: BufferGeometry,
  ranges: Ranges,
  height: Height,
  graph: Graph,
  walls: number[][],
  paths?: Graph,
  sea?: Height,
) {
  const { position: p, carriage: c } = mesh.attributes;
  const rims: Point[][] = [[], []];
  let at: Node | undefined;
  for (const [e, range] of ranges) {
    if (
      !range ||
      !mesh.index ||
      e.bits & BRIDGE ||
      e.fill ||
      e.structure ||
      e.detail?.layer
    )
      return;
    at ??= [e.a, e.b].find((n) => n.links.some((q) => (q.bits & BRIDGE) !== 0));
    if (!at || (at !== e.a && at !== e.b)) return;
    const direction = e.a === at ? 1 : -1;
    const ids = new Set<number>();
    for (let k = range[0]; k < range[1]; k++) ids.add(mesh.index.getX(k));
    const ordered = [...ids].sort(
      (u, v) => direction * (c.getY(u) - c.getY(v)),
    );
    for (const i of ordered) {
      if (Math.abs(c.getX(i)) !== c.getZ(i)) continue;
      const rim = rims[c.getX(i) * direction > 0 ? 0 : 1];
      const q = rim.at(-1),
        x = p.getX(i),
        z = p.getZ(i),
        y = p.getY(i) * 69;
      const gap = q ? Math.hypot(x - q.x, z - q.z) * 69 : 0;
      if (q && gap === 0) {
        if (Math.abs(q.y - y) > 0.1) return;
        if (y < q.y) {
          q.i = i;
          q.y = y;
        }
      } else {
        if (gap > 8) return;
        rim.push({ i, x, z, y, s: (q?.s ?? 0) + gap });
      }
    }
    at = otherEnd(e, at);
  }

  // Enclose each quad in a disk. Keep the original wall wherever a
  // complete side lacks clearance from a line, a wall or the sea.
  // A broad road can cross a toe from outside the nearest graph cell.
  // In this rare case check the complete local graph, including paths.
  function blocked(g: Graph, x: number, z: number, r: number) {
    for (const e of g.links.values()) {
      if (
        !ranges.has(e) &&
        distanceSquared(x, z, e) < (r + e.width / 2 + 1) ** 2
      )
        return true;
    }
    return false;
  }
  function clear(a: Point, b: Point, u: Row, v: Row) {
    const x = (a.x + b.x) * 0.5 + (u.dx + v.dx) / (4 * 69);
    const z = (a.z + b.z) * 0.5 + (u.dz + v.dz) / (4 * 69);
    const ax = (a.x - x) * 69,
      az = (a.z - z) * 69,
      bx = (b.x - x) * 69,
      bz = (b.z - z) * 69;
    const r =
      1.4 +
      Math.max(
        Math.hypot(ax, az),
        Math.hypot(bx, bz),
        Math.hypot(ax + u.dx, az + u.dz),
        Math.hypot(bx + v.dx, bz + v.dz),
      );
    if (
      !(
        r < 10 &&
        height(x, z) * 69 > 10 &&
        (sea?.(x, z) ?? -Infinity) < -r - 1.5
      )
    )
      return false;
    if (blocked(graph, x, z, r) || (paths && blocked(paths, x, z, r)))
      return false;
    for (const line of walls)
      for (let k = 0; k < line.length; k += 4) {
        const l = line[k] - x,
          h = line[k + 1] - z,
          L = line[k + 2] - x,
          H = line[k + 3] - z;
        if (
          Math.min(l, L) <= r / 69 &&
          Math.max(l, L) >= -r / 69 &&
          Math.min(h, H) <= r / 69 &&
          Math.max(h, H) >= -r / 69
        )
          return false;
      }
    // Reject a hard turn which would fold one toe onto the other.
    const dx = bx - ax,
      dz = bz - az;
    return (
      (dx + v.dx - u.dx) * dx + (dz + v.dz - u.dz) * dz >
      0.35 * (dx * dx + dz * dz)
    );
  }

  function side(rim: Point[], sign: number) {
    const length = rim.at(-1)?.s ?? 0;
    if (length < 32) return;
    const rows: Row[] = [];
    // Leave the bridge collar intact. Taper before both ends and
    // limit the run to the immediate dry ground along the road.
    const first = rim.findIndex((p) => p.s > 9) - 1;
    const last = rim.findIndex((p) => p.s >= length - 9);
    if (first < 1 || last >= rim.length - 1 || last - first < 3) return;
    for (let j = first; j <= last; j++) {
      const q = rim[j],
        left = rim[j - 1],
        right = rim[j + 1];
      const dx = right.x - left.x,
        dz = right.z - left.z;
      const drop = q.y - height(q.x, q.z) * 69;
      if (!(drop > 0.55 && drop < 16)) return;
      const run =
        j === first || j === last
          ? 0
          : Math.min(
              9,
              drop * 1.22,
              (q.s - 9) * 0.95,
              (length - q.s - 9) * 0.95,
            );
      if (j !== first && j !== last && run < 0.15) return;
      const k = (sign * (run || -0.08)) / Math.hypot(dx, dz);
      const x = -dz * k,
        z = dx * k;
      const soil = height(q.x + x / 69, q.z + z / 69) * 69;
      if (
        !(
          soil > 10 &&
          q.y - soil > 0.35 &&
          q.y - soil < 17 &&
          (sea?.(q.x + x / 69, q.z + z / 69) ?? -Infinity) < -2.5
        )
      )
        return;
      const row = { i: q.i, dx: x, dz: z, toe: soil - 0.4 };
      if (rows.length && !clear(left, q, rows[rows.length - 1], row)) return;
      rows.push(row);
    }
    return rows;
  }
  const result = [side(rims[0], -1), side(rims[1], 1)].filter(Boolean);
  if (result.length) mesh.userData.approachBanks = result;
}

// The original closed support stays below. Return the two short ends
// inside it. Gravel and soil share the existing material and draw call.
export function dressBanks(batch: Details, mesh: BufferGeometry) {
  const p = mesh.attributes.position;
  for (const rows of mesh.userData.approachBanks as Row[][]) {
    const first = batch.position.length / 3;
    let previous = -1;
    for (let j = 0; j < rows.length; j++) {
      const { i, dx, dz, toe } = rows[j];
      const x = (p.getX(i) - batch.ox) * 69,
        z = (p.getZ(i) - batch.oz) * 69,
        y = p.getY(i) * 69;
      const edge = j === 0 || j === rows.length - 1;
      const k = batch.position.length / 3;
      const inner = edge ? 1 : -0.08 / Math.hypot(dx, dz);
      const knee = edge ? 1 : 0.44;
      batch.vertex(x + dx * inner, y - 0.16, z + dz * inner, 0x514d44);
      batch.vertex(
        x + dx * knee,
        y - 0.39 * (y - toe),
        z + dz * knee,
        0x867e64,
      );
      batch.vertex(x + dx, toe, z + dz, 0x656143);
      if (previous >= 0) batch.strip(previous, k, 3);
      previous = k;
    }
    (batch.approachSlopes ??= []).push([first, batch.position.length / 3]);
  }
}
