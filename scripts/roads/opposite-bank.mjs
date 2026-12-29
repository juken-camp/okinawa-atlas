// Vertical projection of near-shore triangles, in square scene metres.
// The eye is above the route centre. Only terrain can occlude it here.
// Never interpret this area as an on-screen pixel count.
import { pathToFileURL } from "node:url";
import { inspectCourse } from "./geometry.mjs";
import { channelRoutes } from "./channel-routes.mjs";
import { surfaceAt } from "./contact.mjs";
import { shoreDistance } from "../../drive/roads/foreshore.ts";
import { streetGrid } from "../../drive/verge.ts";

const mm = (x) => +x.toFixed(3);
const origin = (u) => Math.floor(u / 128) * 128;
const key = (x, z) => origin(x) * 65536 + origin(z);

export function oppositeBank(ctx, m, radius = 150) {
  const { g, at, length, height } = ctx,
    deck = g.userData.deck,
    t = m / length,
    p = at(t);
  const sea = shoreDistance(deck);
  if (!sea) return;
  const eye = deck(t) * 69 + (g.userData.walk ? 1.656 : 1.449);
  const cx = Math.round(p.x / 2) * 2,
    cz = Math.round(p.z / 2) * 2;
  const tiles = new Map(),
    faces = [];
  let submitted = 0;
  const d = radius / 69;
  for (let left = origin(p.x - d); left <= p.x + d; left += 128)
    for (let top = origin(p.z - d); top <= p.z + d; top += 128) {
      const tile = streetGrid(left, top, cx, cz, height, {
        at,
        length,
        t,
        deck,
      });
      const v = tile.attributes.position,
        I = tile.index;
      tiles.set(
        key(left, top),
        surfaceAt(tile, p.x, p.z, left, top, radius + 2),
      );
      submitted += I.count / 3;
      const x = (k) => (v.getX(k) + left - p.x) * 69;
      const z = (k) => (v.getZ(k) + top - p.z) * 69;
      const y = (k) => v.getY(k) * 69;
      for (let j = 0; j < I.count; j += 3) {
        const a = I.getX(j),
          b = I.getX(j + 1),
          c = I.getX(j + 2);
        const X = (x(a) + x(b) + x(c)) / 3,
          Z = (z(a) + z(b) + z(c)) / 3;
        if (X * X + Z * Z > radius * radius) continue;
        const rise = Math.max(y(a), y(b), y(c)) - Math.min(y(a), y(b), y(c));
        if (rise < 0.02) continue;
        const sd = sea(p.x + X / 69, p.z + Z / 69);
        if (sd < -14 || sd > 2.5) continue;
        const ux = x(b) - x(a),
          uy = y(b) - y(a),
          uz = z(b) - z(a);
        const vx = x(c) - x(a),
          vy = y(c) - y(a),
          vz = z(c) - z(a);
        const flat = 0.5 * Math.abs(ux * vz - uz * vx),
          side = 0.5 * Math.hypot(uy * vz - uz * vy, ux * vy - uy * vx);
        const slope = (Math.atan2(side, flat) * 180) / Math.PI;
        faces.push({
          x: mm(X),
          z: mm(Z),
          r: mm(Math.hypot(X, Z)),
          h: mm((y(a) + y(b) + y(c)) / 3),
          slope: mm(slope),
          side: mm(side),
        });
      }
      tile.dispose();
    }
  const steep = faces.filter((q) => q.slope >= 65);
  const exposed = steep.filter((q) => {
    // Sample the actual split triangles, not the unsmoothed height field.
    for (let k = 0.25; k < q.r - 0.22; k += 0.29) {
      const u = k / q.r,
        x = q.x * u,
        z = q.z * u;
      const hit = tiles.get(key(p.x + x / 69, p.z + z / 69))(x, z);
      if (hit == null) throw Error("missing terrain");
      if (hit > eye + (q.h - eye) * u + 0.055) return false;
    }
    return true;
  });
  const area = (rows) => mm(rows.reduce((s, q) => s + q.side, 0));
  const wall = (rows) => area(rows.filter((q) => q.slope >= 80));
  return {
    m: mm(m),
    triangles: submitted,
    n: faces.length,
    steep: area(steep),
    wall: wall(steep),
    exposed: area(exposed),
    exposedWall: wall(exposed),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const ids = process.env.COURSES?.split(",");
  for (const c of channelRoutes()) {
    if (ids && !ids.includes(c.id)) continue;
    await inspectCourse(c, async (ctx) => {
      await ctx.update(ctx.t);
      console.log(
        JSON.stringify({ id: c.id, ...oppositeBank(ctx, ctx.t * ctx.length) }),
      );
    });
  }
}
