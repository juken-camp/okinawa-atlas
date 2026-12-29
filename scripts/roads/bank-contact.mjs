// Measure the actual terrain triangles under the secondary roads. A vertical
// distance here is a warning, not proof of a hole. Bridges, sloping fills and
// the main road foundation all legitimately lift the asphalt above the soil.
import { pathToFileURL } from "node:url";
import { streetGrid } from "../../drive/verge.ts";
import { surfaceAt } from "./contact.mjs";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";

export function bankContact({ scene, g, at, length, height }, t, max = 85) {
  const p = at(t),
    v = p
      .clone()
      .sub(at(t - 4 / length))
      .normalize();
  const grids = new Map();
  const geom = scene.children.find(
    (o) => o.geometry?.attributes.carriage,
  )?.geometry;
  const { position: pos } = geom.attributes,
    { deck } = g.userData;
  const rel = (i) => {
    const x = (pos.getX(i) - p.x) * 69,
      z = (pos.getZ(i) - p.z) * 69;
    return [x, z, pos.getY(i) * 69];
  };
  const terrain = (x, z) => {
    const left = Math.floor((p.x + x / 69) / 128) * 128,
      top = Math.floor((p.z + z / 69) / 128) * 128;
    const id = left + ":" + top;
    if (!grids.has(id)) {
      const grid = streetGrid(
        left,
        top,
        Math.round(p.x / 2) * 2,
        Math.round(p.z / 2) * 2,
        height,
        { at, length, t, deck },
      );
      grids.set(id, surfaceAt(grid, p.x, p.z, left, top));
      grid.dispose();
    }
    return grids.get(id)(x, z);
  };
  // Keep the raw soil distance even where there is an engineered deck.
  // To distinguish open air from a supported ramp, project onto the
  // underside and abutment batch too. Ignore all faces above the paving.
  const steel = scene.getObjectByName("road-steel");
  const pad =
    steel?.visible &&
    surfaceAt(
      steel.geometry,
      p.x,
      p.z,
      steel.position.x,
      steel.position.z,
      140,
      69 * steel.scale.x,
    );
  const r = {
    samples: 0,
    covered: 0,
    lift: 0,
    drop: 0,
    peak: 0,
    unsupported: 0,
    gap: 0,
  };
  for (let k = 0; k < geom.index.count; k += 3) {
    const corners = [0, 1, 2].map((i) => rel(geom.index.getX(k + i)));
    const [x, z, h] = [0, 1, 2].map((i) =>
      corners.reduce((sum, c) => sum + c[i] / 3, 0),
    );
    const d = Math.abs(v.z * x - v.x * z),
      m = v.x * x + v.z * z;
    if (m < 0 || m > max || d < 8.4 || d > 27) continue;
    for (const [a, b, c] of [[x, z, h], ...corners]) {
      const u = x * 0.24 + a * 0.76,
        w = z * 0.24 + b * 0.76;
      const level = h * 0.24 + c * 0.76;
      const dy = terrain(u, w) - level;
      if (!Number.isFinite(dy)) throw Error("missing streetGrid");
      r.samples++;
      if (dy > 0.05) r.covered++;
      if (dy < -0.65) r.lift++;
      r.peak = Math.max(r.peak, dy);
      r.drop = Math.max(r.drop, -dy);
      let gap = -dy;
      if (gap > 0.02 && pad) {
        const pos = steel.geometry.attributes.position;
        const below = pad(
          u,
          w,
          (a, b, c, x, y, z) =>
            (pos.getY(a) * x + pos.getY(b) * y + pos.getY(c) * z) *
              69 *
              steel.scale.x <=
            level + 0.003,
        );
        if (below !== undefined) gap = Math.min(gap, level - below);
      }
      if (gap > 0.65) r.unsupported++;
      r.gap = Math.max(r.gap, gap);
    }
  }
  for (const k of ["peak", "drop", "gap"]) r[k] = +r[k].toFixed(3);
  return r;
}

export const windows = {
  "coast-walk-rev": [5696, 3486],
  itoman: [1106],
  shuri: [3061],
  naha: [1106],
  kurima: [86],
  ishigaki: [2211],
};
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected()) {
    const stations = windows[c.id];
    if (!stations) continue;
    await inspectCourse({ ...c, metres: stations[0] }, async (ctx) => {
      for (const m of stations) {
        await ctx.update(m / ctx.length);
        console.log(
          JSON.stringify({ id: c.id, m, ...bankContact(ctx, m / ctx.length) }),
        );
      }
    });
  }
}
