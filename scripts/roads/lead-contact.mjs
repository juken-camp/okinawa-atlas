// Compare the finished approach to the centre of the road beyond each
// end of the route. Includes the actual trimmed soil, not the raw DEM.
// COURSES=approach-takuji,approach-takuji-walk-rev node scripts/roads/lead-contact.mjs
import { pathToFileURL } from "node:url";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { localSurfaces } from "./branch-contact.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";

export async function leadContact(
  ctx,
  atEnd,
  outer = 4.3,
  inner = 3.3,
  reach = 6,
) {
  const { g, length } = ctx;
  const m = atEnd ? length : 0;
  await ctx.update(atEnd ? 1 : 0);
  const { batch, branches, ground, details } = localSurfaces(
    ctx,
    m,
    reach + outer + 5,
  );
  const pos = g.attributes.position;
  const i = atEnd ? pos.count - 2 : 0;
  const u = pos.getX(i + 1) - pos.getX(i),
    v = pos.getZ(i + 1) - pos.getZ(i);
  const span = Math.hypot(u, v) * (atEnd ? 1 : -1);
  const nx = u / span,
    nz = v / span;
  const rows = [];
  for (const side of [-1, 1]) {
    let missing = 0,
      low = 0,
      high = 0,
      terrain = 0,
      samples = 0,
      drop = 0,
      step = 0;
    let prev = [];
    for (let j = 1; j <= Math.round(reach * 10); j++) {
      const d = j * 0.1;
      const centre = branches(-nz * d, nx * d);
      const next = [];
      for (let k = 0; k <= Math.round((outer - inner) * 10); k++) {
        const offset = side * (inner + 0.1 * k);
        const x = -nz * d + nx * offset,
          z = nx * d + nz * offset;
        const paving = Math.max(
          details?.(x, z) ?? -Infinity,
          branches(x, z) ?? -Infinity,
        );
        const soil = ground(x, z);
        const actual = Math.max(paving, soil);
        if (centre == null) {
          missing++;
          continue;
        }
        samples++;
        if (soil > paving + 0.004) terrain++;
        if (centre - actual > 0.15) low++;
        if (actual - centre > 0.1) high++;
        drop = Math.max(drop, centre - actual);
        if (prev[k] != null) step = Math.max(step, Math.abs(actual - prev[k]));
        next.push(actual);
      }
      prev = next;
    }
    rows.push({
      side,
      samples,
      missing,
      terrain,
      low,
      high,
      dropMm: Math.round(1000 * drop),
      stepMm: Math.round(1000 * step),
    });
  }
  return {
    m,
    outer,
    inner,
    reach,
    runs: batch.userData.leads?.length ?? 0,
    rows,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected())
    await inspectCourse(c, async (ctx) => {
      for (const end of [false, true]) {
        await ctx.update(end ? 1 : 0);
        const i = end ? ctx.g.attributes.position.count / 2 - 1 : 0;
        if (!(ctx.g.userData.tags?.[i] & BRIDGE)) continue;
        const data = await leadContact(
          ctx,
          end,
          +(process.env.OUTER || 4.3),
          +(process.env.INNER || 3.3),
          +(process.env.REACH || 6),
        );
        console.log(JSON.stringify({ course: c.id, ...data }));
      }
    });
}
