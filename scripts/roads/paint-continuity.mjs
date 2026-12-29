// All-page inventory of possible paint seams. Not a count of visible
// lines. No ground truth or journey selection is taken from these rows.
import { pages } from "./paint-seams.mjs";
import { laneCount, UNPAVED } from "../../drive/street-profile.ts";
import { tracePaint, tilePhase } from "../../drive/roads/paint-phase.ts";

const tally = () => ({ n: 0, before: 0, after: 0, peak: 0 });
const report = {
  pages: 0,
  lines: 0,
  eligible: 0,
  duplicate: 0,
  inner: tally(),
  seam: tally(),
};
const corners = new Map(),
  seen = new Set();
const key = (x, z) => Math.round(x * 128) * 2097152 + Math.round(z * 128);
const duration = [];
for (const [name, rows] of pages()) {
  const start = performance.now();
  tracePaint(rows, name);
  duration.push(performance.now() - start);
  report.pages++;
  for (const row of rows) {
    const [kind, x, z, X, Z, flags] = row;
    if (kind < 0) continue;
    report.lines++;
    if (flags & UNPAVED || laneCount(flags) < 2 || !(x - X || z - Z)) continue;
    const a = key(x, z),
      b = key(X, Z),
      d = Math.hypot(X - x, Z - z);
    const q = Math.min(a, b) + ":" + Math.max(a, b) + ":" + flags + ":" + kind;
    if (seen.has(q)) {
      report.duplicate++;
      continue;
    }
    seen.add(q);
    report.eligible++;
    const dx = (X - x) / d,
      dz = (Z - z) / d;
    const phase = tilePhase(row);
    if (!Number.isFinite(phase)) throw Error("Missing paint coordinate");
    const e = {
      a,
      b,
      lanes: laneCount(flags),
      id: name,
      dx,
      dz,
      len: d * 69,
      before: ((x * dx + z * dz) * 69) % 8,
      after: phase,
    };
    for (const p of [a, b]) {
      if (!corners.has(p)) corners.set(p, []);
      corners.get(p).push(e);
    }
  }
}
for (const [p, q] of corners) {
  if (q.length !== 2) continue;
  const [e, f] = q;
  const a = e.a === p ? -1 : 1,
    b = f.a === p ? 1 : -1;
  if (e.lanes !== f.lanes || a * b * (e.dx * f.dx + e.dz * f.dz) < 0.92)
    continue;
  const t = e.id === f.id ? report.inner : report.seam;
  t.n++;
  for (const k of ["before", "after"]) {
    const difference =
      a * (e[k] + (e.b === p ? e.len : 0)) -
      b * (f[k] + (f.b === p ? f.len : 0));
    const err = Math.abs(difference - 8 * Math.round(difference / 8));
    if (err > 0.25) t[k]++;
    if (k === "after") t.peak = Math.max(t.peak, +err.toFixed(4));
  }
}
duration.sort((a, b) => a - b);
console.log(
  JSON.stringify({
    ...report,
    ms: [0.5, 0.95, 1].map(
      (p) => +duration[Math.ceil(p * duration.length) - 1].toFixed(3),
    ),
  }),
);
