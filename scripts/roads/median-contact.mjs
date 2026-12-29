// Trace normals from a drawn through arm to the opposite one-way arm.
// Sample the highest of the visible ribbon, side mesh, road details
// and actual cut street tiles. The latter are essential on low banks.
import { pathToFileURL } from "node:url";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { surfaceAt } from "./contact.mjs";
import { streetGrid } from "../../drive/verge.ts";
import { levelAt } from "../../drive/roads/spans.ts";
import { sameBank } from "../../drive/roads/formations.ts";
const round = (x) => +x.toFixed(3);

function gapProfile(ctx, m) {
  const { g, height, length, scene, at } = ctx;
  const t = m / length,
    p = at(t);
  const batch = scene.children.find(
    (o) => o.geometry?.attributes?.carriage,
  ).geometry;
  const arms = batch.userData.arms.map((a) => a.e).filter((e) => e.fill);
  if (!arms.length) return [];
  const route = surfaceAt(g, p.x, p.z, 0, 0, 60),
    visible = ribbonFilter(g);
  const side = surfaceAt(batch, p.x, p.z, 0, 0, 60);
  const mesh = scene.getObjectByName("road-details");
  const under = surfaceAt(
    mesh.geometry,
    p.x,
    p.z,
    mesh.position.x,
    mesh.position.z,
    60,
    mesh.scale.x * 69,
  );
  const tiles = new Map();
  function land(x, z) {
    const i = Math.floor((x / 69 + p.x) / 128) * 128,
      j = Math.floor((z / 69 + p.z) / 128) * 128;
    const id = i * 65536 + j;
    if (!tiles.has(id)) {
      const grid = streetGrid(
        i,
        j,
        Math.round(p.x / 2) * 2,
        Math.round(p.z / 2) * 2,
        height,
        { at, deck: g.userData.deck, t, length },
      );
      tiles.set(id, surfaceAt(grid, p.x, p.z, i, j, 60));
      grid.dispose();
    }
    return tiles.get(id)(x, z);
  }
  const rows = [];
  for (const a of arms) {
    const { bank, start, end } = a.fill;
    if (!bank.end) continue;
    for (let d = 0.5; d < a.metres; d++) {
      const x = (a.a.x - p.x) * 69 + a.dx * d,
        z = (a.a.z - p.z) * 69 + a.dz * d;
      if (x * x + z * z > 45 * 45) continue;
      for (const b of arms) {
        if (b.fill.bank.end || !sameBank(bank, b.fill.bank)) continue;
        // Intersection with the actual opposite line, not a fraction
        // of the other trace's length. Reject divergent roads.
        const dot = a.dx * b.dx + a.dz * b.dz;
        if (dot > -0.96) continue;
        const u = (b.a.x - p.x) * 69 - x,
          v = (b.a.z - p.z) * 69 - z;
        const f = -(a.dx * u + a.dz * v) / dot;
        if (f < 0 || f >= b.metres) continue;
        const dx = u + b.dx * f,
          dz = v + b.dz * f,
          width = Math.hypot(dx, dz);
        if (width < 7.8 || width > 14) continue;
        const y1 = levelAt(bank, start + ((end - start) * d) / a.metres);
        const y2 = levelAt(
          b.fill.bank,
          b.fill.start + ((b.fill.end - b.fill.start) * f) / b.metres,
        );
        for (let offset = -1.5; offset < 1.6; offset += 0.25) {
          const w = 0.5 + offset / width;
          const X = x + dx * w,
            Z = z + dz * w;
          const ground = land(X, Z);
          if (ground === undefined) throw Error("missing street grid");
          const y = Math.max(
            ground,
            route(X, Z, visible) ?? -Infinity,
            side(X, Z) ?? -Infinity,
            under(X, Z) ?? -Infinity,
          );
          const drop = y1 + (y2 - y1) * w - y;
          rows.push({
            m: round(m),
            x: round(X),
            z: round(Z),
            offset,
            drop: round(drop),
          });
        }
        break;
      }
    }
  }
  return rows;
}

export function medianReport(c, sites) {
  return inspectCourse(
    { ...c, metres: sites?.[0] ?? 0 },
    async (ctx) => {
      const all = [];
      for (const m of sites ??
        Array.from({ length: Math.ceil(ctx.length / 80) }, (_, i) =>
          Math.min(40 + i * 80, ctx.length),
        )) {
        if (m > ctx.length) continue;
        await ctx.update(m / ctx.length);
        all.push(...gapProfile(ctx, m));
      }
      const low = all
        .filter((r) => r.drop > 0.32)
        .sort((a, b) => b.drop - a.drop);
      const high = all.filter((r) => r.drop < -0.25);
      return {
        id: c.id,
        n: all.length,
        low: low.length,
        high: high.length,
        peak: low[0]?.drop ?? 0,
        worst: low.slice(0, 3),
        ...(process.env.DETAIL ? { all } : {}),
      };
    },
    { trackArms: true },
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected())
    console.log(
      JSON.stringify(
        await medianReport(c, process.env.SITES?.split(",").map(Number)),
      ),
    );
