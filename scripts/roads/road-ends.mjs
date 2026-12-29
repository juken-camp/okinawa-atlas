// Trace the centre of each terminal chord beyond the end of the trip.
// Stop at a missing surface or road edge. This sampler never extends
// the guide and makes no assumption that the player can keep going.
import { pathToFileURL } from "node:url";
import { surfaceAt } from "./contact.mjs";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { streetGrid } from "../../drive/verge.ts";

const round = (v) => Number(v.toFixed(3));
export function approachHeights(
  { at, length, g, scene, height },
  end = 1,
  total = 80,
  aligned = false,
) {
  const p = at(end),
    v = p
      .clone()
      .sub(at(end + ((end ? -1 : 1) * 4) / length))
      .normalize();
  const branch = scene.children.find(
    (o) => o.geometry?.attributes.carriage,
  )?.geometry;
  const field = branch.attributes.carriage;
  const read = surfaceAt(branch, p.x, p.z);
  const tiles = new Map();
  function ground(x, z) {
    const u = Math.floor(x / 128) * 128,
      w = Math.floor(z / 128) * 128;
    const key = u + ":" + w;
    let tile = tiles.get(key);
    if (!tile) {
      const plane = streetGrid(
        u,
        w,
        Math.round(p.x / 2) * 2,
        Math.round(p.z / 2) * 2,
        height,
        { at, t: end, length, deck: g.userData.deck },
      );
      tile = { read: surfaceAt(plane, p.x, p.z, u, w), plane };
      tiles.set(key, tile);
    }
    return tile.read((x - p.x) * 69, (z - p.z) * 69);
  }
  const rows = [];
  for (let s = 0; s <= total; s++) {
    const x = v.x * s,
      z = v.z * s,
      X = p.x + x / 69,
      Z = p.z + z / 69;
    const h = read(x, z, (a, b, c, l, m, n) => {
      // Keep the original maximum-height projection as the default.
      // An additional directional trace separates a flyover roof from
      // the travelled surface. Never discard a sample based on height.
      if (aligned) {
        const p = branch.attributes.position;
        const X = p.getX(b) - p.getX(a),
          Z = p.getZ(b) - p.getZ(a);
        const U = p.getX(c) - p.getX(a),
          V = p.getZ(c) - p.getZ(a);
        const r = field.getX(b) - field.getX(a),
          s = field.getX(c) - field.getX(a);
        const dx = r * V - s * Z,
          dz = s * X - r * U;
        if (Math.abs(dx * v.x + dz * v.z) > 0.7 * Math.hypot(dx, dz))
          return false;
      }
      const u = field.getX(a) * l + field.getX(b) * m + field.getX(c) * n;
      const w = field.getZ(a) * l + field.getZ(b) * m + field.getZ(c) * n;
      return Math.abs(u) < 0.93 * w;
    });
    if (h === undefined) break;
    const soil = ground(X, Z);
    if (soil === undefined) break;
    rows.push([s, h, soil, height(X, Z) * 69]);
  }
  for (const tile of tiles.values()) tile.plane.dispose();
  return rows;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected()) {
    await inspectCourse(c, async (ctx) => {
      for (const end of [0, 1]) {
        await ctx.update(end);
        const rows = approachHeights(ctx, end, 80, process.env.ALIGNED === "1"),
          n = Math.max(0, rows.length - 1);
        const stations = rows
          .slice(1)
          .map(([s, h]) => 100 * Math.abs(h - rows[s - 1][1]));
        const roof = rows.map(([, h, v]) => v - h);
        const tags = rows.map(([, h, v, g]) => g - h);
        const clip = (arr, v) => arr.filter((x) => x > v).length;
        const result = {
          id: c.id,
          end,
          n,
          peak: round(Math.max(0, ...stations)),
          over: clip(stations, 15),
          severe: clip(stations, 30),
          covered: clip(roof, 0.02),
          raw: round(tags[0] ?? 0),
          penetration: round(Math.max(0, ...roof)),
          sink: round(Math.max(0, ...roof.map((x) => -x))),
        };
        if (process.env.TRACE) result.rows = rows.map((r) => r.map(round));
        console.log(JSON.stringify(result));
      }
    });
  }
}
