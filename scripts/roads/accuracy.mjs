// node scripts/roads/accuracy.mjs <reference cache> <baseline> [<trial> ...]
// Never use public/lanes or the PLATEAU mask as ground truth for this score.
import { readFileSync } from "node:fs";
import { selected, plan, pathAt } from "./courses.mjs";
const [reference, ...builds] = process.argv.slice(2);
if (!reference || !builds.length)
  throw Error("Provide reference cache and capture directories");
const read = (path) => JSON.parse(readFileSync(path));
const quantile = (xs, p) =>
  xs.length
    ? +xs
        .slice()
        .sort((a, b) => a - b)
        [Math.ceil(xs.length * p) - 1].toFixed(3)
    : null;
const perMetric = (xs) => [xs.length, quantile(xs, 0.5), quantile(xs, 0.95)];
const sum = (rows) =>
  Object.fromEntries(
    ["centre", "edge", "outerCentre", "width"].map((k) => [
      k,
      perMetric(rows.flatMap((s) => s[k] ?? [])),
    ]),
  );

// Step along the route, then intersect the normal with both sources.
// Reject occluded, ambiguous or clearly non-parallel cross sections.
function plane(at, m, length, scale) {
  const dir = (a, b) =>
    at(b / length)
      .sub(at(a / length))
      .normalize();
  const p = at(m / length),
    d = dir(m - 3, m + 3);
  if (dir(m - 6, m).dot(dir(m, m + 6)) < Math.cos((20 * Math.PI) / 180)) return;
  return (line, parallel = true) => {
    const result = [];
    for (let i = 1; i < line.length; i++) {
      const [x, z] = line[i - 1],
        dx = line[i][0] - x,
        dz = line[i][1] - z;
      const dot = dx * d.x + dz * d.z;
      if (
        Math.abs(dot) < 1e-8 ||
        (parallel && Math.abs(dot) < 0.8660254 * Math.hypot(dx, dz))
      )
        continue;
      const u = ((p.x - x) * d.x + (p.z - z) * d.z) / dot;
      if (u < 0 || u > 1) continue;
      const across =
        ((x + dx * u - p.x) * d.z - (z + dz * u - p.z) * d.x) * scale;
      if (Math.abs(across) < 15) result.push(across);
    }
    return result;
  };
}

function vector(cut, lines) {
  const centres = [],
    edges = [];
  for (const { level, ftCode, xy } of lines) {
    if (level === 15 && [2701, 2703, 2704].includes(ftCode))
      centres.push(...cut(xy));
    if (
      level === 16 &&
      [2201, 2203, 2204, 2241, 2243, 2244, 2401, 2403].includes(ftCode)
    )
      edges.push(...cut(xy));
  }
  const centre = nearest(centres);
  if (
    centre == null ||
    Math.abs(centre) > 6 ||
    centres.some(
      (x) => Math.abs(x - centre) > 1 && Math.abs(x) < Math.abs(centre) + 3,
    )
  )
    return;
  const left = nearest(edges.filter((x) => x > 0)),
    right = nearest(edges.filter((x) => x < 0));
  if (
    left == null ||
    right == null ||
    left - right < 2 ||
    left - right > 26 ||
    centre > left - 0.5 ||
    centre < right + 0.5 ||
    Math.abs((left + right) / 2 - centre) > 2
  )
    return { centre };
  return { centre, left, right };
}
function nearest(all) {
  return all.sort((a, b) => Math.abs(a) - Math.abs(b))[0];
}

// Project the actual vertex pairs, including any local reduction in span.
// Old captures have no explicit verge pair, so reproduce the base shader.
function surfaces(samples, walking) {
  const centre = [],
    left = [],
    right = [];
  for (const r of samples) {
    const [
      m,
      x,
      y,
      z,
      X,
      Y,
      Z,
      width,
      offset,
      rightGap,
      leftGap,
      bits,
      tunnel,
      why,
    ] = r;
    const span = Math.hypot(X - x, Z - z) * 69;
    const base =
      width < 2.6
        ? 0.16
        : why > 0.5 || bits & 256
          ? walking
            ? 1.29
            : 0.64
          : width < 4.5 && !walking && why > -0.5
            ? 0.45
            : 1.95;
    const px = (x + X) / 2,
      pz = (z + Z) / 2;
    centre.push([px, pz]);
    const edge = (side, verge) => {
      const f = side * Math.min(0.5, (width / 2 + verge) / span);
      return [px + (X - x) * f, pz + (Z - z) * f];
    };
    left.push(edge(1, r[17] ?? base));
    right.push(edge(-1, r[16] ?? base));
  }
  return { centre, left, right };
}
function difference(section, target, cut) {
  const result = {};
  const centre = nearest(cut(section.centre, false));
  if (centre != null) result.centre = Math.abs(centre - target.centre);
  const left = nearest(cut(section.left, false)),
    right = nearest(cut(section.right, false));
  if (target.left != null && left != null && right != null) {
    result.edge = [
      Math.abs(left - target.left),
      Math.abs(right - target.right),
    ];
    result.outerCentre = Math.abs((left + right) / 2 - target.centre);
    result.width = Math.abs(left - right - (target.left - target.right));
  }
  return result;
}

const totals = builds.map(() => []),
  detail = [];
const aggregate = { tested: 0, turn: 0, noCentre: 0, noPair: 0, unrendered: 0 };
for (const c of selected()) {
  // An independent path alongside a road and one carriageway of a dual
  // carriageway have no equivalent centre in these reference tiles.
  if (["route58", "nago", "boundary"].includes(c.id)) continue;
  const { lines, p } = read(reference + "/" + c.id + ".json");
  const { route } = plan(c);
  const { at } = pathAt(route);
  const sections = builds.map((dir) =>
    surfaces(
      read(dir + "/" + c.id + "/profile.json").samples,
      c.mode === "walk",
    ),
  );
  const rows = builds.map(() => []);
  for (let i = -14; i <= 14; i++) {
    const m = (route.length * p.seek) / 10000 + i * 5;
    if (m < 6 || m > route.length - 6) continue;
    aggregate.tested++;
    const cut = plane(at, m, route.length, p.metresPerUnit);
    if (!cut) {
      aggregate.turn++;
      continue;
    }
    const target = vector(cut, lines);
    if (!target) {
      aggregate.noCentre++;
      continue;
    }
    if (target.left == null) aggregate.noPair++;
    const results = sections.map((s) => difference(s, target, cut));
    if (
      results.some((r) => r.centre == null || (target.left != null && !r.edge))
    ) {
      aggregate.unrendered++;
      continue;
    }
    results.forEach((r, k) => {
      totals[k].push(r);
      rows[k].push(r);
    });
    if (process.env.TRACE) console.error(c.id, m.toFixed(1), target, results);
  }
  detail.push([c.id, ...rows.map(sum)]);
}
console.log(
  JSON.stringify({ aggregate, detail, totals: totals.map(sum) }, null, 2),
);
