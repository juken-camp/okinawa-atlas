import { safe } from "./catalog.ts";
import { meters } from "./commute.ts";
import { icon } from "./ui.ts";
import { stepLabel, type Step, type StepChoice } from "./route-steps.ts";

export const mapAndSteps = (leg = false) => `<div class="route-choice">
  <button class="light" data-act="journey" aria-label="${leg ? "この区間" : "全経路"}を地図で見る">${icon("map", 18)}${leg ? "区間地図" : "全体地図"}</button>
  <button class="light" data-act="routeSteps">${icon("list", 18)}道順を見る</button>
</div>`;

function direction(s: Step) {
  const start = s.change === "start";
  const path = start
    ? "M12 20V4m-7 7 7-7 7 7"
    : s.change === "back"
      ? "M18 20V9a6 6 0 0 0-12 0v6m-4-4 4 4 4-4"
      : "M6 20v-8a4 4 0 0 1 4-4h10m-5-5 5 5-5 5";
  const transform = start
    ? "rotate(" + s.bearing * 45 + " 12 12)"
    : s.change === "left"
      ? "translate(24,0) scale(-1,1)"
      : "";
  return `<svg aria-hidden="true" class="turn" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path transform="${transform}" d="${path}"/></svg>`;
}

const distance = (m: number) => (m < 1 ? "1 m未満" : meters(m));
export function gapInfo(a: number, b: number, warning = false) {
  const label = (m: number) => (m === 0 ? "0 m" : distance(m));
  return `<p class="route-gaps ${warning && (a > 100 || b > 100) ? "warn" : "hint"}"><span>道路までの未計算区間</span> <span>出発側 ${label(a)} ／ 到着側 ${label(b)}</span></p>`;
}
const caption = (s: Step) =>
  s.road ||
  s.area ||
  (s.start ? "出発から " + meters(s.start) : "出発側の計算地点");

export function stepList(c: StepChoice, noMap: boolean) {
  const { steps, leg: r } = c.review;
  const [a, b] = r.gaps;
  return `<section class="route-steps">
 <div class="trace-intro"><div class="trace-summary">
  <div><strong>${icon(c.motor ? "car" : "walk", 19)}${c.motor ? "車" : "徒歩"}</strong><b>${meters(r.length)}</b><span>${steps.length} 区間</span></div>
  <p>${safe(c.from)}</p><p>${safe(c.to)}</p>
 </div>
 <p class="hint">地図上の曲がり方から推定した目安です。${c.motor ? "交通規制をすべて考慮していないため、運転案内には使えません。" : "現地の歩道や横断場所をご確認ください。"}</p>
 ${a >= 1 || b >= 1 ? gapInfo(a, b, true) : ""}
 </div><div class="trace-details"><div class="trace-key"><b>${noMap ? "進む方向" : "区間を選んで地図で確認"}</b><span>区間距離</span></div>
 <ol>${steps
   .map(
     (
       s,
       i,
     ) => `<li><button data-act="reviewSpan" data-id="${i}" ${noMap ? "disabled" : ""}>
 <span class="turn-sign">${direction(s)}</span><span><b>${stepLabel(s)}</b><small data-step-name>${safe(caption(s))}</small></span>
 <strong>${distance(s.end - s.start)}</strong>${noMap ? "" : icon("right", 16)}</button></li>`,
   )
   .join("")}</ol>
 <div class="trace-goal">${icon("pin", 18)}到着側の計算地点</div>
 <p class="hint">区間内の代表的な通り名や、区間の始めに通る町名を表示します。カーブも曲がり角として表示される場合があります。</p>
 <button class="light full" data-act="close">ルート検索に戻る</button></div>
 </section>`;
}

// The list is immediately usable before map dictionaries finish loading.
// Updating only the sublabels keeps focus and scroll position intact.
export function labelStepRows(list: HTMLElement, c: StepChoice) {
  list.querySelectorAll<HTMLElement>("[data-step-name]").forEach((row, i) => {
    const s = c.review.steps[i];
    if (s) row.textContent = caption(s);
  });
}

export function stepMap(c: StepChoice) {
  const { steps } = c.review;
  const s = steps[c.at];
  const nav = (n: number) =>
    `<button data-act="stepSpan" data-id="${n}" class="icon-button" aria-label="${n < 0 ? "前の区間" : "次の区間"}" ${steps[c.at + n] ? "" : "disabled"}>${icon(n < 0 ? "left" : "right", 18)}</button>`;
  return `<div class="road-card step-card">
 <div role="status">
 <b>${direction(s)}${stepLabel(s)} <span>${distance(s.end - s.start)}</span></b>
 <small>${safe(caption(s))}</small>
 </div>
 <button data-act="endSpan" class="icon-button" aria-label="道順の下見を終了">${icon("close", 18)}</button>
 <footer><button data-act="reviewBack" class="light">${icon("list", 16)}道順一覧</button>${nav(-1)}<span>${c.at + 1} / ${steps.length}</span>${nav(1)}</footer>
 </div>`;
}
