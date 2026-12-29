// Rebuild the loaded neighbourhood from the exact local tiles requested by
// the player. Report transverse offsets, not inferred travelled distances.
// COURSES=route58 STEP=9 RADIUS=150 node scripts/roads/inspect-parallels.mjs
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { roads } from "./loaded-network.mjs";
import { BRIDGE, ONE_WAY, laneCount } from "../../drive/street-profile.ts";
const f = (n) => +n.toFixed(2);
function paths(lines, p, nx, nz) {
  const result = [];
  for (const e of lines) {
    const along = e.v * nx - e.u * nz;
    if (along * along < 0.81 * (e.u * e.u + e.v * e.v)) continue;
    const x = e.x - p.x,
      z = e.z - p.z,
      t = (x * nz - z * nx) / along;
    if (t < 0 || t > 1) continue;
    const d = ((x + t * e.u) * nx + (z + t * e.v) * nz) * 69;
    if (Math.abs(d) <= 12) result.push([f(d), e.code & 7, !!(e.code & 8)]);
  }
  return result;
}
for (const course of selected()) {
  const c = process.env.STATION
    ? { ...course, metres: +process.env.STATION }
    : course;
  await inspectCourse(c, async ({ g, at, requests, length, t }) => {
    const { graph, sides } = await roads(requests, at(t));
    const { position, crossAxis, roadWidth, uv, vergeM } = g.attributes;
    let last = -Infinity;
    for (let j = 0; j < position.count; j += 2) {
      const m = uv.getY(j);
      if (
        Math.abs(m - t * length) > Number(process.env.RADIUS ?? 85) ||
        m - last < Number(process.env.STEP ?? 9) - 0.04
      )
        continue;
      last = m;
      const nx = crossAxis.getX(j),
        nz = crossAxis.getY(j);
      const p = {
        x: (position.getX(j) + position.getX(j + 1)) * 0.5,
        z: (position.getZ(j) + position.getZ(j + 1)) * 0.5,
      };
      const vehicle = [];
      for (const [e, d] of graph.parallels(p, nx, nz, 21)) {
        const flow =
          e.bits & ONE_WAY
            ? Math.sign(e.dz * nx - e.dx * nz) * (e.detail?.reverse ? -1 : 1)
            : 0;
        vehicle.push([
          f(d),
          laneCount(e.bits),
          f(e.width),
          flow,
          !!(e.bits & BRIDGE),
          e.detail?.rank ?? 0,
        ]);
      }
      vehicle.sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]));
      console.log(
        JSON.stringify({
          id: c.id,
          m: f(m),
          w: f(roadWidth.getX(j)),
          right: f(vergeM.getX(j)),
          left: f(vergeM.getY(j)),
          basis: g.userData.sideBasis[j / 2],
          paths: paths(sides, p, nx, nz),
          vehicle,
        }),
      );
    }
  });
}
