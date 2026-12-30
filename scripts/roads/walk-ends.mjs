// Across the top edge of each cap in the range written by branchWalks.
// Use the actual ground mesh. Report exposed steps, missing ground and
// the width of sampled pavement separately from the current path.
import { inspectCourse } from "./geometry.mjs";
import { localSurfaces } from "./branch-contact.mjs";
import { selected } from "./courses.mjs";
const mm = (n) => +n.toFixed(3);
export function capSamples(ctx, m) {
  const { g, scene } = ctx,
    batch = g.userData.branchWalks;
  const hits = [];
  if (!batch?.runs) return hits;
  const mesh = scene.getObjectByName("road-details");
  const {
    index,
    attributes: { uv, position },
  } = mesh.geometry;
  const { ground, branches, route, visible, p, details } = localSurfaces(
    ctx,
    m,
    120,
  );
  const local = (k) => [
    position.getX(k) + 69 * (mesh.position.x - p.x),
    position.getY(k),
    position.getZ(k) + 69 * (mesh.position.z - p.z),
  ];
  for (let i = batch.from; i < batch.to; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2);
    if (
      uv.getY(a) < 7.5 ||
      uv.getX(a) !== uv.getX(b) ||
      uv.getX(a) !== uv.getX(c) ||
      Math.abs(uv.getY(b) - uv.getY(a) - 0.045) > 0.001 ||
      uv.getY(c) <= uv.getY(b)
    )
      continue;
    const l = local(b),
      r = local(c);
    const width = Math.hypot(r[0] - l[0], r[2] - l[2]);
    for (let j = 1; j <= 9; j++) {
      const [x, y, z] = l.map((d, k) => d + (r[k] - d) * j * 0.1);
      if (x * x + z * z > 117 * 117) continue;
      const base = ground(x, z),
        other = Math.max(
          route(x, z, visible) ?? -Infinity,
          branches(x, z) ?? -Infinity,
          base,
        );
      const nearby = [0.08, 0.28, 0.58].map((offset) => {
        const sample = (dir) => {
          const u = x + (dir * offset * (l[2] - r[2])) / width,
            v = z + (dir * offset * (r[0] - l[0])) / width;
          return Math.max(
            ground(u, v),
            branches(u, v) ?? -Infinity,
            route(u, v, visible) ?? -Infinity,
            details?.(u, v) ?? -Infinity,
          );
        };
        return mm(y - Math.min(sample(1), sample(-1)));
      });
      hits.push({
        nearby,
        i,
        j,
        band: uv.getY(a),
        section: mm(uv.getX(a)),
        x: mm(x),
        z: mm(z),
        width: mm(width),
        ground: mm(y - base),
        step: mm(y - other),
      });
    }
  }
  return hits;
}
if (import.meta.main)
  for (const c of selected()) {
    await inspectCourse(
      c,
      async (ctx) => {
        const sites = process.env.SITES?.split(",").map(Number) ?? [
          ctx.t * ctx.length,
          ...(process.env.FULL
            ? [
                0,
                ctx.length * 0.28,
                ctx.length * 0.53,
                ctx.length * 0.75,
                ctx.length,
              ]
            : []),
        ];
        for (const m of sites) {
          if (m > ctx.length) continue;
          await ctx.update(m / ctx.length);
          const hits = capSamples(ctx, m);
          console.log(
            JSON.stringify({ id: c.id, m: mm(m), n: hits.length, hits }),
          );
        }
      },
      { trackArms: true },
    );
  }
