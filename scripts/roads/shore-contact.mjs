// Compare candidate heights with the actual streetGrid triangles. A
// building’s real bottom may be LOWER (height and anchor term in city).
// A gap to soil at a bridge does not imply an unsupported bridge. Keep
// the same points across runs to isolate added gaps and penetrations.
import { pathToFileURL } from "node:url";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { foundationGap, surfaceAt } from "./contact.mjs";
import { selected } from "./courses.mjs";
import { buildingWalls } from "../../drive/roads/facades.ts";
import { streetGrid } from "../../drive/verge.ts";
export const stations = {
  "coast-walk-rev": [580, 5730, 10880, 12480],
  "shore-ishigaki-w-car": [1080],
  "shore-ishigaki-nw-walk": [955],
  "shore-central-car": [105],
  "shore-kume-e-car": [205],
  "shore-kume-ne-walk": [155],
  "shore-miyako-s-car": [455],
  "shore-miyako-e-walk": [205],
  "shore-tokashiki-car": [1205],
  "shore-north-car": [2355, 2805],
  "shore-itoman-car": [1330],
  "shore-tomigusuku-walk": [1105],
  "shore-uruma-walk": [180],
  "shore-motobu-walk": [2930],
};
const round = (x) => +x.toFixed(3);
export function shoreContact({ g, scene, at, height, length }, t, radius = 92) {
  const p = at(t),
    tiles = new Map();
  const { deck, utilities } = g.userData;
  const result = {
    walls: [],
    road: [],
    open: [],
    pole: [],
    unsupported: [],
    supported: [],
  };
  const ribbon = surfaceAt(g, p.x, p.z, 0, 0, radius + 1);
  const visible = ribbonFilter(g);
  const clearance = foundationGap(scene, p, radius + 1);
  let beneath;
  const mesh = scene.children.find((o) => o.name === "road-details");
  const support = mesh?.visible && mesh.geometry.userData.retaining;
  const cast =
    support &&
    surfaceAt(
      mesh.geometry,
      p.x,
      p.z,
      mesh.position.x,
      mesh.position.z,
      radius + 1,
      mesh.scale.x * 69,
    );
  function reaches(x, z, high, low) {
    if (!cast) return false;
    const pos = mesh.geometry.attributes.position;
    let top = -Infinity,
      base = Infinity;
    cast(x, z, (a, b, c, f, u, v) => {
      if (a < support[0] || a >= support[1]) return false;
      const y =
        (pos.getY(a) * f + pos.getY(b) * u + pos.getY(c) * v) *
          mesh.scale.y *
          69 +
        mesh.position.y * 69;
      top = Math.max(top, y);
      base = Math.min(base, y);
      return true;
    });
    return top >= high - 0.03 && base <= low + 0.03;
  }
  function sample(x, z, level, group) {
    const u = (x - p.x) * 69,
      v = (z - p.z) * 69;
    if (u * u + v * v > radius * radius) return;
    const a = Math.floor(x / 128) * 128,
      b = Math.floor(z / 128) * 128;
    const id = a + ":" + b;
    if (!tiles.has(id)) {
      const grid = streetGrid(
        a,
        b,
        Math.round(p.x / 2) * 2,
        Math.round(p.z / 2) * 2,
        height,
        { at, length, t, deck },
      );
      tiles.set(id, surfaceAt(grid, p.x, p.z, a, b, radius + 1));
      grid.dispose();
    }
    const y = tiles.get(id)(u, v);
    if (!Number.isFinite(y)) throw Error("terrain gap");
    const point = [round(u), round(v), round(level * 69 - y)];
    result[group].push(point);
    if (group === "road") {
      const gap = clearance(u, v, level * 69, y);
      if (gap > 0.65) {
        // Keep overlapping main and secondary roads in the results too.
        // They can show a drop to soil even under visible main asphalt.
        const main = ribbon(u, v, visible);
        beneath ??= foundationGap(scene, p, radius + 1, "road-details");
        result.open.push([
          ...point,
          round(gap),
          main == null ? null : round(main - level * 69),
          round(beneath(u, v, level * 69, y)),
        ]);
      }
    }
    if (group === "walls" && point[2] > 0.05) {
      const supported = reaches(u, v, level * 69, y);
      result[supported ? "supported" : "unsupported"].push(point);
    }
  }
  for (const wall of scene.children.map(buildingWalls)) {
    if (!wall) continue;
    for (let i = 0; i < wall.length; i += 4) {
      const x = wall[i],
        z = wall[i + 1],
        dx = wall[i + 2] - x,
        dz = wall[i + 3] - z;
      const n = Math.ceil((69 * Math.hypot(dx, dz)) / 2);
      if (!n || Math.hypot(x - p.x, z - p.z) * 69 > radius + 2 * n) continue;
      const bottom = Math.min(height(x, z), height(x + dx, z + dz)) - 0.055;
      for (let k = 0; k <= n; k++)
        sample(x + (dx * k) / n, z + (dz * k) / n, bottom, "walls");
    }
  }
  const geom = scene.children.find(
    (o) => o.geometry?.attributes.carriage,
  ).geometry;
  const { position: a } = geom.attributes;
  for (let i = 0; i < geom.index.count; i += 3) {
    const l = geom.index.getX(i),
      u = geom.index.getX(i + 1),
      v = geom.index.getX(i + 2);
    const mid = (f) => (a[f](l) + a[f](u) + a[f](v)) / 3;
    sample(mid("getX"), mid("getZ"), mid("getY"), "road");
  }
  const poles = new Set();
  const put = (x, z) => {
    const id = x + ":" + z;
    if (poles.has(id) || Math.hypot(x - p.x, z - p.z) * 69 > radius) return;
    poles.add(id);
    sample(x, z, height(x, z), "pole");
  };
  if (utilities) {
    for (const [x, z] of utilities[0]) put(x, z);
    for (const [x, z, X, Z] of utilities[1]) {
      put(x, z);
      put(X, Z);
    }
  }
  return result;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected())
    for (const m of stations[c.id] ?? []) {
      await inspectCourse({ ...c, metres: m }, async (ctx) => {
        const t = m / ctx.length;
        await ctx.update(t);
        console.log(JSON.stringify({ id: c.id, m, ...shoreContact(ctx, t) }));
      });
    }
}
