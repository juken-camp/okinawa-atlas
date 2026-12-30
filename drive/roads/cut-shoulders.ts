import { BRIDGE, UNPAVED } from "../street-profile.ts";
import type { Link, Node } from "./network.ts";
import type { Station } from "./openings.ts";
import type { Details } from "./details.ts";
import type { BankContext } from "./bank-gaps.ts";

const plain = (e: Link) =>
  e.kind < 10 &&
  !(e.bits & (BRIDGE | UNPAVED)) &&
  !e.fill &&
  !e.structure &&
  !e.detail?.layer &&
  !e.detail?.foot;

// Only a cut from the relaxed side road, never the independent lower
// road in paths[3]. A mitre can move the first centre off the node.
function cutAt(line: number[], p: Node, road: Link) {
  for (let k = 4; k < line.length; k += 4) {
    if (Math.abs(line[k + 3] - road.width) > 0.06) continue;
    const x = line[k - 4],
      z = line[k - 3];
    const dx = line[k] - x,
      dz = line[k + 1] - z;
    if (
      Math.abs(dx * road.dz - dz * road.dx) < 0.2 * Math.hypot(dx, dz) &&
      Math.min(
        (x - p.x) ** 2 + (z - p.z) ** 2,
        (line[k] - p.x) ** 2 + (line[k + 1] - p.z) ** 2,
      ) <
        (1 / 69) ** 2
    )
      return true;
  }
  return false;
}

// A steep road can lie wholly inside a cutting. Grading a much narrower
// arm can take the last triangle out from under the uphill shoulder.
// Back only that side, within the pavement, with a short return down
// through the 24.5 cm trim and the diagonal of a 3.45 m terrain cell.
export function cutShoulders(
  batch: Details,
  samples: Station[],
  y: (s: Station) => number,
  height: (x: number, z: number) => number,
  cuts: number[] | undefined,
  land: BankContext | undefined,
  station: number,
) {
  if (!cuts?.length || !land) return 0;
  const { under, sea } = land;
  let count = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1],
      b = samples[i],
      e = a.link,
      f = b.link;
    if (
      !e ||
      !f ||
      e === f ||
      Math.abs(a.m - station) > 153 ||
      !plain(e) ||
      !plain(f) ||
      Math.abs(y(a) - y(b)) < 0.08 * (b.m - a.m)
    )
      continue;
    const p = e.a === f.a || e.a === f.b ? e.a : e.b;
    if ((p !== f.a && p !== f.b) || p.links.length !== 3) continue;
    const road = p.links.find((q) => q !== e && q !== f);
    if (
      !road ||
      !plain(road) ||
      road.width > 4 ||
      road.width > Math.min(e.width, f.width) * 0.7 ||
      !cutAt(cuts, p, road)
    )
      continue;
    const axis = (a.nx * road.dx + a.nz * road.dz) * (road.a === p ? 1 : -1);
    if (Math.abs(axis) < 0.8) continue;
    const sign = Math.sign(axis);
    const edge = (s: Station) => s.width / 2 + (sign > 0 ? s.vergeL : s.vergeR);
    function held(s: Station) {
      const r = edge(s);
      return (
        (s.link === e || s.link === f) &&
        !s.span &&
        !s.bankPath &&
        !(s.bits & BRIDGE) &&
        !under[s.index] &&
        r > 2.4 &&
        r < (s.halfStrip ?? 8.4) &&
        y(s) > 2 &&
        (!sea || sea(s.x, s.z) < -r - 3.5) &&
        height(s.x, s.z) * 69 - y(s) > 0.38 &&
        height(s.x + (s.nx * sign * r) / 69, s.z + (s.nz * sign * r) / 69) *
          69 >
          y(s)
      );
    }
    if (!held(a) || !held(b)) continue;
    const reach = road.width / 2 + 4.88;
    let first = i - 1,
      last = i;
    while (
      first > 0 &&
      a.m - samples[first].m < reach &&
      held(samples[first - 1])
    )
      first--;
    while (
      last + 1 < samples.length &&
      samples[last].m - b.m < reach &&
      held(samples[last + 1])
    )
      last++;
    // Keep a clearance even on the inside of a bend. A sharp change
    // of cross-axis would give these smaller triangles a different
    // slope from the diagonal of the full-width road.
    let bent = false;
    for (let j = first + 1; j <= last; j++) {
      const s = samples[j],
        q = samples[j - 1];
      if (Math.hypot(s.nx - q.nx, s.nz - q.nz) * 8.4 > (s.m - q.m) * 0.12)
        bent = true;
    }
    if (bent) continue;
    let prev = -1,
      begin = -1;
    for (let j = first; j <= last; j++) {
      const s = samples[j],
        d = sign * (edge(s) - 0.008),
        inside = d - sign * 2.1;
      const k = batch.row(s, y(s), [
        [inside, -1.32, 0x535548],
        [inside, -0.018, 0x535548],
        [d, -0.018, 0x77766b],
        [d, -1.32, 0x535548],
      ]);
      if (prev < 0) {
        begin = k;
        batch.cap(k, 4);
      } else batch.strip(prev, k, 4);
      prev = k;
    }
    batch.cap(prev, 4);
    (batch.cutWalls ??= []).push([begin, prev + 4]);
    count += last - first;
    i = last;
  }
  return count;
}
