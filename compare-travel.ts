import { safe, type School } from "./catalog.ts";
import { external, icon } from "./ui.ts";
import { hasBusData } from "./bus-days.ts";
import { busCoverage, busDayInput } from "./bus-days-view.ts";
import type { SchoolBuses } from "./school-bus.ts";
import type { Goal } from "./arrival.ts";
import { walkStart } from "./arrival-view.ts";
import { meters, walkEstimate, walkingTime, type Summary } from "./commute.ts";
import type { Trip } from "./transit.ts";
import type { Travel } from "./route-view.ts";

export type CompareMode = "study" | "travel" | "paper";
export type Transit = Trip["kind"];
export type TravelTable = {
  walks: Map<number, Summary>;
  routes: Record<Transit, Map<number, Trip | null>>;
  buses?: SchoolBuses;
  pending: Set<Transit>;
  pace: number;
  noSteps: boolean;
  area?: number;
  origin?: string;
  goal?: Goal;
  status: string;
};
// Coverage follows the lines with continuous geometry and ordered stops
// in public/bus.bin. Reference stops in P11 do not imply a service.
export function supportsTransit(mode: Transit, area?: number) {
  return area === 0 || (mode === "bus" && area === 1);
}
// Calendar availability does not widen the list of shareable journeys.
export function canCompareTransit(mode: Transit, area?: number) {
  return supportsTransit(mode, area) || (mode === "bus" && hasBusData(area));
}
export const travelLabel = {
  walk: "徒歩",
  rail: "ゆいレール",
  bus: "直通バス",
};
export function compareTravel(
  schools: School[],
  t: TravelTable,
  mode: CompareMode,
) {
  const { pace, noSteps, walks, routes, area, goal, status, buses } = t;
  const here = schools.filter((s) => s.island === area);
  const paper = mode === "paper";
  const panel = mode === "travel";
  const band = (name: string) =>
    `<tr class="band"><th colspan="${schools.length + 1}"><span>${name}</span></th></tr>`;
  const row = (name: string, fn: (s: School) => string) =>
    `<tr><th scope="row">${name}</th>${schools.map((s) => `<td>${fn(s)}</td>`).join("")}</tr>`;
  const has = (mode: Transit) => here.some((s) => routes[mode].has(s.index));
  const any = (mode: Transit) => here.some((s) => routes[mode].get(s.index));
  const eligible = (mode: Transit) =>
    here.length > 0 && canCompareTransit(mode, area);
  const link = (s: School, mode: Travel, value: string) =>
    paper
      ? value
      : `<button data-act="compareRoute" data-id="${s.index}" data-key="${mode}" class="compare-route" aria-label="${safe(s.name)}の${travelLabel[mode]}経路を見る　${safe(value)}">${value} ${icon("right", 14)}</button>`;
  function transitAction(mode: Transit) {
    if (!eligible(mode)) return "";
    const busy = t.pending.has(mode);
    const done = here.every((s) => routes[mode].has(s.index));
    const retry = mode === "bus" && buses && here.some(s => buses.retry(s.index));
    const name = travelLabel[mode];
    return `<button class="light" data-act="${mode === "rail" ? "compareRail" : "compareBus"}" ${busy ? "disabled" : ""} aria-busy="${busy}">${icon(mode, 16)}${name}${busy ? "を確認中" : retry ? "を再取得" : done ? "を見る" : "を調べる"}</button>`;
  }
  const toolbar = paper
    ? ""
    : `<div class="compare-switch">
   <button data-act="studyTab" aria-pressed="${!panel}">${icon("cap", 17)}入試・学科</button>
   <button data-act="${area == null ? "origin" : "travelTab"}" aria-pressed="${panel}">${icon("route", 17)}通学を比較</button>
 </div>${
   panel
     ? `<div class="compare-places">
 <button class="from-place" data-act="origin">${icon("flag", 16)}<span>${safe(t.origin ?? "出発地")}から</span>${icon("edit", 14)}変更</button>
 ${transitAction("rail")}${transitAction("bus")}
 </div>${buses && eligible("bus") ? busDayInput(buses.day, true) : ""}
 ${status ? `<p class="hint" role="status">${safe(status)}</p>` : ""}`
     : ""
 }`;
  if ((!panel && !paper) || area == null)
    return { toolbar, body: "", notes: "" };
  const walk = (s: School) => walks.get(s.index);
  const time = (s: School) => {
    const w = walk(s);
    if (!w)
      return paper
        ? "—"
        : s.island !== area
          ? "対象地域外"
          : status
            ? "—"
            : link(s, "walk", "個別に検索");
    return link(s, "walk", walkEstimate(w.length, pace));
  };
  const settings = `分速${pace}m${noSteps ? "・階段を避ける" : ""}`;
  const walking =
    band("徒歩の目安　" + settings) +
    row("徒歩時間", time) +
    (!paper && goal?.time
      ? row(
          `徒歩で出発<small>${safe(goal.time)}の${goal.early}分前着</small>`,
          (s) => {
            const w = walk(s);
            return w ? "<b>" + walkStart(goal, w.length, pace) + "</b>" : "—";
          },
        )
      : "") +
    (here.some((s) => walk(s)?.adjusted)
      ? row("学校側の位置", (s) =>
          !walk(s) ? "—" : walk(s)?.adjusted ? "指定点" : "代表点",
        )
      : "") +
    row("道路距離", (s) => {
      const w = walk(s);
      return w ? meters(w.length) : "—";
    }) +
    row("登り（推定）", (s) => {
      const w = walk(s);
      return w?.observedGain == null
        ? "—"
        : w.observedGain + " m" + (w.known ? "" : "（一部）");
    }) +
    row("階段の記録", (s) => {
      const w = walk(s);
      return w ? w.flights + "か所" : "—";
    });
  function rides(mode: Transit) {
    if (!has(mode) || (paper && !any(mode))) return "";
    const rail = mode === "rail";
    const trips = routes[mode];
    const title = rail
      ? "ゆいレール＋徒歩（待ち時間別）"
      : "直通バスの前後（乗車・待ち時間別）" + (buses ? "　乗る日 " + safe(buses.day) : "");
    let content = paper ? "" : band(title);
    content += row(
      rail
        ? "ゆいレール<small>徒歩＋乗車</small>"
        : paper
          ? "バス前後の徒歩"
          : "バス前後<small>徒歩の合計</small>",
      (s) => {
        const trip = trips.get(s.index);
        const record = rail ? undefined : buses?.details.get(s.index);
        if (!paper && record && !trip) {
          if (record.manual) return link(s, mode, "地図資料") + "<small>日付未確認</small>";
          if (record.check.state === "unavailable") return "資料を再取得";
          if (record.check.state === "expired") return "資料の対象外";
        }
        if (!trip)
          return paper
            ? "—"
            : s.island !== area
              ? "対象地域外"
              : trip === null
                ? "候補なし"
                : "未確認";
        const [a, , b] = trip.legs;
        const first = walkingTime(a.length, pace),
          last = walkingTime(b.length, pace);
        const total = first + last + (trip.fare?.[1] ?? 0);
        const value = total ? `約${total}分` : "1分未満";
        const source = record ? `<small>${trip.service ? "事業者資料" : "地図・日付未確認"}</small>` : "";
        if (paper) return value + source;
        const onFoot = (n: number) => (n ? n + "分" : "0分");
        return (
          link(s, mode, value) +
          `<small>徒歩 ${onFoot(first)} ＋ ${onFoot(last)}</small>` + source
        );
      },
    );
    if (!paper && any(mode))
      content += row(rail ? "利用する駅" : "直通候補", (s) => {
        const trip = trips.get(s.index);
        if (!trip) return "—";
        const service = rail
          ? ""
          : `<b>${safe(trip.line.split(/[（(]/)[0].trim())}</b>`;
        return `<div class="compare-stops">${service}${safe(trip.board)}<span>↓</span>${safe(trip.exit)}</div>`;
      });
    if (rail && any(mode))
      content += row("通学定期（月）", (s) => {
        const fare = trips.get(s.index)?.fare;
        return fare ? fare[2].toLocaleString("ja-JP") + "円" : "—";
      });
    return content;
  }
  const transit = rides("rail") + rides("bus");
  const busNotes = () => {
    if (!buses || !has("bus")) return "";
    const records = here.flatMap(s => buses.details.get(s.index) ?? []);
    if (!records.length) return "";
    const check = records.find(r => r.check.state !== "unavailable")?.check ?? records[0].check;
    const published = here.some(s => routes.bus.get(s.index)?.service);
    if (paper) return published ? `<p>事業者資料は ${safe(buses.day)} 設定分。運行は要確認。OTTOP・各事業者の公開資料を加工（CC BY 4.0）。https://okinawa-map.jp/bus-days/NOTICE.txt</p>` : "";
    const status = check.state === "expired"
      ? `この地域の資料は ${safe(check.end)} までです。`
      : check.state === "none"
        ? "この地域で収録した便には選択日の設定がありません。"
        : check.yearEnd ? "年末年始の変更も公式案内でご確認ください。" : "";
    const sources = new Map<string,string>();
    for (const s of here) {
      const p = routes.bus.get(s.index)?.service;
      if (p) sources.set(p.id, external(p.url,p.brand));
    }
    const notices = check.notices.filter(n => n.exclude || sources.has(n.id))
      .map(n => `<p>${external(n.url,n.brand)}　${safe(n.note)}</p>`).join("");
    const attribution = published
      ? `<p>${[...sources.values()].join("　")}　${external("./bus-days/NOTICE.txt","OTTOP・各事業者の資料を加工（CC BY 4.0）")}</p>`
      : "";
    return `<p>${status}${busCoverage(check)}事業者資料は指定日の便の設定を確認。地図資料は日付・乗降制限が未確認です。最終便の後も表示されます。</p>${notices}${attribution}`;
  };
  const notes = `<p>徒歩は道路上12kmまで。敷地内・道路までの区間・信号待ちなどは含みません。登りは地表からの推定で、階段の記録には漏れがあります。</p>${transit ? `<p>駅・バス停の前後は徒歩。待ち時間と駅構内の移動${any("bus") ? "、バスの乗車時間" : ""}を除きます。${paper ? "" : "表示できるのは一部の候補です。運行状況は事業者でご確認ください。"}</p>` : ""}${panel && !here.length ? "<p>同じ地域の学校と出発地を選んでください。</p>" : ""}${panel && here.length && !canCompareTransit("bus", area) ? "<p>この地域には直通バスの経路データがありません。学校詳細の「近くの駅・バス停」から時刻表を確認できます。</p>" : ""}`;
  return { toolbar, body: walking + transit, notes: notes + busNotes() };
}
