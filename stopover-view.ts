import type { Planner } from "./route-view.ts";
import { meters, walkEstimate } from "./commute.ts";
import { motorTime } from "./nearby.ts";
import { measured, segmentStatus, stopTotal } from "./stopover.ts";

const gap = (m: number) => m < 1 ? "1 m未満" : meters(m);

export function stopSummary(p: Planner) {
  const { stop, stopRoutes } = p;
  if (!stop || !stopRoutes || p.busy) return "";
  const total = stopTotal(p);
  const section = (i: 0 | 1) => {
    const leg = stopRoutes[i], route = measured(leg);
    const time = route && (p.motor
      ? motorTime(route.length, p.kph ?? 30)
      : walkEstimate(route.length, p.pace));
    return `<button data-act="stopLeg" data-id="${i}" aria-pressed="${(p.stopIndex ?? 0) === i}">
      <span>${i ? "② 目的地まで" : "① 立ち寄り先まで"}</span>
      ${route ? `<strong>${time}</strong><b>${meters(route.length)}</b>` : `<b>${segmentStatus(leg)}</b>`}</button>`;
  };
  // The two road connections at a stop can be different (e.g. an exit).
  // Collapse only identical displayed distances. Never add these to ETA.
  const gaps = total?.gaps.map(gap);
  const between = gaps && (gaps[1] === gaps[2] ? gaps[1] : gaps[1] + "／" + gaps[2]);
  return `<section class="stop-summary" aria-label="立ち寄りのある経路">
    <div><b>${total ? "２区間の合計　約" + total.minutes + "分" : "合計を計算できません"}</b>
      ${total ? "<span>道路 " + meters(total.length) + "</span>" : ""}</div>
    <p>${total ? "区間も合計も１分単位で切り上げます。滞在・信号待ち・道路外の移動を除きます。" : "区間を選んで地点や道路のつながりをご確認ください。"}</p>
    ${gaps && total?.gaps.some(g => g >= 5) ? `<p${total.important ? ' class="stop-warn"' : ""}>道路までの未計算分<br><span>出発 ${gaps[0]}</span>　<span>立ち寄り${gaps[1] !== gaps[2] ? "（着／発）" : ""} ${between}</span>　<span>到着 ${gaps[3]}</span></p>` : ""}
    ${p.motor && stop.carExit ? "<p>立ち寄り後は駐車場の出口付近から計算します。</p>" : ""}
    <div role="group" aria-label="区間の詳細を切り替え">${section(0)}${section(1)}</div>
  </section>`;
}
