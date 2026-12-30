// Separate real eye translation, facing with look-ahead, actual vehicle
// directions from traffic.ts, and motion inferred from the eye trace.
import { selected, station } from "./courses.mjs";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";
import { allowOncoming, laneOffset } from "../../drive/street-profile.ts";
const rad = 180 / Math.PI;
const round = (x) => (Number.isFinite(x) ? +x.toFixed(4) : null);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const windows = {
  naha: [1235, 1198, 1275],
  kume: [60, 50, 70],
  shuri: [7, 2, 14],
  ishigaki: [159.2, 148, 170],
};
export function sweep(ctx, w) {
  const { g, at, c, length, t, scene, size } = ctx;
  const center = at(t),
    walk = c.mode === "walk";
  const {
      uv,
      position,
      junction: j,
      streetInfo: s,
      vergeM: v,
      offsetM: o,
      crossAxis: a,
      roadWidth: r,
      paving: p,
    } = g.attributes,
    n = uv.count / 2 - 1;
  const { tags, source } = g.userData;
  const support = surfaceAt(g, center.x, center.z, 0, 0, 94),
    visible = ribbonFilter(g);
  const ray = (obj) =>
    obj?.visible
      ? surfaceAt(
          obj.geometry,
          center.x,
          center.z,
          obj.position.x,
          obj.position.z,
          94,
          69 * obj.scale.x,
        )
      : null;
  const arm = scene.children.find((o) => o.geometry?.attributes.carriage),
    curb = scene.getObjectByName("road-details"),
    floor = scene.getObjectByName("road-pavement");
  const branch = ray(arm),
    edge = ray(curb),
    bed = ray(floor);
  const q = curb.geometry.attributes.uv;
  const asKerb = (a, b, c, i, j, k) => {
    const t = q.getY(a) * i + q.getY(b) * j + q.getY(c) * k;
    return t > 0.98 && t < 7.5;
  };
  const paths = [];
  const anchor = (m) => {
    const z = at(m / length);
    return [(z.x - center.x) * 69, (z.z - center.z) * 69];
  };
  const unit = ([x, z], [u, v]) => {
    const d = Math.hypot(x - u, z - v) || 1;
    return [(u - x) / d, (v - z) / d];
  };
  const end = (m) => clamp(Math.round((m / length) * n), 0, n);
  const xAt = (m) => clamp((m / length) * n, 0, n);
  const eye = (m, sway = 0) => {
    const u = xAt(m),
      ratio = (0.095 * length) / size;
    const offset =
      (1 - (u % 1)) * o.getX(2 * Math.floor(u)) +
      (u % 1) * o.getX(2 * Math.ceil(u)) +
      sway;
    const [dx, dz] = unit(anchor(m - 0.55 * ratio), anchor(m + ratio));
    const [x, z] = anchor(m);
    return [x + dz * offset, z - dx * offset, dx, dz, offset];
  };
  const poses = [];
  for (let i = 0; i <= n; i++) {
    const k = 2 * i,
      m = uv.getY(k);
    const [x, z] = anchor(m),
      nx = a.getX(k),
      nz = a.getY(k);
    const reach = (uv.getX(k + 1) - 0.5) * 16.8;
    const half = r.getX(k) / 2;
    const shoulder = Math.floor(p.getY(k) / 8) * 0.25;
    const extent = Math.min(
      reach,
      half + (p.getY(k) % 8 ? shoulder : v.getY(k)),
    );
    const [dx, dz] = unit(anchor(m - 1.49), anchor(m + 1.49));
    const pos = [x + nx * extent, z + nz * extent, m];
    paths.push(pos);
    if (m >= w[1] - 5 && m <= w[2] + 5)
      poses.push(
        [
          m,
          half,
          extent,
          reach,
          shoulder,
          v.getY(k),
          nx,
          nz,
          dx,
          dz,
          o.getX(k),
          source[i],
          j.getX(k),
          j.getY(k),
        ].map(round),
      );
  }
  function limit(x, z, dx, dz, m) {
    let best = 100,
      st;
    const i = end(m);
    for (let k = Math.max(1, i - 9); k <= Math.min(n, i + 9); k++) {
      const [X, Z, a] = paths[k - 1],
        [U, V, b] = paths[k];
      const D = (U - X) * dx + (V - Z) * dz;
      const f = ((x - X) * dx + (z - Z) * dz) / D;
      if (!(f >= 0 && f <= 1)) continue;
      const offset = (X + (U - X) * f - x) * dz - (Z + (V - Z) * f - z) * dx;
      if (Math.abs(offset) < Math.abs(best)) {
        best = offset;
        st = a + (b - a) * f;
      }
    }
    return [best, st];
  }
  const stream = walk
    ? ["normal", "sway", "pair", "swayPair"]
    : ["view", "parallel", "traffic", "path", "rear", "opposite"];
  const collect = {};
  for (const k of stream)
    collect[k] = {
      n: 0,
      bad: {},
      worst: {},
      runs: {},
      deepest: {},
      counts: {},
      extra: [],
    };
  for (let i = Math.round(w[1] * 50); i <= Math.round(w[2] * 50); i++) {
    const m = i / 50,
      [x, z, sx, sz, offset] = eye(m),
      base = g.userData.deck(m / length) * 69;
    const [dx, dz] = unit(anchor(m - 2), anchor(m + 2));
    const eligible = (mm) => allowOncoming(r.getX(2 * end(mm)), tags[end(mm)]);
    const [u, v] = anchor(m);
    for (const k of stream) {
      let [X, Z, D, E] = [x, z, sx, sz];
      if (k === "parallel" || k === "opposite") {
        const side =
          k === "opposite"
            ? -Math.max(1.17, laneOffset(r.getX(2 * end(m)), tags[end(m)]))
            : offset;
        if (
          k === "opposite" &&
          (!eligible(m) || !eligible(m - 2.4) || !eligible(m + 2.4))
        )
          continue;
        D = dx;
        E = dz;
        X = u + E * side;
        Z = v - D * side;
      }
      if (k === "traffic") {
        D = dx;
        E = dz;
      }
      if (k === "path") [D, E] = unit(eye(m - 1.34), eye(m + 1.34));
      if (k === "rear") [D, E] = unit(eye(m - 0.58), eye(m + 0.58));
      if (k === "sway" || k === "swayPair")
        [X, Z] = eye(m, 0.00048 * 69 * Math.sin(m * 4.25));
      const res = collect[k];
      res.n++;
      const samples = walk
        ? k === "pair" || k === "swayPair"
          ? [
              [-0.16, -0.17],
              [-0.16, 0.17],
              [0.16, -0.17],
              [0.16, 0.17],
            ]
          : [
              [0, 0],
              [0, -0.14],
              [0, 0.14],
              [0, -0.27],
              [0, 0.27],
            ]
        : [
            [0, 0],
            [0, 0.89],
            [0, -0.89],
            ...[-1.34, 1.34].flatMap((f) =>
              [-0.91, -0.79, 0.79, 0.91].map((l) => [f, l]),
            ),
          ];
      for (const [front, side] of samples) {
        const A = X + D * front + E * side,
          B = Z + E * front - D * side;
        const road = support(A, B, visible);
        const arm = branch?.(A, B),
          kerb = edge?.(A, B, asKerb),
          slab = bed?.(A, B);
        const floor = Math.max(road ?? -Infinity, arm ?? -Infinity);
        const flag = walk
          ? Math.abs(side) > 0.2
            ? "body"
            : "foot"
          : Math.abs(side) === 0.79
            ? "tyre"
            : front
              ? "outer"
              : side
                ? "body"
                : "centre";
        if (road != null && arm != null && Math.abs(road - arm) > 0.35)
          continue;
        const top = Math.max(floor, slab ?? -Infinity);
        if (kerb != null && Number.isFinite(top) && kerb - top > 0.064)
          issue("kerb", kerb - top);
        else if (!walk && slab != null && slab - floor > 0.01)
          issue("path", slab - floor);
        else if (!Number.isFinite(top) && kerb == null) issue("off", 1);
        function issue(type, h) {
          const name = flag + "-" + type;
          res.bad[name] = (res.bad[name] || 0) + 1;
          const detail =
            name +
            (front < 0 ? "-rear" : front > 0 ? "-front" : "") +
            (side < 0 ? "-right" : side > 0 ? "-left" : "");
          res.counts[detail] = (res.counts[detail] || 0) + 1;
          const [limitM, s] = limit(A, B, D, E, m);
          const row = [
            m,
            front,
            side,
            offset,
            limitM,
            s,
            h,
            base,
            road,
            arm,
            kerb,
            slab,
            Math.atan2(D, -E) * rad,
          ].map(round);
          if (!res.worst[detail] || res.worst[detail][6] < h)
            res.worst[detail] = row;
          if (!res.deepest[detail] || res.deepest[detail][4] > limitM)
            res.deepest[detail] = row;
          const runs = (res.runs[detail] ??= []);
          const prev = runs.at(-1);
          if (prev && m - prev[1] < 0.025) prev[1] = m;
          else runs.push([m, m]);
          if (k === "view" || k === "normal") res.extra.push([detail, row]);
        }
      }
    }
  }
  return { id: c.id, camera: station(c, ctx.route), poses, collect };
}
if (import.meta.main)
  for (const c of selected())
    if (windows[c.id]) {
      const w = windows[c.id];
      await inspectCourse({ ...c, metres: w[0] }, (ctx) =>
        console.log(JSON.stringify(sweep(ctx, w))),
      );
    }
