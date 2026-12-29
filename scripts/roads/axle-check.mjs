// Wheel probes only. The driver has no visible car. Seat a traffic.ts
// fallback car under the eye in two orientations and test the generated
// opposing lane separately. Positive transverse distance means route left.
import { createHash } from "node:crypto";
import { selected } from "./courses.mjs";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";
import { laneOffset, allowOncoming } from "../../drive/street-profile.ts";
const round = (x) => (Number.isFinite(x) ? +x.toFixed(4) : null);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
function distance(a, b) {
  // Four separating axes of the traffic proxy's full 1.78 x 4.22 m shell.
  let separation = -Infinity;
  for (const { dx, dz } of [a, b])
    for (const [u, v] of [
      [dx, dz],
      [dz, -dx],
    ]) {
      const support = (q) =>
        Math.abs(u * q.dx + v * q.dz) * 2.11 +
        Math.abs(u * q.dz - v * q.dx) * 0.89;
      separation = Math.max(
        separation,
        Math.abs(u * (a.x - b.x) + v * (a.z - b.z)) - support(a) - support(b),
      );
    }
  return separation;
}
export function axles(ctx, m0, radius = 10, step = 0.04) {
  const { g, at, c, length, size, scene, t } = ctx;
  const p = at(t),
    { tags } = g.userData;
  const { offsetM: o, roadWidth: w } = g.attributes,
    n = o.count / 2 - 1;
  const index = (m) => clamp(Math.round((m * n) / length), 0, n);
  const traffic = (m) =>
    allowOncoming(w.getX(index(m) * 2), tags[index(m)] ?? 0);
  const eligible = (m) =>
    m >= 3 &&
    m < length - 3 &&
    traffic(m) &&
    traffic(m - 2.4) &&
    traffic(m + 2.4);
  const views = ["driver", "parallel", "opposing"];
  function frame(m, kind) {
    const f = m / length,
      u = f * n,
      d = kind === 0 ? 0.095 / size : 2 / length;
    const a = at(f),
      v = at(f + d)
        .sub(at(f - (kind === 0 ? 0.55 : 1) * d))
        .normalize();
    const lane =
      kind === 2
        ? -Math.max(1.17, laneOffset(w.getX(2 * index(m)), tags[index(m)] ?? 0))
        : o.getX(2 * Math.floor(u)) +
          (o.getX(2 * Math.ceil(u)) - o.getX(2 * Math.floor(u))) * (u % 1);
    return {
      m,
      x: (a.x - p.x) * 69 + v.z * lane,
      z: (a.z - p.z) * 69 - v.x * lane,
      dx: v.x,
      dz: v.z,
      lane,
      y: g.userData.deck(f) * 69,
    };
  }
  const ribbons = surfaceAt(g, p.x, p.z, 0, 0, radius + 16),
    visible = ribbonFilter(g);
  const ray = (obj) =>
    obj?.visible
      ? surfaceAt(
          obj.geometry,
          p.x,
          p.z,
          obj.position.x,
          obj.position.z,
          radius + 16,
          obj.scale.x * 69,
        )
      : null;
  const side = ray(scene.children.find((o) => o.geometry?.attributes.carriage));
  const curb = scene.getObjectByName("road-details"),
    slab = scene.getObjectByName("road-pavement");
  const edge = ray(curb),
    path = ray(slab);
  const uv = curb.geometry.attributes.uv;
  const results = views.map((name) => ({
    name,
    n: 0,
    rays: 0,
    missing: 0,
    tyre: 0,
    outer: 0,
    bed: 0,
    peak: 0,
    lowest: Infinity,
    shell: Infinity,
    opposite: Infinity,
    live: Infinity,
    over: 0,
    span: [Infinity, -Infinity],
  }));
  const pre = Math.max(4, m0 - radius),
    post = Math.min(length - 4, m0 + radius);
  const peers = [];
  for (let m = pre - 7; m <= post + 7; m += 0.16)
    if (eligible(m)) peers.push(frame(m, 2));
  const pathTrace = [];
  for (let i = 0; i <= (post - pre) / step; i++) {
    const m = pre + i * step;
    for (const [k, R] of results.entries()) {
      if (k === 2 && !eligible(m)) continue;
      const a = frame(m, k);
      R.n++;
      if (k !== 2) {
        R.lowest = Math.min(R.lowest, a.lane);
        const ax = at((m + 1) / length)
          .sub(at((m - 1) / length))
          .normalize();
        const projected =
          (a.dx * ax.x + a.dz * ax.z) * (a.lane - 0.89) -
          Math.abs(a.dx * ax.z - a.dz * ax.x) * 2.11;
        R.shell = Math.min(R.shell, projected);
        for (const b of peers)
          if (Math.abs(m - b.m) < 6) {
            const d = distance(a, b);
            R.opposite = Math.min(R.opposite, d);
          }
        for (
          let j = Math.floor((m * 1.72) / 78) - 1;
          j <= Math.ceil((m * 1.72) / 78) + 1;
          j++
        ) {
          const q = j * 78 - m * 0.72 + Math.sin(j * 33) * 21;
          if (!eligible(q) || Math.abs(q - m) > 7) continue;
          const d = distance(a, frame(q, 2));
          R.live = Math.min(R.live, d);
          if (d < 0) R.over++;
        }
        if (!k) pathTrace.push([m, a.lane]);
      }
      for (const fore of [-1.34, 1.34])
        for (const lateral of [-0.91, -0.79, 0.79, 0.91]) {
          const X = a.x + fore * a.dx + lateral * a.dz,
            Z = a.z + fore * a.dz - lateral * a.dx;
          const road = ribbons(X, Z, visible),
            arm = side?.(X, Z);
          const base = Math.max(road ?? -Infinity, arm ?? -Infinity);
          R.rays++;
          if (!Number.isFinite(base)) {
            R.missing++;
            continue;
          }
          const kerb = edge?.(X, Z, (a, b, c, i, j, k) => {
            const type = uv.getY(a) * i + uv.getY(b) * j + uv.getY(c) * k;
            return type > 0.98 && type < 7.5;
          });
          const sheet = path?.(X, Z);
          if (sheet != null && sheet > base + 0.01) R.bed++;
          if (kerb == null || kerb > base + 0.4) continue;
          if (kerb > base + 0.064) {
            if (Math.abs(lateral) === 0.79) R.tyre++;
            else R.outer++;
            R.span[0] = Math.min(R.span[0], m);
            R.span[1] = Math.max(R.span[1], m);
          }
          if (kerb > base + R.peak) {
            R.peak = kerb - base;
            R.worst = { m, fore, lateral, base, kerb, sheet, lane: a.lane };
          }
        }
    }
  }
  const hash = (keys) => {
    const digest = createHash("sha256");
    for (const k of keys) digest.update(g.attributes[k].array);
    return digest.digest("hex").slice(0, 16);
  };
  const stats = {
    id: c.id,
    focus: t * length,
    results,
    hash: {
      track: hash(["offsetM"]),
      profile: hash(["position", "roadWidth", "vergeM"]),
      paint: hash(["markM", "junction", "crossPaint", "crossingM"]),
      tiles: hash(["paving"]),
    },
  };
  if (process.env.DETAIL) stats.path = pathTrace;
  return stats;
}
if (import.meta.main)
  for (const c of selected()) {
    const m = Number(process.env.STATION ?? c.metres);
    const report = await inspectCourse({ ...c, metres: m }, (ctx) =>
      axles(
        ctx,
        m,
        Number(process.env.RADIUS ?? 10),
        Number(process.env.STEP ?? 0.04),
      ),
    );
    console.log(
      JSON.stringify(report, (k, v) => (typeof v === "number" ? round(v) : v)),
    );
  }
