import { safe, type School } from "./catalog.ts";
import { bandColors, walkBands, type ReachDisplay } from "./reach.ts";
import { meters, walkEstimate } from "./commute.ts";
import { paceOptions } from "./route-view.ts";
import { icon, options } from "./ui.ts";

export function reachPanel(r: ReachDisplay, s: School) {
  const { minutes, pace, area, status, spot } = r;
  const settings = `分速${pace}m${r.noSteps ? "・階段回避" : ""}`;
  const head = `<header>
   <strong>${icon("walk", 18)}<span>${safe(s.name)}<wbr>への徒歩圏</span></strong>
   <button data-act="reachSettings" class="reach-options" aria-label="徒歩圏の条件と見方　${settings}">${icon("filter", 16)}${settings}</button>
   <button class="icon-button" data-act="endReach" aria-label="徒歩圏を閉じて学校に戻る">${icon("close", 19)}</button>
 </header>`;
  const message =
    status === "loading"
      ? "歩いて来られる道を調べています…"
      : status === "error"
        ? "道路データを読み込めませんでした。"
        : "近くに接続できる道路がありません。";
  if (!area)
    return `<section class="reach-panel">${head}<div class="reach-wait" role="status">${message}${status === "loading" ? "" : status === "error" ? '<button class="light" data-act="reach">再試行</button>' : '<button class="light" data-act="reachEntry">地点を変更</button>'}</div></section>`;
  let farthest = 0;
  for (let i = 5; i < area.segments.length; i += 6)
    farthest = Math.max(farthest, area.segments[i]);
  const short = farthest < minutes * pace - 1;
  const gap =
    area.gap < 0.5
      ? "構内の移動・信号待ちは別"
      : `${r.adjusted ? "指定点" : "代表点"}までの約${meters(area.gap)}・信号待ちは別`;
  return `<section class="reach-panel">${head}
 <div class="reach-bands" role="group" aria-label="色は学校までの道路上の徒歩時間。表示する上限を選択">
   ${walkBands.map((n, i) => `<button data-act="reachLimit" data-id="${n}" style="--band:${bandColors[i]}" aria-label="徒歩${n}分まで表示" aria-pressed="${n === minutes}" class="${n <= minutes ? "included" : ""}"><b>${n}分</b>まで</button>`).join("")}
 </div>
 ${
   spot
     ? `<div class="reach-result">
    <div><b>${safe(spot.name)}</b> ${spot.distance != null ? `<small>${meters(spot.distance)} ・ 徒歩${walkEstimate(spot.distance, pace)}</small>` : ""}</div>
    <button class="primary" data-act="reachRoute">ここからの経路 ${icon("right", 15)}</button>
    <button data-act="clearSpot" class="icon-button" aria-label="選択地点を取り消す">${icon("close", 16)}</button>
 </div>`
     : `<div class="reach-hint" role="status">${short ? "道路のつながりが少ない地点です。" : area.changed ? "校内の道が未接続のため、周辺道路が基準です。" : "色のついた道を押すと経路を確認できます。"}</div>`
 }
 <footer><span>${gap}</span><button data-act="reachEntry">${icon("pin", 14)}地点を変更</button></footer>
 </section>`;
}
export function reachSettings(r: ReachDisplay) {
  return `<div class="reach-help">
 <label>歩く速さ<select id="reachPace">${options([...paceOptions], String(r.pace))}</select></label>
 <label class="check"><input type="checkbox" id="reachNoSteps" ${r.noSteps ? "checked" : ""}>階段を避ける</label>
 <button data-act="applyReach" class="primary full">徒歩圏・通学ルートに反映</button>
 <p class="hint">この画面の通学比較にも同じ条件を使います。設定をほかの人に共有することはありません。</p>
 <h3>色の見方</h3>
 <ul>${walkBands.map((m, i) => `<li><i style="background:${bandColors[i]}"></i> ${i ? walkBands[i - 1] + "分を超えて" : ""}${m}分まで（道路上 ${meters(m * r.pace)}まで）</li>`).join("")}</ul>
 <p>色がついた道路から「着」または紺色の点まで、学校へ向かって歩く目安です。時間ボタンを押すと、選んだ時間までの道をまとめて見られます。道を押して経路を開くと、坂や階段の記録も調べられます。</p>
 ${r.area ? `<p>${r.area.changed ? "校内の独立した道の代わりに、周辺の道路を使っています。" : ""}${r.area.gap < 0.5 ? "校内の移動時間は含みません。" : `道路から${r.adjusted ? "指定点" : "学校の代表点"}まで約${meters(r.area.gap)}の隔たりがあります。この間の通り方や時間は含みません。`}学校が指定する門に合わせて、道路上の地点に変更できます。</p>` : ""}
 <p>信号待ち、坂による歩く速さの変化、敷地内の移動は含みません。地図に未登録の道・階段・通行制限があります。通行の可否や安全性は現地で確認してください。</p>
 ${r.adjusted ? '<button class="light full" data-act="reachReset">学校の代表点に戻す</button>' : ""}
 </div>`;
}
