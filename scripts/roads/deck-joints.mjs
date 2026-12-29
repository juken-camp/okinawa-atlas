// Compare the two sides of actual shared OSM nodes. An upper limit on
// each face's gradient cannot detect a step between disconnected meshes.
// The test casts onto the branch batch, not the bridge constraint function.
import { pathToFileURL } from "node:url";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { surfaceAt } from "./contact.mjs";
import { roads } from "./loaded-network.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
const round = (x) => +x.toFixed(3);

export async function deckJoints({ scene, at, requests }, t, radius = 115) {
  const origin = at(t);
  const { graph } = await roads(requests, origin);
  const mesh = scene.children.find(
    (o) => o.geometry?.attributes.carriage,
  ).geometry;
  const { position: p, carriage: q } = mesh.attributes;
  const cast = surfaceAt(mesh, origin.x, origin.z, 0, 0, radius + 3);
  function sample(n, e, x, z) {
    const d = (e.a === n ? 1 : -1) * 1.25;
    let best = 0.32,
      chosen;
    cast(x + e.dx * d, z + e.dz * d, (i, j, k, h, u, v) => {
      const offset = Math.abs(h * q.getX(i) + u * q.getX(j) + v * q.getX(k));
      if (offset > best) return false;
      // Verify that the strip runs along this arm. A different crossing
      // below the joint may also have a very small lateral coordinate.
      const ax = p.getX(j) - p.getX(i),
        az = p.getZ(j) - p.getZ(i);
      const bx = p.getX(k) - p.getX(i),
        bz = p.getZ(k) - p.getZ(i);
      const a = q.getY(j) - q.getY(i),
        b = q.getY(k) - q.getY(i);
      const dx = a * bz - b * az,
        dz = b * ax - a * bx;
      if (
        Math.abs(dx * e.dx + dz * e.dz) < 0.91 * Math.hypot(dx, dz) ||
        (!dx && !dz)
      )
        return false;
      best = offset;
      chosen = (p.getY(i) * h + p.getY(j) * u + p.getY(k) * v) * 69;
      return false;
    });
    return chosen;
  }
  const r = { arms: 0, missing: 0, joints: 0, over: 0, peak: 0, failures: [] };
  for (const n of graph.nodes.values()) {
    const x = (n.x - origin.x) * 69,
      z = (n.z - origin.z) * 69;
    if (Math.hypot(x, z) > radius) continue;
    const arms = n.links.filter((e) => e.kind <= 10 && e.metres >= 3.1);
    if (arms.length < 2 || !arms.some((e) => e.bits & BRIDGE)) continue;
    const levels = [];
    for (const e of arms) {
      const h = sample(n, e, x, z);
      r.arms++;
      if (h === undefined) {
        r.missing++;
        continue;
      }
      levels.push(h);
    }
    if (levels.length < 2) continue;
    r.joints++;
    const gap = Math.max(...levels) - Math.min(...levels);
    r.peak = Math.max(r.peak, round(gap));
    // 2.5 m between samples, including a possible 20% approach.
    if (gap > 0.5) {
      r.over++;
      r.failures.push([round(x), round(z), levels.map(round)]);
    }
  }
  return r;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected()) {
    const q = process.env.STATION ? { ...c, metres: +process.env.STATION } : c;
    await inspectCourse(q, async (ctx) => {
      for (const m of process.env.POINTS?.split(",").map(Number) ?? [
        ctx.t * ctx.length,
      ]) {
        const t = m / ctx.length;
        await ctx.update(t);
        console.log(
          JSON.stringify({
            id: c.id,
            m: round(m),
            ...(await deckJoints(ctx, t)),
          }),
        );
      }
    });
  }
}
