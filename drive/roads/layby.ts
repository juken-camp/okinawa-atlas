import { MathUtils, type BufferGeometry } from "three";
import { roadSpan } from "../street-profile.ts";
type Normal = { x: number; z: number; nx: number; nz: number };
type Edge = {
  x: number;
  z: number;
  dx: number;
  dz: number;
  y: number;
  dy: number;
  length: number;
  carried: boolean;
};

// Only drawn, ground-bearing asphalt can hold up the *outside* of the
// bank walk. Collect the final outer edges after mitres and grade fitting.
// Do not infer a junction or borrow a deck from a crossing structure.
export function laybyEdges(
  mesh: BufferGeometry,
  earthwork?: (x: number, z: number) => number,
) {
  const { position, carriage } = mesh.attributes;
  const ids = mesh.index;
  if (!ids || !carriage || !position) return;
  const edges: Edge[] = [];
  function add(a: number, b: number, carried: boolean) {
    const u = carriage.getX(a),
      v = carriage.getX(b);
    if (
      u * v <= 0 ||
      Math.abs(u) < carriage.getZ(a) - 0.02 ||
      Math.abs(v) < carriage.getZ(b) - 0.02
    )
      return;
    const x = position.getX(a),
      z = position.getZ(a);
    const dx = (position.getX(b) - x) * 69,
      dz = (position.getZ(b) - z) * 69;
    const y = position.getY(a) * 69,
      dy = position.getY(b) * 69 - y;
    const length = Math.hypot(dx, dz);
    if (length < 0.001 || Math.abs(dy) > 0.21 * length) return;
    edges.push({ x, z, dx, dz, y, dy, length, carried });
  }
  function face(k: number, carried = false) {
    if (k < 0) return;
    const a = ids!.getX(k),
      b = ids!.getX(k + 1),
      c = ids!.getX(k + 2);
    add(a, b, carried);
    add(b, c, carried);
    add(c, a, carried);
  }
  const ranges = mesh.userData.fillRanges as number[] | undefined;
  if (ranges)
    for (let i = 0; i < ranges.length; i += 2)
      for (let j = ranges[i]; j < ranges[i + 1]; j += 3) face(j, true);
  const faces = mesh.userData.groundFaces as number[] | undefined;
  if (faces) for (const k of faces) face(k);
  if (!edges.length) return;

  return (s: Normal, level: number, dry: number) => {
    if (dry < 1.5) return;
    let closest = Math.min(dry - 0.65, roadSpan),
      rise = 0,
      aligned = 0,
      bank = false;
    for (const e of edges) {
      const dx = (e.x - s.x) * 69,
        dz = (e.z - s.z) * 69;
      if (Math.max(Math.abs(dx), Math.abs(dz)) > e.length + closest) continue;
      const den = s.nx * e.dz - s.nz * e.dx;
      if (Math.abs(den) < 0.00001) continue;
      const t = (s.nz * dx - s.nx * dz) / den;
      if (t < 0 || t > 1) continue;
      const width = dx * s.nx + dz * s.nz + t * (e.dx * s.nx + e.dz * s.nz);
      if (width <= 0.01 || width >= closest) continue;
      closest = width;
      rise = e.y + t * e.dy - level;
      aligned = Math.abs(den) / e.length;
      bank = e.carried;
    }
    if (aligned < 0.78 || closest < 1.35) return;
    // Ordinary streets must be close and at grade. On a descending
    // turn-off already supported by this embankment, the shoulder can
    // follow the gentler batter as the two edges diverge.
    // The shared terrain can already carry part of the same road.
    // Then it may have no additional fill on this individual segment.
    if (!bank && earthwork && rise < 0) {
      const x = s.x + (closest * s.nx) / 69,
        z = s.z + (closest * s.nz) / 69;
      bank = earthwork(s.x, s.z) * 69 > 0.6 && earthwork(x, z) * 69 > 0.6;
    }
    const ramp = bank && rise < 0;
    const grade = ramp ? Math.max(0.45, 0.21 * (closest - 1.14)) : 0.45;
    const fit =
      MathUtils.smoothstep(aligned, 0.78, 0.93) *
      (1 -
        MathUtils.smoothstep(
          closest,
          ramp ? 0.8 * roadSpan : 6.65,
          ramp ? roadSpan : 10.8,
        )) *
      (1 - MathUtils.smoothstep(Math.abs(rise), grade, grade + 0.5));
    if (fit <= 0) return;
    return { width: closest, rise, fit };
  };
}
