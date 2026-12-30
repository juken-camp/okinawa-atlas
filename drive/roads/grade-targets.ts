// Optional terrain controls. A node is the centre of observations
// in one h1 cell; a nearby hairpin can be on a different grade.
// Project each cell onto the closest leg just once. Do not bridge
// long gaps or infer a hillside from a single high sample.
import { MathUtils } from "three";
const { clamp, lerp, smoothstep } = MathUtils;
const key = (x: number, z: number) => x * 65536 + z;

export function gradeTargets(
  nodes: { x: number; z: number; delta: number; raw: number }[],
  rows: ReadonlyMap<string, { nodes: { x: number; z: number; y: number }[] }>,
  step: number,
) {
  const target = new Float64Array(nodes.length);
  const strength = new Float64Array(nodes.length);
  const cells = new Map<number, { x: number; z: number; y: number }>();
  for (const p of rows.values())
    for (const cell of p.nodes)
      cells.set(key(Math.floor(cell.x), Math.floor(cell.z)), cell);
  type Hit = { d: number; s: number; y: number; raw: number };
  const candidates = new Map<number, Hit[]>();
  for (let k = 1; k < nodes.length; k++) {
    const a = nodes[k - 1],
      b = nodes[k],
      ux = b.x - a.x,
      uz = b.z - a.z,
      d2 = ux * ux + uz * uz;
    if (d2 < 0.0001) continue;
    for (
      let i = Math.floor(Math.min(a.x, b.x) - 0.2);
      i <= Math.floor(Math.max(a.x, b.x) + 0.2);
      i++
    )
      for (
        let j = Math.floor(Math.min(a.z, b.z) - 0.2);
        j <= Math.floor(Math.max(a.z, b.z) + 0.2);
        j++
      ) {
        const id = key(i, j),
          c = cells.get(id);
        if (!c || c.y < 8) continue;
        const t = clamp(((c.x - a.x) * ux + (c.z - a.z) * uz) / d2, 0, 1);
        const d = Math.hypot(c.x - a.x - t * ux, c.z - a.z - t * uz) * 69;
        if (d >= 9) continue;
        const row = candidates.get(id) ?? [];
        row.push({
          d,
          s: (k - 1 + t) * step,
          y: c.y,
          raw: lerp(a.raw, b.raw, t),
        });
        candidates.set(id, row);
      }
  }
  const pts: Hit[] = [];
  for (const row of candidates.values()) {
    const best = row.reduce((a, b) => (a.d < b.d ? a : b));
    // Multiple adjacent line segments on the same slope are fine.
    // Reject a tie on separate legs, including exact out-and-back legs.
    if (!row.some((p) => Math.abs(p.s - best.s) > 36 && p.d - best.d <= 0.25))
      pts.push(best);
  }
  pts.sort((a, b) => a.s - b.s);

  // Only use a run of observations with a sustained rise, when the base
  // field disagrees by more than the expected noise of nearby controls.
  for (let i = 0; i + 3 < pts.length; i++) {
    const group = pts.slice(i, i + 4);
    if (
      group.some(
        (p, j) =>
          j &&
          (p.s - group[j - 1].s < 9 ||
            p.s - group[j - 1].s > 132 ||
            Math.abs(p.y - group[j - 1].y) > 0.41 * (p.s - group[j - 1].s)),
      )
    )
      continue;
    const length = group[3].s - group[0].s,
      rise = group[3].y - group[0].y;
    if (
      length < 100 ||
      Math.abs(rise) < 0.095 * length ||
      group.some(
        (p, j) => j && Math.sign(rise) * (p.y - group[j - 1].y) < -2,
      ) ||
      Math.max(...group.map((p) => Math.abs(p.y - p.raw))) < 9
    )
      continue;
    for (let j = 1; j < group.length; j++) {
      const a = group[j - 1],
        b = group[j],
        span = b.s - a.s;
      for (
        let k = Math.ceil(a.s / step);
        k * step <= b.s && k < nodes.length;
        k++
      ) {
        const t = (k * step - a.s) / span;
        target[k] = lerp(a.y, b.y, t) - nodes[k].raw;
        strength[k] = Math.max(
          strength[k],
          smoothstep(
            Math.min(k * step - group[0].s, group[3].s - k * step),
            0,
            77,
          ),
        );
      }
    }
  }
  return strength.some((v) => v > 0) ? { target, strength } : undefined;
}
