// Probe actual side-road triangles against the same building rings the
// scene retains after the main corridor exclusion. This is distinct from
// crossing the main ribbon or testing the pedestrian's camera box.
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";
import { BRIDGE, laneCount } from "../../drive/street-profile.ts";
const round = (v) => +v.toFixed(3);
const pt = (p) => [p.x, p.z];
export function armFacades(
  { g: road, scene, at, height, length, t, c },
  radius = 95,
) {
  const walls =
    scene.children.find((o) => o.userData.footprints)?.userData.walkWalls ?? [];
  const g = scene.children.find(
    (o) => o.geometry?.attributes.carriage,
  ).geometry;
  const { position: p, carriage: w } = g.attributes;
  const owner = Array(w.count);
  for (const { e, first, last } of g.userData.arms) {
    if (
      e.kind > 6 ||
      e.kind < 1 ||
      e.fill ||
      e.structure ||
      e.detail?.layer ||
      e.bits & BRIDGE
    )
      continue;
    for (let j = first; j < last; j++) owner[g.index.getX(j)] = e;
  }
  const centre = at(t);
  const probe = surfaceAt(g, centre.x, centre.z, 0, 0, radius + 1);
  const perWall = new Map();
  let checks = 0,
    totalM = 0,
    ring,
    home,
    roof;
  for (let k = 0; k < walls.length; k += 4) {
    const a = walls[k],
      b = walls[k + 1],
      c = walls[k + 2],
      d = walls[k + 3];
    if (!ring) {
      ring = [a, b];
      home = [c, d];
      roof = undefined;
    }
    if (c === ring[0] && d === ring[1]) ring = null;
    const x = (a - centre.x) * 69,
      z = (b - centre.z) * 69,
      dx = (c - a) * 69,
      dz = (d - b) * 69;
    const span = Math.hypot(dx, dz);
    if (span < 0.04 || Math.hypot(x, z) > radius + span) continue;
    const n = Math.ceil(span / 0.12);
    // The roof is 2 m or more above the first vertex's ground. The wall
    // extends down to at most the lower endpoint ground minus .055 units.
    roof ??= height(home[0], home[1]) * 69 + 2;
    const foot = (Math.min(height(a, b), height(c, d)) - 0.055) * 69;
    for (let j = 0; j < n; j++) {
      const r = (j + 0.5) / n,
        u = x + r * dx,
        v = z + r * dz;
      if (u * u + v * v > radius * radius) continue;
      checks++;
      totalM += span / n;
      probe(u, v, (a, b, c, l, m, h) => {
        const e = owner[a];
        if (!e || e !== owner[b] || e !== owner[c]) return false;
        const mix = (buf, fn) =>
          buf[fn](a) * l + buf[fn](b) * m + buf[fn](c) * h;
        const y = mix(p, "getY"),
          Y = y * 69;
        if (Y < foot - 0.02 || Y + 0.3 > roof) return false;
        const width = 2 * mix(w, "getZ"),
          lateral = mix(w, "getX");
        const depth = width / 2 - Math.abs(lateral);
        if (depth < 0.12 || width < 2.4) return false;
        const X = centre.x + u / 69,
          Z = centre.z + v / 69;
        const s = ((X - e.a.x) * e.dx + (Z - e.a.z) * e.dz) * 69;
        // Exclude garage mouths, stubs ending in a private doorway, and
        // the projecting corners of triangles that seal the junction itself.
        if (
          s < 0.75 ||
          s > e.metres - 0.75 ||
          (e.a.links.length === 1 && s < 2.8) ||
          (e.b.links.length === 1 && e.metres - s < 2.8)
        )
          return false;
        const axis = ((X - e.a.x) * e.dz - (Z - e.a.z) * e.dx) * 69;
        let item = perWall.get(k);
        if (!item)
          perWall.set(
            k,
            (item = { depth: -1, metres: 0, axisGap: Infinity, last: -1 }),
          );
        if (item.last !== j) {
          item.last = j;
          item.metres += span / n;
        }
        item.axisGap = Math.min(item.axisGap, Math.abs(axis));
        if (depth > item.depth)
          Object.assign(item, {
            depth,
            width,
            s,
            lateral,
            axis,
            wall: k,
            home,
            q: [X, Z],
            dist: Math.hypot(u, v),
            axisLength: e.metres,
            road: [pt(e.a), pt(e.b)],
            kind: e.kind,
            bits: e.bits,
            lanes: laneCount(e.bits),
            sourceWidth: e.width,
            detail: e.detail,
            degree: [e.a.links.length, e.b.links.length],
            y: Y,
            roofMin: roof,
            footMax: foot,
          });
        return false;
      });
    }
  }
  const details = [...perWall.values()]
    .filter((r) => r.metres > 0.3)
    .sort((a, b) => b.depth - a.depth)
    .map(({ last, ...x }) => x);
  return {
    id: c.id,
    m: round(t * length),
    offsets: road.userData.sideOffsets,
    checks,
    wallM: round(totalM),
    n: details.length,
    centre: details.filter((a) => a.axisGap < 0.84).length,
    deep: details.filter((a) => a.depth > 0.5).length,
    details: details.slice(0, Number(process.env.SHOW ?? 4)),
  };
}
if (import.meta.main)
  for (const c of selected()) {
    const course = process.env.STATION
      ? { ...c, metres: +process.env.STATION }
      : c;
    const report = await inspectCourse(
      course,
      (ctx) => armFacades(ctx, Number(process.env.RADIUS ?? 95)),
      { trackArms: true },
    );
    console.log(JSON.stringify(report));
  }
