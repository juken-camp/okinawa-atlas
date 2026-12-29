import { meters, walkingTime } from "./commute.ts";
import { safe } from "./catalog.ts";
import { icon } from "./ui.ts";
import { routeLocation, type Point } from "./explore.ts";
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
    to = destination;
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

export function transferStrip(map: ParkMap, p: Planner) {
  const {
    parking: { point, around },
    legs: [drive, foot],
  } = map;
  const car = Math.ceil((drive.length * 60) / ((p.kph ?? 30) * 1000)),
    walk = walkingTime(foot.length, p.pace);
  const detail = Math.max(...drive.gaps, ...foot.gaps) >= 5;
  return `<section class="park-strip" aria-label="駐車場経由の全経路">
 <div><span>${icon("parking", 18)} <b>${safe(point.name)}</b></span><strong>計 約${car + walk}分</strong><button class="icon-button" data-act="parkBack" aria-label="区間の詳細に戻る">${icon("close", 17)}</button></div>
 <div class="park-key"><span style="--leg:${parkingColors[0]}">車 ${car}分 <small>${meters(drive.length)}</small></span>${icon("right", 15)}<span style="--leg:${parkingColors[1]}">徒歩 ${walk}分 <small>${meters(foot.length)}</small></span></div>
 <div><small>${detail ? "道路までのずれ・" : ""}駐車時間を除く</small><button class="light" data-act="parkFrame">${icon(around ? "map" : "pick", 16)}${around ? "全体を見る" : "徒歩区間を拡大"}</button></div>
 </section>`;
}
