import { meters } from "../commute.ts";
import { accessCheck } from "../route-access.ts";
import { sourceLandmark, type Point } from "../explore.ts";
import type { Route } from "../foot.ts";
import { parkingLeg } from "../parking-legs.ts";
import { parentPlace, walkLimit } from "../passenger-access.ts";
import type { Mode } from "./state.ts";

type Existing = { from?: Point; to?: Point; walk?: Route; car?: Route };

export function ridePoints(
  mode: Mode,
  [origin, destination]: readonly [Point | undefined, Point | undefined],
  input: Existing,
) {
  // A pin can share a facility's coordinates without its access rules.
  // Keep a supplied route and its exact endpoints only for the original pair.
  const route =
    origin && destination && origin === input.from && destination === input.to
      ? input[mode]
      : undefined;
  // Resolve the same single leg as the daily planner. Keep the user's
  // selection intact for mode changes, swapping and the separate bus lookup.
  const leg = route
    ? undefined
    : parkingLeg({
        origin,
        destination,
        ...(mode === "car" ? { motor: true } : { mode }),
      });
  return { from: leg?.from ?? origin, to: leg?.to ?? destination, route };
}

export function rideRepresentative(point?: Point) {
  if (!point) return false;
  const source = sourceLandmark(point);
  return (
    point.byAddress === true || source?.kind === "駅" || source?.kind === "空港"
  );
}

// The loading card clamps names on small screens. Keep both offsets on
// their own line, separate from names and the distance travelled on roads.
export function rideGapLine(route: Pick<Route, "gaps" | "length">) {
  if (!accessCheck(route).visible) return "";
  const parts = route.gaps.map((m, i) => {
    if (m < 0.05) return "";
    const distance = m < 1 ? "1 m未満" : "約" + meters(m);
    return (i ? "目的地 " : "出発地 ") + distance;
  });
  return "未計算（直線）　" + parts.filter(Boolean).join("・");
}

export function rideEntryHint(mode: Mode, from: Point, to: Point) {
  const gates = [from, to].filter((p) => parentPlace(p) && p.kind !== "港");
  if (!gates.length) return "";
  if (mode === "car")
    return gates.some((p) => parentPlace(p) === "那覇空港")
      ? "選んだ出入口は歩行者用です。那覇空港の一般車用車寄せは3階・乗降専用です。"
      : "歩行者用の目印です。車の乗降場所は現地でご確認ください。";
  const bridge = gates.find((p) => p.kind === "通路");
  return bridge ? walkLimit(bridge) : "駅や施設の中の移動は含みません。";
}
