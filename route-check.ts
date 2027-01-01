import { safe } from "./catalog.ts";
import { meters } from "./commute.ts";
import type { LegPins } from "./trip-pins.ts";
import type { Point } from "./explore.ts";
import type { Route } from "./foot.ts";
import type { DisplayRoute } from "./map-state.ts";
import { accessCheck, sameAccess, type RoutePart } from "./route-access.ts";
import { icon } from "./ui.ts";

const title = ["出発地", "目的地"];
const gapLabel = (m: number) => (m > 0 && m < 1 ? "1 m未満" : meters(m));

// Omitted segments are not part of the transport graph. Do not add their
// length, draw a direct leg or offer to play a zero-distance journey.
export function sharedAccessView(
  route: Route,
  source: "outing" | "commute" | "drive" | "noMap",
  reverse = false,
  pins: LegPins = ["from", "to"],
) {
  const drive = source === "drive";
  const commute = source === "commute";
  const canEdit = source !== "noMap";
  const road =
    route.length < 0.01
      ? "道路上の計算地点が同じです"
      : "道路上の経路が1 m未満です";
  const actions = title
    .map((name, i) => {
      const campus = i === (reverse ? 0 : 1);
      const attr = drive
        ? `data-ride="adjust" data-i="${i}"`
        : commute
          ? `data-act="${campus ? "entry" : "pick"}"`
          : `data-act="adjustPoint" data-key="${pins[i]}"`;
      const gap = route.gaps[i];
      const label = pins[i] === "via" ? "駐車場" : pins[i] === "stop" ? "立ち寄り先" : name;
      const point = commute && campus ? "学校の入口" : label;
      const value = gap < 0.05 ? "道路上" : gapLabel(gap);
      const content = `<span>${label}</span><b>${value}</b>`;
      return canEdit
        ? `<button ${attr} aria-label="${point}を地図で調整　${gap < 0.05 ? value : "道路まで約" + value}">${content}${icon("pick", 16)}</button>`
        : `<div>${content}</div>`;
    })
    .join("");
  return `<section class="shared-access">
    <strong>${icon("pin", 18)}${road}</strong>
    <p>所要時間を計算できません。駐車場内の通路などは経路の対象外です。${canEdit ? "入口近くの道路にピンを移してください。" : "別の入口や近くの施設を選んでください。"}</p>
    <small>指定した場所から道路までのずれ（直線）</small>
    <div class="access-pins${drive ? " ride-relocate" : ""}">${actions}</div>
    ${!canEdit || commute ? "" : `<button class="access-review" ${drive ? 'data-ride="review"' : 'data-act="checkEnds"'}>${icon("map", 17)}２地点を地図で確認${icon("right", 15)}</button>`}
  </section>`;
}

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
  const shared = sameAccess(route);
  function show(part: RoutePart) {
    display.preview = part;
    panel.hidden = false;
    panel.dataset.part = String(part);
    const all = part === "all";
    change.hidden = all;
    if (all && shared) {
      status.innerHTML = `<b>${mode === "car" ? "車" : "徒歩"}の経路を計算できません</b><small>発・着は指定点、道は道路上の計算地点</small>`;
    } else if (all) {
      status.innerHTML = `<b>${mode === "car" ? "車" : "徒歩"}の経路　約${meters(route.length)}</b><small>${important ? title[farther] + "から道路まで " + meters(route.gaps[farther]) : "出発地・目的地を押すと拡大"}</small>`;
    } else {
      const point = part ? to : from;
      const gap = route.gaps[part];
      change.setAttribute("aria-label", title[part] + "の位置を調整");
      if (shared)
        status.innerHTML = `<b>${title[part]}　${safe(point.name)}</b><small>${gap < 0.05 ? "道路上の計算地点です" : "道路までのずれ " + gapLabel(gap) + "（直線）"}</small>`;
      else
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
