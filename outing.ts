import type { StopRoutes } from "./stopover.ts";
import { parkingOrder } from "./parking-legs.ts";
import { legPins, tripPoint, type TripEnd } from "./trip-pins.ts";
import { endpointNote } from "./selected-place.ts";
import { motorTime as carTime } from "./nearby.ts";
export {carTime};
import { mapAndSteps, gapInfo } from "./step-view.ts";
import {sameAccess} from "./route-access.ts";
import { dailyCheck, sharedAccessView } from "./route-check.ts";
import { sourceLandmark, walkingPoint, type Point } from "./explore.ts";
import { hasChoices, parentPlace, walkLimit } from "./passenger-access.ts";
import type { Route } from "./foot.ts";
import type { Planner } from "./route-view.ts";
import { areaOf } from "./map-state.ts";
import { safe } from "./catalog.ts";
import { external, icon, options } from "./ui.ts";
import { nahaCarHint, nahaRoadGuide } from "./airport-car.ts";
import { meters, separation } from "./commute.ts";
import { busDayInput } from "./bus-days-view.ts";
import type { BusCheck } from "./bus-days.ts";

export type OutingFields = {
  daily?: boolean;
  destination?: Point;
  via?: Point;
  parkingBack?: boolean;
  stop?: Point;
  stopIndex?: 0 | 1;
  stopRoutes?: StopRoutes;
  motor?: boolean;
  car?: Route;
  kph?: number;
  busDay?: string;
  busCheck?: BusCheck;
};

export const switchRoutes = (daily: boolean) =>
  `<div class="purpose" role="group" aria-label="ルートの種類">
    <button data-act="outing" aria-pressed="${daily}">${icon("pin", 16)}場所から場所</button>
    <button data-act="schoolTrip" aria-pressed="${!daily}">${icon("school", 16)}高校への通学</button>
  </div>`;

export function routeProblem(from: Point, to: Point) {
  if (areaOf(from) < 0 || areaOf(to) < 0 || areaOf(from) !== areaOf(to))
    return "地域をまたぐ経路や船・飛行機には対応していません。同じ島の２地点を選んでください。";
  if (separation(from, to) < 2)
    return "２地点が近すぎます。出発地か目的地を変更してください。";
  return "";
}

function endpoint(end: TripEnd, p?: Point) {
  const label = end === "from" ? "出発地" : end === "stop" ? "立ち寄り先" : "目的地";
  const detail = endpointNote(p, end);
  return `<div class="every-end ${end}">
    <button data-act="choosePoint" data-key="${end}"${detail.describe} aria-label="${label}を選ぶ${p ? "　" + safe(p.name) + (p.byAddress ? "（施設の代表点）" : "") : ""}">
      <span class="every-dot"></span>
      <span>${p ? `<small>${label}　${safe(p.kind)}${p.byAddress ? "・代表点" : ""}</small>${safe(p.name)}${detail.html}` : label + "を検索"}</span>
      ${icon(p ? "edit" : "search", 17)}
    </button>
    <button data-act="adjustPoint" data-key="${end}" aria-label="${label}を地図で指定" title="${label}を地図で指定">${icon("pick", 18)}</button>
  </div>`;
}

function entryChoice(end: TripEnd, p?: Point) {
  const label = end === "from" ? "出発側" : end === "stop" ? "立ち寄り先" : "到着側";
  if (p?.kind === "空港" && p.name === "下地島空港")
    return `<button class="text-link" data-act="choosePoint" data-key="${end}"
      data-query="みやこ下地島空港 バス停" aria-haspopup="dialog" aria-label="${label}の旅客棟付近のバス停を選ぶ　下地島空港">
      ${icon("search", 15)}${label}の旅客棟付近</button>`;
  const name = p && (parentPlace(p) ?? sourceLandmark(p)?.name);
  if (!name || !hasChoices(name)) return "";
  return `<button class="text-link" data-act="choosePoint" data-key="${end}"
    data-query="${safe(name)} 出入口" aria-haspopup="dialog" aria-label="${label}の出入口を選ぶ　${safe(name)}">
    ${icon("search", 15)}${label}の出入口</button>`;
}

export function entryAdvice(p: Planner) {
  const points = legPins(p).map(key => tripPoint(p, key))
    .filter((point): point is Point => !!point);
  if (p.motor) {
    const airport = nahaCarHint(points);
    if (airport)
      return `<p class="entry-note">${safe(airport)} ${external(...nahaRoadGuide)}</p>`;
    if (points.some(point => parentPlace(point) && point.kind !== "港"))
      return '<p class="entry-note">歩行者用の目印です。車の乗降や駐車ができる場所は現地でご確認ください。</p>';
    return "";
  }
  if (p.mode !== "walk") return "";
  const gates = points.map(walkingPoint).filter(point => parentPlace(point) && point.kind !== "港");
  if (!gates.length) return "";
  const bridge = gates.find(point => point.kind === "通路");
  const link = points.some(point => sourceLandmark(point)?.name === "那覇空港") &&
    gates.some(point => parentPlace(point) === "那覇空港駅");
  return `<p class="entry-note">徒歩の発着点は${gates.map(point => "「" + safe(point.name) + "」").join("と")}です。${bridge ? walkLimit(bridge) : "駅や施設の中の移動は含みません。"}${link ? "空港側は連絡通路に近い2階3番出入口も選べます。" : ""}</p>`;
}

const modes = [
  ["walk", "徒歩"],
  ["car", "車"],
  ["bus", "バス"],
  ["rail", "ゆいレール"],
] as const;
export function discovery() {
  const categories = (labels:string[]) => labels.map(label => `<button data-act="nearPlaces" data-key="${label}">${label}</button>`).join("");
  return `<div class="find-types" aria-label="ジャンルで検索">${categories(["コンビニ", "トイレ", "自販機", "カフェ", "飲食店", "ビーチ", "観光", "宿泊", "駐車場", "レンタカー", "駅", "バス停", "空港", "港", "病院"])}</div>
    <details class="amenity-more"><summary>ほかの設備を探す</summary>
      <div class="find-types">${categories(["車いす対応トイレ","乳幼児用設備 トイレ","公営駐車場","車いす用 駐車場","ベンチ","水飲み場","ATM","郵便ポスト"])}</div>
      <p class="hint">書かれている設備は資料作成時のものです。最新の利用状況や、段差のない経路は現地でご確認ください。</p>
    </details>`;
}

function viaControls(p:Planner){
 const {via,origin,destination,motor}=p
 if(!via||!origin||!destination)return ""
 const order=parkingOrder(p.parkingBack)
 const tab=(i:0|1)=>{
   const mode=order[i],active=(mode==="car")===!!motor
   return `<button data-act="parkLeg" data-key="${mode}" aria-pressed="${active}">${icon(mode,18)}${i===0?"①":"②"} ${mode==="car"?"車":"徒歩"}で${i===0?"駐車場":"目的地"}へ</button>`
 }
 return `<section class="park-transfer" aria-label="駐車場で区間を切り替え">
 <div class="via-heading">${icon("parking",21)}<b>${safe(via.name)}</b><button data-act="adjustPoint" data-key="via" class="icon-button" aria-label="駐車場を地図で調整" title="駐車場を地図で調整">${icon("pick",18)}</button></div>
 ${p.parkingBack&&via.carExit?`<p>車は駐車場の出口付近から計算します。場内の移動は含みません。</p>`:""}
 ${via.amenity?`<p>${safe(via.amenity)}</p>`:""}
 <div class="park-tabs">
  ${tab(0)}${tab(1)}
 </div>
 <button class="park-combine" data-act="parkMap">${icon("map",18)}車と徒歩を１枚の地図で見る</button>
 <div class="via-actions"><button data-act="parking">ほかの駐車場</button><button data-act="parkDirect">駐車場を外す</button></div>
 </section>`
}
export function parkButton(p:Planner){
 return p.origin && p.destination && !p.via && !p.stop && p.motor && p.destination.kind!=="駐車場" && !routeProblem(p.origin,p.destination)
 ? `<button type="button" class="park-trigger" data-act="parking">${icon("parking",20)}駐車場と徒歩時間を比較 ${icon("right",17)}</button>`:""
}

export function outingPage(
  p: Planner,
  home: Point | undefined,
  settings: string,
  result: string,
) {
  const { origin, destination, motor } = p;
  const ready = !!(origin && destination);
  const mode = motor ? "car" : p.mode;
  // A parking itinerary has one pedestrian endpoint even in its car tab.
  const from = origin && (p.via ? p.parkingBack : mode === "walk") ? walkingPoint(origin) : origin;
  const to = destination && (p.via ? !p.parkingBack : mode === "walk") ? walkingPoint(destination) : destination;
  const choices = p.via ? "" : entryChoice("from", origin) + entryChoice("stop", p.stop) + entryChoice("to", destination);
  const add = ready && !p.via && !p.stop && (mode === "car" || mode === "walk");
  const stop = p.stop && (mode === "walk" ? walkingPoint(p.stop) : p.stop);
  const available = modes.filter(([key]) => !stop || key === "walk" || key === "car");
  return `<div class="section-head outing-head"><button class="quiet" data-act="back">${icon("left", 18)}戻る</button><h2>ルート検索</h2>
    <div class="inline">
      <button class="light" data-act="meeting" aria-label="待ち合わせ場所を共有" aria-haspopup="dialog">${icon("share", 16)}待ち合わせ</button>
      <button class="icon-button" data-act="travelHelp" aria-label="経路の計算方法">${icon("help")}</button>
    </div></div>
  <div class="scroll planner outings">
    ${switchRoutes(true)}
    <div class="every-pair">
      <div>${endpoint("from", from)}${stop ? endpoint("stop", stop) : ""}${endpoint("to", to)}</div>
      <span class="pair-tools">
        <button data-act="swapPoints" class="swap" aria-label="出発地と目的地を入れ替える" ${origin || destination ? "" : "disabled"}>${icon("swap", 19)}</button>
        ${add ? `<button class="stop-add" data-act="choosePoint" data-key="stop" aria-label="立ち寄り先を追加" aria-haspopup="dialog">${icon("plus", 16)}立ち寄り</button>` : ""}
      </span>
    </div>
    <div class="outing-shortcuts">
      <button data-act="outingGPS">${icon("gps", 15)}現在地から</button>
      ${home ? `<button data-act="outingHome">${icon("home", 15)}自宅から</button>` : ""}
      <button data-act="book">${icon("bookmark",15)}場所の保存</button>
      ${origin || destination ? `<button data-act="resetPoints">${icon("reset", 14)}クリア</button>` : ""}
    </div>
    ${choices ? `<div class="entry-choices">${choices}</div>` : ""}
    ${p.via?viaControls(p):`<div class="mode-tabs places-modes">${available.map(([key, label]) => `<button data-act="transport" data-key="${key}" aria-pressed="${key === mode}">${icon(key, 18)}${label}</button>`).join("")}${stop ? `<button data-act="dropStop">${icon("close", 17)}立ち寄りを外す</button>` : ""}</div>`}
    ${
      motor
        ? `<label class="car-speed">計算に使う平均速度<select id="carSpeed">${options(
            [20, 30, 40, 50].map((k) => [String(k), k + " km/h"] as const),
            String(p.kph ?? 30),
          )}</select></label>`
        : settings
    }
    ${mode === "bus" ? busDayInput(p.busDay) : ""}
    <div id="travelResult" aria-live="polite">${
      ready
        ? result
        : `<div class="outing-invite">
      ${origin || destination ? `<button class="light full" data-act="previewPlace">${icon("map", 17)}${destination ? "目的地" : "出発地"}を地図で見る</button>` : ""}
      <button data-act="choosePoint" data-key="${destination ? "from" : "to"}" class="primary full">${icon("search", 18)}${destination ? "出発地" : "目的地"}を住所・施設名で探す</button>
      ${destination ? "" : `<h3>${origin ? "出発地の近くで探す" : "ジャンルから探す"}</h3>${discovery()}`}
      <p class="hint">２地点を選ぶと、自動で経路を計算します。地図のピンで入口付近に調整できます。</p></div>`
    }</div>
    <button class="text-link" data-act="travelHelp">${icon("info", 15)}計算範囲・注意点</button>
  </div>`;
}

export function carResult(p: Planner) {
  const r = p.car;
  if (r && sameAccess(r)) return sharedAccessView(r,"outing",false,legPins(p))+entryAdvice(p)+parkButton(p);
  if (!r || r.length < 1 || r.path.length < 2)
    return `<div class="blank">${icon("sign", 30)}
  <h3>車でつながる経路が見つかりません</h3>
  <p>施設の出入口に近い車道へピンを移すか、徒歩でお試しください。</p></div>${entryAdvice(p)}${parkButton(p)}`;
  const [a, b] = r.gaps, notice=dailyCheck(r);
  return `<div class="walk-top"><div><small>車の目安</small><b>${carTime(r.length, p.kph ?? 30)}</b></div>
    <div><small>道路距離</small><b>${meters(r.length)}</b></div>
    <div><small>平均速度</small><b>${p.kph ?? 30} km/h</b></div></div>
    ${entryAdvice(p)}${parkButton(p)}
    ${notice}
    ${mapAndSteps(!!(p.via || p.stop))}
    <button class="route-drive" data-act="drive" data-key="route">${icon("car", 19)}この道を３Ｄドライブ<small>試験版</small>${icon("right", 16)}</button>
    ${notice?"":gapInfo(a,b)}
    <p class="hint">下見用の概算です。渋滞・信号待ち・通行規制の一部は反映されません。実際の運転案内には使えません。</p>`;
}
