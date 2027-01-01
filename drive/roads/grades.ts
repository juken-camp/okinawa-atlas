import * as T from "three";
import { footway, shortApproach, walkLanding } from "./span-footways.ts";
import { boreGrades } from "./bore-grades.ts";
import type { Bore } from "./bores.ts";
import type { Station } from "./openings.ts";
import { locate, levelAt, type Located, type Span } from "./spans.ts";
import { bridgeCells } from "./offshore.ts";
import { recut } from "../verge.ts";
import { BRIDGE } from "../street-profile.ts";
import type { Graph } from "./network.ts";
import { sameBank, type Formation } from "./formations.ts";
import {
  approachCurve,
  runningStation,
  landingAt,
  landingGrade,
  outwardGrade,
  type Landing,
} from "./landings.ts";

type PointOn<T> = {
  span: T;
  m: number;
  along: boolean;
  path?: Pick<Span, "line">;
};
type Field = {
  fills: Map<number, PointOn<Formation>>;
  ramps: Map<number, PointOn<Formation>>;
  seen: Set<number>;
  stations: Map<number, PointOn<Span>>;
  ends: Map<number, Landing>;
};
const fields = new WeakMap<T.BufferGeometry, Field>();

// Work once on the whole overlap, not the moving draw window. In particular
// a 1.7 km edge with just two OSM nodes can carry a crest, a sag and a ramp.
// Match only continuous, nearly coincident runs on the route. Reject an
// isolated encounter (for example at the water's edge).
function project<T extends Pick<Span, "line">>(
  g: T.BufferGeometry,
  span: T,
  stations: Map<number, PointOn<T>>,
  count: number,
  step: number,
  trace: Pick<Span, "line"> = span,
  distance = 1.15,
  terminals = false,
) {
  const p = g.attributes.position;
  const endM = trace.line[trace.line.length - 1][2];
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  for (const [u, v] of trace.line) {
    x0 = Math.min(x0, u / 128);
    z0 = Math.min(z0, v / 128);
    x1 = Math.max(x1, u / 128);
    z1 = Math.max(z1, v / 128);
  }
  const x = (i: number) => (p.getX(2 * i) + p.getX(2 * i + 1)) * 0.5;
  const z = (i: number) => (p.getZ(2 * i) + p.getZ(2 * i + 1)) * 0.5;
  let a = count,
    b = 0,
    last: PointOn<T> | undefined;
  for (let i = 0; i <= count; i++) {
    const u = x(i),
      v = z(i);
    if (u < x0 - 0.02 || u > x1 + 0.02 || v < z0 - 0.02 || v > z1 + 0.02) {
      last = undefined;
      continue;
    }
    const h = Math.max(0, i - 1),
      j = Math.min(count, i + 1);
    const found = locate(trace, u, v, x(j) - x(h), z(j) - z(h), distance);
    const s = found && {
      ...found,
      span,
      path: trace === span ? undefined : trace,
    };
    // The mapped sidewalk can end a fraction before the actual deck.
    // Recover the station of a clamped hit within its existing 18 cm
    // tolerance. Never extend the measured road or accept a new hit.
    if (s && terminals) {
      const line = trace.line,
        end = line.length - 1;
      const tip = s.m === line[0][2] ? 0 : s.m === line[end][2] ? end : -1;
      if (tip >= 0) {
        const [a, b, m] = line[tip],
          [x, z, M] = line[tip === 0 ? 1 : end - 1];
        const f =
          ((u * 128 - a) * (x - a) + (v * 128 - b) * (z - b)) /
          ((x - a) ** 2 + (z - b) ** 2);
        if (f < 0)
          s.m = T.MathUtils.clamp(
            m + f * (M - m),
            0,
            span.line[span.line.length - 1][2],
          );
      }
    }
    if (s && terminals && (i === 0 || i === count)) {
      a = Math.min(a, i);
      b = i;
      stations.set(i, s);
    }
    if (s && last && Math.abs(s.m - last.m) <= step * 1.25 + 0.05) {
      // A skew crossing can stay within the centreline tolerance
      // for three samples. A route actually on the registered deck
      // must make sustained progress along its axis. Retain clamped
      // samples at the bearing and separately mapped footways.
      if (
        trace === span &&
        "supports" in span &&
        (Math.max(s.m, last.m) < 18 || Math.min(s.m, last.m) > endM - 18) &&
        s.m > 0 &&
        last.m > 0 &&
        s.m < endM &&
        last.m < endM &&
        Math.abs(s.m - last.m) < step * 0.88
      ) {
        last = s;
        continue;
      }
      a = Math.min(a, i - 1);
      b = i;
      stations.set(i - 1, last);
      stations.set(i, s);
    }
    last = s;
  }
  return [a, b];
}

// Same two triangles per station and same accumulation order as
// roadGeometry's computeVertexNormals. Include the neighbouring faces
// incident to a boundary vertex without touching the rest of the trip.
function ribbonNormals(
  position: T.BufferAttribute,
  normal: T.BufferAttribute,
  lo: number,
  hi: number,
) {
  const p = position.array,
    n = normal.array;
  const begin = lo * 6,
    end = hi * 6;
  n.fill(0, begin, end + 6);
  function add(i: number, x: number, y: number, z: number) {
    n[i] += x;
    n[i + 1] += y;
    n[i + 2] += z;
  }
  const last = Math.min(p.length - 12, end);
  for (let i = Math.max(0, begin - 6); i <= last; i += 6) {
    // Triangles ABC and CBD, sharing BC. Vertex B is the second
    // vertex of both faces, so the three edges start there.
    // Their normals are BC × BA and BD × BC, respectively.
    const x = p[i + 3],
      y = p[i + 4],
      z = p[i + 5];
    const ax = p[i] - x,
      ay = p[i + 1] - y,
      az = p[i + 2] - z;
    const cx = p[i + 6] - x,
      cy = p[i + 7] - y,
      cz = p[i + 8] - z;
    const dx = p[i + 9] - x,
      dy = p[i + 10] - y,
      dz = p[i + 11] - z;
    const u = cy * az - cz * ay,
      v = cz * ax - cx * az,
      w = cx * ay - cy * ax;
    const r = dy * cz - dz * cy,
      s = dz * cx - dx * cz,
      t = dx * cy - dy * cx;
    if (i >= begin) {
      add(i, u, v, w);
      add(i + 3, u, v, w);
      add(i + 3, r, s, t);
    }
    if (i < end) {
      add(i + 6, u, v, w);
      add(i + 6, r, s, t);
      add(i + 9, r, s, t);
    }
  }
  for (let i = begin; i < end + 6; i += 3) {
    const x = n[i],
      y = n[i + 1],
      z = n[i + 2];
    const length = Math.sqrt(x * x + y * y + z * z);
    if (length > 0) {
      const q = 1 / length;
      normal.setXYZ(i / 3, x * q, y * q, z * q);
    } else normal.setXYZ(i / 3, 0, -1, 0);
  }
}

export function fitGrades(
  g: T.BufferGeometry,
  length: number,
  spans: Span[],
  bores: Bore[] = [],
  height?: (x: number, z: number) => number,
  graph?: Graph,
) {
  const refit = height && boreGrades(g, length, bores, height);
  if (!spans.length && !refit) return;
  let field = fields.get(g);
  if (!field) {
    field = {
      fills: new Map(),
      ramps: new Map(),
      seen: new Set(),
      stations: new Map(),
      ends: new Map(),
    };
    fields.set(g, field);
  }
  const p = g.attributes.position as T.BufferAttribute;
  const n = p.count / 2 - 1,
    step = length / n;
  let first = refit ? 0 : n,
    last = refit ? n : 0;
  const marks = field.stations;
  for (const s of spans) {
    if (!field.seen.has(s.way)) {
      field.seen.add(s.way);
      const [a, b] = project(g, s, field.stations, n, step);
      if (a < b) {
        first = Math.min(first, a);
        last = Math.max(last, b);
      }
      // Register only a sustained match to an independently mapped
      // sidewalk, never a path that crosses or grazes this bridge.
      if (g.userData.walk) {
        const path = footway(s);
        if (path) {
          const hits = new Map<number, PointOn<Span>>();
          const [i, j] = project(g, s, hits, n, step, path, 0.18, true);
          for (let k = i; k <= j; k++) {
            if (!hits.has(k)) continue;
            const a = k,
              start = hits.get(a)!;
            while (k < j && hits.get(k + 1)?.along === start.along) k++;
            // A short trip may lie entirely on the footway, or stop
            // just beyond its measured abutment. A tangential contact
            // elsewhere and intermediate crossings do not qualify.
            const stop = hits.get(k)!;
            const run = Math.abs(stop.m - start.m);
            if (run < 9 && (a !== 0 || k !== n || length < 3)) {
              if (length < 3 || (a !== 0 && k !== n)) continue;
              const joint = a === 0 ? stop.m : start.m;
              const far = start.along === (a === 0);
              const end = path.line[far ? path.line.length - 1 : 0][2];
              if (
                Math.abs(joint - end) > step + 0.2 ||
                run < 0.86 * step * (k - a) ||
                (k - a < 2 &&
                  !shortApproach(p, path, far, a === 0 ? 0 : n, step))
              )
                continue;
            }
            for (let t = a; t <= k; t++)
              if (!marks.has(t)) marks.set(t, hits.get(t)!);
            first = Math.min(first, a);
            last = Math.max(last, k);
          }
          for (const end of [0, n]) {
            if (marks.has(end) || length < 3 || g.userData.under?.[end])
              continue;
            const anchor = walkLanding(p, s, path, end, step);
            if (!anchor) continue;
            // Do not cut a long approach into an existing hillside.
            if (
              (anchor.walkDistance ?? 0) > 24 &&
              g.userData.initialDeck(end / n) * 69 >= levelAt(s, anchor.m)
            )
              continue;
            // The OSM walk and the actual abutment can differ by
            // centimetres. A clamped point outside the mapped path
            // is a grade anchor only, never an active bridge sample.
            const edge = path.line[anchor.m ? path.line.length - 1 : 0][2];
            if (
              (anchor.walkDistance ?? 0) <
              -Math.abs(edge - anchor.m) - 0.02
            ) {
              const onDeck = hits.get(end);
              if (!onDeck) continue;
              marks.set(end, onDeck);
            } else {
              field.ends.set(end, anchor);
              marks.set(end, anchor);
            }
            first = Math.min(first, end);
            last = Math.max(last, end);
          }
        }
      }
      // The adjoining causeway is supported on land. Match its grade
      // by the same continuous alignment but keep it out of the bridge
      // stations, which control sidewalks, guardrails and structural cuts.
      for (const bank of s.banks ?? []) {
        if (g.userData.walk) {
          // Walking edges of the access road are longer than the
          // carriageway. Register both approaches for the slab finish
          // but leave the grade through the junction alone.
          for (const line of bank.entries ?? [])
            project(g, bank, field.ramps, n, step, { line });
          for (const line of bank.paths ?? []) {
            const [i, j] = project(g, bank, field.fills, n, step, { line });
            if (i < j) {
              first = Math.min(first, i);
              last = Math.max(last, j);
            }
          }
        }
        const [i, j] = project(g, bank, field.fills, n, step);
        if (i < j) {
          first = Math.min(first, i);
          last = Math.max(last, j);
        }
      }
    }
    // The profile packet can arrive before the incident street. Retry
    // the endpoint check on graph changes without rescanning the route.
    if (graph)
      for (const i of [0, n]) {
        if (marks.has(i)) continue;
        const anchor = landingAt(g, s, graph, i, step);
        if (!anchor) continue;
        field.ends.set(i, anchor);
        marks.set(i, anchor);
        first = Math.min(first, i);
        last = Math.max(last, i);
      }
  }
  const fills = field.fills;
  if (first > last || (!marks.size && !fills.size && !refit)) return;
  // A second page can contain the terminal bridge. Revisit previously
  // fixed grades too so the approach joins the same level in both orders.
  if (field.ends.size && fills.size) {
    for (const group of [marks, fills])
      for (const i of group.keys()) {
        first = Math.min(first, i);
        last = Math.max(last, i);
      }
  }
  const held = (i: number) => marks.has(i) || fills.has(i);
  const initial = (i: number) =>
    g.userData.boreBase?.[Math.max(0, Math.min(n, i))] ??
    g.userData.initialDeck(Math.max(0, Math.min(1, i / n))) * 69;
  const write = (i: number, y: number) => {
    p.setY(2 * i, y / 69);
    p.setY(2 * i + 1, y / 69);
    first = Math.min(first, i);
    last = Math.max(last, i);
  };
  const riseAt = (joint: Landing, y?: number) => {
    if (joint.path)
      return (
        levelAt(joint.span, joint.m) -
        levelAt(joint.span, joint.m + (joint.m ? -1 : 1))
      );
    return outwardGrade(joint, joint.setback ? undefined : y);
  };
  const active: number[] = [];
  for (let i = first; i <= last; i++) {
    // locate() is tolerant at a joint. A sample a metre before a
    // bridge can project both to the actual interior of the approach
    // and to the clamped first point of the span. The former gives
    // the continuous tangent. Preserve the bearing at a true trip end.
    const span = marks.get(i),
      bank = fills.get(i);
    const outside =
      bank &&
      span?.span.pair &&
      !field.ends.has(i) &&
      bank.m > 0 &&
      bank.m < bank.span.line[bank.span.line.length - 1][2] &&
      (span.m === 0 || span.m === span.span.line[span.span.line.length - 1][2]);
    const s = outside ? bank : (span ?? bank);
    if (!s) continue;
    // The shared sidewalk is 17 mm above the span datum, including
    // its raised curb relative to the recessed background asphalt.
    const landing = field.ends.get(i);
    const raw = landing?.walkDistance ?? landing?.setback;
    const d = runningStation(raw ?? 0, landing?.turn);
    const delta = landing ? d * riseAt(landing) : 0;
    let y = levelAt(s.span, s.m) + (span?.path ? 0.029 : 0) + delta;
    if (landing && d && d > 8) {
      // An independent sidewalk may have its own mapped embankment.
      if (
        bank?.path &&
        !!bank.span.end === !!landing.m &&
        landing.span.banks?.includes(bank.span)
      )
        y = levelAt(bank.span, bank.m);
      else if (!fills.size) {
        // Through trips already start the approach taper at the
        // bearing. Avoid extrapolating the bridge slope all the way
        // across an ordinary, unsurveyed landing. Keep the direct road
        // tangent for the first few metres of a short bend.
        const base = y - delta;
        const dir = i ? -1 : 1;
        // The through grade starts at the bearing, which may be on
        // a very different part of the slope from the current tip.
        const line = landing.path?.line ?? landing.span.line;
        const start = line[landing.m ? line.length - 1 : 0];
        const baseTerrain =
          d > 24 && height
            ? T.MathUtils.lerp(
                initial(i),
                (height(start[0] / 128, start[1] / 128) + 0.002) * 69,
                landing.path ? 1 : T.MathUtils.smoothstep(d, 24, 39),
              )
            : initial(i);
        const run = T.MathUtils.clamp(
          15 * Math.abs(base - baseTerrain),
          Math.max(78, d),
          435,
        );
        const to = i + dir * Math.round((run - d) / step);
        const t = d / run,
          u = 1 - t;
        const slope = delta / d;
        const endSlope = (initial(to + dir) - initial(to - dir)) / (2 * step);
        const estimate =
          base +
          (initial(to) - base) * t * t * (3 - 2 * t) +
          run * t * u * (slope * u - endSlope * t);
        // Start gently, and cap the far tangent of the quadratic
        // surface so a steep DEM sample cannot oversteepen a bend.
        const goal =
          !landing.path && base >= baseTerrain
            ? Math.max(estimate, initial(i))
            : estimate;
        const adjusted = T.MathUtils.lerp(
          y,
          goal,
          landing.path
            ? T.MathUtils.smoothstep(d, 8, 14)
            : T.MathUtils.smoothstep(d, 12, 21),
        );
        y =
          base + approachCurve(d, adjusted - base, slope, !!landing.path).rise;
      }
    }
    write(i, y);
    if (!held(i - 1) || !held(i + 1)) active.push(i);
  }
  // A real route may cross the median on a separate link, then go
  // along the other line. Independent tapers to the low DEM would
  // overwrite each other across that short walk. Interpolate between
  // the two known grades only where the route already connects them.
  // A separately mapped footway can leave the surveyed causeway
  // briefly before its matching bridge. Tie only this span's own bank
  // on that end, not a different sidewalk or nearby structure.
  const meetsWalk = (i: number, j: number) => {
    const deck = marks.get(i),
      land = fills.get(j);
    if (!deck?.path || !land?.path || !deck.span.banks?.includes(land.span))
      return false;
    const end = land.span.end
      ? deck.span.line[deck.span.line.length - 1][2]
      : 0;
    return Math.abs(deck.m - end) < step * 1.6;
  };
  // A partial trip may stop at the only measured bridge sample.
  // Tie it to its own matched bank using the physical tangent, or
  // the two independent terrain tapers can overwrite each other.
  const walkRise = (tip: PointOn<Span>) => {
    const last = tip.span.line[tip.span.line.length - 1][2],
      edge = tip.m < last / 2 ? 0 : last;
    return (
      step *
      (levelAt(tip.span, edge) - levelAt(tip.span, edge + (edge ? -1 : 1)))
    );
  };
  const joined = new Set<number>();
  for (let k = 1; k < active.length; k++) {
    const a = active[k - 1],
      b = active[k],
      span = b - a;
    if (
      span < 2 ||
      span * step > 38 ||
      held(a + 1) ||
      (!held(a - 1) && !(a === 0 && meetsWalk(a, b))) ||
      (!held(b + 1) && !(b === n && meetsWalk(b, a)))
    )
      continue;
    const left = fills.get(a),
      right = fills.get(b);
    if (
      !(left && right && sameBank(left.span, right.span)) &&
      !meetsWalk(a, b) &&
      !meetsWalk(b, a)
    )
      continue;
    const y = (i: number) => 69 * p.getY(2 * i);
    const low = y(a),
      gap = y(b) - low;
    if (Math.abs(gap) > span * step * 0.04) continue;
    const start = a === 0 ? walkRise(marks.get(a)!) : low - y(a - 1),
      end = b === n ? -walkRise(marks.get(b)!) : y(b + 1) - y(b);
    for (let j = a + 1; j < b; j++) {
      const t = (j - a) / span,
        u = 1 - t;
      write(
        j,
        low + gap * t * t * (3 - 2 * t) + span * t * u * (start * u - end * t),
      );
      joined.add(j);
    }
  }
  // A mapped approach path can finish short of the bridge. locate()
  // then clamps its last sample to the end of the path. Even with one
  // interpolated station, the ribbon can dip under the raised sidewalk.
  // Carry the tangent out by one step, fading onto the same path.
  if (g.userData.walk && marks.size) {
    for (const [j, land] of fills) {
      if (!land.path || marks.has(j)) continue;
      for (const d of [-1, 1]) {
        const tip = joined.has(j - d) ? j - d : j;
        if (!meetsWalk(tip - d, j)) continue;
        const deck = marks.get(tip - d)!;
        const end = land.span.end
          ? deck.span.line[deck.span.line.length - 1][2]
          : 0;
        const y = levelAt(deck.span, end);
        const tangent = levelAt(deck.span, end + (end ? -1 : 1)) - y;
        const offset = Math.min(0, Math.abs(deck.m - end) - step);
        const lift = y + 0.029 + offset * tangent - 69 * p.getY(2 * tip);
        if (lift < 0.001 || lift > 0.085) continue;
        for (let k = 0; k < 3; k++) {
          const i = tip + d * k;
          if (k && (fills.get(i)?.path !== land.path || marks.has(i))) break;
          write(i, 69 * p.getY(2 * i) + lift * (1 - k / 3));
        }
      }
    }
  }
  // A separate terminal bridge may reach back past a neighbouring
  // surveyed bank. Constrain the gap once, regardless of travel direction.
  for (const end of [0, n]) {
    const joint = field.ends.get(end);
    if (!joint || active.length < 2) continue;
    const dir = end ? -1 : 1;
    if (held(end + dir) || joined.has(end + dir)) continue;
    const far = active[end ? active.length - 2 : 1];
    if (far === end || !fills.has(far) || !held(far + dir)) continue;
    const y = p.getY(2 * end) * 69;
    const rise = step * riseAt(joint, y);
    if (landingGrade(g, end, step, y, rise, initial, marks, write, far)) {
      joined.add(end + dir);
      joined.add(far - dir);
    }
  }
  for (const end of active)
    for (const sign of [1, -1]) {
      if (held(end + sign) || joined.has(end + sign)) continue;
      // Blend to the unmodified island DEM with the measured tangent at
      // the abutment and the terrain tangent at the far end. Short trips
      // truncate this curve rather than forcing an early drop to sea level.
      let y = p.getY(2 * end) * 69;
      const startY = y;
      const joint = field.ends.get(end);
      // A trip ending in the first 1.5 m has no next station
      // on the measured span. Use the abutment tangent instead.
      const tip = marks.get(end);
      const d = runningStation(
        joint?.walkDistance ?? joint?.setback ?? 0,
        joint?.turn,
      );
      const rise =
        joint && d && d > 8
          ? step *
            (joint.path
              ? (2 * (y - levelAt(joint.span, joint.m) - 0.029)) / d -
                riseAt(joint)
              : approachCurve(
                  d,
                  y - levelAt(joint.span, joint.m),
                  riseAt(joint),
                ).tangent)
          : tip?.path && !held(end - sign)
            ? walkRise(tip)
            : joint
              ? step * riseAt(joint, y)
              : y - p.getY(2 * (end - sign)) * 69;
      if (joint) {
        if (sign !== (end ? -1 : 1)) continue;
        // A confirmed turning road has a flat junction in its path.
        // Keep the same station transform on both sides of the pin.
        if (
          !joint.turn &&
          landingGrade(g, end, step, y, rise, initial, marks, write)
        )
          continue;
      }
      const count = Math.ceil(
        T.MathUtils.clamp(15 * Math.abs(y - initial(end)), 78, 435) / step,
      );
      const target = end + sign * count;
      const targetY = initial(target);
      const turn = joint?.turn;
      const offset = joint?.setback ?? 0;
      const start = d;
      const run = turn
        ? runningStation(offset + count * step, turn) - start
        : count * step;
      const slope = (initial(target + sign) - initial(target - sign)) * 0.5;
      for (let k = 1; ; k++) {
        const i = end + sign * k;
        if (i < 0 || i > n || held(i)) break;
        const t = Math.min(
            turn
              ? (runningStation(offset + k * step, turn) - start) / run
              : k / count,
            1,
          ),
          u = 1 - t;
        const base = initial(i);
        const estimate =
          t === 1
            ? base
            : startY +
              (targetY - startY) * t * t * (3 - 2 * t) +
              (turn ? run / step : count) * t * u * (rise * u - slope * t);
        // Do not cut a new trench in the hill on the landward side.
        const goal =
          startY >= initial(end) ? Math.max(base, estimate) : estimate;
        y = T.MathUtils.clamp(goal, y - 0.145 * step, y + 0.145 * step);
        write(i, y);
        if (t === 1 && y === base) break;
      }
    }
  g.userData.landings = field.ends.size;
  g.userData.formations = fills.size;
  g.userData.bridgeCount = marks.size - field.ends.size;
  if (marks.size) bridgeCells(g, marks);
  g.userData.gradeRevision = (g.userData.gradeRevision ?? 0) + 1;
  changedDeck(g, first, last);
}

export function changedDeck(g: T.BufferGeometry, first: number, last: number) {
  const p = g.attributes.position as T.BufferAttribute,
    normal = g.attributes.normal as T.BufferAttribute;
  const n = p.count / 2 - 1;
  g.userData.graded = true;
  const lo = Math.max(0, first - 1),
    hi = Math.min(n, last + 1);
  ribbonNormals(p, normal, lo, hi);
  for (const attr of [p, normal]) {
    attr.addUpdateRange(6 * lo, 6 * (hi - lo + 1));
    attr.needsUpdate = true;
  }
  g.boundingSphere = null;
  g.boundingBox = null;
  recut(g.userData.deck);
}

// The independent walking line and its parent carriageway share
// chainage. Use the same transverse direction as pathBed (away from
// that carriageway) even on a return journey. validPaths checks that
// this side is constant on each line.
export function pathAxis(g: T.BufferGeometry, s: Station, step: number) {
  if (s.span || s.width >= 2.6 || !g.userData.walk) return;
  const field = fields.get(g);
  if (!field) return;
  // Near a corner either projection may clamp to the exact endpoint.
  // Prefer an interior point on the path, then the connected ramp.
  const matched = (i: number) => {
    const p = field.fills.get(i),
      line = p?.path?.line;
    if (p && line && p.m > line[0][2] && p.m < line[line.length - 1][2])
      return p;
    return field.ramps.get(i) ?? p;
  };
  const a = matched(s.index);
  if (!a?.path) return;
  const first = a.path.line[0],
    line = a.span.line;
  let j = 1;
  while (j + 1 < line.length && first[2] > line[j][2]) j++;
  const [x, z] = line[j - 1],
    [X, Z] = line[j];
  const side = Math.sign((first[0] - x) * (Z - z) - (first[1] - z) * (X - x));
  if (!side) return;
  const dir = a.along ? 1 : -1;
  const b = matched(s.index - 1);
  let rate = dir;
  if (b?.path && b.span === a.span && b.along === a.along) {
    const slope = (a.m - b.m) / step;
    if (Math.abs(slope - dir) < 0.18) rate = slope;
  }
  return { station: (a.m + 1) * side * dir, rate };
}

export function bearing(g: T.BufferGeometry, index: number) {
  return fields.get(g)?.ends.get(index);
}

// The normal recess would leave a visible step at a trip end.
// Leave enough depth separation for the last coarse cross-section.
export const tailRecess = (d: number) =>
  T.MathUtils.lerp(0.018, 0.105, T.MathUtils.smoothstep(d, 5, 16));

// Elsewhere a side street is recessed beneath the active road to avoid
// two coincident markings. There is no active ribbon beyond a bearing.
export function backgroundDeck(
  g: T.BufferGeometry,
  span: Span,
  m: number,
  first?: number,
  last?: number,
) {
  const limit = span.pair ? 0.018 : 0.105;
  let recess = limit;
  if (!span.pair && (first !== undefined || last !== undefined))
    recess = tailRecess(
      Math.min(
        Math.abs(m - (first ?? Infinity)),
        Math.abs(m - (last ?? Infinity)),
      ),
    );
  const ends = fields.get(g)?.ends;
  if (ends)
    for (const tip of ends.values()) {
      if (span.way !== tip.span.way) continue;
      const t = T.MathUtils.smoothstep(Math.abs(tip.m - m), 0, 11);
      recess = Math.min(recess, T.MathUtils.lerp(0.012, limit, t));
    }
  return (levelAt(span, m) - recess) / 69;
}

// Keep physical side widths in the direction of travel. Expansion
// joints, railings, and the walking offset all share this section.
export function spanSection(g: T.BufferGeometry, s: Station) {
  const field = fields.get(g);
  if (field?.ends.has(s.index)) return;
  const p = field?.stations.get(s.index);
  if (p?.path) {
    s.onWalkway = p;
    s.bits |= BRIDGE;
    s.width = 2;
    return;
  }
  if (!p || !(s.bits & BRIDGE)) return;
  s.span = p;
  section(s, p);
}

function section(s: Station, p: Located) {
  const [width, l, r, a, b] = p.span.section;
  s.width = width;
  s.shoulderL = p.along ? l : r;
  s.shoulderR = p.along ? r : l;
  const walkL = p.along ? a : b,
    walkR = p.along ? b : a;
  s.vergeL = s.shoulderL + walkL;
  s.vergeR = s.shoulderR + walkR;
  s.sideL = walkL ? 2 : 1;
  s.sideR = walkR ? 2 : 1;
  s.paveL = walkL ? 3 : 0;
  s.paveR = walkR ? 3 : 0;
  // Without a dedicated path, leave room for the walking envelope
  // between the white edge stripe and the barrier, on either shoulder.
  s.walkL = width / 2 + (walkL ? s.shoulderL + walkL * 0.5 : s.shoulderL * 0.5);
  s.walkR = width / 2 + (walkR ? s.shoulderR + walkR * 0.5 : s.shoulderR * 0.5);
}

// The tag extends beyond the deck, so the dry approach can meet its
// cross-section before the actual bearing. The final sample of a trip
// stopping at that node has an anchor but no active bridge strip.
export function landingSections(g: T.BufferGeometry, samples: Station[]) {
  for (let i = 0; i < samples.length; i++) {
    const tip = samples[i];
    const p =
      tip.span ??
      (!i || i === samples.length - 1 ? bearing(g, tip.index) : undefined);
    const seats = p?.span.bearings;
    if (!p || !seats) continue;
    section(tip, p);
    if (p.m > seats[0] && p.m < seats[1]) continue;
    const dir = p.m <= seats[0] === p.along ? -1 : 1;

    const edge = samples[i + dir]?.link;
    if (
      !edge ||
      edge.structure ||
      edge.detail?.layer ||
      edge.detail?.dm ||
      edge.kind > 10
    )
      continue;
    for (let j = i + dir; samples[j]; j += dir) {
      const s = samples[j],
        d = Math.abs(s.m - tip.m);
      if (
        d >= 20 ||
        s.span ||
        s.link !== edge ||
        s.dx * tip.dx + s.dz * tip.dz < 0.9
      )
        break;
      if (d <= 3) section(s, p);
      else {
        const t = T.MathUtils.smoothstep(d, 3, 20);
        for (const k of ["width", "vergeL", "vergeR"] as const)
          s[k] = T.MathUtils.lerp(tip[k], s[k], t);
      }
    }
  }
}
