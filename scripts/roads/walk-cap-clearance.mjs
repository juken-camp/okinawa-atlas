// The guide strip uses world-space Float32 vertices. Test both ends of
// the short walking search against both host tangents in double precision.
// This measures the cap plane, independently of any visible pavement below.
import assert from "node:assert/strict";
import { bridgeWalks } from "./bridge-walks.mjs";
import { plan, pathAt, project, coord } from "./courses.mjs";
import { winding } from "./model.mjs";
import { roadGeometry } from "../../drive/roads/ribbon.ts";

const trips = bridgeWalks().filter((c) => !c.id.endsWith("-rev"));
const offsets = [
  -0.84, -0.78, -0.735, -0.7, -0.64, -0.56, -0.48, -0.42, -0.39, -0.32, -0.25,
  -0.1, -0.05, -0.025, 0, 0.05, 0.25, 0.55,
];

export function closestPin(route, at, pin) {
  const a = project(pin);
  let gap = Infinity,
    m;
  function check(d) {
    if (d < 0 || d > route.length) return;
    const r = a.distanceTo(at(d / route.length)) * 69;
    if (r < gap) {
      gap = r;
      m = d;
    }
  }
  for (let k = 0; k < route.length; k++) check(k);
  check(route.length);
  const mid = m;
  for (let j = -100; j <= 100; j++) check(mid + j / 100);
  return { m, gap };
}
function measure(c, end) {
  const { route } = plan(c),
    { at, size } = pathAt(route);
  const g = roadGeometry(at, route.length, true, () => 0.1);
  try {
    const p = g.attributes.position,
      k = end ? p.count - 2 : 0,
      sign = end ? 1 : -1;
    const x = p.getX(k),
      z = p.getZ(k),
      u = p.getX(k + 1),
      v = p.getZ(k + 1);
    const nx = sign * (z - v),
      nz = sign * (u - x),
      w = Math.hypot(nx, nz);
    const q = at(end),
      dx = (x + u) * 0.5 - q.x,
      dz = (z + v) * 0.5 - q.z;
    const base = 0.095 / size,
      reach = 1.56 / route.length;
    const clearance = (forward, back) => {
      const d = at(Math.min(1, end + forward))
        .sub(at(Math.max(0, end - back)))
        .normalize();
      // Signed worst clearance at the two outer edges, in mm.
      return (
        (((dx * nx + dz * nz) * 69 - 0.65 * Math.abs(d.z * nx - d.x * nz)) *
          1000) /
        w
      );
    };
    const a = clearance(base, 0.55 * base),
      b = clearance(reach, reach);
    const t = winding(g);
    assert.ok(Number.isFinite(a + b) && !t.flipped && !t.flat, c.id);
    return { a, b, mm: Math.hypot(dx, dz) * 69000 };
  } finally {
    g.dispose();
  }
}
if (import.meta.main)
  for (const c of trips.filter((c) => c.id.startsWith("path-"))) {
    const outer = trips.find(
      (r) => r.way === c.way && r.id.startsWith("outer-"),
    );
    const { route } = plan(outer),
      { at } = pathAt(route);
    for (const side of ["from", "to"]) {
      const { m, gap } = closestPin(route, at, c[side]);
      const sign = side === "from" ? -1 : 1;
      const landward = m + sign * 52;
      if (gap > 1.3 || landward < 0 || landward > route.length) {
        console.log(
          JSON.stringify({ id: c.id, side, skipped: true, gap, landward }),
        );
        continue;
      }
      const point = (d) => ({ ...coord(at(d / route.length)), name: c.region });
      const rows = [];
      for (const d of offsets) {
        const a = d === 0 ? c[side] : point(m - sign * d),
          b = point(landward);
        for (const end of [0, 1])
          rows.push({
            d,
            end,
            ...measure(
              { ...c, metres: 1, from: end ? b : a, to: end ? a : b },
              end,
            ),
          });
      }
      console.log(JSON.stringify({ id: c.id, side, m, gap, rows }));
    }
  }
