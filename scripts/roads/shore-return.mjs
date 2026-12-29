// Horizontal daylight probes under exposed, sea-facing side roads. A thin
// lid directly under asphalt can satisfy the vertical test on its own.
import { pathToFileURL } from "node:url";
import { Ray, Vector3 } from "three";
import { BRIDGE } from "../../drive/street-profile.ts";
import { shoreDistance } from "../../drive/roads/foreshore.ts";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { localSurfaces } from "./branch-contact.mjs";
import { stations } from "./shore-contact.mjs";

const mm = (x) => +x.toFixed(3);
function curtains(scene, p, radius, inset) {
  const cells = new Map(),
    ray = new Ray(),
    hit = new Vector3();
  const stride = 8192;
  for (const name of ["road-details", "road-steel"]) {
    const mesh = scene.getObjectByName(name);
    if (!mesh?.visible) continue;
    const g = mesh.geometry;
    const pos = g.attributes.position,
      idx = g.index;
    const vertices = [];
    function at(i) {
      const j = idx ? idx.getX(i) : i;
      return (vertices[j] ??= new Vector3()
        .fromBufferAttribute(pos, j)
        .multiply(mesh.scale)
        .add(mesh.position)
        .sub(new Vector3(p.x, 0, p.z))
        .multiplyScalar(69));
    }
    const count = Math.min(
      idx?.count ?? pos.count,
      g.drawRange.start + g.drawRange.count,
    );
    for (let i = g.drawRange.start; i < count; i += 3) {
      const a = at(i),
        b = at(i + 1),
        c = at(i + 2);
      const x0 = Math.min(a.x, b.x, c.x) - 5,
        x1 = Math.max(a.x, b.x, c.x) + 5,
        z0 = Math.min(a.z, b.z, c.z) - 5,
        z1 = Math.max(a.z, b.z, c.z) + 5;
      if (x1 < -radius || x0 > radius || z1 < -radius || z0 > radius) continue;
      const tri = {
        a,
        b,
        c,
        x0,
        x1,
        z0,
        z1,
        lo: Math.min(a.y, b.y, c.y),
        hi: Math.max(a.y, b.y, c.y),
      };
      for (let x = Math.floor(x0 / 8); x <= Math.floor(x1 / 8); x++)
        for (let z = Math.floor(z0 / 8); z <= Math.floor(z1 / 8); z++) {
          const k = x * stride + z;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(tri);
        }
    }
  }
  // A toe can sit up to 4.8 m outside the edge. Count a sealed face
  // recessed by at most inset metres under the pavement too.
  return (x, y, z, nx, nz, land) => {
    const area =
      cells.get(Math.floor(x / 8) * stride + Math.floor(z / 8)) ?? [];
    const candidates = area.filter(
      (t) =>
        x >= t.x0 &&
        x <= t.x1 &&
        z >= t.z0 &&
        z <= t.z1 &&
        t.lo <= y &&
        t.hi >= land,
    );
    ray.direction.set(-nx, 0, -nz);
    let count = 0,
      total = 0,
      first;
    for (let h = y - 0.16; h > land + 0.04; h -= 0.2) {
      total++;
      ray.origin.set(x + 5 * nx, h, z + 5 * nz);
      if (
        candidates.some(
          (t) =>
            t.lo <= h &&
            t.hi >= h &&
            ray.intersectTriangle(t.a, t.b, t.c, false, hit) &&
            ray.origin.distanceTo(hit) <= 5 + inset,
        )
      )
        continue;
      first ??= h;
      count++;
    }
    return {
      total,
      miss: count,
      first: first === undefined ? null : mm(first),
    };
  };
}
export function shoreReturn(ctx, m, radius = 65, inset = 0.02) {
  const water = shoreDistance(ctx.g.userData.deck);
  if (!water) return [];
  const { p, ground, batch, branches, route, visible, details } = localSurfaces(
    ctx,
    m,
    radius + 2,
  );
  const pos = batch.attributes.position,
    idx = batch.index,
    rows = [];
  const waterAt = (x, z) => water(p.x + x / 69, p.z + z / 69);
  let probe;
  const edges = new Map();
  function edge(i, j, k) {
    const key = Math.min(i, j) * 2 ** 26 + Math.max(i, j);
    if (!edges.delete(key)) edges.set(key, [i, j, k]);
  }
  for (const arm of batch.userData.arms) {
    const { e } = arm;
    if (e.structure || e.bits & BRIDGE || e.detail?.layer) continue;
    for (let i = arm.first; i < arm.last; i += 3) {
      const a = idx.getX(i),
        b = idx.getX(i + 1),
        c = idx.getX(i + 2);
      edge(a, b, c);
      edge(b, c, a);
      edge(c, a, b);
    }
  }
  const X = (i) => (pos.getX(i) - p.x) * 69,
    Z = (i) => (pos.getZ(i) - p.z) * 69;
  for (const [i, j, k] of edges.values()) {
    const x0 = X(i),
      z0 = Z(i),
      u = X(j) - x0,
      v = Z(j) - z0;
    const len = Math.hypot(u, v);
    if (!len || Math.hypot(x0, z0) > radius + len) continue;
    const side = Math.sign(u * (Z(k) - z0) - v * (X(k) - x0));
    if (!side) continue;
    const nx = (side * v) / len,
      nz = (-side * u) / len;
    const n = Math.ceil(len / 0.5);
    for (let l = 0; l < n; l++) {
      const t = (l + 0.5) / n,
        x = x0 + t * u,
        z = z0 + t * v;
      if (x * x + z * z > radius * radius) continue;
      const d = waterAt(x, z);
      if (d < -12 || d > 2 || waterAt(x + nx, z + nz) < d + 0.25) continue;
      const y = (pos.getY(i) * (1 - t) + t * pos.getY(j)) * 69;
      const a = x + 0.09 * nx,
        b = z + 0.09 * nz;
      if (
        route(a, b, visible) > y - 0.2 ||
        branches(a, b) > y - 0.2 ||
        details?.(a, b) > y - 0.08
      )
        continue;
      const soil = Math.max(
        0,
        ground(x, z),
        ground(x - inset * nx, z - inset * nz),
      );
      if (y - soil < 0.2) continue;
      const result = (probe ??= curtains(ctx.scene, p, radius, inset))(
        x,
        y,
        z,
        nx,
        nz,
        soil,
      );
      rows.push({
        m,
        x: mm(x),
        z: mm(z),
        y: mm(y),
        d: mm(d),
        soil: mm(soil),
        ...result,
      });
    }
  }
  return rows;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected()) {
    const sites = process.env.SITES?.split(",").map(Number) ?? stations[c.id];
    if (!sites) continue;
    await inspectCourse(
      { ...c, metres: sites[0] },
      async (ctx) => {
        for (const m of sites) {
          await ctx.update(m / ctx.length);
          const rows = shoreReturn(
            ctx,
            m,
            65,
            Number(process.env.INSET ?? 0.02),
          );
          const gaps = rows
            .filter((r) => r.miss)
            .sort((a, b) => b.miss - a.miss);
          console.log(
            JSON.stringify({
              id: c.id,
              m,
              n: rows.length,
              open: gaps.length,
              probes: rows.reduce((n, r) => n + r.total, 0),
              rays: gaps.reduce((n, g) => n + g.miss, 0),
              worst: gaps[0],
              rows: process.env.DETAIL ? rows : undefined,
            }),
          );
        }
      },
      { trackArms: true },
    );
  }
}
