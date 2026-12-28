import type { Coord, Network, Route } from "./foot.ts";
import { areaOf } from "./map-state.ts";
import { meters, separation, walkEstimate } from "./commute.ts";

export type NearbyRequest = {
  mode: "nearby";
  targets: Coord[];
  motor: boolean;
  reverse: boolean;
};
export type NearbyValue = Pick<Route, "length" | "gaps"> | null;

export function eligible(anchor: Coord, p: Coord) {
  const area = areaOf(anchor);
  return area >= 0 && areaOf(p) === area && separation(anchor, p) >= 2;
}

// Keep endpoints in the original order, even if a stop lies on another
// island or has no connected street. No straight-line fallback. Do not
// transfer the polylines and elevation samples of all matches to the UI.
export function routeEstimates(
  net: Network,
  anchor: Coord,
  targets: Coord[],
  motor: boolean,
  reverse: boolean,
  avoidSteps: boolean,
): NearbyValue[] {
  const indices = targets.flatMap((p, i) => (eligible(anchor, p) ? [i] : []));
  const out: NearbyValue[] = targets.map(() => null);
  const noSteps = !motor && avoidSteps;
  const compact = (route: Route | null) =>
    route && route.length >= 1
      ? { length: route.length, gaps: route.gaps }
      : null;
  // Direction can change access or cost on a one-way street. When the fixed
  // point is the destination, start each query at that candidate. In
  // particular use the *candidate* latitude when measuring these distances.
  if (reverse) {
    for (const i of indices)
      out[i] = compact(net.route(targets[i], anchor, noSteps));
  } else if (indices.length) {
    const legs = net.routes(
      anchor,
      indices.map((i) => targets[i]),
      noSteps,
    );
    indices.forEach((i, j) => {
      out[i] = compact(legs[j]);
    });
  }
  return out;
}

export const motorTime = (length: number, kph: number) =>
  "約" + Math.max(1, Math.ceil((length * 60) / (kph * 1000))) + "分";

export function byRoad(values: NearbyValue[], motor: boolean, speed: number) {
  const mode = motor ? "車" : "徒歩";
  return values
    .map((v, i) => {
      const time = !v
        ? ""
        : motor
          ? motorTime(v.length, speed)
          : walkEstimate(v.length, speed);
      const [start, end] = v?.gaps ?? [0, 0];
      return {
        i,
        metres: v?.length ?? Infinity,
        time: time ? mode + " " + time : "",
        distance: v ? meters(v.length) : "",
        // A long omitted segment can invert the order of two close results.
        // Keep the original candidate but flag the displacement prominently.
        warning: start > 100 || end > 100,
        displacement: v ? [start, end].map((d) => Math.round(d)) : null,
      };
    })
    .sort(
      (a, b) =>
        Number(!a.time) - Number(!b.time) ||
        Number(a.warning) - Number(b.warning) ||
        a.metres - b.metres ||
        a.i - b.i,
    );
}
