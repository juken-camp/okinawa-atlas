import { safe } from "./catalog.ts";
import { meters } from "./commute.ts";
import type { Route } from "./foot.ts";
import type { DisplayRoute, StopMarks } from "./map-state.ts";
import type { Planner } from "./route-view.ts";
import { canStop, measured, outingLeg, stopTotal } from "./stopover.ts";
import { stopLines, stopPins } from "./stopover-svg.ts";
import { icon } from "./ui.ts";

export type WholeRoute = DisplayRoute & { stopover: StopMarks; legs: [Route, Route] };

// Reuse the two independent, directed paths. The active single section,
// its slope profile, instructions and the 3D preview stay untouched.
export function wholeRoute(p: Planner): WholeRoute | undefined {
  if (!p.daily || p.busy || !p.stop || !canStop(p) || !p.stopRoutes) return;
  const [first, last] = p.stopRoutes.map(measured);
  if (!first || !last) return;
  const a = outingLeg(p, 0)!, b = outingLeg(p, 1)!;
  return {
    from: a.from, to: b.to, stopover: { point: a.to, depart: b.from },
    legs: [first, last],
  };
}

export function stopMapButton(p: Planner) {
  return wholeRoute(p) ? `<button type="button" class="whole-open" data-act="stopMap">
    ${icon("map", 17)}２区間を１枚の地図で見る</button>` : "";
}

export function wholeStrip(map: WholeRoute, p: Planner) {
  const total = stopTotal(p)!;
  const name = [map.from, map.stopover.point, map.to].map(point => safe(point.name));
  const pin = (i: number) => `<span title="${name[i]}"><i style="background:${stopPins[i]}">${["発","寄","着"][i]}</i><b>${name[i]}</b></span>`;
  const detail = (i: 0 | 1) => `<button type="button" data-act="stopPart" data-id="${i}"
      aria-label="${i+1}区間目　${name[i]}から${name[i+1]}　${meters(map.legs[i].length)}の詳細へ">
    <span style="--ink:${stopLines[i]}">${i ? "② 目的地へ" : "① 立ち寄り先へ"}</span>
    <b>${meters(map.legs[i].length)} ${icon("right", 13)}</b></button>`;
  return `<section class="whole-route" aria-label="立ち寄りを含む全体図">
    <div><strong>${p.motor ? "車" : "徒歩"}　約${total.minutes}分</strong><span>道路 ${meters(total.length)}</span>
      <button type="button" class="icon-button" data-act="stopBack" aria-label="選択中の区間に戻る">${icon("close",18)}</button></div>
    <div>${pin(0)}${pin(1)}${pin(2)}</div>
    <div>${detail(0)}${detail(1)}</div>
    <small>白丸は経路の端。道路までの移動や滞在は含みません。</small>
  </section>`;
}
