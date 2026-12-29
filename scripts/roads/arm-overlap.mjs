// Compare rendered surfaces over the whole mouth of a recorded junction.
// Independent 32 cm lattice, including points off the centre and near
// either flank. Never treat a crossing at a different layer as connected.
import { pathToFileURL } from "node:url";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
const mm = (v) => +v.toFixed(4);
export function armOverlap({ scene, at, length }, m, range = 85, pitch = 0.32) {
  const g = scene.children.find(
    (o) => o.geometry?.attributes.carriage,
  )?.geometry;
  const { arms, constraints } = g.userData;
  const { position: v } = g.attributes;
  const eye = at(m / length),
    idx = g.index;
  const points = new Map();
  for (const a of arms) {
    for (const node of [a.e.a, a.e.b]) {
      if (
        node.links.length < 3 ||
        Math.hypot(node.x - eye.x, node.z - eye.z) * 69 > range
      )
        continue;
      if (!points.has(node)) points.set(node, []);
      points.get(node).push(a);
    }
  }
  const rows = [];
  for (const [node, group] of points) {
    if (group.length < 2) continue;
    const R = Math.min(
      8.4,
      Math.max(...group.map((a) => a.e.width)) * 0.5 + 0.65,
    );
    const n = Math.floor(R / pitch),
      cols = n * 2 + 1;
    let lock = 0;
    const arrays = [];
    for (const arm of group) {
      const { e, first, last } = arm;
      const j = node === e.a ? arm.a : arm.b;
      lock = Math.max(
        lock,
        e.structure || e.detail?.layer || e.bits & BRIDGE ? 2 : 0,
        constraints[j],
        constraints[j + 1],
      );
      const heights = new Float64Array(cols * cols).fill(-Infinity);
      arrays.push(heights);
      const pos = (i) => [
        (v.getX(i) - node.x) * 69,
        (v.getZ(i) - node.z) * 69,
        v.getY(i) * 69,
      ];
      for (let k = first; k < last; k += 3) {
        const [x, z, h] = pos(idx.getX(k)),
          [a, b, c] = pos(idx.getX(k + 1)),
          [d, e, f] = pos(idx.getX(k + 2));
        const det = (a - x) * (e - z) - (d - x) * (b - z);
        if (Math.abs(det) < 1e-7) continue;
        const i0 = Math.max(-n, Math.ceil(Math.min(x, a, d) / pitch)),
          i1 = Math.min(n, Math.floor(Math.max(x, a, d) / pitch));
        const j0 = Math.max(-n, Math.ceil(Math.min(z, b, e) / pitch)),
          j1 = Math.min(n, Math.floor(Math.max(z, b, e) / pitch));
        for (let t = j0; t <= j1; t++)
          for (let s = i0; s <= i1; s++) {
            if ((t * t + s * s) * pitch ** 2 > R ** 2) continue;
            const u = s * pitch - x,
              w = t * pitch - z;
            const l = (u * (e - z) - w * (d - x)) / det,
              r = ((a - x) * w - (b - z) * u) / det;
            if (Math.min(l, r, 1 - l - r) < -1e-7) continue;
            const id = (t + n) * cols + (s + n);
            heights[id] = Math.max(heights[id], h + l * (c - h) + r * (f - h));
          }
      }
    }
    let count = 0,
      peak = 0,
      over = 0,
      where;
    for (let i = 0; i < cols * cols; i++) {
      let lo = Infinity,
        hi = -Infinity,
        num = 0;
      for (const h of arrays) {
        const y = h[i];
        if (y === -Infinity) continue;
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
        num++;
      }
      if (num < 2) continue;
      const d = hi - lo;
      count++;
      if (d > 0.15) over++;
      if (d > peak) {
        peak = d;
        where = [
          mm(((i % cols) - n) * pitch),
          mm((Math.floor(i / cols) - n) * pitch),
        ];
      }
    }
    if (count)
      rows.push({
        m,
        x: node.x,
        z: node.z,
        dx: mm((node.x - eye.x) * 69),
        dz: mm((node.z - eye.z) * 69),
        lock,
        count,
        over,
        peak: mm(peak),
        where,
      });
  }
  return rows;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected()) {
    const start = +(process.env.STATION ?? 0);
    const result = await inspectCourse(
      { ...c, metres: start },
      async (ctx) => {
        const data = [];
        for (let m = start; m < ctx.length; m += +(process.env.STEP ?? 85)) {
          await ctx.update(m / ctx.length);
          data.push(...armOverlap(ctx, m));
          if (process.env.STATION) break;
        }
        return { id: c.id, rows: data };
      },
      { trackArms: true },
    );
    console.log(JSON.stringify(result));
  }
