// Local audit of the rise on each side of the carriageway. Sample at
// a different phase and resolution with AUDIT=1. No network access.
import { terrain, fittedTerrain, inspectCourse } from "./geometry.mjs";
import { plan, pathAt } from "./courses.mjs";
import { causewayRoutes } from "./bridge-routes.mjs";
import { shoreRoutes } from "./shore-routes.mjs";
import { surfaceAt } from "./contact.mjs";
import { streetGrid } from "../../drive/verge.ts";

const walk = process.env.EAST_WALK === "1";
const c = walk
    ? shoreRoutes().find((c) => c.id === "shore-uruma-walk")
    : causewayRoutes()[0],
  { route } = plan(c),
  { at } = pathAt(route);
const mm = (x) => +x.toFixed(4);
const check = process.env.AUDIT === "2";
const audit = process.env.AUDIT === "1";
const points = [];
for (
  let m = walk ? 672.7 : check ? 6.7 : audit ? 7.3 : 10;
  m < (walk ? 1556 : route.length - 10);
  m += check ? 3.8 : audit ? 4.1 : 10
) {
  const p = at(m / route.length),
    q = at((m + 1) / route.length)
      .sub(p)
      .normalize();
  for (
    let d = check ? -78.3 : audit ? -69.5 : -80;
    d <= 80;
    d += check ? 2.15 : audit ? 2.3 : 5
  )
    points.push({ m, d, x: p.x + (q.z * d) / 69, z: p.z - (q.x * d) / 69 });
}
async function compare(enabled) {
  if (!process.env.STREET) {
    const h = enabled ? fittedTerrain(c.area) : terrain(c.area);
    return points.map(({ x, z }) => 69 * h(x, z));
  }
  process.env.EARTHWORK = enabled ? "1" : "0";
  return inspectCourse(c, async ({ height, g, length, update }) => {
    const values = [];
    let metres = -100,
      tile,
      calc;
    for (const { x, z, m } of points) {
      if (m - metres >= 60) {
        metres = m;
        const t = m / length,
          p = at(t);
        await update(t);
        tile = new Map();
        calc = (x, z) => {
          const left = Math.floor(x / 128) * 128,
            top = Math.floor(z / 128) * 128;
          const k = left * 65536 + top;
          if (!tile.has(k)) {
            const grid = streetGrid(
              left,
              top,
              Math.round(p.x / 2) * 2,
              Math.round(p.z / 2) * 2,
              height,
              { at, t, length, deck: g.userData.deck },
            );
            tile.set(k, surfaceAt(grid, p.x, p.z, left, top, 133));
            grid.dispose();
          }
          const y = tile.get(k)((x - p.x) * 69, (z - p.z) * 69);
          if (y === undefined) throw Error("No terrain at " + m);
          return y;
        };
      }
      values.push(calc(x, z));
    }
    return values;
  });
}
const before = await compare(false),
  after = await compare(true);
console.log(
  points
    .map(({ m, d, x, z }, i) =>
      [m, d, x * 128, z * 128, mm(before[i]), mm(after[i])].join(" "),
    )
    .join("\n"),
);
