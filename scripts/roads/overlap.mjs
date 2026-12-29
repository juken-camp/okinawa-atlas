// Probe the vertical space above the ribbon, including bridges and ramps.
// A render-order check alone can miss an actual road on the same level.
import { pathToFileURL } from "node:url";
import { inspectCourse } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";
import { selected } from "./courses.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";

export function overlaps({ g, length, at, size, scene, c, t }, radius = 112) {
  const { offsetM: o } = g.attributes;
  const n = o.count / 2 - 1;
  const street = scene.children.find(
    (m) => m.geometry?.attributes.carriage,
  ).geometry;
  const focus = at(t);
  const surface = surfaceAt(g, focus.x, focus.z),
    roof = surfaceAt(street, focus.x, focus.z);
  const report = {
    id: c.id,
    n: 0,
    missing: 0,
    carried: 0,
    edgeGap: 0,
    high: 0,
    above: 0,
    over: 0,
    large: 0,
    guide: 0,
    peak: 0,
    station: 0,
    side: 0,
  };
  for (
    let j = Math.max(0, Math.ceil((t * length - radius) * 4));
    j <= 4 * Math.min(length, t * length + radius);
    j++
  ) {
    const m = j / 4,
      f = m / length,
      k = Math.floor(n * f);
    const p = at(f),
      d = at(f + 0.095 / size)
        .sub(at(f - 0.05225 / size))
        .normalize();
    const offset =
      o.getX(2 * k) +
      (o.getX(2 * Math.ceil(n * f)) - o.getX(2 * k)) * (n * f - k);
    const isBridge = !!(g.userData.tags[Math.round(n * f)] & BRIDGE);
    for (const a of [-1, -0.5, 0, 0.5, 1]) {
      const side = a * (c.mode === "car" ? 0.84 : 0.27) + offset;
      const x = (p.x - focus.x) * 69 + d.z * side,
        z = (p.z - focus.z) * 69 - d.x * side;
      const h = surface(x, z);
      report.n++;
      if (h == null) {
        report.missing++;
        const extension = roof(x, z);
        if (extension !== undefined) {
          const gap = Math.abs(extension - 69 * g.userData.deck(f));
          if (gap <= 0.14) report.carried++;
          report.edgeGap = Math.max(report.edgeGap, gap);
        }
        report.firstMissing ??= m;
        report.lastMissing = m;
        report.toEnd = length - m;
        continue;
      }
      const y = street.attributes.position;
      let high = false;
      const r = roof(x, z, (i, q, k, u, v, w) => {
        if (69 * (y.getY(i) * u + y.getY(q) * v + y.getY(k) * w) > h + 3.8) {
          high = true;
          return false;
        }
        return true;
      });
      if (high) report.high++;
      if (r === undefined || r <= h) continue;
      report.above++;
      if (r - h > 0.02) {
        report.over++;
        if (a === 0) report.guide++;
        if (r - h > 0.12) report.large++;
      }
      if (r - h > report.peak)
        Object.assign(report, {
          peak: r - h,
          station: m,
          side,
          bridge: isBridge,
        });
      if (process.env.RAY_CSV && a === 0)
        console.error(c.id, m.toFixed(2), (r - h).toFixed(3), isBridge ? 1 : 0);
    }
  }
  return report;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected())
    console.log(
      JSON.stringify(await inspectCourse(c, (o) => overlaps(o)), (_, v) =>
        typeof v === "number" ? +v.toFixed(4) : v,
      ),
    );
