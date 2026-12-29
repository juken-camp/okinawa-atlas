// Vertical probe against the branch asphalt, trimmed ground and actual
// raised batch. No bridge-shell metadata is used to select the samples.
import { pathToFileURL } from "node:url";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { localSurfaces } from "./branch-contact.mjs";
import { foundationGap, surfaceAt } from "./contact.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
import { shoreDistance } from "../../drive/roads/foreshore.ts";

const mm = (v) => +v.toFixed(3);

export function channelDecks(ctx, m, radius = 150) {
  const { scene, g } = ctx;
  const signed = shoreDistance(g.userData.deck);
  const rows = [];
  if (!signed) return rows;
  const { p, ground, batch, route, visible, branches } = localSurfaces(
    ctx,
    m,
    radius,
  );
  const gap = foundationGap(scene, p, radius + 1);
  const steel = scene.getObjectByName("road-steel");
  const top = steel?.visible
    ? surfaceAt(
        steel.geometry,
        p.x,
        p.z,
        steel.position.x,
        steel.position.z,
        radius + 1,
        69 * steel.scale.x,
      )
    : undefined;
  for (const { e, first, last } of batch.userData.arms) {
    if (!(e.bits & BRIDGE) || !(e.detail?.layer > 0) || e.structure || e.fill)
      continue;
    const arm = surfaceAt(
      {
        attributes: batch.attributes,
        index: batch.index,
        drawRange: { start: first, count: last - first },
      },
      p.x,
      p.z,
      0,
      0,
      radius + 1,
    );
    for (let d = 1; d < e.metres; d += 2) {
      for (const f of [-0.35, 0, 0.35]) {
        const a = e.a.x + (e.dx * d + e.dz * f * e.width) / 69,
          b = e.a.z + (e.dz * d - e.dx * f * e.width) / 69;
        const x = (a - p.x) * 69,
          z = (b - p.z) * 69;
        if (
          x * x + z * z > radius * radius ||
          signed(a, b) <= 0.25 ||
          route(x, z, visible) != null
        )
          continue;
        const y = arm(x, z);
        if (y == null || branches(x, z) > y + 0.003) continue;
        const soil = ground(x, z);
        if (y - soil <= 0.5) continue;
        const high = top?.(x, z);
        rows.push({
          length: mm(e.metres),
          d,
          f,
          y: mm(y),
          soil: mm(soil),
          gap: mm(gap(x, z, y, soil)),
          rise: high == null ? null : mm(high - y),
        });
      }
    }
  }
  return rows;
}
export async function shellReport(c, m) {
  return inspectCourse(
    { ...c, metres: m },
    async (ctx) => {
      await ctx.update(m / ctx.length);
      const rows = channelDecks(ctx, m);
      return {
        id: c.id,
        m,
        n: rows.length,
        peak: Math.max(0, ...rows.map((r) => r.gap)),
        floor: rows.length ? Math.min(...rows.map((r) => r.gap)) : null,
        open: rows.filter((r) => r.gap > 0.27).length,
        poke: rows.filter((r) => r.rise > 0.003).length,
        rows: process.env.DETAIL ? rows : undefined,
      };
    },
    { trackArms: true },
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected())
    for (const m of process.env.SITES?.split(",").map(Number) ?? [c.metres])
      console.log(JSON.stringify(await shellReport(c, m)));
