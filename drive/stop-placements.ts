// Real OSM stop names/positions only. A point can be a stop_position in the
// middle of a road instead of a platform. Never guess its boarding side.
import { BRIDGE, NO_WALK } from "./street-profile.ts";

type Named = { name: string; kind: string; lon: number; lat: number };
export type Stop = { name: string; x: number; z: number };
export type StopSite = Stop & {
  dx: number;
  dz: number;
  station: number;
  left: number;
  moved: number;
};
type Section = {
  x: number;
  z: number;
  dx: number;
  dz: number;
  w: number;
  tags: number;
  under: number;
  offset: number;
  junction: number;
  crossing: number;
};

export function mappedStops(points: readonly Named[]): Stop[] {
  return points
    .filter((p) => p.kind === "バス停" && p.name.trim())
    .map((p) => ({
      x: (((p.lon + 180) / 360) * 4096 - 3504) * 8832,
      z:
        ((1 - Math.asinh(Math.tan((p.lat * Math.PI) / 180)) / Math.PI) * 2048 -
          1736) *
        8832,
      name: p.name,
    }))
    .filter((p) => Number.isFinite(p.x + p.z));
}

type Centre = { m: number; x: number; z: number };
function nearest(p: Stop, path: readonly Centre[]) {
  let m = -1,
    best = 8.4 ** 2;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      x = p.x - a.x,
      z = p.z - a.z,
      dx = b.x - a.x,
      dz = b.z - a.z;
    const t = Math.max(
      0,
      Math.min(1, (x * dx + z * dz) / (dx * dx + dz * dz || 1)),
    );
    const sq = (x - t * dx) ** 2 + (z - t * dz) ** 2;
    if (sq < best) {
      best = sq;
      m = a.m + t * (b.m - a.m);
    }
  }
  return m;
}

// Project onto the current ribbon in local metres once per scenery cell.
// Preserve the measured station and the sign of the lateral component.
// Constrain the small visual stand to the edge, keep the actual route,
// stop, callout and transfer data completely unchanged.
export function stopSites(
  stops: readonly Stop[],
  ox: number,
  oz: number,
  path: readonly Centre[],
  sample: (m: number) => Section,
  obstructed: (x: number, z: number) => boolean,
) {
  const sites: StopSite[] = [];
  if (path.length < 2) return sites;
  for (const point of stops) {
    const x = point.x - ox,
      z = point.z - oz;
    if (x * x + z * z > 128 ** 2) continue;
    const m = nearest({ x, z, name: point.name }, path);
    if (m < path[0].m + 3 || m > path[path.length - 1].m - 3) continue;
    const p = sample(m);
    if (
      p.under ||
      p.tags & (BRIDGE | NO_WALK) ||
      p.junction ||
      Math.abs(p.crossing) < 3.2 ||
      p.w < 1.45
    )
      continue;
    const d = Math.hypot(p.dx, p.dz);
    if (!(d > 0.9)) continue;
    const dx = p.dx / d,
      dz = p.dz / d;
    const lateral = (x - p.x) * dz - (z - p.z) * dx,
      side = Math.sign(lateral);
    if (
      Math.abs((x - p.x) * dx + (z - p.z) * dz) > 0.48 ||
      Math.abs(lateral) < 1.05
    )
      continue;
    const pathOnly = p.w < 2.6;
    // A separate sidewalk has its own centreline. Do not offset it a
    // second time as if the width described the adjacent carriageway.
    // Clear the entire tactile strip and its approach, including the
    // concrete foot, even when the mapped platform is at the kerb.
    const inner = p.w / 2 + (pathOnly ? 0.36 : p.w >= 5 ? 1.23 : 0.46);
    const outer = Math.min(7.85, p.w / 2 + (pathOnly ? 1.04 : 1.68));
    if (inner > outer) continue;
    const near = Math.min(outer, Math.max(inner, Math.abs(lateral)));
    // The observer can be walking, in a car or returning from free roam.
    // The table must leave a shoulder's clearance across the entire bend.
    const before = sample(m - 1.4),
      after = sample(m + 1.4);
    if (
      before.dx * after.dx + before.dz * after.dz < 0.93 ||
      [before, after].some(
        (q) =>
          q.junction ||
          q.under ||
          q.tags & (BRIDGE | NO_WALK) ||
          Math.abs(q.w - p.w) > 1.0,
      )
    )
      continue;
    for (const edge of [near, outer, inner]) {
      const left = side * edge;
      const a = p.x + left * dz,
        b = p.z - left * dx;
      const moved = Math.hypot(a - x, b - z);
      if (
        moved > 1.45 ||
        Math.abs(p.offset - left) < 0.83 ||
        [before, after].some((q) => Math.abs(q.offset - left) < 0.72)
      )
        continue;
      if (
        sites.some((s) => (s.x - a) ** 2 + (s.z - b) ** 2 < 3.2 ** 2) ||
        obstructed(a, b)
      )
        continue;
      sites.push({
        name: point.name,
        x: a,
        z: b,
        dx,
        dz,
        station: m,
        left,
        moved,
      });
      break;
    }
  }
  sites.sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z);
  return sites.slice(0, 6);
}
