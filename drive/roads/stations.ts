import * as T from "three";
import {
  laneCount,
  laneOffset,
  ONE_WAY,
  NO_WALK,
  SIDEWALK,
  UNPAVED,
} from "../street-profile.ts";
import { crossingDistance } from "../crossings.ts";
import { openings, type Station } from "./openings.ts";
import type { Graph } from "./network.ts";

// A count and a mapped class are different levels of evidence for a width.
// Neither is a surveyed lane edge.
export const ROAD_CLASS = 1,
  LANE_COUNT = 2;

function limitSlope(
  samples: Station[],
  field: "width" | "offset",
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

function smooth(samples: Station[], field: "width" | "offset", radius: number) {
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
) {
  const { position, roadWidth, streetInfo, offsetM, crossingM, junction } =
    geo.attributes;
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
    const e = graph.match({ x, z }, dir.x, dir.z);
    const j = n * 2;
    const vx = position.getX(j + 1) - position.getX(j),
      vz = position.getZ(j + 1) - position.getZ(j);
    const span = Math.hypot(vx, vz) || 1;
    const bits = e?.bits ?? 0;
    data.source[n] = e ? ROAD_CLASS | (laneCount(bits) ? LANE_COUNT : 0) : 0;
    samples.push({
      index: n,
      x,
      z,
      m: n * step,
      dx: dir.x,
      dz: dir.z,
      nx: vx / span,
      nz: vz / span,
      link: e,
      bits,
      width: e?.width ?? data.fallback,
      offset: 0,
      left: 0,
      right: 0,
    });
  }
  // Only vary the shape. Do not average a bridge flag or lane count onto
  // a neighbouring road. A small margin keeps rolling windows consistent.
  smooth(samples, "width", 2);
  limitSlope(samples, "width", step * 0.7);
  openings(graph, samples, at, length, step, mouths, controls);

  for (const s of samples)
    s.offset = data.walk
      ? s.width < 2.6
        ? 0
        : s.width / 2 + 0.83
      : laneOffset(s.width, s.bits);
  smooth(samples, "offset", data.walk ? 2 : 4);
  for (const s of samples) {
    const bound = data.walk
      ? s.width < 2.6
        ? 0.6
        : s.width / 2 + 1.1
      : Math.max(0, s.width / 2 - 0.85);
    s.offset = Math.min(bound, s.offset, data.traceLimits[s.index]);
  }
  limitSlope(samples, "offset", step * (data.walk ? 0.32 : 0.19));
  const first = Math.max(0, Math.floor((t * length - 482) / step));
  const last = Math.min(count, Math.ceil((t * length + 632) / step));
  for (let n = first; n <= last; n++) {
    const s = samples[n - start],
      bits = s.bits;
    data.under[n] = Number((s.link?.kind ?? 0) > 10);
    data.tags[n] = bits;
    const crossing = crossingDistance(s.m, controls);
    for (let v = 2 * n; v <= 2 * n + 1; v++) {
      roadWidth.setX(v, s.width);
      offsetM.setX(v, s.offset);
      crossingM.setX(v, crossing);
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
  for (const a of [roadWidth, offsetM, crossingM, junction, streetInfo]) {
    if (a instanceof T.BufferAttribute) {
      a.clearUpdateRanges();
      a.addUpdateRange(
        2 * first * a.itemSize,
        (last - first + 1) * 2 * a.itemSize,
      );
    }
    a.needsUpdate = true;
  }
  data.nearLane = graph.nearLane;
  return samples;
}
