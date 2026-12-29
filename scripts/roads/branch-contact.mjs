// Intersect the centroid of each local, exposed side-road triangle with
// the actual trimmed tile and the underside of the road-detail batch.
// This checks for daylight immediately below the road. It does not prove
// that the fill itself reaches bedrock, or resolve a subpixel rim.
import { pathToFileURL } from "node:url";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { surfaceAt, foundationGap } from "./contact.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
import { streetGrid } from "../../drive/verge.ts";
const mm = (x) => +x.toFixed(3);
export function localSurfaces(ctx, m, radius) {
  const { g, at, height, length, scene } = ctx,
    t = m / length,
    p = at(t);
  const cells = new Map();
  function ground(x, z) {
    const a = Math.floor((p.x + x / 69) / 128) * 128,
      b = Math.floor((p.z + z / 69) / 128) * 128;
    const key = a + "/" + b;
    if (!cells.has(key)) {
      const grid = streetGrid(
        a,
        b,
        Math.round(p.x / 2) * 2,
        Math.round(p.z / 2) * 2,
        height,
        { at, deck: g.userData.deck, t, length },
      );
      cells.set(key, surfaceAt(grid, p.x, p.z, a, b, radius + 1));
      grid.dispose();
    }
    const y = cells.get(key)(x, z);
    if (y == null) throw Error("missing ground at " + m);
    return y;
  }
  const batch = scene.children.find(
    (o) => o.geometry?.attributes?.carriage,
  )?.geometry;
  const branches = surfaceAt(batch, p.x, p.z, 0, 0, radius + 1),
    route = surfaceAt(g, p.x, p.z, 0, 0, radius + 1),
    visible = ribbonFilter(g);
  const base = foundationGap(scene, p, radius + 1, "road-details");
  const mesh = scene.getObjectByName("road-details");
  const details =
    mesh?.visible &&
    surfaceAt(
      mesh.geometry,
      p.x,
      p.z,
      mesh.position.x,
      mesh.position.z,
      radius + 1,
      mesh.scale.x * 69,
    );
  return { p, ground, batch, route, visible, branches, base, details };
}
export function baseContact(ctx, m, radius = 56) {
  const { p, ground, batch, route, visible, branches, base, details } =
    localSurfaces(ctx, m, radius);
  const positions = batch.attributes.position;
  const entries = [];
  for (const arm of batch.userData.arms) {
    const e = arm.e;
    if (e.structure || e.bits & BRIDGE || e.detail?.layer) continue;
    const group = e.fill
      ? "bank"
      : [e.a, e.b].some((v) => v.links.some((k) => k.fill))
        ? "turn"
        : "other";
    for (let k = arm.first; k < arm.last; k += 3) {
      const j = batch.index.getX(k),
        a = batch.index.getX(k + 1),
        b = batch.index.getX(k + 2);
      const mean = (method, u = 0) =>
        ((positions[method](j) + positions[method](a) + positions[method](b)) /
          3 -
          u) *
        69;
      const x = mean("getX", p.x),
        z = mean("getZ", p.z);
      if (x * x + z * z > radius * radius) continue;
      const y = mean("getY");
      if (
        (route(x, z, visible) ?? -Infinity) > y + 0.003 ||
        (branches(x, z) ?? -Infinity) > y + 0.003
      )
        continue;
      if (details && details(x, z) > y + 0.008) continue;
      const soil = ground(x, z);
      const gap = base(x, z, y, soil);
      entries.push({
        group,
        m,
        k,
        x: mm(x),
        z: mm(z),
        h: mm(y),
        soil: mm(soil),
        gap: mm(gap),
      });
    }
  }
  return entries;
}
export async function floorReport(c, sites) {
  return inspectCourse(
    { ...c, metres: sites?.[0] ?? 0 },
    async (ctx) => {
      const list = [];
      for (const m of sites ??
        Array.from({ length: Math.ceil(ctx.length / 100) }, (_, i) =>
          Math.min(50 + i * 100, ctx.length),
        )) {
        if (m > ctx.length) continue;
        await ctx.update(m / ctx.length);
        list.push(...baseContact(ctx, m));
      }
      const result = { id: c.id };
      for (const group of ["bank", "turn", "other"]) {
        const rows = list.filter((r) => r.group === group);
        const holes = rows
          .filter((r) => r.gap > 0.27)
          .sort((a, b) => b.gap - a.gap);
        result[group] = {
          n: rows.length,
          high: rows.filter((r) => r.h - r.soil > 0.27).length,
          open: holes.length,
          peak: holes[0]?.gap ?? 0,
          cover: rows.filter((r) => r.gap < -0.02).length,
        };
      }
      if (process.env.DETAIL) result.rows = list;
      return result;
    },
    { trackArms: true },
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected())
    console.log(
      JSON.stringify(
        await floorReport(c, process.env.SITES?.split(",").map(Number)),
      ),
    );
