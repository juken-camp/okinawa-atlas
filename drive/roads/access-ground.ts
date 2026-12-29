import { MathUtils, type BufferGeometry } from "three";
import type { Details } from "./details.ts";
type Field = (x: number, z: number) => number;
type Point = {
  x: number;
  z: number;
  range: number;
  distance: number;
  level: number;
  bound: number;
  top: number;
  floor: number;
  i: number;
};
const pitch = 69 / 48;
const stride = 2048;
const { smoothstep, clamp } = MathUtils;

// Join the island of soil under a real turn-off to the through bank.
// All coordinates are on the same lattice across successive tile loads.
// Only the final approach meshes supply heights. A nearby bridge or a
// disconnected service road must never raise the entrance across it.
export function accessGround(
  batch: Details,
  mesh: BufferGeometry | undefined,
  height: Field,
  water?: Field,
) {
  const nodes = mesh?.userData.bankAccess as number[] | undefined;
  if (!nodes || !mesh?.index) return 0;
  const spans = mesh.userData.fillRanges as number[];
  const grid = new Map<number, Point>();
  const pad = 29;
  for (let k = 0; k < nodes.length; k += 2) {
    const a = nodes[k],
      b = nodes[k + 1],
      x = (a - batch.ox) * 69,
      z = (b - batch.oz) * 69;
    if (Math.abs(x - 34.5) > 206 || Math.abs(z - 34.5) > 206) continue;
    for (let j = Math.ceil((z - pad) / pitch); j <= (z + pad) / pitch; j++) {
      for (let i = Math.ceil((x - pad) / pitch); i <= (x + pad) / pitch; i++) {
        const px = i * pitch,
          pz = j * pitch;
        const dist = (px - x) ** 2 + (pz - z) ** 2;
        if (dist > pad * pad) continue;
        const key = j * stride + i;
        const prev = grid.get(key);
        if (prev) {
          prev.range = Math.min(prev.range, dist);
          continue;
        }
        grid.set(key, {
          x: px,
          z: pz,
          range: dist,
          distance: Infinity,
          level: Infinity,
          bound: Infinity,
          top: 0,
          floor: 0,
          i: -1,
        });
      }
    }
  }
  if (!grid.size) return 0;
  const pos = mesh.attributes.position,
    lane = mesh.attributes.carriage,
    ids = mesh.index;
  const reach = 7.7;
  // Distance to the actual mitred outside edge. Use both ends when
  // neighbouring arms disagree, always leaving space for asphalt.
  function edge(a: number, b: number) {
    const left = lane.getX(a),
      right = lane.getX(b);
    if (
      left * right <= 0 ||
      Math.abs(left) < lane.getZ(a) - 0.02 ||
      Math.abs(right) < lane.getZ(b) - 0.02
    )
      return;
    const x = (pos.getX(a) - batch.ox) * 69,
      z = (pos.getZ(a) - batch.oz) * 69;
    const u = (pos.getX(b) - pos.getX(a)) * 69,
      v = (pos.getZ(b) - pos.getZ(a)) * 69;
    const y = pos.getY(a) * 69,
      h = (pos.getY(b) - pos.getY(a)) * 69;
    const den = u * u + v * v;
    if (!den) return;
    const i0 = Math.ceil((x + Math.min(0, u) - reach) / pitch),
      i1 = Math.floor((x + Math.max(0, u) + reach) / pitch);
    const j0 = Math.ceil((z + Math.min(0, v) - reach) / pitch),
      j1 = Math.floor((z + Math.max(0, v) + reach) / pitch);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const p = grid.get(j * stride + i);
        if (!p) continue;
        const t = clamp(((p.x - x) * u + (p.z - z) * v) / den, 0, 1);
        const d = (p.x - x - t * u) ** 2 + (p.z - z - t * v) ** 2;
        if (d >= reach * reach) continue;
        const level = y + h * t;
        if (d < p.distance) {
          p.distance = d;
          p.level = level;
        }
        if (d < 4) p.bound = Math.min(p.bound, level);
      }
  }
  for (let i = 0; i < spans.length; i += 2)
    for (let k = spans[i]; k < spans[i + 1]; k += 3) {
      const a = ids.getX(k),
        b = ids.getX(k + 1),
        c = ids.getX(k + 2);
      edge(a, b);
      edge(b, c);
      edge(c, a);
    }
  for (const p of grid.values()) {
    const x = batch.ox + p.x / 69,
      z = batch.oz + p.z / 69;
    const raw = height(x, z) * 69;
    p.floor = raw - 0.35;
    const shelf = Math.min(p.level, p.bound) - 0.17;
    p.top = p.floor;
    if (p.distance === Infinity) continue;
    const shallow = shelf < raw + 0.15;
    if (shallow && !batch.walkLandings.length) continue;
    const dry = water ? smoothstep(-water(x, z), 0.25, 2.8) : 1;
    const factor =
      dry *
      (1 - smoothstep(Math.sqrt(p.range), 17.8, 26.6)) *
      (1 - smoothstep(Math.sqrt(p.distance), 2.35, 7.35));
    if (!shallow) p.top += factor * (shelf - p.floor);
    // A driveway on the low side of the bank can pull the soil well
    // below the end of the slab. Keep the fork in the road open. Only
    // support a ramp that ended on the matching painted road edge.
    for (const r of batch.walkLandings) {
      const dx = p.x - r.x,
        dz = p.z - r.z;
      const along = dx * r.dx + dz * r.dz;
      const lateral = Math.abs(dx * r.dz - dz * r.dx);
      // Continue 2 m into the existing bank. On shallow cuts the soil
      // is already close, so blend farther across the verges. On a high
      // bank leave room for the lower road and its embankment.
      const d = Math.hypot(lateral, Math.max(0, -along - 2, along - r.run));
      if (d >= 5.4) continue;
      const close = 1 - smoothstep(shelf - raw, 0.2, 1.5);
      const blend = 1 - smoothstep(d, 1.7 + 0.85 * close, 4.8 + 0.6 * close);
      const h = MathUtils.lerp(r.from, r.to, clamp(along / r.run, 0, 1));
      // Aim for a 14 cm return below the slabs. The neighbouring road
      // limits the lift near its edges. Relax the limit by at most the
      // height of a kerb one cell farther down the slope.
      const limit =
        p.bound - 0.08 + 0.24 * smoothstep(Math.sqrt(p.distance), 0.4, 1.7);
      const target = Math.min(limit, h - 0.14);
      p.top += blend * dry * Math.max(0, target - p.top);
    }
  }
  function vertex(p: Point) {
    if (p.i >= 0) return p.i;
    p.i = batch.position.length / 3;
    batch.vertex(p.x, p.top, p.z, 0x827760);
    batch.aprons.push(
      p.i,
      0.08 + 0.63 * smoothstep(Math.sqrt(p.distance), 0.12, 4.5),
    );
    return p.i;
  }
  let count = 0;
  for (const [k, a] of grid) {
    const b = grid.get(k + 1),
      c = grid.get(k + stride),
      d = grid.get(k + stride + 1);
    if (!b || !c || !d) continue;
    if (
      a.top === a.floor &&
      b.top === b.floor &&
      c.top === c.floor &&
      d.top === d.floor
    )
      continue;
    batch.faces.push(
      vertex(a),
      vertex(c),
      vertex(b),
      vertex(b),
      vertex(c),
      vertex(d),
    );
    count += 2;
  }
  return count;
}
