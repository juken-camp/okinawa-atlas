// Signed separation at an actual xy intersection, not a grade estimate
// from layer tags. Sample indexed screen meshes by vertical projection.
import { pathToFileURL } from "node:url";
import { gradeRoutes } from "./grade-routes.mjs";
import { project } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";
import { streetGrid } from "../../drive/verge.ts";

export async function checkLevels(c) {
  return inspectCourse(
    c,
    async ({ g, scene, at, length, t, height, update }) => {
      await update(t);
      const [lon, lat] = c.intersection;
      const p = project({ lon, lat }),
        x = p.x,
        z = p.z;
      const road = scene.children.find(
        (q) => q.geometry?.attributes.carriage,
      ).geometry;
      const mesh = surfaceAt(road, x, z),
        deck = surfaceAt(g, x, z);
      const u = Math.floor(x / 128) * 128,
        v = Math.floor(z / 128) * 128;
      const tile = streetGrid(
        u,
        v,
        2 * Math.round(x / 2),
        2 * Math.round(z / 2),
        height,
        { at, length, t, deck: g.userData.deck },
      );
      const soil = surfaceAt(tile, x, z, u, v);
      const d = at(t + 1 / length)
        .sub(at(t - 1 / length))
        .normalize();
      const theta = (c.axis * Math.PI) / 180;
      const alignment = Math.abs(d.x * Math.sin(theta) - d.z * Math.cos(theta));
      if (alignment < 0.95)
        throw Error(c.id + " route bearing changed: " + alignment);
      const { position: a, carriage: q } = road.attributes;
      let samples = 0,
        wrong = 0,
        gap = Infinity,
        buried = -Infinity,
        mid;
      for (const dx of [-0.65, 0, 0.65])
        for (const dz of [-0.65, 0, 0.65]) {
          const h = deck(dx, dz);
          if (h === undefined) continue;
          const values = [];
          mesh(dx, dz, (i, j, k, s, b, e) => {
            // The carriage x coordinate points across the branch, so its
            // derivative along the active route approximates the crossing sine.
            const ax = a.getX(j) - a.getX(i),
              az = a.getZ(j) - a.getZ(i),
              bx = a.getX(k) - a.getX(i),
              bz = a.getZ(k) - a.getZ(i);
            const da = q.getX(j) - q.getX(i),
              db = q.getX(k) - q.getX(i),
              det = (ax * bz - az * bx) * 69;
            if (Math.abs(det) < 1e-8) return false;
            const dot =
              ((da * bz - db * az) * d.x + (db * ax - da * bx) * d.z) / det;
            if (Math.abs(dot) < 0.25) return false;
            const lateral = Math.abs(
              q.getX(i) * s + q.getX(j) * b + q.getX(k) * e,
            );
            if (lateral > 1.22) return false;
            values.push({
              h: 69 * (a.getY(i) * s + a.getY(j) * b + a.getY(k) * e),
              lateral,
            });
            return false;
          });
          values.sort((a, b) => a.lateral - b.lateral);
          if (!values.length) continue;
          const y = values[0].h;
          const delta = (h - y) * (c.upper ? 1 : -1);
          if (!dx && !dz) mid = delta;
          gap = Math.min(gap, delta);
          buried = Math.max(buried, soil(dx, dz) - Math.min(h, y));
          samples++;
          if (delta < 5.2) wrong++;
        }
      tile.dispose();
      return {
        id: c.id,
        samples,
        wrong,
        mid,
        active: deck(0, 0),
        ground: height(x, z) * 69,
        gap,
        buried,
        n: g.userData.gradeSeparation,
      };
    },
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of gradeRoutes()) {
    if (process.env.COURSES && !process.env.COURSES.split(",").includes(c.id))
      continue;
    console.log(
      JSON.stringify(await checkLevels(c), (_, v) =>
        typeof v === "number" ? +v.toFixed(4) : v,
      ),
    );
  }
