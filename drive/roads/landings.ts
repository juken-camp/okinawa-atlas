import { MathUtils, type BufferGeometry } from "three";
import { maxGradeStep, easeCrests } from "./corner-grades.ts";
import { otherEnd, type Graph, type Link, type Node } from "./network.ts";
import { levelAt, type Span, type Located } from "./spans.ts";
import {
  BRIDGE,
  UNPAVED,
  ONE_WAY,
  laneCount,
  NO_WALK,
} from "../street-profile.ts";

// The routed line can terminate exactly on the approach side of the
// bearing. Requiring a *second* sample on the structure would leave
// the whole approach on the raw DEM. Never do this at an interior
// crossing, on a parallel road, or for a supposed continuation across
// an unconnected gap.
function incident(p: Node, span: Span, m: number, x: number, z: number) {
  const inside = p.links.find(
    (e) =>
      e.structure?.span.way === span.way &&
      (e.a === p ? e.structure.start : e.structure.end) === m,
  );
  if (!inside) return false;
  const matches = (e: Link, sign: number) => {
    const toward = (e.a === p ? 1 : -1) * sign;
    return (x * e.dx + z * e.dz) * toward > 0.88;
  };
  if (!matches(inside, -1)) return false;
  return p.links.some(
    (e) =>
      e !== inside &&
      e.kind <= 10 &&
      !(e.bits & BRIDGE) &&
      !e.structure &&
      !e.detail?.layer &&
      matches(e, 1),
  );
}
export type Landing = Located & {
  setback?: number;
  // Signed distance from the abutment to the corner. Positive
  // when the confirmed one-way arm leads away from the bridge.
  turn?: number;
  path?: Pick<Span, "line">;
  walkDistance?: number;
  axis?: { nx: number; nz: number };
};

// Past the first clear length, permit only a unique through arm
// at a level junction. At a crossroads, require an explicit lane
// count both ways plus one narrower minor road on either side.
function ahead(p: Node, edge: Link, along: number): Link | undefined {
  if (p.links.length === 2)
    return p.links[0] === edge ? p.links[1] : p.links[0];
  const cross = p.links.length === 4;
  if (along < 18 || (!cross && p.links.length !== 3)) return;
  if (cross && (edge.bits & ONE_WAY || laneCount(edge.bits) < 2)) return;
  let side = 0;
  let through: Link | undefined;
  for (const e of p.links) {
    if (e === edge) continue;
    if (
      e.kind > 10 ||
      e.structure ||
      e.fill ||
      e.bits & (BRIDGE | UNPAVED) ||
      e.detail?.layer ||
      e.detail?.foot ||
      e.detail?.dm
    )
      return;
    const d =
      (e.dx * edge.dx + e.dz * edge.dz) *
      ((edge.a === p) === (e.a === p) ? -1 : 1);
    if (!through && d > 0.96 && e.kind === edge.kind) {
      if (
        cross &&
        (d <= 0.99 ||
          e.width !== edge.width ||
          e.bits & ONE_WAY ||
          laneCount(edge.bits) !== laneCount(e.bits))
      )
        return;
      through = e;
    } else if (Math.abs(d) > 0.4) return;
    else if (cross) {
      const next = (edge.dx * e.dz - edge.dz * e.dx) * (e.a === p ? 1 : -1);
      if (
        e.kind >= edge.kind ||
        e.width >= edge.width ||
        e.bits & ONE_WAY ||
        side * next > 0
      )
        return;
      side = next;
    }
  }
  return through;
}

function atGrade(q: Link) {
  return (
    q.kind <= 10 &&
    !q.structure &&
    !q.fill &&
    !(q.bits & (BRIDGE | UNPAVED)) &&
    !q.detail?.foot &&
    !q.detail?.layer &&
    !q.detail?.dm
  );
}
function leaves(q: Link, p: Node) {
  return (q.a === p) !== !!q.detail?.reverse;
}

// A divided highway can meet the bridge at a pair of junctions.
// Require one straight, non-walkable connector between the two
// opposite one-way carriageways. A painted X alone is not evidence.
function dualTurn(p: Node, road: Link, turn: number) {
  if (p.links.length !== 4 || road.bits & ONE_WAY || laneCount(road.bits) < 2)
    return;

  const median = p.links.find(
    (q) =>
      q !== road &&
      q.kind === road.kind &&
      q.width === road.width &&
      q.bits & NO_WALK &&
      !(q.bits & ONE_WAY),
  );
  if (
    !median ||
    !atGrade(median) ||
    laneCount(median.bits) !== laneCount(road.bits) ||
    median.metres < road.width ||
    median.metres > road.width * 3 ||
    (road.dx * median.dx + road.dz * median.dz) *
      ((road.a === p) === (median.a === p) ? -1 : 1) <
      0.98
  )
    return;
  const other = otherEnd(median, p);
  if (other.links.length !== 3) return;
  const outward = turn > 0;
  let active: Link | undefined;
  for (const node of [p, other]) {
    let enters = 0;
    for (const e of node.links) {
      if (e === median || e === road) continue;
      if (
        !atGrade(e) ||
        !(e.bits & ONE_WAY) ||
        laneCount(e.bits) < 2 ||
        e.kind <= road.kind ||
        Math.abs(road.dx * e.dx + road.dz * e.dz) > 0.4
      )
        return;
      if (
        active &&
        (e.kind !== active.kind ||
          e.width !== active.width ||
          laneCount(e.bits) !== laneCount(active.bits) ||
          (active.dx * e.dx + active.dz * e.dz) *
            (!!e.detail?.reverse === !!active.detail?.reverse ? 1 : -1) *
            (node === p ? 1 : -1) <
            0.97)
      )
        return;
      const outgoing = leaves(e, node);
      if (!outgoing) enters++;
      if (node === p && (!active || outgoing === outward)) active = e;
    }
    if (enters !== 1) return;
  }
  if (active) return { arm: active, median };
}

function* approachLinks(root: Node, deck: Link, turn?: number) {
  let turned = false;
  const outward = (turn ?? 0) > 0;
  let p = root,
    edge = deck,
    along = 0;
  for (let j = 0; j < 18; j++) {
    const corner =
      turn && !turned && along >= 18 ? dualTurn(p, edge, turn) : undefined;
    const e = corner?.arm ?? ahead(p, edge, along);
    if (!e) break;
    // Measure the bearing against its real first approach segment.
    // The trip endpoint can already be on the far side of a bend.
    const direction = (edge.a === p) === (e.a === p) ? -1 : 1;
    const bend = along >= 18 && p.links.length === 2 && e.width === edge.width;
    if (
      (!corner &&
        (edge.dx * e.dx + edge.dz * e.dz) * direction <= (bend ? 0.8 : 0.88)) ||
      !atGrade(e) ||
      (!corner && e.kind !== (turned ? edge.kind : deck.kind)) ||
      (turned &&
        (!(e.bits & ONE_WAY) ||
          e.width !== edge.width ||
          laneCount(e.bits) !== laneCount(edge.bits) ||
          leaves(e, p) !== outward))
    )
      break;
    if (corner) turned = true;
    yield { e, p, along, turned, median: corner?.median };
    along += e.metres;
    p = otherEnd(e, p);
    edge = e;
  }
}

// A right-angle turn cannot carry the longitudinal grades of
// both roads across the same junction. Hold the mouth of each road
// level and ease back to the true distance and tangent. Reuse this
// station for the live trip and its continuation across the joint.
export function runningStation(station: number, turn?: number) {
  if (!turn) return station;
  const c = Math.abs(turn),
    x = station - c;
  const reach = Math.min(c, 22),
    margin = 5,
    run = reach - margin;
  if (Math.abs(x) >= reach) return station;
  const t = Math.max(0, (Math.abs(x) - margin) / run);
  return c + Math.sign(x) * t * t * (reach * (3 - 2 * t) - run * (1 - t));
}

// Blend from the bridge tangent into a bounded ground grade. A
// single parabola over a long approach would force the far tangent
// beyond the slope cap or leave the road metres below the hillside.
// Shorten just the vertical curve in that case, keeping at least 24 m
// of transition. Both the active trip and the continuation use it.
export function approachCurve(
  d: number,
  rise: number,
  slope: number,
  walk = false,
) {
  const free = (2 * rise) / d - slope;
  const tangent = MathUtils.clamp(free, -0.11, 0.11);
  const run =
    walk || free === tangent || Math.abs(tangent - slope) < 1e-6
      ? d
      : MathUtils.clamp(
          (2 * (d * tangent - rise)) / (tangent - slope),
          Math.min(24, d),
          d,
        );
  return { tangent, run, rise: d * tangent + 0.5 * run * (slope - tangent) };
}

// Outward tangent of the last three surveyed metres.
export function outwardGrade({ span, m }: Landing, height = levelAt(span, m)) {
  return (height - levelAt(span, m + (m === 0 ? 3 : -3))) / 3;
}

// Rebuild the short seat from the current graph. An earlier tile's
// nodes and edges must not be retained while the draw window moves.
export function approachSeats(
  graph: Graph,
  tip: Landing,
  collect: (e: Link, signed: number, mouth?: Node, median?: Link) => void,
) {
  if (!tip.setback) return;
  for (const bridge of graph.links.values()) {
    if (bridge.structure?.span.way !== tip.span.way) continue;
    const { start, end } = bridge.structure;
    const root =
      tip.m === start ? bridge.a : tip.m === end ? bridge.b : undefined;
    if (!root) continue;
    for (const { e, p, along } of approachLinks(
      root,
      bridge,
      Math.sign(tip.turn ?? 0),
    )) {
      const distance = tip.setback - along;
      if (distance <= 0) break;
      // A terminal section may still overlap the next junction.
      // Bound its tangent plane to the same confirmed through axis.
      const q = otherEnd(e, p);
      const next =
        q.links.length >= 3 && e.metres - distance <= e.width / 2
          ? ahead(q, e, along + e.metres)
          : undefined;
      const mouth =
        next &&
        next.width === e.width &&
        q.links.every(
          (a) =>
            a === e || a === next || (a.kind < e.kind && a.width < e.width),
        )
          ? q
          : undefined;
      const median =
        tip.turn && Math.abs(along + e.metres - Math.abs(tip.turn)) < 0.01
          ? dualTurn(q, e, tip.turn)?.median
          : undefined;
      collect(e, p === e.a ? distance : -distance, mouth, median);
    }
    return;
  }
}

// A trip stopping just short of the bearing must still climb the same
// approach. Require several consecutive samples on the same narrow axis.
function shortRoad(
  root: Node,
  deck: Link,
  end: number,
  k: number,
  step: number,
  active: Link | undefined,
  x: (i: number) => number,
  z: (i: number) => number,
) {
  if (k < 2) return;
  let sample = 0,
    first = 0;
  let next = false;
  for (const { e, p, along } of approachLinks(root, deck)) {
    const sign = p === e.a ? 1 : -1;
    for (; sample <= k; sample++) {
      const i = end ? end - sample : sample;
      const u = (x(i) - p.x) * 69,
        v = (z(i) - p.z) * 69;
      const d = sign * (u * e.dx + v * e.dz);
      if (next) {
        if (e !== active || d > e.metres + 0.05) return;
        next = false;
      }
      if (d > e.metres + 0.05) break;
      if (d < -0.05 || Math.abs(u * e.dz - v * e.dx) > 0.46) return;
      if (!sample) {
        first = d + along;
        // The first position can be just inside a link while the
        // tangent already matches its successor. Keep this projection,
        // then require the next sample on that exact through link.
        if (e !== active) {
          if (e.metres - d > 0.35) return;
          next = true;
          sample++;
          break;
        }
      } else if (Math.abs(d + along - first - step * sample) > 0.35) return;
      if (sample === k) return first;
    }
  }
}

// The routing polyline rounds a corner, and its first tangent can
// match either arm. Check every actual sample against this directed
// chain and its arclength, including a point beyond the junction.
function turnSeat(
  root: Node,
  deck: Link,
  end: number,
  k: number,
  step: number,
  active: Link | undefined,
  x: (i: number) => number,
  z: (i: number) => number,
  turn: number,
  n: number,
) {
  if (!active || k < 2) return;
  const links = [...approachLinks(root, deck, turn)];
  const j = links.findIndex((t) => t.turned);
  if (j < 1) return;
  const front = links[j - 1].e;
  const limit = Math.min(n, Math.max(k, Math.ceil(8 / step)));
  const { p: pivot, median } = links[j];
  if (median && (active === front || active === median)) {
    // The routed trip can continue through the median to the other
    // carriageway. Verify the entire near part of the crossing and
    // stop at the connector. Do not infer what happens beyond it.
    const i = end ? end - limit : limit;
    const a = (x(i) - pivot.x) * 69,
      b = (z(i) - pivot.z) * 69;
    const m = (a * median.dx + b * median.dz) * (median.a === pivot ? 1 : -1);
    if (
      m > 0.45 &&
      m < median.metres &&
      Math.abs(a * median.dz - b * median.dx) <= 0.46
    ) {
      links[j].e = median;
      links.length = j + 1;
    }
  }
  const { e: arm, along: corner } = links[j];
  const u = front.b === pivot ? 1 : -1,
    v = arm.a === pivot ? 1 : -1;
  const dx = front.dx * u + arm.dx * v,
    dz = front.dz * u + arm.dz * v;
  const scale = (dx * dx + dz * dz) / 2;
  let first = 0,
    observed = false;
  for (let sample = 0; sample <= limit; sample++) {
    const index = end ? end - sample : sample;
    let best = 0.46,
      at: number | undefined,
      hit: Link | undefined;
    for (let i = j - 1; i < links.length; i++) {
      const { e, p, along } = links[i];
      const a = (x(index) - p.x) * 69,
        b = (z(index) - p.z) * 69;
      const sign = e.a === p ? 1 : -1;
      const d = MathUtils.clamp((a * e.dx + b * e.dz) * sign, 0, e.metres);
      const gap = Math.hypot(a - d * e.dx * sign, b - d * e.dz * sign);
      if (gap > best) continue;
      // Project the chord onto the sum of the two unit directions.
      // Its dot with either is 1 + cos(angle), so dividing by this
      // factor recovers the two segment lengths added together.
      const distance =
        first < corner && i === j
          ? (((x(index) - x(end)) * dx + (z(index) - z(end)) * dz) * 69) / scale
          : along + d - first;
      if (sample && Math.abs(distance - step * sample) > 0.35) continue;
      best = gap;
      at = along + d;
      hit = e;
    }
    if (at === undefined) return;
    if (!sample) {
      // Leave longer, straight trips to the normal matcher.
      if (corner - at > arm.width) return;
      if (arm === median && at > corner) {
        // Allow the existing 35 cm vertex tolerance but end the
        // background seat on the inbound link, never a side arm.
        if (at > corner + 0.35) return;
        at = corner;
      }
      first = at;
    }
    if (sample <= 1 && hit === active) observed = true;
    if (
      sample >= (arm === median ? limit : k) &&
      at > corner + 0.45 &&
      (observed ||
        (pivot.links.includes(active) &&
          !!(active.bits & ONE_WAY) &&
          hit === arm &&
          Math.abs(first - corner) < 1))
    )
      // Centre the level patch between the two junction mouths
      // when the route actually crosses the median.
      return {
        first,
        corner: (corner + (arm === median ? arm.metres / 2 : 0)) * turn,
      };
  }
}

export function landingAt(
  g: BufferGeometry,
  span: Span,
  graph: Graph,
  index: number,
  step: number,
): Landing | undefined {
  const v = g.attributes.position,
    n = v.count / 2 - 1;
  if (n < 2 || (index !== 0 && index !== n)) return;
  const x = (i: number) => (v.getX(i * 2) + v.getX(i * 2 + 1)) * 0.5;
  const z = (i: number) => (v.getZ(i * 2) + v.getZ(i * 2 + 1)) * 0.5;
  // Beyond the immediate joint, require both the survey grade and
  // the raw ground profile. A fragment without either is ambiguous.
  const reach =
    Number.isFinite(g.userData.relief?.[index]) && span.grade?.length >= 2
      ? 165
      : 18;
  const at = x(index),
    az = z(index);
  for (const tip of [span.line[0], span.line[span.line.length - 1]]) {
    const [u, w, m] = tip;
    const distance = Math.hypot(at - u / 128, az - w / 128) * 69;
    if (distance > reach) continue;
    const k = Math.min(n, Math.max(1, Math.round(4.5 / step)));
    const j = index ? index - k : k;
    const dx = x(j) - at,
      dz = z(j) - az,
      d = Math.hypot(dx, dz);
    if (!d) continue;
    for (const e of graph.links.values()) {
      if (e.structure?.span.way !== span.way) continue;
      const p =
        e.structure.start === m ? e.a : e.structure.end === m ? e.b : undefined;
      if (!p || p.x !== u / 128 || p.z !== w / 128) continue;
      const along = (m === 0) === (index === n);
      if (distance <= 0.68) {
        if (incident(p, span, m, dx / d, dz / d)) return { span, m, along };
        continue;
      }
      if (span.pair || g.userData.under?.[index]) continue;
      const active = graph.match({ x: at, z: az }, dx / d, dz / d);
      const direct = shortRoad(p, e, index, k, step, active, x, z);
      const turn =
        !g.userData.walk && reach > 18 && (direct === undefined || direct > 18)
          ? index
            ? -1
            : 1
          : undefined;
      let candidate;
      if (turn) {
        const near = index ? index - 1 : 1;
        const a = x(near) - at,
          b = z(near) - az,
          len = Math.hypot(a, b);
        const local = len
          ? graph.match({ x: at, z: az }, a / len, b / len)
          : undefined;
        candidate = turnSeat(
          p,
          e,
          index,
          k,
          step,
          local ?? active,
          x,
          z,
          turn,
          n,
        );
      }
      const setback = candidate?.first ?? direct;
      if (setback !== undefined && setback > 0 && setback <= reach) {
        const road = p.links[0] === e ? p.links[1] : p.links[0];
        const sign = (p === road.a ? 1 : -1) * (m > 0 ? 1 : -1);
        return {
          span,
          m,
          along,
          setback,
          turn: candidate?.corner,
          axis: { nx: sign * road.dz, nz: -sign * road.dx },
        };
      }
    }
  }
}

// The active ribbon stops at the joint. Carry its terrain clearance
// beneath the first few spans even when the coarse island DEM extends
// the headland out to sea. Never fill a valley or modify a parallel link.
export function bridgeCut(
  cuts: number[],
  { span, m }: Located,
  onward?: number,
) {
  const [w, l, r, p, q] = span.section;
  const width = w + 2 * Math.max(l + p, r + q);
  const { line } = span,
    direction = onward ?? (m === 0 ? 1 : -1);
  let i = direction > 0 ? 0 : line.length - 1;
  function add(x: number, z: number, chain: number, size: number) {
    // A narrow seat at the bearing, then clearance under the girder.
    const near = Math.min(chain, line[line.length - 1][2] - chain);
    const drop = onward
      ? 0.2 + 2.09 * MathUtils.smoothstep(near, 1, 10)
      : 0.09 + 2.2 * MathUtils.smoothstep(Math.abs(chain - m), 1, 10);
    cuts.push(x / 128, z / 128, (levelAt(span, chain) - drop) / 69, size);
  }
  if (!onward) add(...line[i], 0);
  for (i += direction; i >= 0 && i < line.length; i += direction) {
    const [x, z, s] = line[i - direction],
      [u, v, t] = line[i];
    if ((t - m) * direction <= 0) continue;
    const inside = onward && (s - m) * direction <= 0;
    const begin = inside ? m : s;
    const stop = m + direction * Math.min(190, Math.abs(t - m));
    const count = Math.max(1, Math.ceil(Math.abs(stop - begin) / 4));
    for (let k = inside ? 0 : 1; k <= count; k++) {
      const chain = MathUtils.lerp(begin, stop, k / count);
      const a = (chain - s) / (t - s);
      add(MathUtils.lerp(x, u, a), MathUtils.lerp(z, v, a), chain, width);
    }
    if (Math.abs(t - m) >= 190) break;
  }
}

const reach = 540;
const samples = new WeakMap<BufferGeometry, Float32Array[]>();
// Keep only the two short ends, not the tile data. A sample near a
// bridge is protected from an ordinary ground adjustment, but can still
// describe the landward trend once the actual bearing is identified.
export function cacheApproaches(
  g: BufferGeometry,
  step: number,
  base: Float64Array,
  shift: Float64Array,
) {
  const n = base.length - 1,
    size = Math.min(n, Math.ceil(reach / step)) + 1;
  samples.set(
    g,
    [0, n].map((end) =>
      Float32Array.from({ length: size }, (_, i) => {
        const j = end ? end - i : i;
        return base[j] * 69 + shift[j];
      }),
    ),
  );
}
export function landingGrade(
  g: BufferGeometry,
  end: number,
  step: number,
  start: number,
  rise: number,
  initial: (i: number) => number,
  marks: Map<number, Located>,
  write: (i: number, y: number) => void,
  tie?: number,
) {
  const road = samples.get(g)?.[end ? 1 : 0];
  if (!road) return false;
  const dir = end ? -1 : 1;
  const { lerp, clamp, smoothstep } = MathUtils;
  const pos = g.attributes.position.array;
  const anchors = [start],
    caps = [0];
  const tangent = rise / step;
  // The landing DEM is low-resolution. If the next surveyed formation
  // lies inside the approach taper, fit to that ordinate and tangent.
  const distance = tie === undefined ? Infinity : Math.abs(tie - end);
  if (tie !== undefined && (distance < 2 || distance * step > reach + 112))
    return false;
  const at = (i: number) => g.attributes.position.getY(2 * i) * 69;
  const y = tie === undefined ? 0 : at(tie);
  const slope = tie === undefined ? 0 : (at(tie + dir) - y) / step;
  // Hold the tangent at the expansion joint. Settle towards the local
  // plane progressively, then converge on the original deck upstream.
  for (let k = 1; k <= (tie === undefined ? road.length - 1 : distance); k++) {
    const i = end + dir * k;
    if (marks.has(i) && i !== tie) break;
    const m = k * step,
      base = initial(i);
    const grade = start + tangent * 64 * Math.tanh(m / 64);
    const value = clamp(road[k] ?? base, base - 20, base + 6);
    const recovery = smoothstep(m, 260, reach - 40);
    const amount = smoothstep(m, 9, grade > value ? 205 : 94);
    const target = lerp(lerp(grade, value, amount), base, recovery);
    if (tie === undefined) anchors.push(target);
    else {
      const d = (distance - k) * step;
      const toward = y - slope * 48 * Math.tanh(d / 48);
      anchors.push(
        lerp(toward, target, smoothstep(d, 0, Math.min(105, distance * step))),
      );
    }
    caps.push(maxGradeStep(pos, step, dir > 0 ? i : i + 1) * 69);
  }
  let last = anchors.length - 1;
  if (tie !== undefined && last !== distance) return false;
  if (last < 2) return false;
  // Respect the inner triangle of each bend even where the projected
  // centreline is long. Ease into tight caps from both directions.
  for (let k = 2; k <= last; k++)
    caps[k] = Math.min(caps[k], caps[k - 1] + step * 0.024);
  for (let k = last - 1; k > 0; k--)
    caps[k] = Math.min(caps[k], caps[k + 1] + step * 0.024);
  for (let k = 1; k <= last; k++)
    anchors[k] = clamp(
      anchors[k],
      anchors[k - 1] - caps[k],
      anchors[k - 1] + caps[k],
    );
  // The sampled survey is finite. The ground can still be climbing at
  // the grade limit at its far end. Keep following the old profile until
  // it is reachable continuously, without extending the survey itself.
  const n = g.attributes.position.count / 2 - 1;
  if (tie !== undefined) {
    anchors[last] = y;
    for (let k = last - 1; k > 0; k--)
      anchors[k] = clamp(
        anchors[k],
        anchors[k + 1] - caps[k + 1],
        anchors[k + 1] + caps[k + 1],
      );
  }
  let matches = 0;
  for (let k = last + 1; tie === undefined && k <= n; k++) {
    const i = end + dir * k;
    if (marks.has(i)) break;
    // Six 2.4 point changes span nearly the entire grade budget.
    // Anticipate the next tight bend when extending beyond the cache.
    let cap = caps[k - 1] + step * 0.024;
    for (let j = 0; j <= 6 && j + k <= n; j++) {
      const index = dir > 0 ? i + j : i - j + 1;
      cap = Math.min(
        cap,
        maxGradeStep(pos, step, index) * 69 + j * step * 0.024,
      );
    }
    const target = initial(i);
    const h = clamp(target, anchors[k - 1] - cap, anchors[k - 1] + cap);
    caps.push(cap);
    anchors.push(h);
    last = k;
    matches = Math.abs(h - target) < 1e-5 ? matches + 1 : 0;
    if (matches >= 12) break;
  }
  // Blend away slope corners inside the envelope. Keep both anchors.
  for (let pass = 0; pass < 5; pass++) {
    const prev = anchors.slice();
    for (let k = 1; k < last; k++) {
      const v = (prev[k - 1] + 2 * prev[k] + prev[k + 1]) / 4;
      anchors[k] = clamp(
        v,
        Math.max(anchors[k - 1] - caps[k], anchors[k + 1] - caps[k + 1]),
        Math.min(anchors[k - 1] + caps[k], anchors[k + 1] + caps[k + 1]),
      );
    }
  }
  const eased = easeCrests(anchors, caps, step, 1);
  for (let k = 1; k <= last && k < distance; k++)
    write(end + dir * k, eased[k]);
  return true;
}
