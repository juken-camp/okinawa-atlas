// Diagnostic sight lines using an already captured street-level pose.
// Every eight nominal columns at a fixed horizontal angle. A pitch changes
// the actual pixel column slightly. Only the elevation mesh occludes these
// rays, not trees, street furniture, buildings, the asphalt or the HUD.
// INPUT: COURSES=... VIEW=left node scripts/roads/sea-view.mjs "$SHOTS"
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";
import { streetGrid } from "../../drive/verge.ts";
import { readFileSync as read } from "node:fs";
import { gunzipSync } from "node:zlib";
import pages from "../../drive/wayside.json" with { type: "json" };
import { waterDistance } from "./sea-measure.mjs";
for (const c of selected()) {
  const stats = JSON.parse(read(process.argv[2] + "/" + c.id + "/stats.json")),
    view = stats.views[process.env.VIEW || "left"];
  if (!view || stats.course.id !== c.id || view.euler[2] !== 0)
    throw Error("choose a matching level view");
  const {
      fov,
      euler: [pitch, yaw],
      camera: [x, y, z],
    } = view,
    { width, height: H } = stats.viewport;
  const scale = H / (2 * Math.tan((fov * Math.PI) / 360));
  const coast = [];
  for (const id of pages) {
    const rows = JSON.parse(gunzipSync(read("public/wayside/" + id + ".bin")));
    for (const [k, a, b, u, v] of rows)
      if (k === "coast" && Math.hypot(a - x * 69, b - z * 69) < 1200)
        coast.push([a - x * 69, b - z * 69, u - a, v - b]);
  }
  const measure = (u, v) => waterDistance(coast, u, v);
  await inspectCourse({ ...c, metres: view.metres }, async (ctx) => {
    const { at, height, length, g } = ctx,
      t = view.metres / length,
      deck = g.userData.deck;
    await ctx.update(t);
    const fields = new Map();
    function elevation(u, v) {
      const a = Math.floor((x + u / 69) / 128) * 128,
        b = Math.floor((z + v / 69) / 128) * 128,
        k = a + ":" + b;
      if (!fields.has(k)) {
        let grid = streetGrid(
          a,
          b,
          Math.round(x / 2) * 2,
          Math.round(z / 2) * 2,
          height,
          { at, length, t, deck },
        );
        fields.set(k, surfaceAt(grid, x, z, a, b, 600));
        grid.dispose();
      }
      return fields.get(k)(u, v);
    }
    const rays = [];
    const round = (d) => +d.toFixed(3);
    for (let col = 0; col <= width; col += 8) {
      const r = (col - width * 0.5) / scale;
      let limit = Infinity;
      const output = [];
      for (let d = 1; d <= 575; d += 1) {
        // Sample projected rows at a constant horizontal field angle.
        const a = -Math.sin(yaw) + r * Math.cos(yaw),
          b = -Math.cos(yaw) - r * Math.sin(yaw);
        const u = d * a,
          v = d * b,
          raw = height(x + u / 69, z + v / 69) * 69,
          h = elevation(u, v);
        const top = d * Math.sin(pitch) - (h - y * 69) * Math.cos(pitch);
        const w = d * Math.cos(pitch) + (h - y * 69) * Math.sin(pitch);
        const row = H / 2 + (scale * top) / w;
        const shore = measure(u, v);
        if (row < limit && w > 0) {
          limit = row;
          output.push([col, row, d, raw, h, shore, u, v].map(round));
        }
      }
      rays.push(output);
    }
    // A line passing through the corner of a headland can see a tall
    // offshore spike despite correct levels on road-normal sections.
    const wet = rays.flat().filter((p) => p[5] > 2 && p[2] > 40 && p[2] < 260);
    const high = wet.filter((p) => p[4] > 1);
    console.log(
      JSON.stringify({
        id: c.id,
        view: process.env.VIEW || "left",
        m: view.metres,
        rays: rays.length,
        wet: wet.length,
        over: high.length,
        max: wet.length ? Math.max(...wet.map((p) => p[4])) : null,
        worst: high.sort((a, b) => b[4] - a[4])[0] ?? null,
      }),
    );
  });
}
