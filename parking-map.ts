import { meters, walkingTime } from "./commute.ts";
import { safe } from "./catalog.ts";
import { icon } from "./ui.ts";
import { routeLocation, walkingPoint, type Point } from "./explore.ts";
import { areaOf, type DisplayRoute } from "./map-state.ts";
import type { Route } from "./foot.ts";
import type { Planner } from "./route-view.ts";
import { request } from "./session.ts";
import { carDeparture, parkingColors } from "./parking-legs.ts";

export type ParkMap = DisplayRoute & {
  parking: { point: Point; around: boolean };
  legs: [Route, Route];
};

// This is a transient layer over the current map. Keep the active leg
// intact for its gradient profile, directions, route checks and 3D trial.
export async function linkedRoute(p: Planner): Promise<ParkMap | undefined> {
  const { origin, destination, via, motor, noSteps, pace, car, walk } = p;
  const selected = motor ? car : walk;
  if (!origin || !destination || !via || !selected || selected.length < 1)
    return;
  const from = carDeparture(origin),
    to = walkingPoint(destination);
  const other = await request({
    from: routeLocation(motor ? via : from),
    to: routeLocation(motor ? to : via),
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
    from,
    to,
    parking: { point: via, around: false },
    legs: motor ? [selected, other.route] : [other.route, selected],
  };
}

// Both the joint map and the two 3D previews use the same route and pace.
export function legMinutes(map: ParkMap, p: Pick<Planner, "kph" | "pace">) {
  return [
    Math.ceil((map.legs[0].length * 60) / ((p.kph ?? 30) * 1000)),
    walkingTime(map.legs[1].length, p.pace),
  ] as const;
}

export function transferStrip(map: ParkMap, p: Planner) {
  const {
    parking: { point, around },
    legs: [drive, foot],
  } = map;
  const [car, walk] = legMinutes(map, p);
  const preview = (
    i: 0 | 1,
  ) => `<button data-act="parkPreview" data-key="${i === 0 ? "car" : "walk"}" style="--leg:${parkingColors[i]}" aria-haspopup="dialog">
    <span>${i === 0 ? "車" : "徒歩"} ${i === 0 ? car : walk}分 <small>${meters(map.legs[i].length)}</small></span>
    <b>${icon("play", 13)}３Ｄで下見</b></button>`;
  const detail = Math.max(...drive.gaps, ...foot.gaps) >= 5;
  return `<section class="park-strip" aria-label="駐車場経由の全経路">
 <div><span>${icon("parking", 18)} <b>${safe(point.name)}</b></span><strong>計 約${car + walk}分</strong><button class="icon-button" data-act="parkBack" aria-label="区間の詳細に戻る">${icon("close", 17)}</button></div>
 <div class="park-key">${preview(0)}${icon("right", 15)}${preview(1)}</div>
 <div><small>${detail ? "道路までのずれ・" : ""}駐車時間を除く</small><button class="light" data-act="parkFrame">${icon(around ? "map" : "pick", 16)}${around ? "全体を見る" : "徒歩区間を拡大"}</button></div>
 </section>`;
}
