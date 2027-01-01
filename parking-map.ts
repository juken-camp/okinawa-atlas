import { eligible } from "./nearby.ts";
import { meters, walkingTime } from "./commute.ts";
import { safe } from "./catalog.ts";
import { icon } from "./ui.ts";
import { routeLocation, type Point } from "./explore.ts";
import { areaOf, type DisplayRoute } from "./map-state.ts";
import type { Route } from "./foot.ts";
import type { Planner } from "./route-view.ts";
import { request } from "./session.ts";
import { carDeparture, parkingColors, parkingLeg, parkingOrder } from "./parking-legs.ts";

export type ParkMap = DisplayRoute & {
  parking: { point: Point; around: boolean; back?: boolean };
  legs: [Route, Route];
};

// This is a transient layer over the current map. Keep the active leg
// intact for its gradient profile, directions, route checks and 3D trial.
export async function linkedRoute(p: Planner, query = request): Promise<ParkMap | undefined> {
  const { origin, destination, via, motor, noSteps, pace, car, walk } = p;
  const selected = motor ? car : walk;
  if (!origin || !destination || !via || !selected || selected.length < 1 || selected.path.length < 2)
    return;
  const back = !!p.parkingBack;
  const first = parkingLeg({ ...p, motor: !back })!;
  const last = parkingLeg({ ...p, motor: back })!;
  if (!eligible(first.from, first.to) || !eligible(last.from, last.to)) return;
  const firstSelected = !!motor !== back;
  const missing = firstSelected ? last : first;
  const other = await query({
    from: routeLocation(missing.from),
    to: routeLocation(missing.to),
    mode: motor ? "walk" : "car",
    area: areaOf(via),
    noSteps,
    pace,
  });
  if (
    other.error ||
    !other.route ||
    other.route.length < 1 ||
    other.route.path.length < 2
  )
    return;
  return {
    from: first.from,
    to: last.to,
    parking: { point: via, around: false, back },
    legs: firstSelected ? [selected, other.route] : [other.route, selected],
  };
}

// Keep route arrays in travel order, independent of the tab opened first.
export function legMinutes(map: ParkMap, p: Pick<Planner, "kph" | "pace">) {
  return parkingOrder(map.parking.back).map((mode, i) =>
    mode === "car"
      ? Math.ceil((map.legs[i].length * 60) / ((p.kph ?? 30) * 1000))
      : walkingTime(map.legs[i].length, p.pace),
  );
}

export function previewLeg(map: ParkMap, mode: "car" | "walk") {
  const { point, back } = map.parking;
  const order = parkingOrder(back);
  const i = order[0] === mode ? 0 : 1;
  const from = i === 0 ? map.from : back ? carDeparture(point) : point;
  const to = i === 0 ? point : map.to;
  return { i, order, from, to, route: map.legs[i], color: parkingColors[mode] };
}

export function transferStrip(map: ParkMap, p: Planner) {
  const {
    parking: { point, around, back },
    legs: [first, last],
  } = map;
  const durations = legMinutes(map, p);
  const order = parkingOrder(back);
  const preview = (
    i: 0 | 1,
  ) => `<button data-act="parkPreview" data-key="${order[i]}" style="--leg:${parkingColors[order[i]]}" aria-haspopup="dialog">
    <span>${order[i] === "car" ? "車" : "徒歩"} ${durations[i]}分 <small>${meters(map.legs[i].length)}</small></span>
    <b>${icon("play", 13)}３Ｄで下見</b></button>`;
  const detail = Math.max(...first.gaps, ...last.gaps) >= 5;
  return `<section class="park-strip" aria-label="駐車場経由の全経路">
 <div><span>${icon("parking", 18)} <b>${safe(point.name)}</b></span><strong>計 約${durations[0] + durations[1]}分</strong><button class="icon-button" data-act="parkBack" aria-label="区間の詳細に戻る">${icon("close", 17)}</button></div>
 <div class="park-key">${preview(0)}${icon("right", 15)}${preview(1)}</div>
 <div><small>${detail ? "道路までのずれ・" : ""}駐車時間を除く</small><button class="light" data-act="parkFrame">${icon(around ? "map" : "pick", 16)}${around ? "全体を見る" : "徒歩区間を拡大"}</button></div>
 </section>`;
}
