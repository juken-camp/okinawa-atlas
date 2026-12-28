import { safe } from "./catalog.ts";
import { meters } from "./commute.ts";
import { icon } from "./ui.ts";
import {
  roadBounds,
  sectionLength,
  streetKinds,
  type RoadChoice,
  type ReviewTab,
} from "./road-review.ts";
const titles = { checks: "下見の目印", paths: "道の種類", names: "通り名" };
const color = (n: number) => streetKinds[n].color;
const tabs = ["checks", "paths", "names"] as const;
export function reviewButton(which: number, text = "通り名・歩道・照明を確認") {
  return `<button class="review-button" data-act="review" data-id="${which}">${icon("sign", 18)}<span>${text}</span>${icon("right", 15)}</button>`;
}
export function reviewList(c: RoadChoice, mapFailed: boolean, everyday = false) {
  const { review: r, tab } = c;
  const covered = r.totals
    .map((distance, i) => ({ i, distance }))
    .filter((v) => v.distance > 0)
    .sort((a, b) => b.distance - a.distance);
  const all = covered
    .map(
      ({ i, distance }) =>
        `<div><span><i style="--record:${color(i)}"></i>${streetKinds[i].label}</span><b>${sectionLength(distance)}</b></div>`,
    )
    .join("");
  const segments = covered
    .map(
      ({ i, distance }) =>
        `<i style="width:${(distance / r.length) * 100}%;--record:${color(i)}"></i>`,
    )
    .join("");
  const spots = r.groups[tab];
  const help =
    tab === "names"
      ? "名前が記録された区間です。道の途中で記録が途切れることがあります。"
      : tab === "paths"
        ? "道の種類が変わる順に並んでいます。種類が不明な場所も現地で確認しましょう。"
        : "階段や、歩道なし・照明なし・未舗装などの記録がある区間です。";
  const zero =
    tab === "names"
      ? "この徒歩区間には通り名の記録がありません。"
      : "該当する記録がありません。未登録の箇所もあるため、安全性を示すものではありません。";
  const light = `<p class="light-record"><b>照明の記録</b>　${r.lit ? "あり " + sectionLength(r.lit) + "　" : ""}${r.unlit ? "なし " + sectionLength(r.unlit) + "　" : ""}${r.unlitUnknown > 0.01 ? "不明 " + sectionLength(r.unlitUnknown) : ""}</p>`;
  return `<section class="review">
  <div class="between"><b>${safe(c.title)}</b><span>徒歩区間 ${meters(r.length)}</span></div>
  <div class="road-meter" aria-hidden="true">${segments}</div><div class="road-counts">${all}</div>
  ${light}<p class="hint">OpenStreetMapの登録情報です。「不明」は記録が足りない区間です。実際に通れる幅や明るさは現地で確認してください。</p>
  <div class="road-tabs" role="group" aria-label="下見の内容">${tabs.map((t) => `<button data-act="reviewTab" data-key="${t}" aria-pressed="${tab === t}">${titles[t]} <span>${r.groups[t].length}</span></button>`).join("")}</div>
  <p class="hint">${help}${spots.length ? "距離はこの徒歩区間の始点からの目安です。" : ""}</p>
  <div class="road-rows">${
    spots
      .map(
        (
          s,
          i,
        ) => `<button data-act="reviewSpan" data-id="${i}" ${mapFailed ? "disabled" : ""} aria-label="${safe(s.label)}　${roadBounds(s)}${mapFailed ? "" : "を地図で確認"}">
   <i style="--record:${s.color}"></i><span><b>${safe(s.label)}</b><small>${roadBounds(s)}</small></span><strong>${sectionLength(s.end - s.start)}</strong>${mapFailed ? "" : icon("right", 17)}</button>`,
      )
      .join("") || `<p class="review-empty">${zero}</p>`
  }</div>
  <p class="hint">同じ区間に複数の目印がある場合があります。歩行者用の道にも段差や車両の通行がある場合があります。</p>
  <button class="light full" data-act="close">${everyday ? "ルート検索" : "通学ルート"}に戻る</button>
 </section>`;
}
export function reviewMap(c: RoadChoice) {
  const group = c.review.groups[c.tab],
    s = group[c.at];
  const step = (change: number, caption: string) =>
    `<button data-act="stepSpan" data-id="${change}" class="icon-button" aria-label="${caption}" ${group[c.at + change] ? "" : "disabled"}>${icon(change < 0 ? "left" : "right", 18)}</button>`;
  return `<div class="road-card">
  <div role="status">
   <b><i style="--record:${s.color}"></i>${safe(s.label)}</b>
   <small>始点から ${roadBounds(s)}・${s.end - s.start < 1 ? "" : "約"}${sectionLength(s.end - s.start)}</small>
  </div>
  <button data-act="endSpan" class="icon-button" aria-label="区間の下見を終了">${icon("close", 18)}</button>
  <footer><button data-act="reviewBack" class="light">${icon("list", 16)}一覧に戻る</button>${step(-1, "前の区間")}<span>${c.at + 1} / ${group.length}</span>${step(1, "次の区間")}</footer>
 </div>`;
}
export const validReviewTab = (s: string): s is ReviewTab =>
  tabs.some((t) => s === t);
