import * as T from "three";
import { bearing } from "./grades.ts";
import { levelAt } from "./spans.ts";
import {
  approachCurve,
  runningStation,
  bridgeCut,
  outwardGrade,
  type Landing,
} from "./landings.ts";
import type { Station } from "./openings.ts";
import { otherEnd, type Link, type Node } from "./network.ts";
import { BRIDGE, SIDEWALK, UNPAVED } from "../street-profile.ts";

const { clamp, smoothstep, lerp } = T.MathUtils;
type Height = (x: number, z: number) => number;
export type TurnLinks = Map<
  Link,
  { index: number; seat: number; pivot?: Node }
>;
type Grade = (
  x: number,
  z: number,
  e: Link,
  base: number,
) => number | undefined;

// Only the displayed roadway beyond a genuine trip end is affected.
// Keep the HUD, camera samples, old destination and route graph immutable.
// A change in the bridge bit at a shared abutment is a connection. Two
// edges crossing in plan, and two arms of a dual road, are not.
function trace(
  s: Station,
  e: Link,
  sign: number,
  reach: number,
  seated: boolean,
  turn?: TurnLinks,
) {
  const front = (s.forward ? 1 : -1) * sign;
  const to = front > 0 ? e.b : e.a;
  const length = clamp(
    ((to.x - s.x) * e.dx + (to.z - s.z) * e.dz) * front * 69,
    0,
    e.metres,
  );
  const enter = new Map<Node, number>([[to, length]]);
  const segments = new Set<Link>([e]);
  const queue = [to];
  let mouth: { pivot: Node; d: number } | undefined;
  const ax = s.dx * sign,
    az = s.dz * sign;
  // Settle the shortest distance to each incident node. Bound work
  // independently of a dense city graph and optional high-res pages.
  for (let count = 0; queue.length && count < 120; count++) {
    let k = 0;
    for (let i = 1; i < queue.length; i++)
      if (enter.get(queue[i])! < enter.get(queue[k])!) k = i;
    const p = queue[k];
    queue[k] = queue[queue.length - 1];
    queue.pop();
    const d = enter.get(p)!;
    if (d > reach) break;
    for (const edge of p.links) {
      if (edge === e || edge.kind > 10 || edge.structure) continue;
      const q = otherEnd(edge, p);
      if (q === otherEnd(e, to)) continue;
      const ahead = ((q.x - s.x) * ax + (q.z - s.z) * az) * 69;
      // Through a turn, only the confirmed bridge-bound chain may
      // inherit the grade. Keep the opposite carriageway independent.
      if (turn) {
        const link = turn.get(edge);
        if (link?.index !== s.index) continue;
        if (link.pivot === p) mouth = { pivot: p, d };
      } else if (ahead < -1.5) continue;
      segments.add(edge);
      const m = d + edge.metres;
      if (m < (enter.get(q) ?? Infinity)) {
        if (!enter.has(q)) queue.push(q);
        enter.set(q, m);
      }
    }
  }
  // At a junction the shortest distance along a side arm grows in a
  // different direction. Give the whole mouth one tangent plane, then
  // rotate onto the grade of the outgoing side road over its own length.
  const planes = new Map<
    Node,
    { d: number; x: number; z: number; w: number }
  >();
  for (const [p, d] of enter) {
    if (p.links.length < (seated ? 2 : 3) || d >= reach) continue;
    let approach: Link | undefined;
    for (const row of p.links) {
      if (!segments.has(row)) continue;
      if (
        row === e ||
        (enter.get(otherEnd(row, p)) ?? Infinity) + row.metres <= d + 0.001
      ) {
        if (!approach || approach.width < row.width) approach = row;
      }
    }
    if (!approach) continue;
    const k = approach.b === p ? 1 : -1;
    if (p.links.length === 2) {
      // Both sides of a mitre must project to its centre station.
      // The scaled bisector has unit projection onto either tangent.
      const q = p.links[0] === approach ? p.links[1] : p.links[0];
      if (
        !segments.has(q) ||
        q.kind !== approach.kind ||
        q.fill ||
        q.detail?.layer ||
        q.bits & BRIDGE
      )
        continue;
      const j = q.a === p ? 1 : -1;
      const scale = 1 + k * j * (q.dx * approach.dx + q.dz * approach.dz);
      if (scale < 1.79 || scale > 1.99999) continue;
      planes.set(p, {
        d,
        x: (k * approach.dx + j * q.dx) / scale,
        z: (k * approach.dz + j * q.dz) / scale,
        w: Math.max(approach.width, q.width) * 0.55,
      });
      continue;
    }
    planes.set(p, {
      d,
      x: approach.dx * k,
      z: approach.dz * k,
      w: Math.max(...p.links.map((q) => q.width)) * 0.5 + 2,
    });
  }
  const along = (row: Link, x: number, z: number) => {
    const u = ((x - row.a.x) * row.dx + (z - row.a.z) * row.dz) * 69;
    if (row === e) return length - (front > 0 ? row.metres - u : u);
    const m = clamp(u, 0, row.metres);
    return Math.min(
      (enter.get(row.a) ?? Infinity) + m,
      (enter.get(row.b) ?? Infinity) + row.metres - m,
    );
  };
  return {
    segments,
    mouth,
    along,
    distance(row: Link, x: number, z: number) {
      const d = along(row, x, z);
      if (!planes.size) return d;
      let level = d;
      for (const p of [row.a, row.b]) {
        const plane = planes.get(p);
        if (!plane) continue;
        const a = (x - p.x) * 69,
          b = (z - p.z) * 69;
        const u = Math.hypot(a, b);
        let f = clamp((u - plane.w) / (p.links.length === 2 ? 4 : 19), 0, 1);
        // Let a short arm reach its own tangent before its next
        // mitre. The far road cannot inherit a turn it never made.
        if (turn && p.links.length >= 3) {
          const m = (a * row.dx + b * row.dz) * (p === row.a ? 1 : -1);
          const lip = Math.min(4.25, row.metres * 0.4);
          f = Math.max(f, smoothstep(m, lip, row.metres - lip));
        }
        // Ease out. A symmetric ease accelerates the middle of the
        // branch just as it rotates off the junction's tangent plane.
        level = lerp(
          plane.d + a * plane.x + b * plane.z,
          level,
          f * (1 + f * (1 - f)),
        );
      }
      return level;
    },
  };
}

// At a two-arm bend beyond a bridge both dry strips can be locked to
// the extension. On the same mitre the two clamped projections
// then yield different distances. Reconcile only the common edge
// including its refinement samples. Keep the ground and deck fixed.
function joinExtension(grade: Grade, bridge: Link): Grade {
  const plain = (e: Link) =>
    e !== bridge &&
    e.width === bridge.width &&
    e.kind === bridge.kind &&
    e.metres >= 10 &&
    !(e.bits & (BRIDGE | UNPAVED | SIDEWALK)) &&
    !e.structure &&
    !e.fill &&
    !e.detail?.foot &&
    !e.detail?.layer;
  const w = bridge.width / 2;
  const first = (e: Link, p: Node) => {
    const v = otherEnd(e, p);
    return v.links.length === 2 && v.links.includes(bridge);
  };
  return (x, z, row, base) => {
    const y = grade(x, z, row, base);
    if (y === undefined || base * 69 < 10 || !plain(row)) return y;
    for (const p of [row.a, row.b]) {
      if (p.links.length !== 2) continue;
      const u = (x - p.x) * 69,
        v = (z - p.z) * 69;
      if (u * u + v * v > w * w * 1.1) continue;
      const other = p.links[0] === row ? p.links[1] : p.links[0];
      if (!plain(other)) continue;
      const near = first(row, p);
      if (near === first(other, p)) continue;
      // Align both tangents with the same travel direction. The mitre
      // is perpendicular to their sum. Reject tight bends and all
      // nearby samples inside the two strips.
      const sign = (row.a === p) === (other.a === p) ? -1 : 1;
      const dx = row.dx + sign * other.dx,
        dz = row.dz + sign * other.dz;
      const t = Math.abs(u * row.dz - v * row.dx) / w;
      if (
        dx * dx + dz * dz < 3.64 ||
        Math.abs(u * dx + v * dz) > 0.0001 ||
        t > 1.0001
      )
        continue;
      const q = grade(x, z, other, base);
      // The approach can have quarter cells from fittedPair while
      // its neighbour remains a single strip. Give the finer side
      // one fifth of the movement. The 70 mm limit keeps the induced
      // midpoint error of a constant grade under fittedPair's 11 mm.
      if (q !== undefined && Math.abs(y - q) * 69 < 0.07 * t)
        return near ? lerp(y, q, 0.2) : lerp(q, y, 0.2);
    }
    return y;
  };
}

function extension(
  s: Station,
  prior: Station,
  geo: T.BufferGeometry,
  height: Height,
  end: number,
  joint?: Landing,
  turnLinks?: TurnLinks,
) {
  const e = s.link;
  if (!e || e.kind > 10 || e.structure) return;
  const sign = end === 1 ? 1 : -1;
  const p = geo.attributes.position;
  const origin = p.getY(s.index * 2) * 69 - 0.018;
  const offset = joint?.setback;
  const formation = offset ? runningStation(offset, joint?.turn) : 0;
  const slope =
    joint && offset
      ? (levelAt(joint.span, joint.m) - 0.012 - origin) / formation
      : clamp(
          ((p.getY(s.index * 2) - p.getY(prior.index * 2)) * 69) /
            Math.abs(s.m - prior.m),
          -0.096,
          0.096,
        );
  const raw = height(s.x, s.z) * 69 + 0.06555;
  const delta = Math.abs(raw - origin);
  const ax = s.dx * sign,
    az = s.dz * sign;
  const far = height(s.x + (ax * 19) / 69, s.z + (az * 19) / 69) * 69 + 0.06555;
  const left = height(
    s.x + (ax * 19 + az * 3) / 69,
    s.z + (az * 19 - ax * 3) / 69,
  );
  const right = height(
    s.x + (ax * 19 - az * 3) / 69,
    s.z + (az * 19 + ax * 3) / 69,
  );
  if (
    !offset &&
    delta < 0.16 &&
    Math.abs(far - origin) < 1 &&
    Math.abs(left - right) * 69 < 0.39 &&
    !(e.bits & BRIDGE)
  )
    return;
  const hillside = smoothstep(Math.abs(far - raw), 1.25, 2.05);
  const reach = offset
    ? offset + 0.5
    : clamp(110 + delta * 14 + hillside * 168, 165, 450);
  const { segments, distance, along, mouth } = trace(
    s,
    e,
    sign,
    reach,
    !!offset,
    joint?.turn ? turnLinks : undefined,
  );
  // Integrate the outgoing grade for a short transition, then merge
  // progressively onto the local terrain. The same curve reaches all
  // arms at a junction, independent of the way they are digitised.
  // The approach interpolates the level and tangent at the bearing.
  // At a short end it reduces to the old almost-linear profile.
  const curve =
    joint && offset && offset > 8
      ? approachCurve(
          formation,
          -slope * formation,
          outwardGrade(joint),
          !!joint.path,
        )
      : undefined;
  const target = (d: number, ground: number) => {
    if (offset) {
      const u = joint?.turn
        ? formation - runningStation(Math.max(0, offset - d), joint.turn)
        : Math.min(d, offset);
      if (!curve) return (origin + u * slope) / 69;
      const { tangent, run } = curve;
      const bend = Math.max(0, u + run - formation);
      return (
        (origin -
          u * tangent +
          (tangent + slope) * formation * (bend / run) ** 2) /
        69
      );
    }
    const tangent = Math.min(9, d);
    const distance = tangent * (1 - tangent / 18);
    const base = origin + slope * distance;
    const limit = 0.111 * (d - distance);
    const gap = ground * 69 - base;
    // Ease in and out of the limiter. Don't compound a grade on a
    // hillside by fading in the full elevation gain a second time.
    const radius = Math.min(3.4, limit * 0.52);
    const excess = clamp(Math.abs(gap) - limit + radius, 0, 2 * radius);
    const value = radius
      ? Math.min(Math.abs(gap), limit) -
        Math.min(excess, 2 * radius - excess) ** 2 / (4 * radius)
      : 0;
    return lerp(
      (base + Math.sign(gap) * value) / 69,
      ground,
      smoothstep(d, reach * 0.54, reach),
    );
  };
  const grade: Grade = (x, z, row, base) => {
    if (!segments.has(row)) {
      // Seat the other two lips on the same flat patch. Do not
      // transmit this grade to another junction or cut its terrain.
      if (
        !mouth ||
        (row.a !== mouth.pivot && row.b !== mouth.pivot) ||
        Math.hypot(x - mouth.pivot.x, z - mouth.pivot.z) * 69 >
          Math.min(row.metres - 1, row.width * 2)
      )
        return;
      return target(mouth.d, base);
    }
    const m = distance(row, x, z);
    if (m <= 0 || m >= reach) return;
    // Roll is set by the road, not by the hillside under each tyre.
    // Use the same centreline for the cut and the edge, allowing a
    // small crossfall and blending back away from the trip.
    const u = clamp(
      ((x - row.a.x) * row.dx + (z - row.a.z) * row.dz) * 69,
      0,
      row.metres,
    );
    const middle =
      height(row.a.x + (row.dx * u) / 69, row.a.z + (row.dz * u) / 69) +
      0.00095;
    const across = Math.abs((x - row.a.x) * row.dz - (z - row.a.z) * row.dx);
    const roll = across * 0.025;
    const level = lerp(
      clamp(base, middle - roll, middle + roll),
      base,
      smoothstep(m, reach * 0.6, reach),
    );
    return target(m, level);
  };
  const cuts: number[] = [];
  for (const row of segments) {
    const offset = along(row, row.a.x, row.a.z);
    const last = along(row, row.b.x, row.b.z);
    // A very long way can run across the destination in either direction.
    const a = Math.max(0, -offset, offset - reach);
    const b = Math.min(
      row.metres,
      row.metres + last,
      row.metres + reach - last,
    );
    if (b <= a) continue;
    const n = Math.ceil((b - a) / 4);
    for (let i = 0; i <= n; i++) {
      const d = lerp(a, b, i / n),
        x = row.a.x + (row.dx * d) / 69,
        z = row.a.z + (row.dz * d) / 69;
      const m = clamp(distance(row, x, z), 0, reach);
      const y = target(m, height(x, z) + 0.00095);
      cuts.push(x, z, y, i ? row.width : 0);
    }
  }
  const groundJoin =
    s.bits & BRIDGE &&
    e.bits & BRIDGE &&
    !s.opposite &&
    !s.bankPath &&
    !geo.userData.under?.[s.index] &&
    !(e.bits & (UNPAVED | SIDEWALK)) &&
    !e.fill &&
    !s.span &&
    e.detail?.layer === 1 &&
    e.kind <= 9 &&
    e.width >= 4 &&
    e.width <= 9 &&
    e.metres >= 35;
  return { grade: groundJoin ? joinExtension(grade, e) : grade, cuts };
}

function opposite(s: Station) {
  const pair = s.opposite;
  if (!pair) return;
  const { link, offset } = pair;
  return {
    ...s,
    x: s.x + (s.nx * offset) / 69,
    z: s.z + (s.nz * offset) / 69,
    link,
    forward: s.dx * link.dx + s.dz * link.dz >= 0,
  };
}

export function continuation(
  samples: Station[],
  geo: T.BufferGeometry,
  height: Height,
  terrain: number[][],
  turnLinks?: TurnLinks,
) {
  const paths: Grade[] = [];
  const n = geo.attributes.position.count / 2 - 1;
  if (samples.length > 1)
    for (const end of [0, 1]) {
      const s = end ? samples[samples.length - 1] : samples[0];
      if (s.index !== end * n) continue;
      const joint = bearing(geo, s.index);
      if (joint) {
        bridgeCut(terrain[end], joint);
        if (!joint.setback) continue;
      } else if (s.span?.span && !s.span.span.pair) {
        // The far side of a trip ending on the span has a visible
        // background deck too. Cut only under that same structure.
        bridgeCut(terrain[end], s.span, s.span.along === !!end ? 1 : -1);
      }
      if (!s.link) continue;
      const prior = end ? samples[samples.length - 2] : samples[1];
      const cuts = terrain[end];
      for (const road of [s, opposite(s)]) {
        if (!road || (joint && road !== s)) continue;
        // A rounded endpoint may match the crossing arm in plan.
        // Only trace a turn from the last confirmed link on its route.
        let source = road;
        if (joint?.turn && turnLinks)
          for (const [link, { index, seat }] of turnLinks)
            if (index === s.index && Math.abs(seat) <= link.metres + 0.05)
              source = { ...s, link, forward: end ? seat < 0 : seat > 0 };
        const path = extension(
          source,
          prior,
          geo,
          height,
          end,
          joint,
          turnLinks,
        );
        if (!path) continue;
        paths.push(path.grade);
        for (const v of path.cuts) cuts.push(v);
      }
    }
  const lane = terrain[2];
  let last: Station | undefined;
  for (const s of samples) {
    const p = opposite(s);
    if (p?.link) {
      const y = geo.attributes.position.getY(p.index * 2) - 0.018 / 69;
      const connected = last && Math.hypot(p.x - last.x, p.z - last.z) < 0.07;
      lane.push(p.x, p.z, y, connected ? p.link.width : 0);
    }
    last = p;
  }
  if (!paths.length) return;
  return (x: number, z: number, e: Link, y: number) => {
    for (const grade of paths) {
      const h = grade(x, z, e, y);
      if (h !== undefined) return h;
    }
  };
}
