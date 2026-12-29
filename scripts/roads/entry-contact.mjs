// Check beside actual at-grade accesses, including where a mapped
// walking line stops at the crossing. Sample the completed draw meshes.
import { pathToFileURL } from "node:url";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { roadSection } from "./median-contact.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";

const mm = (x) => +x.toFixed(3);
function approaches(ctx, m) {
  const section = roadSection(ctx, m);
  if (!section) return [];
  const { batch, p, side, surface } = section;
  const found = new Set(),
    rows = [];
  for (const { e } of batch.userData.arms) {
    if (
      e.fill ||
      e.structure ||
      e.detail?.layer ||
      e.bits & BRIDGE ||
      e.kind > 10
    )
      continue;
    const a = e.a.links.some((q) => q.fill),
      b = e.b.links.some((q) => q.fill);
    if ((!a && !b) || found.has(e)) continue;
    found.add(e);
    for (let j = 0.33; j < e.metres; j += 0.5) {
      const s = a ? j : e.metres - j;
      if (s > 12.5) continue;
      const x = (e.a.x - p.x) * 69 + e.dx * j,
        z = (e.a.z - p.z) * 69 + e.dz * j;
      if (x * x + z * z > 42 * 42) continue;
      const centre = side(x, z);
      if (centre == null) continue;
      for (const dir of [-1, 1]) {
        const dx = e.dz * dir,
          dz = -e.dx * dir;
        const lip = e.width * 0.5;
        const edge = side(x + dx * (lip - 0.22), z + dz * (lip - 0.22));
        if (edge == null || Math.abs(edge - centre) > 0.45) continue;
        for (let out = -0.2; out < 2.45; out += 0.25) {
          const d = lip + out;
          const X = x + dx * d,
            Z = z + dz * d;
          const y = surface(X, Z);
          rows.push({
            m,
            s: mm(s),
            x: mm(X),
            z: mm(Z),
            edge: mm(edge),
            out: mm(out),
            drop: mm(edge - y),
          });
        }
      }
    }
  }
  return rows;
}
export async function entryReport(c, sites) {
  return inspectCourse(
    c,
    async (ctx) => {
      const profile = [];
      const steps =
        sites ??
        Array.from({ length: Math.ceil(ctx.length / 65) }, (_, i) => 65 * i);
      for (const m of steps) {
        if (m >= ctx.length) continue;
        await ctx.update(m / ctx.length);
        profile.push(...approaches(ctx, m));
      }
      const inRoad = profile.filter((r) => r.out < 0);
      const near = profile.filter((r) => r.out > 0 && r.out < 1.55);
      const far = profile.filter((r) => r.out > 1.55);
      const lows = near
        .filter((r) => r.drop > 0.4)
        .sort((a, b) => b.drop - a.drop);
      return {
        id: c.id,
        n: profile.length,
        check: inRoad.length,
        high: inRoad.filter((r) => r.drop < -0.22).length,
        near: near.length,
        low: lows.length,
        peak: lows[0]?.drop ?? 0,
        far: far.length,
        tail: far.filter((r) => r.drop > 0.75).length,
        worst: lows.slice(0, 3),
        ...(process.env.DETAIL ? { profile } : {}),
      };
    },
    { trackArms: true },
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected())
    console.log(
      JSON.stringify(
        await entryReport(c, process.env.SITES?.split(",").map(Number)),
      ),
    );
