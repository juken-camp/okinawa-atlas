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

// Through bridges also have transverse frames above the roadway.
// Test the bottom of each frame, and still inspect every lower face for
// pavement intrusions, including any directly below a transverse frame.
export function deckSteel(steel, p, radius) {
  if (!steel?.visible) return () => ({ rise: null });
  const pos = steel.geometry.attributes.position;
  const unit = 69 * steel.scale.x;
  const top = surfaceAt(
    steel.geometry,
    p.x,
    p.z,
    steel.position.x,
    steel.position.z,
    radius,
    unit,
  );
  return (x, z, y) => {
    let overhead = Infinity;
    const high = top(x, z, (a, b, c, u, v, w) => {
      const h = pos.getY(a) * unit,
        k = pos.getY(b) * unit,
        l = pos.getY(c) * unit;
      if (Math.min(h, k, l) <= y + 6) return true;
      overhead = Math.min(overhead, h * u + k * v + l * w - y);
      return false;
    });
    return {
      rise: high == null ? null : mm(high - y),
      overhead: Number.isFinite(overhead) ? mm(overhead) : undefined,
    };
  };
}

export function channelDecks(ctx, m, radius = 150, bed = false) {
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
  const clearance = deckSteel(
    scene.getObjectByName("road-steel"),
    p,
    radius + 1,
  );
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
    // The denser bank probe must include roads seemingly supported by
    // a false ridge. Do not pre-filter those rays by the size of a gap.
    const step = bed ? 1 : 2;
    const joint = (p) =>
      p.links.length === 2 &&
      p.links.every((q) => q.bits & BRIDGE) &&
      signed(p.x, p.z) > 0;
    for (let d = step / 2; d < e.metres; d += step) {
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
        if (!bed && y - soil <= 0.5) continue;
        rows.push({
          length: mm(e.metres),
          d,
          f,
          y: mm(y),
          soil: mm(soil),
          offshore: bed ? mm(signed(a, b)) : undefined,
          inner: bed
            ? (d <= 4.5 && joint(e.a)) || (e.metres - d <= 4.5 && joint(e.b))
            : undefined,
          gap: mm(gap(x, z, y, soil)),
          ...clearance(x, z, y),
        });
      }
    }
  }
  return rows;
}
function bedReport(rows) {
  function count(group) {
    return {
      n: group.length,
      high: group.filter((q) => q.soil > 0.25).length,
      peak: Math.max(0, ...group.map((q) => q.soil)),
    };
  }
  return {
    all: count(rows),
    joints: count(rows.filter((q) => q.inner)),
    deep: count(rows.filter((q) => q.offshore >= 3.5)),
    far: count(rows.filter((q) => q.offshore >= 7.5)),
  };
}
export async function shellReport(c, m, bed = false, offline = []) {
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
        bed: bed ? bedReport(channelDecks(ctx, m, 150, true)) : undefined,
        rows: process.env.DETAIL ? rows : undefined,
      };
    },
    { trackArms: true, offline },
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected())
    for (const m of process.env.SITES?.split(",").map(Number) ?? [c.metres])
      console.log(
        JSON.stringify(await shellReport(c, m, process.env.BED === "1")),
      );
