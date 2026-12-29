// Sample the actual trimmed ribbon, not just its paint line. The first
// line checks the underside of the lip. The others catch a recessed gap
// where a sloping bank ought to meet the old soil under the road.
import { BRIDGE } from "../../drive/street-profile.ts";
import { shoreDistance } from "../../drive/roads/foreshore.ts";
import { localSurfaces } from "./branch-contact.mjs";

const mm = (x) => +x.toFixed(3);

export function shoreEdge(ctx, m, radius = 78) {
  const { g, length } = ctx;
  const { deck, tags, under } = g.userData;
  const water = shoreDistance(deck);
  if (!water) return [];
  const { p, route, visible, ground, base } = localSurfaces(
    ctx,
    m,
    radius + 8.4,
  );
  const a = g.attributes.position,
    probes = [];
  for (let i = 0; i < a.count; i += 2) {
    if (under[i / 2] || tags[i / 2] & BRIDGE) continue;
    const x = 69 * ((a.getX(i) + a.getX(i + 1)) / 2 - p.x),
      z = 69 * ((a.getZ(i) + a.getZ(i + 1)) / 2 - p.z);
    if (Math.hypot(x, z) > radius) continue;
    let nx = a.getX(i) - a.getX(i + 1),
      nz = a.getZ(i) - a.getZ(i + 1);
    const norm = Math.hypot(nx, nz);
    if (!norm) continue;
    nx /= norm;
    nz /= norm;
    for (const side of [-1, 1]) {
      const surface = (d) =>
        route(x + side * nx * d, z + side * nz * d, visible);
      // Clip at the same outer limit as the ribbon. Resolve to < 2 cm.
      let lo = 0,
        hi = 8.4;
      for (let n = 0; n < 9; n++) {
        const mid = (lo + hi) / 2;
        if (surface(mid) != null) lo = mid;
        else hi = mid;
      }
      if (lo < 0.5) continue;
      const edge = water(
        p.x + (x + side * nx * lo) / 69,
        p.z + (z + side * nz * lo) / 69,
      );
      if (edge < -5) continue;
      for (const inset of [0.04, 0.25, 0.75, 1.25, 2, 2.6, 3.5]) {
        if (inset > lo) continue;
        const d = lo - inset,
          y = surface(d);
        if (y == null) continue;
        const u = x + side * nx * d,
          v = z + side * nz * d;
        const soil = ground(u, v);
        probes.push({
          m: mm((i * length) / (a.count - 2)),
          side,
          inset,
          edge: mm(edge),
          x: mm(u),
          z: mm(v),
          y: mm(y),
          soil: mm(soil),
          gap: mm(base(u, v, y, soil)),
        });
      }
    }
  }
  return probes;
}
