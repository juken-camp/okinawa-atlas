import { dateJP, todayJST } from "./calendar.ts";
import { safe } from "./catalog.ts";
import { external } from "./ui.ts";
import { busEdition, type BusCheck, type BusService } from "./bus-days.ts";
import type { Trip } from "./transit.ts";

export function busDayInput(value?: string, comparison = false) {
  const today = todayJST();
  const id = comparison ? "compareBusDay" : "busDay";
  return `<div class="bus-day">
    <label for="${id}">乗る日<span>日本時間</span></label>
    <input type="date" id="${id}" min="${today}" value="${safe(value || today)}"
      autocomplete="off" aria-describedby="${id}Help" required>
    <button type="button" data-act="${comparison ? "compareToday" : "busToday"}" class="text-link">今日</button>
    <small id="${id}Help">${comparison
      ? "日付を変えると直通バスを調べます。事業者資料の候補は設定日も印刷されます。"
      : "事業者の資料で便の設定日を調べます。最終便の後も表示されます。時刻や運休は各社でご確認ください。"}</small>
  </div>`;
}

export function busChoice(t: Trip) {
  if (!t.service) return "地図資料　" + t.line;
  return t.line + "　" + t.board + " → " + t.exit;
}

export function busCoverage(check: BusCheck) {
  return check.limitedTo?.length
    ? `この日を含む資料は${safe(check.limitedTo.join("・"))}だけです。` : "";
}

export function busNotice(check?: BusCheck, trip?: Trip, publishedAlternative = false) {
  if (!check) return "";
  // The date and directions here are facts about published stop records.
  // No claim about service now, remaining departures or the actual ride.
  const day = check.state === "invalid" ? "" : dateJP(check.day);
  const message = {
    invalid: "この日付は資料の対象外です。今日以降の日付を選んでください。",
    expired: `この地域の資料は${safe(check.end)}までです。選んだ日の乗降情報は未収録です。`,
    unavailable: "事業者の資料を読み込めませんでした。",
    none: `${day}の設定がある便は、この地域の収録分にはありません。`,
    current: publishedAlternative ? `${day}の事業者資料の候補も選べます。`
      : `${day}の事業者資料では、条件に合う直通候補が見つかりませんでした。`,
  }[check.state];
  const retry = check.state === "unavailable" || check.mapMissing;
  const advisories = check.notices
    .filter(n => trip?.service ? n.id === trip.service.id : n.exclude)
    .map(n => `<span class="bus-bulletin">${safe(n.brand)}　${safe(n.note)}
      ${external(n.url, n.brand + "の案内")}</span>`).join("");
  const yearEnd = check.yearEnd && ["current", "none", "unavailable"].includes(check.state);
  return `<div class="bus-notice${trip?.service ? " published" : ""}">
    ${trip?.service ? `<b>${day}の乗降候補</b>` : message}
    ${busCoverage(check)}
    ${advisories || (yearEnd ? "<span>年末年始の特別運行や運休は事業者にご確認ください。</span>" : "")}
    ${trip && !trip.service ? "<strong>地図資料の候補</strong>日付・運行・乗降制限は未確認です。" : ""}
    ${check.mapMissing ? "<span>地図の路線資料を読み込めませんでした。</span>" : ""}
    ${retry ? '<button type="button" class="text-link" data-act="retry">資料を再取得</button>' : ""}
  </div>`;
}

export function busSource(service: BusService) {
  const link = external(service.url, service.brand + "の案内を確認");
  return `<div class="bus-guides">${link}</div>
    <details class="bus-sources">
      <summary>資料の範囲・出典</summary>
      <p>取得日 ${busEdition}　この事業者の資料は ${safe(service.end)} までです。一部の路線・方向だけを収録しています。臨時の変更や運休は公式案内でご確認ください。</p>
      <p>GTFSオープンデータ（バス）を改変して利用。停留所、路線とその形状、乗降制限、設定日を抽出し、表示名と図上の位置を整理しました。</p>
      <p>${external("https://www.ottop.org/gtfs-opendata", "OTTOP")}・${safe(service.name)}
       （${external("https://creativecommons.org/licenses/by/4.0/deed.ja", "CC BY 4.0")}）。
       ${external("./bus-days/NOTICE.txt", "全提供者と加工内容")}</p>
    </details>`;
}
