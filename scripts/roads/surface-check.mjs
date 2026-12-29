// Compare vertical rays with the triangles in the actual ribbon, terrain,
// details and side-road meshes. Keep the branch height test separate from
// visibility. A projected branch can be vertically separate at a flyover.
import { pathToFileURL } from "node:url";
import { BRIDGE } from "../../drive/street-profile.ts";
import { streetGrid } from "../../drive/verge.ts";
import { selected } from "./courses.mjs";
import { surfaceAt } from "./contact.mjs";
import { inspectCourse } from "./geometry.mjs";

const q = (n) => Math.round(n * 1000) / 1000;
export function trace(
  { g, at, length, t, size, c, scene, height },
  radius = 90,
) {
  const view = at(t),
    ox = view.x,
    oz = view.z;
  const { offsetM: o } = g.attributes,
    n = o.count / 2 - 1;
  const report = {
    id: c.id,
    focus: q(t * length),
    points: 0,
    levels: 0,
    road: 0,
    branch: 0,
    over: 0.0,
    under: 0.0,
    high: 0,
    covered: 0,
    deep: 0,
    empty: 0,
    maxEmpty: 0,
    low: 0,
    near: 0,
    peak: 0,
    peakM: 0,
    peakSide: 0,
    extra: 0,
  };
  const ribbon = surfaceAt(g, ox, oz);
  const m = scene.children.find((m) => m.geometry?.attributes?.carriage);
  const streets = surfaceAt(m.geometry, ox, oz);
  report.triangles = m.geometry.index.count / 3;
  report.added = m.geometry.userData.extraTriangles ?? 0;
  report.refined = m.geometry.userData.refined ?? 0;
  const detail = scene.getObjectByName("road-details");
  const base = detail.visible
    ? surfaceAt(
        detail.geometry,
        ox,
        oz,
        detail.position.x,
        detail.position.z,
        140,
        69 * detail.scale.x,
      )
    : null;
  const terrain = new Map();
  const { deck, tags, under } = g.userData;
  function floor(p, x, z) {
    const a = Math.floor(p.x / 128) * 128,
      b = Math.floor(p.z / 128) * 128;
    const k = a + "/" + b;
    if (!terrain.has(k)) {
      const grid = streetGrid(
        a,
        b,
        Math.round(ox / 2) * 2,
        Math.round(oz / 2) * 2,
        height,
        { at, length, t, deck },
      );
      terrain.set(k, surfaceAt(grid, ox, oz, a, b));
      grid.dispose();
    }
    return terrain.get(k)(x, z);
  }
  const lo = Math.max(0, Math.floor((t * length - radius) * 4)),
    hi = Math.min(Math.floor(length * 4), Math.ceil((t * length + radius) * 4));
  for (let j = lo; j <= hi; j++) {
    const m = j * 0.25,
      f = m / length,
      u = f * n,
      k = 2 * Math.floor(u);
    const off = o.getX(k) + (o.getX(2 * Math.ceil(u)) - o.getX(k)) * (u % 1);
    const p = at(f),
      v = at(f + 0.095 / size)
        .sub(at(f - (0.55 * 0.095) / size))
        .normalize();
    const y = deck(f) * 69;
    for (const s of [-1, -0.5, 0, 0.5, 1]) {
      const side = s * (c.mode === "walk" ? 0.27 : 0.84);
      const h = off + side;
      const x = (p.x - ox) * 69 + v.z * h,
        z = (p.z - oz) * 69 - v.x * h;
      report.points++;
      const a = ribbon(x, z);
      if (a === undefined) continue;
      report.road++;
      if (tags[Math.round(u)] & BRIDGE || under[Math.round(u)]) {
        report.levels++;
        continue;
      }
      const r = streets(x, z),
        ground = floor({ x: x / 69 + ox, z: z / 69 + oz }, x, z);
      if (!Number.isFinite(ground)) throw Error("missing ground");
      const depth = a - ground;
      if (depth < -0.01) report.covered++;
      if (depth > 0.6) {
        report.deep++;
        const below = base?.(x, z);
        if (below === undefined || a - below > 0.23 || a - below < -0.035) {
          report.empty++;
          report.maxEmpty = Math.max(depth, report.maxEmpty);
          if (process.env.TRACE && s === 0)
            console.error(
              "gap",
              c.id,
              m,
              q(a),
              q(depth),
              q(height(x / 69 + ox, z / 69 + oz) * 69),
            );
        }
      }
      if (r === undefined) continue;
      report.branch++;
      const d = r - a;
      if (process.env.RAY_CSV === "1" && s === 0)
        console.error([m, q(a), q(r), q(ground), q(y)].join(","));
      report.over = Math.max(report.over, d);
      report.under = Math.min(report.under, d);
      if (d > 0.02) report.near++;
      if (d > 0.12) report.high++;
      if (d < -0.12) report.low++;
      if (r - y > 0.14 && r - y < 1.81) report.extra++;
      if (d > report.peak)
        Object.assign(report, { peak: d, peakM: m, peakSide: side });
      if (process.env.TRACE && Math.abs(d) > 0.12)
        console.error("edge", c.id, m, q(side), q(a), q(r), q(d), q(r - y));
    }
  }
  return Object.fromEntries(
    Object.entries(report).map(([k, v]) => [
      k,
      typeof v === "number" ? q(v) : v,
    ]),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected()) {
    const focus = process.env.STATION
      ? { ...c, metres: Number(process.env.STATION) }
      : c;
    console.log(JSON.stringify(await inspectCourse(focus, trace)));
  }
