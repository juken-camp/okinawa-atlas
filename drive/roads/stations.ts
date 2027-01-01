import { softCorners, cornerCode } from "./soft-corners.ts";
import {
  fillets,
  easeVerge,
  guideBend,
  returnCode,
  returnGuide,
  returnChannel,
} from "./fillets.ts";
import * as T from "three";
import { cornerShoulder, roundTurns } from "./round-turns.ts";
import {
  laneCount,
  ONE_WAY,
  NO_WALK,
  SIDEWALK,
  UNPAVED,
} from "../street-profile.ts";
import { paintCode } from "./paint-phase.ts";
import { openings, type Station } from "./openings.ts";
import { distanceSquared, type Graph } from "./network.ts";
import { fitWalk, landingInset } from "./span-footways.ts";
import { bearing, landingSections, pathAxis, spanSection } from "./grades.ts";
import { controlSupports } from "./control-supports.ts";
import { supports, avoidSupports, pinch, turnMargins } from "./supports.ts";
import { earthworkCut } from "../verge.ts";
import { reserveFootpath } from "./walk-garden.ts";
import { clearance } from "./clearance.ts";
import { source, AREA } from "./width.ts";
import type { Area } from "../road-areas.ts";
import { fitDividers, dividerSections } from "./divided.ts";
import { connectMargins, openMargins } from "./margins.ts";
import { fitFacades, wallLimits } from "./facades.ts";
import { fitOutline } from "./outline.ts";
import { fitSides, type SideSegment } from "./sidewalks.ts";
import {
  verges,
  flow,
  carPosition,
  walkingPositions,
  passageWalk,
  limitPosition,
  type Placement,
} from "./placement.ts";

function limitSlope(
  samples: Station[],
  field: "width" | "vergeR" | "vergeL",
  limit: number,
) {
  for (let i = 1; i < samples.length; i++) {
    samples[i][field] = Math.min(
      samples[i][field],
      samples[i - 1][field] + limit,
    );
  }
  for (let i = samples.length - 2; i >= 0; i--) {
    samples[i][field] = Math.min(
      samples[i][field],
      samples[i + 1][field] + limit,
    );
  }
}

// At the start of a wider bore, let the shoulder widen on the open
// approach. Otherwise the width filter pinches the first lining box
// and abruptly gains up to a whole lane just inside the entrance.
function widenApproach(samples: Station[], step: number) {
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if ((s.link?.kind ?? 0) < 15 || s.width < 4) continue;
    for (const sign of [-1, 1]) {
      if ((samples[i + sign]?.link?.kind ?? 0) > 10) continue;
      for (let j = 1; j * step < 18; j++) {
        const q = samples[i + j * sign];
        if (
          !q?.link ||
          q.link.kind < 5 ||
          q.link.kind > 10 ||
          q.link.detail?.dm ||
          q.span ||
          s.dx * q.dx + s.dz * q.dz < 0.91
        )
          break;
        const gap = s.width - q.width;
        if (gap < 0 || gap > 3.55) break;
        q.width = Math.max(
          q.width,
          s.width - 0.19 * Math.max(0, j * step - 1.45),
        );
      }
    }
  }
}

function smooth(
  samples: Station[],
  field: "width" | "offset" | "vergeR" | "vergeL",
  radius: number,
) {
  const values = samples.map((s) => s[field]);
  for (let i = 0; i < samples.length; i++) {
    let sum = 0;
    for (let j = -radius; j <= radius; j++)
      sum +=
        (radius + 1 - Math.abs(j)) *
        values[T.MathUtils.clamp(i + j, 0, values.length - 1)];
    samples[i][field] = sum / (radius + 1) ** 2;
  }
}

export function describe(
  graph: Graph,
  geo: T.BufferGeometry,
  at: (t: number) => T.Vector3,
  length: number,
  t: number,
  mouths: Set<number>,
  controls: Map<number, number>,
  height: (x: number, z: number) => number,
  paths?: Graph,
  areas: Area[] = [],
  sides: SideSegment[] = [],
  walls: number[][] = [],
) {
  const {
    position,
    roadWidth,
    streetInfo,
    offsetM,
    crossingM,
    crossPaint,
    junction,
    paving,
    vergeM,
    markM,
    stationChange,
  } = geo.attributes;
  const count = position.count / 2 - 1,
    step = length / count;
  const data = geo.userData;
  const start = Math.max(0, Math.floor((t * length - 535) / step));
  const end = Math.min(count, Math.ceil((t * length + 685) / step));
  const samples: Station[] = [];
  for (let n = start; n <= end; n++) {
    const { x, z } = at(n / count);
    const dir = at((n + 1) / count)
      .sub(at((n - 1) / count))
      .normalize();
    let e = graph.match({ x, z }, dir.x, dir.z);
    const foot = paths?.match({ x, z }, dir.x, dir.z);
    if (
      foot &&
      distanceSquared(x, z, foot) < 0.43 ** 2 &&
      (!e || distanceSquared(x, z, foot) + 0.07 ** 2 < distanceSquared(x, z, e))
    )
      e = foot;
    const j = n * 2;
    const vx = position.getX(j + 1) - position.getX(j),
      vz = position.getZ(j + 1) - position.getZ(j);
    const span = Math.hypot(vx, vz) || 1;
    const bits = e?.bits ?? 0;
    data.source[n] = source(e);
    samples.push({
      index: n,
      x,
      z,
      m: n * step,
      dx: dir.x,
      dz: dir.z,
      halfStrip: span * 34.5,
      nx: vx / span,
      nz: vz / span,
      link: e,
      bits,
      width: e?.width ?? data.fallback,
      forward: !e || e.dx * dir.x + e.dz * dir.z >= 0,
      sideL: 0,
      sideR: 0,
      vergeL: 0,
      vergeR: 0,
      paveR: 0,
      paveL: 0,
      offset: 0,
      left: 0,
      right: 0,
    });
  }
  if (data.bridgeCount) for (const s of samples) spanSection(geo, s);
  // Only vary the shape. Do not average a bridge flag or lane count onto
  // a neighbouring road. A small margin keeps rolling windows consistent.
  widenApproach(samples, step);
  smooth(samples, "width", 2);
  limitSlope(samples, "width", step * 0.7);
  for (const s of samples) if (!s.span) verges(s);
  if (areas.length) {
    fitOutline(areas, samples, data.source);
    limitSlope(samples, "width", step * 0.7);
  }
  data.sideBasis ??= new Uint8Array(count + 1);
  data.sideBasis.fill(0, start, end + 1);
  data.inferredMargins = 0;
  if (sides.length) {
    const { ambiguous, clipped } = fitSides(
      samples,
      sides,
      data.sideBasis,
      data.source,
      graph,
    );
    data.inferredMargins = connectMargins(
      samples,
      graph,
      data.source,
      data.sideBasis,
      ambiguous,
      clipped,
      step,
    );
  }
  if (graph.approaches && (data.landings || data.bridgeCount))
    landingSections(geo, samples);
  fitDividers(graph, samples, mouths);
  if (data.walk && data.formations)
    for (const s of samples) {
      s.bankPath = pathAxis(geo, s, step);
      if (s.bankPath && Math.abs(s.width - 2) < 0.01) {
        // The 2 m slab is already full width. Centre the 85 mm
        // feather at its physical edge, including on a return walk.
        s.vergeR = s.vergeL = 0.0425;
      }
    }
  for (const side of ["vergeL", "vergeR"] as const) {
    smooth(samples, side, 2);
    limitSlope(samples, side, step * 0.24);
  }
  const { crossings, stops } = openings(
    graph,
    samples,
    at,
    length,
    step,
    mouths,
    controls,
  );
  data.dividers = dividerSections(samples);
  const passes = supports(samples, geo, height);
  if (data.walk)
    walkingPositions(
      samples,
      data.walkSides,
      data.walkPlanStatus === "fallback",
    );
  if (data.walk && data.bridgeCount) fitWalk(samples);
  if (data.walk && data.landings && samples.length)
    for (const i of [0, samples.length - 1])
      landingInset(samples, i, bearing(geo, samples[i].index));
  if (passes.length) pinch(samples, passes, geo);
  // A vehicle may need the extra asphalt at an acute corner. A walker
  // should follow the continuous verge, not fan out into the mouth of
  // the intersection. Use the same final outline for both.
  turnMargins(samples, data.source, step);
  if (!data.walk) {
    for (const s of samples) s.offset = carPosition(s);
  }
  if (data.walk) passageWalk(samples, step);
  smooth(samples, "offset", data.walk ? 2 : 4);
  // After smoothing, restore the tunnel panel clearance before easing.
  // Applying the cap after the speed limiter put a step at each end.
  if (data.walk) passageWalk(samples, step);
  const clearAgain = limitPosition(
    samples,
    data as Placement,
    step,
    at,
    length,
    passes.length
      ? () => avoidSupports(samples, passes, geo, at, length)
      : undefined,
  );
  const limits = wallLimits(samples, walls);
  data.openMargins = openMargins(
    samples,
    graph,
    data.source,
    data.sideBasis,
    limits,
    step,
  );
  data.cornerEvidence = sides.length
    ? roundTurns(samples, data.source, step, graph, limits)
    : 0;
  fitFacades(samples, geo, step, limits);
  controlSupports(
    samples,
    geo,
    at,
    length,
    t * length,
    controls,
    mouths,
    height,
    clearAgain,
  );
  if (!data.walk) {
    fillets(samples, step, data.source);
    for (let i = 1; i + 1 < samples.length; i++)
      if (samples[i].fillet) easeVerge(samples, i, step, graph, limits?.left);
  }
  const corners = data.walk
    ? undefined
    : softCorners(samples, data.source, limits);
  const first = Math.max(0, Math.floor((t * length - 482) / step));
  const last = Math.min(count, Math.ceil((t * length + 632) / step));
  data.surveyCount = 0;
  for (let n = first; n <= last; n++) {
    if (data.source[n] & AREA) data.surveyCount++;
    const s = samples[n - start],
      bits = s.bits;
    data.under[n] = Number((s.link?.kind ?? 0) > 10);
    data.tags[n] = bits;
    let crossing = 20,
      mark = 0,
      r = -1000,
      l = -1000;
    let cross;
    for (const p of crossings)
      if (Math.abs(s.m - p.m) < Math.abs(crossing)) {
        crossing = s.m - p.m;
        cross = p.paint;
        // The low nibble retains the crossing and tactile codes.
        mark = cross.code + cross.tactile * 4 + (p.approach ?? 0) * 16;
      }
    for (const p of stops) {
      if (p.side > 0 && Math.abs(s.m - p.m) < Math.abs(s.m - l)) l = p.m;
      if (p.side < 0 && Math.abs(s.m - p.m) < Math.abs(s.m - r)) r = p.m;
    }
    const d = s.link?.detail;
    const axis = s.bankPath;
    const style = d?.foot ? d.foot + 1 : (d?.concrete ?? 0);
    const direction = paintCode(s, flow(s), data.paintScale);
    // Apply the same [1 2 3 2 1] filter to the edge-line offset as
    // to the through width. A binary shoulder flag would jump 34 cm
    // at a bridge joint. Keep the original paint code in the low bits.
    let onDeck = 0;
    if (data.bridgeCount) {
      for (let j = -2; j <= 2; j++) {
        const a =
          samples[T.MathUtils.clamp(n - start + j, 0, samples.length - 1)];
        if (a.span && laneCount(a.bits) === 2) onDeck += 3 - Math.abs(j);
      }
    }
    const corner = cornerShoulder(samples, n - start, data.source[n], onDeck);
    const prev = samples[Math.max(0, n - start - 1)];
    const bend = returnCode(s, prev, step) || cornerCode(corners, n - start);
    // Borrow only vacant stop slots. The material restores both sentinels.
    if (bend > 0 && r === -1000 && l === -1000) {
      const code = returnGuide(samples, n - start);
      const channel = returnChannel(samples, n - start);
      if (code || channel) r = code || -2048 - 128 * 257;
      if (channel) l = channel;
    }
    for (let v = 2 * n; v <= 2 * n + 1; v++) {
      roadWidth.setX(v, s.width);
      offsetM.setX(v, s.offset);
      crossingM.setX(v, crossing);
      if (cross) crossPaint.setXYZW(v, cross.x, cross.z, cross.u, cross.v);
      else crossPaint.setXYZW(v, 0, 0, 0, 0);
      markM.setXYZW(v, r, l, mark, direction);
      if (data.walk)
        vergeM.setXYZW(
          v,
          s.vergeR,
          s.vergeL,
          axis?.station ?? 0,
          axis?.rate ?? 0,
        );
      else vergeM.setXYZ(v, s.vergeR, s.vergeL, bend);
      stationChange.setXYZW(
        v,
        (s.offset +
          guideBend(s.fillet) -
          prev.offset -
          guideBend(prev.fillet)) /
          step,
        (s.width - prev.width) / step,
        (s.vergeR - prev.vergeR) / step,
        (s.vergeL - prev.vergeL) / step,
      );
      // Paving.xy: low three bits are material, the rest quarter metres.
      // z = paint (0..2) + deck blend (0..9) * 4, OR paint + 64 at
      // corners. The two ranges never overlap or overflow the byte.
      paving.setXYZW(
        v,
        s.paveR + (s.shoulderR ?? 0) * 32,
        s.paveL + (s.shoulderL ?? 0) * 32,
        (d?.paint ?? 0) + 4 * onDeck + (corner ? 64 : 0),
        style,
      );
      junction.setXY(v, s.right, s.left);
      // streetInfo is Uint8: use 2 for a positive record, 1 for an
      // explicit absence, and 0 for missing. Decode before interpolation.
      streetInfo.setXYZW(
        v,
        laneCount(bits),
        Number(!!(bits & ONE_WAY)),
        bits & NO_WALK ? 1 : bits & SIDEWALK ? 2 : 0,
        Number(!!(bits & UNPAVED)),
      );
    }
  }
  for (const a of [
    roadWidth,
    offsetM,
    crossingM,
    crossPaint,
    junction,
    streetInfo,
    paving,
    vergeM,
    markM,
    stationChange,
  ]) {
    if (a instanceof T.BufferAttribute) {
      a.clearUpdateRanges();
      a.addUpdateRange(
        2 * first * a.itemSize,
        (last - first + 1) * 2 * a.itemSize,
      );
    }
    a.needsUpdate = true;
  }
  const posts = data.walk
    ? reserveFootpath(geo, at, length, t * length, mouths)
    : undefined;
  data.nearLane = clearance(
    samples,
    data.walk,
    graph.nearLane,
    earthworkCut(data.deck, height),
    { ground: height, deck: (s) => position.getY(s.index * 2) },
    posts,
  );
  return samples;
}
