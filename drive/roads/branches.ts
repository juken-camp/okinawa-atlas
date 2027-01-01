import { tailShift } from "./deck-tail.ts";
import { archDesign, type ArchRows } from "./through-arch.ts";
import { shortTurn, easeTurns } from "./short-turn.ts";
import { stationSearch } from "./station-search.ts";
import { paintStart } from "./paint-phase.ts";
import * as T from "three";
import { passage, type Fronts } from "./side-location.ts";
import { branchMargins } from "./facades.ts";
import { setApproaches } from "../verge.ts";
import { easeBranches, FREE, FIXED, STRUCTURE } from "./branch-grades.ts";
import type { Graph, Link, Node, Segment } from "./network.ts";
import { channelRows, type ChannelReach } from "./channels.ts";
import { shoreDistance, openChannelJoints } from "./foreshore.ts";
import { fittedPair, roadbed, uneven } from "./roadbed.ts";
import type { Levels } from "./overpasses.ts";
import { leadEdges, fitLeads } from "./bridge-lead.ts";
import { approachBanks } from "./approach-banks.ts";
import { landward } from "./landward.ts";
import { continuation, type TurnLinks } from "./continuation.ts";
import { pavedMedians } from "./infill.ts";
import { fitMargins, type BankArm } from "./bank-shoulder.ts";
import { approachSeats } from "./landings.ts";
import { bearing } from "./grades.ts";
import { walkBanks } from "./walk-bank.ts";
import { entries } from "./bank-sides.ts";
import { levelAt } from "./spans.ts";
import { backgroundDeck } from "./grades.ts";
import type { Station } from "./openings.ts";
import { BRIDGE, ONE_WAY, UNPAVED, laneCount } from "../street-profile.ts";

// Match actual end nodes, never a plan-view intersection. A mitred road
// end can extend a little into the first span, where the nearer sample
// already has the bridge bit or layer. Keep that end on the same deck.
function sameLevel(s: Station, e: Link, x: number, z: number) {
  const q = s.link;
  if (q === e) return true;
  if (
    !((s.bits ^ e.bits) & BRIDGE) &&
    (q?.kind ?? 0) <= 10 &&
    (q?.detail?.layer ?? 0) === (e.detail?.layer ?? 0)
  )
    return true;
  if (!q) return false;
  const reach = (Math.max(e.width, s.width) * 0.65 + 1.4) / 69;
  return (
    ((e.a === q.a || e.a === q.b) &&
      (e.a.x - x) ** 2 + (e.a.z - z) ** 2 <= reach ** 2) ||
    ((e.b === q.a || e.b === q.b) &&
      (e.b.x - x) ** 2 + (e.b.z - z) ** 2 <= reach ** 2)
  );
}

// Project both sides of every joining strip onto the longitudinal grade.
// The left and right edge can be several decimetres apart in height at a T.
// Bin intervals, not samples: a stop or seek cannot change their phase.
function surface(
  graph: Graph,
  carry: Set<Link>,
  samples: Station[],
  geo: T.BufferGeometry,
  height: (x: number, z: number) => number,
  terrain: number[][],
  paths?: Graph,
  levels?: Levels,
  turnLinks?: TurnLinks,
) {
  const bankSide =
    geo.userData.formations || graph.approaches
      ? entries(graph, !!geo.userData.formations)
      : undefined;
  const beyond = continuation(samples, geo, height, terrain, turnLinks);
  if (beyond)
    landward(
      graph,
      paths,
      samples,
      geo,
      height,
      shoreDistance(geo.userData.deck),
      beyond,
      carry,
      levels,
    );
  const closest = stationSearch(samples);
  const hit = { index: -1, mix: 0, dist: 0 };
  const pos = geo.attributes.position;
  const swept = roadbed(geo, samples);
  let pivots: Set<Node> | undefined;
  if (turnLinks)
    for (const { pivot } of turnLinks.values())
      if (pivot) (pivots ??= new Set()).add(pivot);
  const lipOfTurn = (p: Node, x: number, z: number, w: number) =>
    pivots?.has(p) && Math.hypot(p.x - x, p.z - z) * 69 <= w;
  return (x: number, z: number, e: Link, supported = carry) => {
    if (e.fill) {
      const { bank, start, end } = e.fill;
      const t = T.MathUtils.clamp(
        (((x - e.a.x) * e.dx + (z - e.a.z) * e.dz) * 69) / e.metres,
        0,
        1,
      );
      const y = levelAt(bank, T.MathUtils.lerp(start, end, t));
      return { y: (y - 0.018) / 69, gap: 2, pin: STRUCTURE };
    }
    const raw = height(x, z) + 0.00095;
    const base = bankSide?.(x, z, e, raw) ?? raw;
    if (base > raw + 0.0007) supported.add(e);
    const pass = levels?.grade(x, z, e, base);
    const ground = pass ?? base;
    const next = pass === undefined ? beyond?.(x, z, e, base) : undefined;
    const guard =
      pass !== undefined ||
      e.structure ||
      !!(e.bits & BRIDGE) ||
      !!e.detail?.layer;
    // An inferred continuation beyond the projection window can flex
    // locally at a real fork. Keep the live deck and structures fixed.
    const close = (p: Node) =>
      p.links.length >= 3 && (p.x - x) ** 2 + (p.z - z) ** 2 < (16 / 69) ** 2;
    // Resolve both sides of a short mitre inside the same radius. Pinning
    // just one side can lever the far end of a driveway above the road.
    // Stop at the first link long enough to have an intermediate section.
    const atMouth = (p: Node) =>
      close(p) ||
      (p.links.length === 2 &&
        p.links.some(
          (q) => q !== e && q.metres <= 7.2 && close(q.a === p ? q.b : q.a),
        ));
    // Keep the first row on each incident arm level under the
    // overlap. The far end of the median can still grade freely.
    const joint =
      pivots &&
      next !== undefined &&
      (lipOfTurn(e.a, x, z, e.width) || lipOfTurn(e.b, x, z, e.width));
    const far = guard
      ? STRUCTURE
      : joint || (next !== undefined && !atMouth(e.a) && !atMouth(e.b))
        ? FIXED
        : FREE;
    if (!closest(x, z, hit)) return { y: next ?? ground, gap: 2, pin: far };
    const { index, mix, dist } = hit;
    const a = samples[index],
      b = samples[index + 1];
    const s = mix < 0.5 ? a : b;
    const h = T.MathUtils.lerp(
      pos.getY(a.index * 2),
      pos.getY(b.index * 2),
      mix,
    );
    const d = Math.sqrt(dist) * 69;
    if (!sameLevel(s, e, x, z)) return { y: next ?? ground, gap: 2, pin: far };
    // A raised ramp near the lower street must not attract its edges.
    // When two decks physically meet, keep the other road's markings
    // slightly below the actual triangles of the active road.
    // The opposite flyover owns its profile and its steel. Blending it
    // laterally to this deck creates a steep transverse kink at the last
    // crossing, even when the two bridges have no common endpoint.
    if (pass !== undefined && e.bits & BRIDGE && levels?.independent(e))
      return { y: pass, gap: 2, pin: STRUCTURE };
    const separate =
      pass === undefined
        ? 0
        : T.MathUtils.smoothstep(Math.abs(h - pass) * 69, 0.9, 2.1);
    if (separate === 1) return { y: ground, gap: 2, pin: STRUCTURE };
    // Grading can pull a lower local aisle up toward the road as well
    // as pulling the throat of a driveway. Carry only the final raised
    // triangles, excluding crossings on another layer.
    if (s.link?.fill && !guard && h > raw + 0.0015) supported.add(e);
    const edge = s.width / 2;
    const left = (x - s.x) * s.nx + (z - s.z) * s.nz > 0;
    const lip = left ? s.vergeL : s.vergeR;
    // Follow the whole paved approach where the shoulder/footway is
    // wider than the kerb allowance. A branch can otherwise rise into
    // the walking line well before its centre reaches the intersection.
    const apron = Math.min(8.4, edge + Math.max(1, lip));
    const terminal =
      (index === 0 && mix === 0) || (index === samples.length - 2 && mix === 1);
    if (next !== undefined && (terminal || turnLinks?.has(e) || joint))
      return { y: next, gap: Math.min(2, d - edge - 1), pin: FIXED };
    if (s.opposite?.link === e)
      return { y: h - 0.018 / 69, gap: 2, pin: FIXED };
    // On the uphill side do not try to recover an entire hillside in
    // the gap to its first parallel road. The remaining cut is carried
    // along that road, independently of the active lens and camera.
    const span = (Math.max(0, d - apron - 0.54) * 0.063) / 69;
    const middle = h - 0.018 / 69;
    const local = next ?? ground;
    const remote = guard ? local : Math.min(local, middle + span);
    const y = T.MathUtils.lerp(
      ((d < 8.5 ? swept(index, x, z) : undefined) ?? h) - 0.018 / 69,
      remote,
      Math.max(
        separate,
        T.MathUtils.smoothstep(
          d,
          Math.max(apron + 0.54, edge + (pass === undefined ? 2.6 : 6)),
          22,
        ),
      ),
    );
    // A ground-level turn corrected by the active uphill approach
    // needs its own fill once the apron no longer carries its edges.
    if (
      !guard &&
      d > apron + 0.54 &&
      y - raw > 4 / 69 &&
      raw > 1.5 / 69 &&
      geo.userData.graded &&
      e.kind < 10 &&
      !e.fill &&
      s.link &&
      s.link.kind < 10 &&
      s.link !== e &&
      !s.link.structure &&
      !s.link.detail?.layer &&
      !(s.bits & BRIDGE) &&
      !s.span &&
      next === undefined &&
      [e.a, e.b].every((p) =>
        p.links.every(
          (q) =>
            !q.structure &&
            !q.detail?.layer &&
            !(q.bits & BRIDGE) &&
            q.kind < 10,
        ),
      )
    )
      supported.add(e);
    return {
      y,
      gap: Math.min(2, d - apron),
      pin: guard ? STRUCTURE : d <= apron + 0.54 ? FIXED : FREE,
    };
  };
}

function cutback(p: Node) {
  if (p.links.length < 3) return -0.95;
  return Math.max(...p.links.map((e) => e.width)) * 0.5 + 0.35;
}

type Cross = { x: number; z: number; w: number; extend: number };
export function join(e: Link, p: Node, widths?: Map<Link, number>): Cross {
  const half = (widths?.get(e) ?? e.width) * 0.5;
  // A two-arm bend should have just one pair of coincident vertices. Use a
  // shared mitre when both fragments are long enough to contain its tips.
  if (p.links.length === 2) {
    const q = p.links[0] === e ? p.links[1] : p.links[0];
    const sign = (q.a === p) === (e.a === p) ? -1 : 1;
    const u = q.dx * sign,
      v = q.dz * sign;
    const k = 1 + u * e.dx + v * e.dz;
    const w = (2 * half + (widths?.get(q) ?? q.width)) * 0.25;
    if (
      k > 1.22 &&
      (w * Math.abs(u * e.dz - v * e.dx)) / k <
        Math.min(q.metres, e.metres) * 0.41
    ) {
      return {
        x: ((v + e.dz) * w) / k,
        z: (-(u + e.dx) * w) / k,
        w,
        extend: 0,
      };
    }
  }
  return {
    x: e.dz * half,
    z: -e.dx * half,
    w: half,
    extend: Math.min(0.38, e.metres * 0.18),
  };
}

export function buildBranches(
  visible: Iterable<Segment>,
  graph: Graph,
  samples: Station[],
  geo: T.BufferGeometry,
  height: (x: number, z: number) => number,
  levels?: Levels,
  terrain: number[][] = [],
  walls: number[][] = [],
  margins?: Map<Link, number[]>,
  paths?: Graph,
) {
  terrain.push([], [], [], levels?.cuts ?? []);
  const state: number[] = [],
    pairs: number[] = [];
  const carry = new Set<Link>(),
    fillRanges: number[] = [],
    groundRanges: number[] = [];
  let roof: { spans: number[]; cap: Set<number> } | undefined;
  let medians: Set<Link> | undefined;
  let landingMouths: Map<Node, Link> | undefined;
  let dryEnds: Map<Link, { seat: number; index: number }> | undefined;
  let bankArms: BankArm[] | undefined;
  let turnLinks: TurnLinks | undefined;
  if (geo.userData.landings && samples.length)
    for (const s of [samples[0], samples[samples.length - 1]]) {
      const joint = bearing(geo, s.index);
      if (joint?.setback)
        approachSeats(graph, joint, (link, seat, mouth, median) => {
          const pivot = median
            ? link.a === median.a || link.a === median.b
              ? link.a
              : link.b
            : undefined;
          const end = { seat, index: s.index, pivot };
          if (joint.turn) (turnLinks ??= new Map()).set(link, end);
          if (median) (medians ??= new Set()).add(median);
          if (mouth) (landingMouths ??= new Map()).set(mouth, link);
          (dryEnds ??= new Map()).set(link, end);
        });
    }
  const baseProject = surface(
    graph,
    carry,
    samples,
    geo,
    height,
    terrain,
    paths,
    levels,
    turnLinks,
  );
  // On a separate sidewalk, also seat the neighbouring carriageway
  // to its own abutment. Only connected links qualify, never crossings.
  let ways: Set<number> | undefined;
  if (geo.userData.walk && geo.userData.bridgeCount)
    for (const s of samples)
      if (s.onWalkway) (ways ??= new Set()).add(s.onWalkway.span.way);
  if (geo.userData.walk && geo.userData.landings && samples.length)
    for (const s of [samples[0], samples[samples.length - 1]]) {
      const tip = bearing(geo, s.index);
      if (tip?.path) (ways ??= new Set()).add(tip.span.way);
    }
  const joinedWalks = ways ? new Map<Link, number>() : undefined;
  const walkEntry = ways ? entries(graph, false, ways, joinedWalks) : undefined;
  const walkCuts: number[] = [];
  const project: typeof baseProject = walkEntry
    ? (x, z, e, supported = carry) => {
        const p = baseProject(x, z, e, supported);
        if (p.pin === STRUCTURE) return p;
        const y = walkEntry(x, z, e, p.y);
        if (Math.abs(y - p.y) < 0.001 / 69) return p;
        if (y > height(x, z) + 0.18 / 69) supported.add(e);
        return { ...p, y, pin: FIXED, seat: true };
      }
    : baseProject;
  // At this point only isolated ground continuations have been marked.
  // Later projections add unrelated crossing arms to the same fill set.
  const landings = carry.size
    ? new Map<Link, [number, number] | undefined>(
        [...carry].map((e) => [e, undefined]),
      )
    : undefined;
  const leads = leadEdges(samples, geo);
  const refine = uneven(geo, samples);
  let refined = 0,
    extraTriangles = 0;
  const vertices: number[] = [],
    strips: number[] = [],
    paint: number[] = [],
    crosses: number[] = [],
    idx: number[] = [];
  // Fill the paired corridor first, below all painted branch surfaces.
  // A level gap can be a crossing, turning space or separator. This quiet
  // finish is not a regulation or a graph edge.
  let centrePaving = 0,
    lastSide = 0;
  for (const s of samples) {
    const d = s.pavedGap;
    if (!d || !s.link) {
      lastSide = 0;
      continue;
    }
    const k = vertices.length / 3;
    for (const offset of [d.inner - 0.67, d.outer + 0.72]) {
      const x = s.x + (s.nx * offset * d.side) / 69,
        z = s.z + (s.nz * offset * d.side) / 69;
      const { y } = project(x, z, s.link);
      vertices.push(x, y - 0.009 / 69, z);
      state.push(FIXED);
      strips.push(0, s.m, 2, 0);
      paint.push(0, 0, 0, 0);
      crosses.push(0, 0, 0, 0);
    }
    if (lastSide === d.side) {
      idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
      centrePaving++;
    }
    lastSide = d.side;
  }
  const fronts: Fronts = new Map();
  const widths = branchMargins(graph.links.values(), samples, walls, fronts);
  geo.userData.sideOffsets = 0;
  geo.userData.sideTapers = widths.size;
  // Keep graph references only for the offline seam audit, never on a ride.
  const arms = geo.userData.trackArms
    ? ([] as {
        e: Link;
        first: number;
        last: number;
        a: number;
        b: number;
        outset: boolean;
      }[])
    : undefined;
  const mouths = new Map<Node, number[]>();
  const cells = new Map<number, [number, number]>();
  const mitres = new Map<Node, number>();
  function mouth(
    p: Node,
    k: number,
    extend: number,
    first: number,
    last: number,
  ) {
    if (p.links.length < 2) return;
    if (!extend) {
      // Two fragments of the same at-grade bend share a mitre. Their
      // projections may choose different sides of the search boundary.
      // A two-arm bridge landing may also seat its ground end here.
      // Never move the through road, the span, or a separate layer.
      const other = mitres.get(p);
      if (other === undefined) {
        mitres.set(p, k);
        return;
      }
      const near = (a: number, b: number) =>
        (vertices[3 * a] - vertices[3 * b]) ** 2 +
        (vertices[3 * a + 2] - vertices[3 * b + 2]) ** 2;
      const reverse = near(k, other) > near(k, other + 1);
      for (let i = 0; i < 2; i++) {
        const a = k + i,
          b = other + (reverse ? 1 - i : i);
        if (
          near(a, b) > 1e-10 ||
          Math.min(state[a], state[b]) !== FREE ||
          (Math.max(state[a], state[b]) === STRUCTURE &&
            !p.links.some((q) => q.bits & BRIDGE))
        )
          continue;
        const loose = state[a] < state[b] ? a : b,
          fixed = loose === a ? b : a;
        if (
          Math.abs(vertices[3 * loose + 1] - vertices[3 * fixed + 1]) >
          1 / 69
        )
          continue;
        // Two free ends can have different interpolated starting heights.
        if (state[loose] === state[fixed]) {
          const y = (vertices[3 * loose + 1] + vertices[3 * fixed + 1]) / 2;
          vertices[3 * fixed + 1] = vertices[3 * loose + 1] = y;
          continue;
        }
        vertices[3 * loose + 1] = vertices[3 * fixed + 1];
        state[loose] = state[fixed];
      }
      return;
    }
    if (p.links.length >= 3) cells.set(k, [first, last]);
    const group = mouths.get(p);
    if (group) group.push(k);
    else mouths.set(p, [k]);
  }
  const driven = new Set(samples.map((s) => s.link));
  // At a terminal bridge the route stops before the visible deck.
  // Its paint remains visible even though the normal proximity mask
  // would fade it like the entrance to an unrelated side road.
  const terminal = (s: Station | undefined, index: number) => {
    const p = s?.index === index ? s.span : undefined;
    if (p && p.m > 0 && p.m < p.span.line[p.span.line.length - 1][2])
      return tailShift(s!);
  };
  const head = terminal(samples[0], 0),
    footEnd = terminal(
      samples[samples.length - 1],
      geo.attributes.position.count / 2 - 1,
    );
  const shore = shoreDistance(geo.userData.deck);
  const walkSupports =
    joinedWalks?.size && shore
      ? walkBanks(
          samples,
          geo,
          graph,
          paths,
          joinedWalks,
          height,
          shore,
          walls,
          levels,
        )
      : undefined;
  let dryLinks: Set<number> | undefined;
  let bearingFaces: Set<number> | undefined;
  let shellFaces: Set<number> | undefined;
  // Two neighbouring T junctions can be only a lane-width apart.
  // Keep the lip of a minor branch on the through tangent instead of
  // relaxing the whole approach towards the next street's elevation.
  const anchored: typeof project = landingMouths
    ? (x, z, e, supported) => {
        const plane = project(x, z, e, supported);
        if (plane.pin === STRUCTURE) return plane;
        const seated = dryEnds?.has(e);
        if (!seated && driven.has(e)) return plane;
        for (const p of [e.a, e.b]) {
          const main = landingMouths!.get(p);
          if (
            !main ||
            (x - p.x) ** 2 + (z - p.z) ** 2 > ((main.width / 2 + 0.6) / 69) ** 2
          )
            continue;
          const y = seated ? plane.y : project(x, z, main, supported).y;
          return { ...plane, y, pin: FIXED };
        }
        return plane;
      }
    : project;
  let arches: ArchRows[] | undefined;
  const channels = new Map<Link, ChannelReach>();
  const drawn = new Set<Link>();
  const turns: number[] = [];
  for (const row of visible) {
    const e = graph.links.get(row);
    if (!e || e.kind > 10) continue;
    drawn.add(e);
    const first = idx.length,
      a0 = vertices.length / 3;
    const { a, b, dx, dz, metres, bits } = e;
    // Triangle subdivision can insert vertices between the original
    // pairs. Keep only the actual edge stations on a recorded span.
    const design = bits & BRIDGE ? archDesign(e) : undefined;
    const seats = design ? ([] as number[]) : undefined;
    const rim = walkSupports?.rims.get(e);
    const mark = dryEnds?.get(e);
    const seat = mark?.seat;
    const way = e.structure?.span.way;
    const from = head?.span.way === way ? head : undefined;
    const to = footEnd?.span.way === way ? footEnd : undefined;
    const uninterrupted = from || to;
    let priorM = 0;
    // Paired roads have separate bank profiles and a shallower recess.
    const foot =
      ways &&
      e.structure &&
      !e.structure.span.pair &&
      ways.has(e.structure.span.way)
        ? e.structure
        : undefined;
    const endStation = foot?.span.line.at(-1)?.[2] ?? 0;
    const headCut = foot && (foot.start === 0 || foot.start === endStation);
    const tailCut = foot && (foot.end === 0 || foot.end === endStation);
    let priorSeat = false;
    const start = join(e, a, widths),
      end = join(e, b, widths);
    const lead = cutback(a),
      tail = cutback(b);
    const phase = paintStart(e);
    const one = Number(!!(bits & ONE_WAY)),
      soil = Number(!!(bits & UNPAVED));
    const lanes = laneCount(bits);
    // Continue the actual shoulders in span order. Stripe width and
    // traffic width remain independent of the added pavement.
    const slab = uninterrupted ? e.structure : undefined;
    const flow = one ? (e.detail?.reverse ? -8 : 8) : (e.detail?.forward ?? 0);
    const detail = refine(e);
    const fit =
      fronts.has(e) && !graph.paint.along(e, 0) && !graph.paint.along(e, metres)
        ? passage(e, fronts.get(e), widths.get(e))
        : undefined;
    if (fit) geo.userData.sideOffsets++;
    const arm =
      detail && geo.userData.graded && !fit && !widths.has(e)
        ? shortTurn(e, driven, project, height, graph, paths, shore)
        : undefined;
    // Refine the near mouth of a confirmed median separately so
    // its slope towards the other carriageway cannot cut the turn.
    const parts = arm
      ? arm.marks.length - 1
      : Math.ceil(
          metres / (slab ? 3.5 : fit ? 2.35 : medians?.has(e) ? 4 : 7.2),
        );
    // Sample the actual trip end on its ground link. A coarse cell
    // straddling this point can cut across the change of grade even
    // when both underlying profiles meet to within millimetres.
    const cut =
      !arm && seat && Math.abs(seat) < metres && driven.has(e)
        ? ((seat > 0 ? seat : metres + seat) + start.extend) /
          (metres + start.extend + end.extend)
        : 0;
    const split =
      cut > 0 &&
      (Math.abs(cut * parts - Math.round(cut * parts)) * metres) / parts > 0.24
        ? Math.ceil(cut * parts)
        : 0;
    const count = split ? parts + 1 : parts;
    let previous = -1,
      leadEnd = first,
      tailStart = first;
    // A wide mouth may overlap the second cell of a short road.
    // Retain triangle ranges, not another copy of the strip vertices.
    const spacing = (metres + start.extend + end.extend) / count;
    const cover = (node: Node) =>
      count > 1 &&
      node.links.length >= 3 &&
      node.links.some((q) => (widths?.get(q) ?? q.width) * 0.5 + 0.65 > spacing)
        ? 2
        : 1;
    const leadCount = arm ? 1 : cover(a),
      tailCount = arm ? 1 : cover(b);
    const opening = levels?.raisedEnds?.get(e);
    if (detail) refined++;
    for (let i = 0; i <= count; i++) {
      const f =
        arm?.marks[i] ??
        (!split || i < split ? i / parts : i === split ? cut : (i - 1) / parts);
      const m = f * (metres + start.extend + end.extend) - start.extend;
      const change = fit?.at(m) ?? 0;
      const off = fit?.trim ? 0 : change;
      const span = e.structure;
      const chain = span
        ? span.start +
          (span.end - span.start) * Math.max(0, Math.min(1, m / metres))
        : 0;
      const shift =
        from && to
          ? Math.abs(from.m - chain) < Math.abs(to.m - chain)
            ? from
            : to
          : uninterrupted;
      const weight = shift?.weight(chain) ?? 0;
      const px = a.x + (dx * m + dz * off) / 69 + (shift?.dx ?? 0) * weight,
        pz = a.z + (dz * m - dx * off) / 69 + (shift?.dz ?? 0) * weight;
      const raw = T.MathUtils.lerp(start.w, end.w, f);
      const w = slab
        ? slab.span.section[0] * 0.5
        : fit?.trim
          ? Math.max(Math.min(raw, 1.5), raw - change)
          : raw;
      const scale = w === raw ? 1 : w / raw;
      const ox = (T.MathUtils.lerp(start.x, end.x, f) * scale) / 69;
      const oz = (T.MathUtils.lerp(start.z, end.z, f) * scale) / 69;
      const k = vertices.length / 3;
      if (seats) seats.push(k);
      if (rim) rim.push(k);
      if (arm && !arm.cut && i > 0 && i < count) turns.push(k);
      // Like the ribbon, both triangles use the flat attribute at the
      // end of the interval. Select the paint nearest its midpoint.
      const cross = graph.paint.along(
        e,
        m - (0.5 * (metres + start.extend + end.extend)) / count,
      );
      let onSeat = !!((headCut && m <= 16) || (tailCut && metres - m <= 16));
      for (const side of [-1, 1]) {
        const lip = slab
          ? slab.span.section[side > 0 === slab.end > slab.start ? 1 : 2]
          : 0;
        const outer = lip ? side * (1 + lip / w) : side;
        const x = px + outer * ox,
          z = pz + outer * oz;
        const plane = anchored(x, z, e);
        if (walkEntry && "seat" in plane) onSeat = true;
        const { y, gap, pin } = plane;
        state.push(pin);
        // A registered bridge can run well beyond the route's draw
        // window. Continue its own profile rather than dropping the
        // complete long background strip onto the surface of the sea.
        const deck = span
          ? backgroundDeck(geo, span.span, chain, from?.m, to?.m)
          : y;
        vertices.push(x, deck, z);
        strips.push(
          (w + lip) * side,
          phase + m,
          w,
          Math.min(m - lead, metres - m - tail, uninterrupted ? 2 : gap, 2),
        );
        paint.push(
          lanes,
          flow,
          soil + 2 * (cross?.code ?? 0),
          (e.detail?.paint ?? 0) +
            4 * (e.detail?.concrete ?? 0) +
            (slab ? 8 : 0),
        );
        if (cross) crosses.push(cross.x, cross.z, cross.u, cross.v);
        else crosses.push(0, 0, 0, 0);
      }
      if (i && (priorSeat || onSeat)) {
        // The sidewalk is raised above the recessed background road.
        // Keep the mapped road clear of the active footway's soil by
        // clipping to the two actual pavement rows at the abutment.
        // Use each half independently, or the terrain's nearest-axis
        // test will give the kerbside half back to the raised walk.
        for (const f of [0.25, 0.75])
          for (const j of [previous * 3, k * 3]) {
            const ax = vertices[j],
              bx = vertices[j + 3];
            const az = vertices[j + 2],
              bz = vertices[j + 5];
            const ay = vertices[j + 1],
              by = vertices[j + 4];
            const width = j === k * 3 ? 69 * Math.hypot(bx - ax, bz - az) : 0;
            walkCuts.push(
              ax + (bx - ax) * f,
              az + (bz - az) * f,
              ay + (by - ay) * f,
              width * 0.5,
            );
          }
      }
      priorSeat = onSeat;
      if (i) {
        const face = idx.length;
        if (i === count - tailCount + 1) tailStart = idx.length;
        if (state[k] !== STRUCTURE) pairs.push(previous, k);
        if (detail && (!arm || arm.cut || i === (arm.start ? 1 : count))) {
          const old = idx.length;
          fittedPair(e, previous, k, anchored, {
            vertices,
            state,
            strips,
            paint,
            crosses,
            idx,
          });
          extraTriangles += (idx.length - old) / 3 - 2;
        } else idx.push(previous, previous + 1, k, k, previous + 1, k + 1);
        if (
          opening?.fill ||
          (seat && (seat > 0 ? priorM : metres - m) < Math.abs(seat) + 0.12)
        ) {
          bearingFaces ??= new Set();
          // Keep the top skin over the final bay. Only return the
          // sides to ground beyond the relocated 2.8 m stem.
          const span =
            opening &&
            (opening.run > 0 ? m : metres - priorM) <=
              Math.abs(opening.run) + 0.76;
          for (let j = face; j < idx.length; j += 3) {
            bearingFaces.add(j);
            if (span) (shellFaces ??= new Set()).add(j);
          }
        }
      }
      priorM = m;
      if (i === leadCount) leadEnd = idx.length;
      previous = k;
    }
    if (bits & BRIDGE) {
      if (
        design &&
        seats &&
        a.links.length === 2 &&
        b.links.length === 2 &&
        levels?.grade(a.x, a.z, e, vertices[3 * a0 + 1]) === undefined
      )
        (arches ??= []).push({
          design,
          seats,
          onRoute: driven.has(e),
        });
      // Preserve only regular strips, not links refined against another
      // plane, crowded mouths or decks already owned by a profile/solver.
      if (
        shore &&
        (e.detail?.layer ?? 0) > 0 &&
        !e.structure &&
        !e.fill &&
        !driven.has(e) &&
        a.links.length === 2 &&
        b.links.length === 2 &&
        idx.length - first === 6 * count &&
        levels?.grade(a.x, a.z, e, vertices[3 * a0 + 1]) === undefined
      )
        channels.set(e, {
          first: a0,
          last: previous,
          radius: Math.max(
            Math.hypot(start.x, start.z),
            Math.hypot(end.x, end.z),
          ),
        });
      if (!start.extend) mouth(a, a0, 0, first, leadEnd);
      if (!end.extend) mouth(b, previous, 0, tailStart, idx.length);
    } else if (!e.detail?.layer && !e.structure) {
      mouth(a, a0, start.extend, first, leadEnd);
      mouth(b, previous, end.extend, tailStart, idx.length);
    }
    if (mark && !e.structure && !e.fill) {
      (bankArms ??= []).push({
        ...mark,
        x: a.x,
        z: a.z,
        dx,
        dz,
        metres,
        phase,
        first: a0,
        last: vertices.length / 3,
        head: a.links.length > 2,
        tail: b.links.length > 2,
      });
    }
    const leadIn = leads?.get(e);
    if (leadIn) {
      leadIn.first = a0;
      leadIn.last = vertices.length / 3;
    }
    if (landings?.has(e)) landings.set(e, [first, idx.length]);
    const vault = levels?.grade.roofs?.get(e);
    if (vault) {
      roof ??= { spans: [], cap: new Set() };
      roof.spans.push(first, idx.length);
      // Guard a full pavement cell either side of the lining. A wall
      // returning to earth cannot descend through the bore between rows.
      for (let i = a0; i < vertices.length / 3; i++) {
        const x = vertices[3 * i] - e.a.x;
        const z = vertices[3 * i + 2] - e.a.z;
        const m = (e.dx * x + e.dz * z) * 69;
        if (vault.some((q) => q.roof && Math.abs(q.m - m) <= q.span + 7.2))
          roof.cap.add(i);
      }
    } else if (e.fill || carry.has(e)) fillRanges.push(first, idx.length);
    else if (!(bits & BRIDGE) && !e.detail?.layer && !e.structure) {
      if (rim && metres <= 16) {
        dryLinks ??= new Set();
        for (let i = first; i < idx.length; i += 3) dryLinks.add(i);
      }
      // The ground end of a simple bridge approach shares a pair of
      // constrained vertices with the bridge. The span is never included.
      const endOfSpan = (node: Node) =>
        node.links.length === 2 &&
        node.links.some((q) => q !== e && !!(q.bits & BRIDGE));
      if (
        margins &&
        !driven.has(e) &&
        !e.detail?.foot &&
        e.kind >= 5 &&
        e.kind <= 9 &&
        metres > 1.5
      )
        margins.set(e, [a0, vertices.length / 3]);
      groundRanges.push(
        first,
        idx.length,
        Number(endOfSpan(a) || endOfSpan(b)),
        Number(driven.has(e)),
      );
    }
    arms?.push({
      e,
      first,
      last: idx.length,
      a: a0,
      b: previous,
      outset: !!fit,
    });
  }
  let crossingSpans = 0;
  // Reuse the branch batch and its material. The road ribbon is still
  // the depth-writing surface over the travelled lane. Only the opening
  // between carriageways needs an additional strip.
  for (const { a, b, paint: p } of graph.paint.spans) {
    if (
      !a.links.some((e) => drawn.has(e)) ||
      !b.links.some((e) => drawn.has(e))
    )
      continue;
    const n = Math.hypot(p.u, p.v),
      x = p.u / n,
      z = p.v / n;
    for (const [i, f] of [0, 0.25, 0.5, 0.75, 1].entries()) {
      const k = vertices.length / 3;
      for (const sign of [-1, 1]) {
        const u = a.x + (b.x - a.x) * f + (sign * 2.04 * x) / 69;
        const v = a.z + (b.z - a.z) * f + (sign * 2.04 * z) / 69;
        const { y } = project(u, v, a.links[0]);
        vertices.push(u, y, v);
        state.push(FIXED);
        strips.push(0, f * 69, 2.04, 0);
        paint.push(0, 0, 2 * p.code, 0);
        crosses.push(p.x, p.z, p.u, p.v);
      }
      if (i) idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
    crossingSpans++;
  }
  const openings = pavedMedians(graph, drawn);
  for (const rows of openings)
    for (const [i, row] of rows.entries()) {
      const k = vertices.length / 3;
      for (const { x, y, z } of row) {
        vertices.push(x / 69, (y - 0.074) / 69, z / 69);
        state.push(FIXED);
        strips.push(0, 0, 2, 0);
        paint.push(0, 0, 0, 0);
        crosses.push(0, 0, 0, 0);
      }
      if (i) idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
  // Offline comparison of independent and joined cuts. Capture before
  // relaxation because it changes both the heights and the pin masks.
  const input = arms && {
    positions: vertices.slice(),
    state: state.slice(),
    pairs,
    mouths: [...mouths.values()],
    cells,
    terrain: terrain.slice(),
  };
  const cuts = easeBranches(
    vertices,
    idx,
    state,
    pairs,
    height,
    mouths.values(),
    cells,
  );
  if (turns.length) easeTurns(vertices, state, turns, height);
  if (cuts.length) terrain.push(cuts);
  if (walkCuts.length) terrain.push(walkCuts);
  const g = new T.BufferGeometry();
  if (arches) g.userData.throughArches = arches;
  if (dryLinks) g.userData.dryLinks = dryLinks;
  if (bearingFaces) g.userData.bearingFaces = bearingFaces;
  if (shellFaces) g.userData.shellFaces = shellFaces;
  if (walkSupports?.rims.size)
    g.userData.walkBeds = walkSupports.finish(vertices);
  if (arms) {
    g.userData.arms = arms;
    g.userData.gradingInput = input;
    g.userData.constraints = state;
  }
  // Solve grades and propagate paired constraints before checking which
  // exposed edges can have a foundation. Pass only triangle starts.
  const groundFaces: number[] = [];
  const approachPins = new Set<number>();
  for (let j = 0; j < groundRanges.length; j += 4) {
    for (let k = groundRanges[j]; k < groundRanges[j + 1]; k += 3) {
      const a = state[idx[k]],
        b = state[idx[k + 1]],
        c = state[idx[k + 2]];
      // A trip ending short of the bearing leaves the last dry
      // triangles outside the ribbon. Seat only that link fragment.
      if (bearingFaces?.has(k)) {
        groundFaces.push(k);
        continue;
      }
      // The active ribbon owns its slab. A whole link may extend
      // beyond either trip end. Exclude only fully seated triangles,
      // keeping a 60 cm overlap at the tapered gutter and shoulder.
      if (
        groundRanges[j + 3] &&
        Math.min(a, b, c) >= FIXED &&
        Math.max(
          strips[4 * idx[k] + 3],
          strips[4 * idx[k + 1] + 3],
          strips[4 * idx[k + 2] + 3],
        ) <= -0.6
      )
        continue;
      if (Math.max(a, b, c) < STRUCTURE) groundFaces.push(k);
      else if (groundRanges[j + 2] && Math.min(a, b, c) < STRUCTURE) {
        for (let t = k; t < k + 3; t++)
          if (state[idx[t]] === STRUCTURE) approachPins.add(idx[t]);
        groundFaces.push(~k);
      }
    }
  }
  if (shore && channels.size) {
    const { spans, joints } = channelRows(
      channels,
      graph,
      samples,
      shore,
      vertices,
    );
    if (spans.length) g.userData.channelRows = spans;
    if (joints.length) openChannelJoints(geo.userData.deck, joints);
  }
  setApproaches(geo.userData.deck, terrain);
  if (roof) g.userData.boreRoof = roof;
  if (groundFaces.length) g.userData.groundFaces = groundFaces;
  if (approachPins.size) g.userData.approachPins = approachPins;
  if (fillRanges.length) {
    g.userData.fillRanges = fillRanges;
    // Only a shared at-grade node can anchor the edge of the crossing.
    const access: number[] = [];
    for (const n of graph.nodes.values()) {
      if (
        n.links.some((e) => !!e.fill) &&
        n.links.some(
          (e) =>
            !e.fill &&
            !e.structure &&
            e.kind <= 10 &&
            !e.detail?.layer &&
            !(e.bits & BRIDGE),
        )
      )
        access.push(n.x, n.z);
    }
    if (access.length) g.userData.bankAccess = access;
  }
  g.userData.earthcuts = cuts.length / 8;
  g.userData.refined = refined;
  g.userData.extraTriangles = extraTriangles;
  g.userData.crossingSpans = crossingSpans;
  g.userData.medianOpenings = openings.length;
  g.userData.centrePaving = centrePaving;
  g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  g.setAttribute("carriage", new T.Float32BufferAttribute(strips, 4));
  g.setAttribute("markings", new T.Float32BufferAttribute(paint, 4));
  g.setAttribute("crossPaint", new T.Float32BufferAttribute(crosses, 4));
  g.setIndex(idx);
  if (leads) fitLeads(g, leads, graph, paths, walls, height, terrain, shore);
  if (landings) approachBanks(g, landings, height, graph, walls, paths, shore);
  if (dryEnds && bankArms)
    fitMargins(g, geo, graph, samples, bankArms, dryEnds);
  return g;
}
