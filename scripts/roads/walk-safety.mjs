// The development corpus, multiple seeks. In the normal detail batch
// our index interval covers the added edge and slabs alone. Probe with
// the same positions as the draw call. Do not count vertical faces.
import { pathToFileURL } from "node:url";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { localSurfaces } from "./branch-contact.mjs";
import { selected } from "./courses.mjs";
import { surfaceAt } from "./contact.mjs";

const mm = (v) => (v == null ? null : +v.toFixed(3));
export function edgeSafety(ctx, m, radius = 117) {
  const { scene, g } = ctx;
  const a = g.userData.branchWalks;
  if (!a?.runs) return { m: mm(m), n: 0, triangles: 0 };
  const road = scene.getObjectByName("road-details");
  const {
    geometry: {
      index,
      attributes: { position, uv },
    },
  } = road;
  const { route, p, batch, ground, branches } = localSurfaces(
    ctx,
    m,
    radius + 3,
  );
  const { carriage } = batch.attributes;
  let inset;
  const active = ribbonFilter(g, (_, x, u, width, lip) => {
    inset = width * 0.5 - Math.abs(x);
  });
  const main = scene.getObjectByName("road-pavement");
  const pavement =
    main?.visible && surfaceAt(main.geometry, p.x, p.z, 0, 0, radius + 2);
  const onStreet = (a, b, c, u, v, w) => {
    const offset = (k) => carriage.getZ(k);
    const across = (k) => carriage.getX(k);
    return (
      u * offset(a) +
        v * offset(b) +
        w * offset(c) -
        Math.abs(u * across(a) + v * across(b) + w * across(c)) >
      0.072
    );
  };
  const east = 69 * (road.position.x - p.x),
    south = 69 * (road.position.z - p.z);
  let n = 0,
    area = 0;
  const hits = [];
  const point = (i) => [
    position.getX(i) + east,
    position.getY(i),
    position.getZ(i) + south,
  ];
  const kinds = {
    ground: 0,
    road: 0,
    active: 0,
    verge: 0,
    walk: 0,
    unsupported: 0,
  };
  for (let i = a.from; i < a.to; i += 3) {
    const v = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const [A, B, C] = v.map(point);
    const size =
      0.5 *
      Math.abs((B[0] - A[0]) * (C[2] - A[2]) - (C[0] - A[0]) * (B[2] - A[2]));
    if (size < 0.0001) continue;
    const deck = v.every((k) => uv.getY(k) > 15.5);
    // Caps have constant longitudinal UV, even when float32 rounding
    // gives them a sliver of horizontal area. Keep steep slab tops.
    if (v.every((k) => uv.getX(k) === uv.getX(v[0]))) continue;
    const weights = [
      [1 / 3, 1 / 3, 1 / 3],
      [0.84, 0.08, 0.08],
      [0.08, 0.84, 0.08],
      [0.08, 0.08, 0.84],
    ];
    if (process.env.DENSE === "1") {
      for (let a = 0; a < 6; a++)
        for (let b = 0; b < 6 - a; b++) {
          const u = (a + 0.12) / 5.36,
            v = (b + 0.12) / 5.36;
          weights.push([u, v, 1 - u - v]);
        }
    }
    for (const [u, q, t] of weights) {
      const [x, y, z] = A.map((h, k) => h * u + B[k] * q + C[k] * t);
      if (x * x + z * z > radius * radius) continue;
      n++;
      area += size / weights.length;
      const soil = ground(x, z);
      const lane = route(x, z, active);
      const extra = branches(x, z, onStreet);
      const top = pavement ? pavement(x, z) : undefined;
      const add = (kind, h) => {
        kinds[kind]++;
        if (hits.length < 80)
          hits.push({
            i,
            kind,
            deck,
            x: mm(x),
            z: mm(z),
            y: mm(y),
            h: mm(h),
            diff: mm(y - h),
            inset: lane == null ? null : mm(inset),
          });
      };
      if (deck && soil > y + 0.015) add("ground", soil);
      if (deck && y - soil > 0.89) add("unsupported", soil);
      if (extra != null && y - extra > 0.016 && y - extra < 1)
        add("road", extra);
      if (lane != null && y - lane > 0.016 && y - lane < 1)
        add(inset > 0.045 ? "active" : "verge", lane);
      if (top != null && Math.abs(y - top) < 0.13) add("walk", top);
    }
  }
  return {
    m: mm(m),
    n,
    area: mm(area),
    runs: a.runs,
    length: mm(a.metres),
    triangles: (a.to - a.from) / 3,
    ...kinds,
    ...(process.env.DETAIL ? { hits } : {}),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected()) {
    await inspectCourse(
      c,
      async (ctx) => {
        const sites = process.env.SITES?.split(",").map(Number) ?? [
          ctx.t * ctx.length,
          ...(process.env.FULL
            ? [
                0,
                ctx.length * 0.28,
                ctx.length * 0.53,
                ctx.length * 0.75,
                ctx.length,
              ]
            : []),
        ];
        for (const m of sites) {
          if (m > ctx.length) continue;
          await ctx.update(m / ctx.length);
          console.log(JSON.stringify({ id: c.id, ...edgeSafety(ctx, m) }));
        }
      },
      { trackArms: true },
    );
  }
