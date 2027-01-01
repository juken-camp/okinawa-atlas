import type { BufferGeometry } from "three";
import { BRIDGE, UNPAVED } from "../street-profile.ts";
import type { Details } from "./details.ts";
import { bearing } from "./grades.ts";
import { wallAt } from "./bank-gaps.ts";
import { distanceSquared, type Graph, type Link } from "./network.ts";
import type { Station } from "./openings.ts";
import type { Levels } from "./overpasses.ts";
type Surface = (x: number, z: number) => number;
type Row = { edge: number[]; s: Station; side: number; r: number; y: number };

// The bridge and sidewalk end on the same embankment. Keep both
// pavements, but do not expose the raw DEM in the narrow interval.
// Require the exact connected dry continuation, without a fork.
export function walkBanks(
  samples: Station[],
  geo: BufferGeometry,
  graph: Graph,
  paths: Graph | undefined,
  arms: Map<Link, number>,
  height: Surface,
  shore: Surface,
  walls: number[][],
  levels?: Levels,
) {
  const rims = new Map<Link, number[]>(),
    rows: Row[][] = [];
  const busy = (x: number, z: number, way: number, road: Link, s: Station) => {
    const nearby = new Set<Link>();
    graph.nearby({ x, z }, nearby);
    paths?.nearby({ x, z }, nearby);
    for (const e of nearby) {
      if (
        e === s.link ||
        e === road ||
        e.structure?.span.way === way ||
        arms.get(e) === way
      )
        continue;
      if (
        e.kind <= 2 &&
        Math.abs(s.dx * e.dx + s.dz * e.dz) > 0.91 &&
        distanceSquared(s.x, s.z, e) < 2.5 ** 2
      )
        continue;
      if (distanceSquared(x, z, e) < (0.5 * e.width + 0.2) ** 2) return true;
    }
    return wallAt({ x, z }, 1.6, walls);
  };
  for (let i = 0; i < samples.length; i++) {
    const tip =
      i === 0 || i + 1 === samples.length
        ? bearing(geo, samples[i].index)
        : undefined;
    const mark = samples[i].onWalkway ?? (tip?.path ? tip : undefined);
    if (!mark || mark.span.pair) continue;
    for (const sign of [-1, 1]) {
      if (samples[i + sign]?.onWalkway) continue;
      const way = mark.span.way;
      const side = !!mark.span.section[3] === mark.along ? -1 : 1;
      const run: Row[] = [];
      const buffer = new Map<Link, number[]>();
      for (let k = i + sign; samples[k]; k += sign) {
        const s = samples[k];
        if (
          Math.abs(s.m - samples[i].m) > 67 ||
          s.width >= 2.6 ||
          s.bankPath ||
          s.onWalkway ||
          s.span ||
          s.bits & BRIDGE ||
          geo.userData.under?.[s.index] ||
          s.link?.detail?.layer
        )
          break;
        const hit = [...graph.parallels(s, s.nx, s.nz, 8)].find(
          ([e, d]) => arms.get(e) === way && d * side > 0,
        );
        if (!hit) {
          if (run.length === 0 && Math.abs(k - i) < 3) continue;
          break;
        }
        const [e, d] = hit;
        const r = s.width * 0.5 + (side > 0 ? s.vergeL : s.vergeR);
        const to = Math.abs(d) - e.width * 0.5;
        const x = s.x + (s.nx * side * (r + to)) / 138,
          z = s.z + (s.nz * side * (r + to)) / 138;
        const y = geo.attributes.position.getY(2 * s.index) * 69;
        const raw = height(x, z);
        if (
          to - r < -0.12 ||
          to - r > 2.85 ||
          Math.abs(e.dx * s.dx + e.dz * s.dz) < 0.92 ||
          e.bits & UNPAVED ||
          e.detail?.foot ||
          e.metres > 48 ||
          e.width < 4 ||
          e.width > 9 ||
          y - raw * 69 < 0.45 ||
          y - raw * 69 > 11 ||
          raw * 69 < 0.65 ||
          !(shore(x, z) < -3) ||
          levels?.grade(x, z, e, raw) !== undefined ||
          busy(x, z, way, e, s)
        )
          break;
        let edge = buffer.get(e);
        if (!edge) buffer.set(e, (edge = []));
        run.push({ s, edge, side, r, y });
      }
      if (run.length < 6) continue;
      for (const [e, edge] of buffer) rims.set(e, edge);
      rows.push(run);
    }
  }
  // Save only compact coordinates, never the route or its source graph.
  function finish(p: number[]) {
    const sections: number[][] = [];
    for (const run of rows) {
      let strip: number[] = [];
      for (const { edge, s, side, r, y } of run) {
        let low = Infinity,
          X = 0,
          Y = 0,
          Z = 0;
        for (let j = 1; j < edge.length; j++)
          for (const n of [0, 1]) {
            const a = (edge[j - 1] + n) * 3,
              b = (edge[j] + n) * 3;
            const dx = p[b] - p[a],
              dz = p[b + 2] - p[a + 2];
            const f = Math.max(
              0,
              Math.min(
                1,
                ((s.x - p[a]) * dx + (s.z - p[a + 2]) * dz) /
                  (dx * dx + dz * dz || 1),
              ),
            );
            const x = p[a] + dx * f,
              z = p[a + 2] + dz * f;
            const d = Math.hypot(s.x - x, s.z - z) * 69;
            if (d >= low) continue;
            low = d;
            X = x;
            Z = z;
            Y = (p[a + 1] + (p[b + 1] - p[a + 1]) * f) * 69;
          }
        if (low - r > 3 || Math.abs(Y - y) > 0.41) {
          strip = [];
          continue;
        }
        if (!strip.length) sections.push(strip);
        const u = (side * s.nx) / 69,
          v = (side * s.nz) / 69;
        strip.push(
          s.x + u * (r - 0.2),
          s.z + v * (r - 0.2),
          y - 0.085,
          X + u * 0.21,
          Z + v * 0.21,
          Y - 0.043,
        );
      }
    }
    return sections;
  }
  return { rims, finish };
}

export function dressWalkBanks(batch: Details, sections: number[][]) {
  for (const run of sections) {
    let last = -1,
      m = 0;
    for (let j = 0; j < run.length; j += 6) {
      const k = batch.position.length / 3;
      // Reuse the exposed aggregate and joints of the path bedding.
      if (j) m += Math.hypot(run[j] - run[j - 6], run[j + 1] - run[j - 5]) * 69;
      const w = Math.hypot(run[j + 3] - run[j], run[j + 4] - run[j + 1]) * 69;
      batch.walkEnds.push(k, m, 0, k + 1, m, w);
      for (const i of [j, j + 3])
        batch.vertex(
          (run[i] - batch.ox) * 69,
          run[i + 2],
          (run[i + 1] - batch.oz) * 69,
          i === j ? 0x97907e : 0x777267,
        );
      if (last >= 0) batch.strip(last, k, 2);
      last = k;
    }
  }
}
