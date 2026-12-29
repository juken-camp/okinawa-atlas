// At each shared source node, intersect the finished triangles of each
// incident road independently. No snapping to unconnected strips.
import { pathToFileURL } from "node:url";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";

// Mitres end at the node. A float32 conversion can shift the tip by
// centimetres. Sample the nearest point on the end edge in that case.
function level(g, arm, p) {
  const pos = g.attributes.position,
    idx = g.index.array;
  let nearest = 0.045,
    y = null;
  function rel(i) {
    return [
      (pos.getX(i) - p.x) * 69,
      (pos.getZ(i) - p.z) * 69,
      pos.getY(i) * 69,
    ];
  }
  for (let k = arm.first; k < arm.last; k += 3) {
    const t = [rel(idx[k]), rel(idx[k + 1]), rel(idx[k + 2])];
    const [[x, z, h], [b, c, q], [d, e, s]] = t;
    const ux = b - x,
      uz = c - z,
      vx = d - x,
      vz = e - z;
    const det = ux * vz - uz * vx;
    if (Math.abs(det) < 1e-9) continue;
    const u = (vx * z - vz * x) / det,
      v = (uz * x - ux * z) / det;
    if (u >= 0 && v >= 0 && u + v <= 1) return h + u * (q - h) + v * (s - h);
    for (let j = 0; j < 3; j++) {
      const [a, b, c] = t[j],
        [x, z, h] = t[(j + 1) % 3];
      const dx = x - a,
        dz = z - b;
      const f = Math.min(
        1,
        Math.max(0, -(dx * a + dz * b) / (dx * dx + dz * dz || 1)),
      );
      const dist = Math.hypot(a + f * dx, b + f * dz);
      if (dist < nearest) {
        nearest = dist;
        y = c + f * (h - c);
      }
    }
  }
  return y;
}
export function armLevels({ scene, at, length }, m, range = 85) {
  const geo = scene.children.find(
    (o) => o.geometry?.attributes.carriage,
  )?.geometry;
  const { arms, constraints } = geo.userData;
  const points = new Map(),
    eye = at(m / length);
  for (const arm of arms) {
    const { e } = arm;
    for (const p of [e.a, e.b]) {
      if (
        p.links.length < 2 ||
        Math.hypot(p.x - eye.x, p.z - eye.z) * 69 > range
      )
        continue;
      let list = points.get(p);
      if (!list) points.set(p, (list = []));
      list.push(arm);
    }
  }
  const out = [];
  for (const [p, list] of points) {
    if (list.length < 2) continue;
    const a = list.map((arm) => {
      const j = arm.e.a === p ? arm.a : arm.b;
      const { kind, structure, detail, bits } = arm.e;
      return {
        h: level(geo, arm, p),
        kind,
        pin: Math.max(constraints[j], constraints[j + 1]),
        span: !!(structure || detail?.layer || bits & BRIDGE),
      };
    });
    const group = a.some((o) => o.span || o.pin === 2)
      ? "structure"
      : a.some((o) => o.pin)
        ? "pinned"
        : "free";
    const valid = a.map((o) => o.h).filter((t) => t !== null);
    const gap =
      valid.length === a.length
        ? Math.max(...valid) - Math.min(...valid)
        : null;
    out.push({
      m,
      x: p.x,
      z: p.z,
      dx: (p.x - eye.x) * 69,
      dz: (p.z - eye.z) * 69,
      group,
      gap,
      a,
    });
  }
  return out;
}

export async function sampleJoints(
  c,
  { first = 1, last = Infinity, step = 85, range = 85 } = {},
) {
  return inspectCourse(
    { ...c, metres: first },
    async (ctx) => {
      const points = [];
      let windows = 0;
      for (let m = first; m < Math.min(ctx.length, last); m += step) {
        await ctx.update(m / ctx.length);
        points.push(...armLevels(ctx, m, range));
        windows++;
      }
      return { id: c.id, windows, points };
    },
    { trackArms: true },
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected()) {
    const { FIRST = 1, LAST = Infinity, STEP = 85, RANGE = 85 } = process.env;
    console.log(
      JSON.stringify(
        await sampleJoints(c, {
          first: +FIRST,
          last: +LAST,
          step: +STEP,
          range: +RANGE,
        }),
      ),
    );
  }
}
