import type { Coord, Route } from "./foot.ts";

export type RouteEnd = 0 | 1;
export type RoutePart = RouteEnd | "all";
export type Endpoints = { from: Coord; to: Coord; legs: Route[] };

// A single-point snap may legitimately be used to board a bus. It does
// not describe a separate walk/drive between the two requested endpoints.
export function sameAccess(route: Pick<Route, "length" | "path">) {
  return route.length >= 0 && route.length < 1 && route.path.length > 0;
}

// A gap is the straight-line separation between a requested point and the
// snapped road point. It does NOT add a walkable leg, extra time or cost.
export function accessCheck({
  gaps: [a, b],
  length,
}: Pick<Route, "gaps" | "length">) {
  const largest = Math.max(a, b);
  const far = largest >= 25;
  const dominant = largest >= 5 && a + b >= length / 2;
  return {
    visible: largest >= 5,
    important: far || dominant,
    dominant,
    farther: (a > b ? 0 : 1) as RouteEnd,
  };
}

export function routePair(display: Endpoints, side: RouteEnd) {
  const leg = side ? display.legs.at(-1)! : display.legs[0];
  return {
    wanted: side ? display.to : display.from,
    reached: side ? leg.path.at(-1)! : leg.path[0],
    gap: leg.gaps[side],
  };
}

// A close-up frames both real points. The bounds are independent from the
// path array, which is passed intact to the player or to route steps.
export function reviewBounds(display: Endpoints, part: RoutePart) {
  if (part === "all")
    return [
      display.from,
      ...display.legs.flatMap((leg) => leg.path),
      display.to,
    ];
  const { wanted, reached } = routePair(display, part);
  return [wanted, reached];
}

// Map units are ~68 m. Keep pins inside the visible safe area on either
// side of the zoom tools and above the actual height of the lower panel.
export function reviewFrame(
  width: number,
  height: number,
  free: number,
  dx: number,
  dz: number,
) {
  const visible = Math.min(height, free > 0 ? free : height * 0.75);
  const top = height > 420 ? 48 : 22;
  const bottom = 23;
  const w = Math.max(65, width - 156);
  const h = Math.max(36, visible - top - bottom - 30);
  return {
    center: Math.max(0.15, (visible + top - bottom) / (2 * height)),
    extent: Math.min(
      3600,
      Math.max(3.1, (1.12 * dx * height) / w, (1.12 * dz * height) / h),
    ),
  };
}

// Screen-space fit for the full car + walk overlay. Reserve the actual
// card rectangle, the controls at the right and room for the offset P.
export function parkingFrame(
  width: number,
  height: number,
  blocker: { offsetLeft: number; offsetWidth: number; offsetTop: number },
  beside: boolean,
  dx: number,
  dz: number,
) {
  const left = beside ? blocker.offsetLeft + blocker.offsetWidth + 6 : 7;
  const right = width - 63;
  const top = height < 350 ? 4 : height > 510 ? 39 : 16;
  const bottom = beside
    ? height - 26
    : (blocker.offsetTop || height * 0.67) - 6;
  const w = Math.max(48, right - left - 42);
  const h = Math.max(34, bottom - top - 40);
  return {
    offset: (left + right - width) / 2,
    center: (top + bottom) / (2 * height),
    extent: Math.min(
      3600,
      Math.max(3.1, (1.09 * dx * height) / w, (1.1 * dz * height) / h),
    ),
  };
}
