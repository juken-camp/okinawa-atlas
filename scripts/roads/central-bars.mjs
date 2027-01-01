// Both registered causeway cross-sections have a 6.5 m carriageway.
// Check the two sides of the 15 cm median stripe, its centre and the
// centre of the opposite stripe. Skip the first and last 3 m of
// transition to the bank. Inspect the visible route and 3D detail
// meshes at their actual interpolated heights, in scene metres.
import { causewayRoutes } from "./bridge-routes.mjs";
import { pairedEnds } from "./deck-extension.mjs";
import { inspectCourse } from "./geometry.mjs";
import { localSurfaces } from "./branch-contact.mjs";
import { pathToFileURL } from "node:url";

export function edgeClearance(ctx, start, stop) {
  const { at, length } = ctx;
  const { p, details, route } = localSurfaces(
    ctx,
    (start + stop) * 0.5,
    (stop - start) * 0.5 + 20,
  );
  let above = 0,
    n = 0,
    peak = 0,
    missing = 0,
    first = Infinity,
    last = -Infinity;
  const bySide = [0, 0, 0, 0];
  for (let x = start + 3; x < stop - 3; x += 0.125) {
    const q = at(x / length);
    const axis = at((x + 0.5) / length)
      .sub(at((x - 0.5) / length))
      .normalize();
    for (const [i, h] of [-3.325, -3.25, -3.175, 3.25].entries()) {
      const u = (q.x - p.x) * 69 + h * axis.z,
        v = (q.z - p.z) * 69 - h * axis.x;
      const y = route(u, v),
        z = details(u, v);
      n++;
      if (!Number.isFinite(y) || !Number.isFinite(z)) {
        missing++;
        continue;
      }
      if (z > y + 0.005) {
        above++;
        bySide[i]++;
        peak = Math.max(peak, z - y);
        first = Math.min(first, x - start);
        last = Math.max(last, x - start);
      }
    }
  }
  return { n, above, missing, peak, bySide, first, last };
}
export function* throughPairs() {
  const pins = Array.from(pairedEnds()).filter((t) => t.d === -10);
  for (const c of causewayRoutes()) {
    for (const key of ["henza", "yoake"]) {
      const [a, b] = pins.filter((t) => t.short.id === c.id && t.key === key);
      yield { c, key, start: a.m, stop: b.m };
    }
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const { c, key, start, stop } of throughPairs()) {
    await inspectCourse(c, async (ctx) => {
      await ctx.update(((start + stop) * 0.5) / ctx.length);
      console.log(
        JSON.stringify({
          id: c.id,
          key,
          start,
          stop,
          ...edgeClearance(ctx, start, stop),
        }),
      );
    });
  }
}
