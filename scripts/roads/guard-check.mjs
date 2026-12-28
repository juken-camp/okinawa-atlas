// Longitudinal folds on the supplementary steel. Compare their heights
// against the two existing wayside strips using neighbourhood's published
// 3 m road query and 2.25 m post pitch limit. Verify the actual player
// separately with SPACE and STROLL in capture.mjs.
import { Color } from "three";
import { inspectCourse } from "./geometry.mjs";
import { barrierRoutes } from "./barrier-routes.mjs";
import { selected } from "./courses.mjs";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const toTenth = (x) => Math.round(x * 690) / 10;
const key = (row) => row.join(",");
const sites = new Set(
  ["3501-1737", "3501-1738", "3507-1730"].flatMap((t) =>
    JSON.parse(gunzipSync(readFileSync("public/wayside/" + t + ".bin")))
      .filter((r) => r[0] === "rail")
      .map((r) => key(r.slice(1))),
  ),
);
function foldEdges(mesh) {
  if (!mesh?.visible) return [];
  const { position: p, color: c, uv } = mesh.geometry.attributes;
  const idx = mesh.geometry.index;
  const at = (i) => [
    p.getX(i) + 69 * mesh.position.x,
    p.getZ(i) + 69 * mesh.position.z,
    p.getY(i),
  ];
  const out = [];
  const tag = new Color(0xe3e3d7);
  const top = (i) =>
    uv.getY(i) < 0 &&
    Math.abs(c.getX(i) - tag.r) < 0.0002 &&
    Math.abs(c.getZ(i) - tag.b) < 0.0002;
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i),
      b = idx.getX(i + 1);
    if (top(a) && top(b))
      out.push({ a: at(a), b: at(b), low: at(a - 7), low2: at(b - 7) });
  }
  return out;
}
function projected(edges, x, z) {
  let h,
    d = 0.25 ** 2;
  for (const { a, b, low, low2 } of edges) {
    const u = b[0] - a[0],
      v = b[1] - a[1];
    const t = Math.max(
      0,
      Math.min(1, ((x - a[0]) * u + (z - a[1]) * v) / (u * u + v * v || 1)),
    );
    const delta = (x - a[0] - t * u) ** 2 + (z - a[1] - t * v) ** 2;
    if (delta < d) {
      d = delta;
      h = [low[2] + t * (low2[2] - low[2]), a[2] + t * (b[2] - a[2])];
    }
  }
  return h;
}
const q = (n) => Number(n.toFixed(3));
for (const c of process.env.COURSES ? selected() : barrierRoutes()) {
  await inspectCourse(c, ({ scene, g, at, length, height }) => {
    const mesh = scene.getObjectByName("road-details"),
      edges = foldEdges(mesh);
    const roads = [];
    const { roadWidth, offsetM } = g.attributes;
    const n = roadWidth.count / 2 - 1;
    for (let m = 0; m <= length; m += 3) {
      const p = at(m / length);
      roads.push({
        x: p.x * 69,
        z: p.z * 69,
        w: roadWidth.getX(2 * Math.round((n * m) / length)),
        y: g.userData.deck(m / length) * 69,
      });
    }
    let visible = 0,
      near = 0,
      covered = 0,
      exposed = 0,
      fullExposed = 0,
      max = 0,
      missing = 0,
      gap = Infinity,
      intrusions = 0;
    for (const [, U, V, X, Z] of g.userData.guardRails) {
      const row = [U, V, X, Z].map(toTenth);
      if (!sites.has(key(row))) throw Error("unmatched rail");
      const [u, v, b, d] = row,
        dx = b - u,
        dz = d - v,
        l = Math.hypot(dx, dz);
      const count = Math.ceil(l / 2.25);
      for (let j = 0; j < count; j++) {
        const x = u + (dx * (j + 0.5)) / count,
          z = v + (dz * (j + 0.5)) / count;
        let best = Infinity,
          p;
        for (const r of roads) {
          const e = (x - r.x) ** 2 + (z - r.z) ** 2;
          if (e < best) {
            best = e;
            p = r;
          }
        }
        const r = Math.sqrt(best);
        // Include every position where the fixture could be rendered on a
        // full traversal. No assumption about the live actor limit or culling.
        if (r > 8.6 || r < p.w / 2 + 0.55) continue;
        visible++;
        const y = r < p.w / 2 + 2 ? p.y : height(x / 69, z / 69) * 69;
        const stations = [0.02, 0.25, 0.5, 0.75, 0.98];
        let seen = 0,
          leaked = 0;
        for (const t of stations) {
          const a = u + (dx * (j + t)) / count,
            b = v + (dz * (j + t)) / count;
          const surface = projected(edges, a, b);
          if (!surface) continue;
          const leak = Math.max(
            0,
            surface[0] - (y + 0.48),
            y + 0.84 - surface[1],
          );
          if (leak > 0.002) {
            exposed++;
            leaked++;
            if (process.env.DEBUG)
              console.error(
                c.id,
                row,
                j,
                t,
                q(leak),
                surface.map(q),
                q(y),
                q(r),
              );
          }
          max = Math.max(max, leak);
          seen++;
          near++;
        }
        if (seen === 5) {
          covered++;
          fullExposed += leaked;
        }
        if (seen === 0) missing++;
      }
    }
    for (let i = 0; i <= n; i++) {
      const p = at(i / n),
        a = g.attributes.crossAxis;
      const x = 69 * p.x + a.getX(i * 2) * offsetM.getX(i * 2),
        z = 69 * p.z + a.getY(i * 2) * offsetM.getX(i * 2);
      let clearance = Infinity;
      for (const { a, b } of edges) {
        const u = b[0] - a[0],
          v = b[1] - a[1];
        const t = Math.max(
          0,
          Math.min(1, ((x - a[0]) * u + (z - a[1]) * v) / (u * u + v * v || 1)),
        );
        clearance = Math.min(
          clearance,
          Math.hypot(x - a[0] - t * u, z - a[1] - t * v) -
            0.069 -
            (c.mode === "walk" ? 0.27 : 0.84),
        );
      }
      if (clearance < 0) intrusions++;
      gap = Math.min(gap, clearance);
    }
    console.log(
      JSON.stringify({
        id: c.id,
        ...g.userData.guards,
        visible,
        covered,
        missing,
        near,
        exposed,
        fullExposed,
        max: q(max),
        gap: q(gap),
        intrusions,
      }),
    );
  });
}
