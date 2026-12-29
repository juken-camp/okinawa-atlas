// Node timings for the existing streetGrid contract, excluding data load,
// WebGL upload and drawing. "repeated" mimics a tile delivery while the
// user waits in the same place. Verify geometry too, not just CPU time.
import { createHash } from "node:crypto";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { streetGrid, recut } from "../../drive/verge.ts";
const runs = +(process.env.RUNS ?? 10);
if (!Number.isInteger(runs) || runs < 2) throw Error("at least two runs");
function summary(a) {
  const v = a.slice().sort((a, b) => a - b);
  return [0.5, 0.95].map((p) => +v[Math.ceil(v.length * p) - 1].toFixed(3));
}
for (const c of selected()) {
  const m = +(
    process.env.STATION ??
    (c.id.startsWith("coast-")
      ? 5730
      : c.id.startsWith("shore-")
        ? 270
        : c.metres)
  );
  await inspectCourse({ ...c, metres: m }, async (ctx) => {
    const { g, at, length, height } = ctx,
      t = m / length,
      p = at(t),
      { deck } = g.userData;
    await ctx.update(t);
    const fresh = [],
      repeated = [],
      moves = [],
      render = [];
    const version = new Set();
    const hash = createHash("sha256");
    const leg = { at, length, t, deck };
    // Use the real two-unit snap interval and tile origin.
    const gridAt = (point) =>
      streetGrid(
        Math.floor(point.x / 128) * 128,
        Math.floor(point.z / 128) * 128,
        Math.round(point.x / 2) * 2,
        Math.round(point.z / 2) * 2,
        height,
        leg,
      );
    let vertices = 0;
    for (let k = -2; k < runs; k++) {
      const a = performance.now();
      const tile = gridAt(p);
      const b = performance.now();
      const attr = tile.attributes.position;
      const old = attr.version;
      for (let j = 0; j < 3; j++) recut(deck);
      const d = performance.now();
      if (k >= 0) {
        fresh.push(b - a);
        repeated.push((d - b) / 3);
        version.add(attr.version - old);
        if (!k) {
          vertices = attr.count;
          for (const field of [tile.index, attr, tile.attributes.uv])
            hash.update(field.array);
        }
      }
      tile.dispose();
      const station = Math.max(0, Math.min(length, m + 138 * (k + 1)));
      const next = at(station / length);
      leg.t = station / length;
      const before = performance.now();
      const moved = gridAt(next);
      const after = performance.now();
      const again = moved.attributes.position.version;
      recut(deck);
      const cost = performance.now() - after;
      if (k >= 0) {
        moves.push(after - before);
        render.push(cost);
        version.add(moved.attributes.position.version - again);
        for (const field of [
          moved.index,
          moved.attributes.position,
          moved.attributes.uv,
        ])
          hash.update(field.array);
      }
      leg.t = t;
      moved.dispose();
    }
    console.log(
      JSON.stringify({
        id: c.id,
        m,
        vertices,
        cycles: runs,
        ms: {
          fresh: summary(fresh),
          repeated: summary(repeated),
          moving: summary(moves),
          recut: summary(render),
        },
        uploads: [...version],
        terrain: hash.digest("hex"),
      }),
    );
  });
}
