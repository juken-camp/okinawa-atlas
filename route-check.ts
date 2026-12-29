import { safe } from "./catalog.ts";
import { meters } from "./commute.ts";
import type { Point } from "./explore.ts";
import type { Route } from "./foot.ts";
import type { DisplayRoute } from "./map-state.ts";
import { accessCheck, type RoutePart } from "./route-access.ts";
import { icon } from "./ui.ts";

const title = ["出発地", "目的地"];
const gapLabel = (m: number) => (m > 0 && m < 1 ? "1 m未満" : meters(m));

export function gapNotice(route: Route, daily = false) {
  const { visible, important, dominant } = accessCheck(route);
  return visible
    ? `<div class="ride-gaps${important ? " caution" : ""}">
       <b>${important ? icon("alert", 15) : ""}道路までの未計算区間</b>
       <div>${route.gaps.map((m, i) => `<span>${title[i]}　${gapLabel(m)}</span>`).join("")}</div>
       ${important ? `<p>${dominant ? "指定点と道路が離れています。" : ""}道路までのずれは直線での目安です。</p>` : ""}
       ${daily ? `<button data-act="checkEnds">${icon("map", 16)}地図で位置を確認${icon("right", 14)}</button>` : ""}
       </div>`
    : "";
}
export function dailyCheck(route: Route) {
  return gapNotice(route, true);
}
// The full map stays in the main app. No query, home or selected points
// are passed to an external map, history, storage or the player here.
export function routeCheck(
  from: Point,
  to: Point,
  route: Route,
  mode: "walk" | "car",
  daily = false,
) {
  const display: DisplayRoute = { from, to, legs: [route], preview: "all" };
  const panel = document.createElement("section");
  panel.id = "rideReview";
  panel.className = "floating";
  panel.dataset.shield = "";
  panel.setAttribute(
    "aria-label",
    daily ? "経路の両端を確認" : "３Ｄドライブの経路を確認",
  );
  panel.innerHTML = `<div class="review-head">
    <button class="review-back" data-act="cancelPick" aria-label="${daily ? "ルート検索" : "ドライブの設定"}に戻る">${icon("left", 18)}戻る</button>
    <div role="status"></div>
    <button class="review-adjust" data-act="reviewPin" hidden>${icon("edit", 15)}調整</button>
   </div>
   <div class="review-switch" role="group" aria-label="地図で表示する範囲">
     <button data-act="reviewAt" data-id="all">${icon("map", 17)}全体</button>
     <button data-act="reviewAt" data-id="0"><i>発</i>出発地</button>
     <button data-act="reviewAt" data-id="1"><i>着</i>目的地</button>
   </div>`;
  const status = panel.querySelector<HTMLElement>('[role="status"]')!;
  const change = panel.querySelector<HTMLButtonElement>(".review-adjust")!;
  const buttons = panel.querySelectorAll<HTMLButtonElement>(
    ".review-switch button",
  );
  const { important, farther } = accessCheck(route);
  function show(part: RoutePart) {
    display.preview = part;
    panel.hidden = false;
    panel.dataset.part = String(part);
    const all = part === "all";
    change.hidden = all;
    if (all) {
      status.innerHTML = `<b>${mode === "car" ? "車" : "徒歩"}の経路　約${meters(route.length)}</b><small>${important ? title[farther] + "から道路まで " + meters(route.gaps[farther]) : "出発地・目的地を押すと拡大"}</small>`;
    } else {
      const point = part ? to : from;
      const gap = route.gaps[part];
      change.setAttribute("aria-label", title[part] + "の位置を調整");
      status.innerHTML = `<b>${safe(point.name)}</b><small>${gap >= 5 ? '<i class="review-ring"></i>指定点から道路まで ' + meters(gap) : "道路までのずれ " + gapLabel(gap)}</small>`;
    }
    buttons.forEach((b) => {
      const active = b.dataset.id === String(part);
      b.setAttribute("aria-pressed", String(active));
    });
  }
  show("all");
  return { display, panel, show, editing: false };
}
export type RouteCheck = ReturnType<typeof routeCheck>;
