import { watchPaint } from "./start-clock.ts";
import { rideEntryHint, rideGapLine, ridePoints, rideRepresentative, stationGoal } from "./ride-access.ts";
import {legMinutes, previewLeg, type ParkMap} from "../parking-map.ts";
import "./launcher.css";
import { placeDistrict, type Point, routeLocation as coordinate } from "../explore.ts";
import { searchAt } from "../place-search.ts";
import { placeTimes } from "../nearby-view.ts";
import { placeHint } from "../place-hints.ts";
import { endpointNote } from "../selected-place.ts";
import { officeCaption } from "../office-caption.ts";
import { addressCaption } from "../address-search.ts";
import { areaOf } from "../map-state.ts";
import { request, savedPlaces } from "../session.ts";
import { bookmarked, findSaved } from "../place-book.ts";
import { attachPlaces, searchGuide } from "../place-library.ts";
import { external, icon, options } from "../ui.ts";
import { nahaAirport, nahaRoadGuide } from "../airport-car.ts";
import { meters, separation, walkEstimate } from "../commute.ts";
import { motorTime } from "../nearby.ts";
import { safe } from "../catalog.ts";
import { sameAccess } from "../route-access.ts";
import { gapNotice, routeCheck, sharedAccessView, type RouteCheck } from "../route-check.ts";
import { areas, samples } from "./samples.ts";
import pilot from "./kokusai-route.json";
import type { Route } from "../foot.ts";
import { busJourney } from "../bus-journey.ts";
import { nextParkingMode, type Mode, type Ride } from "./state.ts";

type End = 0 | 1;
function checkSummary(route: Route, mode: Mode, input: Launch) {
  // Use the same access points and speed as the list. Playback acceleration
  // never changes an estimate, and a shared road point has no travel time.
  const kph = input.carKph ?? 30;
  const car = mode === "car";
  const duration = car ? motorTime(route.length, kph) : walkEstimate(route.length, input.pace);
  const basis = car ? "平均" + kph + " km/h" : "分速" + input.pace + " m";
  const map = input.pin
    ? `<button data-ride="review">${icon("map", 17)}地図で確認</button>`
    : "";
  const note=gapNotice(route);
  return `<div class="ride-route-distance"><div class="ride-measure">
    <strong>${car ? "車" : "徒歩"}　約${meters(route.length)}</strong>
    <span><b>${duration}</b>　${basis}の目安</span>
  </div>${map}</div>${note}`;
}

export type Launch = {
  from?: Point;
  to?: Point;
  home?: Point;
  mode?: Mode;
  walk?: Route;
  car?: Route;
  carKph?: number;
  parking?: ParkMap;
  pace: number;
  noSteps: boolean;
  onDismiss?: () => void;
  pin?: (
    end: End, at: Point | undefined,
    done: (p?: Point, end?: End) => void,
    review?: RouteCheck,
  ) => void;
};
const label = { car: "車", walk: "徒歩" };
const title = ["出発地", "目的地"];
const box = (id: string) => document.getElementById(id)!;
const preview: Ride = {
  mode: "car",
  name: "国際通り",
  area: 0,
  pilot: true,
  to: pilot[pilot.length - 1],
  route: { path: pilot, length: 500, gaps: [0, 0] },
};
const modes: Mode[] = ["car", "walk"];
const pointName = (p: Point) => safe(p.name);
const same = (a: Point, b: Point) => a.lat === b.lat && a.lon === b.lon;

// A route exists in memory only. There is no address, coordinate or
// origin in the URL, history, analytics event or local storage.
export function launch(input: Launch) {
  const dialog = document.createElement("dialog");
  dialog.className = "drive-dialog";
  dialog.id = "driveDialog";
  dialog.setAttribute("aria-labelledby", "rideTitle");
  document.body.append(dialog);
  const controller = new AbortController();
  const { signal } = controller;
  let mode = input.mode ?? "car";
  const ends: [Point | undefined, Point | undefined] = [input.from, input.to];
  const points = () => ridePoints(mode, ends, input);
  let custom = !!(input.from || input.to);
  let prepared: Ride | undefined;
  let reviewOnly: Route | undefined;
  let choosing: End | undefined;
  let choices: Point[] = [];
  let task = 0,
    finished = false,
    searching = false;
  let worker: Worker | undefined,
    deadline = 0;
  let cancelPlayback: (() => void) | undefined;

  function cancelTask() {
    task++;
    if (worker) {
      worker.terminate();
      worker = undefined;
    }
    clearTimeout(deadline);
  }
  function finish() {
    if (finished) return;
    finished = true;
    cancelTask();
    cancelPlayback?.();
    controller.abort();
    dialog.close();
    dialog.remove();
    if (location.hash === "#drive")
      history.replaceState(
        history.state,
        "",
        location.pathname + location.search,
      );
    input.onDismiss?.();
  }
  function back() {
    if (cancelPlayback) {
      cancelPlayback();
      return;
    }
    if (choosing !== undefined) {
      render();
      return;
    }
    finish();
  }
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    back();
  });
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) {
      const { x, y } = e as MouseEvent;
      const rect = dialog.getBoundingClientRect();
      if (x < rect.left || y < rect.top || x > rect.right || y > rect.bottom)
        back();
    }
  });
  function level(name: string, html: string, sub = false) {
    dialog.innerHTML = `<div class="dialog-top">
    ${sub ? `<button class="icon-button" data-ride="back" aria-label="戻る">${icon("left")}</button>` : ""}
    <h2 id="rideTitle" tabindex="-1">${name} <small>試験版</small></h2>
    <button class="icon-button" data-ride="close" aria-label="ドライブを閉じる">${icon("close")}</button>
   </div>${html}`;
    if (!dialog.open) dialog.showModal();
    box("rideTitle").focus({ preventScroll: true });
  }
  function startControls() {
    const action = input.parking
      ? input.parking.parking.back
        ? mode === "walk" ? "徒歩で駐車場へ" : "目的地までドライブ"
        : mode === "car" ? "駐車場までドライブ" : "徒歩で目的地へ"
      : !custom ? "国際通りを体験する" : mode === "car" ? "ドライブを始める" : "徒歩で出発する";
    return `<div class="ride-caution">${icon("alert", 18)}<div><b>試験版です。運転案内には使えません。</b><p>地図データから再現した３Ｄ映像です。街並みや信号、交通規制は実際と異なります。運転中の操作・閲覧はおやめください。</p></div></div>
    <button class="ride-start primary" data-ride="start" disabled>${icon("play", 18)}<span>${action}</span></button>
    <p class="ride-fine">開始時に３Ｄデータを読み込みます。通信量や端末の発熱にご注意ください。</p>
    <div id="rideMessage" role="status"></div>`;
  }
  // The two legs may follow completely different one-way / walking networks.
  // Only post the selected route, never a stitched line through the car park.
  function parkingPreview(map: ParkMap) {
    const { i, order, from, to, route, color } = previewLeg(map, mode);
    const minutes = legMinutes(map,{pace:input.pace,kph:input.carKph});
    const pace = mode === "car" ? "時速" + (input.carKph ?? 30) + " km" : "分速" + input.pace + " m";
    level("区間の３Ｄ下見",`<div class="dialog-body ride-parking" style="--leg:${color}">
      <div class="ride-modes">${order.map((m,n) => `<button data-ride="${m}" aria-pressed="${m === mode}">${icon(m, 18)}${label[m]} 約${minutes[n]}分</button>`).join("")}</div>
      <div id="rideSummary" role="status">
        <div class="ride-stops">
          <div><small>${i===0?'出発地':map.parking.back&&map.parking.point.carExit?'駐車場の出口付近':'駐車場'}</small><b>${pointName(from)}${endpointNote(from).html}</b></div>
          <div><small>${i===0?'駐車場':'目的地'}</small><b>${pointName(to)}${endpointNote(to).html}</b></div>
        </div>
        <div class="ride-route-distance"><strong>${label[mode]}　${meters(route.length)}</strong><b>${pace}で約${minutes[i]}分</b></div>
        ${gapNotice(route)}
        ${input.noSteps && mode === "walk" ? "<span>記録のある階段を避ける設定</span>" : ""}
      </div>
      <p class="ride-fine">${i===0?`到着後は「${label[order[1]]}区間へ」で続きも見られます。`:''}駐車時間や場内の移動、信号待ちは含みません。</p>
      <div class="ride-launch">${startControls()}</div>
    </div>`);
    prepared = {
      mode, route, area: areaOf(from), to: coordinate(to), name: to.name,
      noSteps: input.noSteps, walkPace: input.pace, carKph: input.carKph,
      ...(i === 0 ? mode === "car" ? { parkingAhead: true } : { pickupAhead: true } : {}),
    };
    arm(true);
  }
  function render() {
    if (finished) return;
    cancelTask();
    choosing = undefined;
    if (input.parking) return parkingPreview(input.parking);
    const { from, to } = points();
    const notes = [endpointNote(from, "ride-from"), endpointNote(to, "ride-to")];
    level(
      "３Ｄドライブ",
      `<div class="dialog-body">
    <div class="ride-tabs">${[
      ["おすすめコース", "sample"],
      ["場所を選ぶ", "custom"],
    ]
      .map(
        ([name, key], i) =>
          `<button data-ride="${key}" aria-pressed="${custom === !!i}">${name}</button>`,
      )
      .join("")}</div>
    ${
      custom
        ? `<div class="ride-points"><div>${[from, to].map((p, i) => `<button data-ride="point" data-i="${i}"${notes[i].describe}><span>${title[i]}${rideRepresentative(p) ? "<br>代表点" : ""}</span><b${p && /\s/u.test(p.name) ? ' class="ride-phrases"' : ""}>${p ? pointName(p) : "地名・施設・高校を選ぶ"}${notes[i].html}</b>${icon("right", 17)}</button>`).join("")}</div><button class="icon-button" data-ride="swap" aria-label="出発地と目的地を入れ替える">${icon("swap")}</button></div>
    <div class="ride-modes">${modes.map((m) => `<button data-ride="${m}" aria-pressed="${m === mode}">${icon(m, 18)}${label[m]}</button>`).join("")}</div>
    <div id="rideSummary" role="status"></div>`
        : `<div class="ride-banner"><span>那覇市　約500 m</span><strong>国際通りを走ろう</strong><span>建物の形・壁面写真を一部使用した３Ｄ映像</span></div>`
    }
    ${startControls()}
    ${custom ? '<div id="rideTransit"></div>' : ""}
    ${
      custom
        ? `<details class="ride-notes"><summary>${icon("info", 18)}経路・時間の見方${icon("down", 16)}</summary><p>出発地・目的地から道路までの移動、信号待ちや渋滞は含みません。車は一方通行など一部の規制のみを考慮します。</p><p>場所は端末内で処理します。位置の取得・保存は地図での設定に従います。指定した２地点をリンクに含めることはありません。</p></details>`
        : `<h3>ほかの街へ</h3><div class="ride-samples">${samples.map(([a, b], i) => `<button data-ride="example" data-i="${i}"><span>${areas[i]}</span><b>${pointName(a)} → ${pointName(b)}</b>${icon("right", 17)}</button>`).join("")}</div>`
    }
   </div>`,
    );
    void resolve();
  }
  const arm = (ready: boolean) => {
    const button = dialog.querySelector<HTMLButtonElement>(
      '[data-ride="start"]',
    );
    if (button) button.disabled = !ready;
  };
  function message(text: string) {
    const status = dialog.querySelector<HTMLElement>("#rideMessage");
    if (status) {
      status.textContent = text;
      if (text) status.scrollIntoView({ block: "nearest" });
    }
  }
  function computeCar(area: number, from: Point, to: Point) {
    return new Promise<Route | null>((yes, no) => {
      const job = (worker = new Worker(
        new URL("./switch.worker.ts", import.meta.url),
        { type: "module" },
      ));
      const end = () => {
        job.terminate();
        if (worker === job) worker = undefined;
        clearTimeout(deadline);
      };
      job.onerror = job.onmessageerror = () => {
        end();
        no(Error("road worker"));
      };
      job.onmessage = ({ data }) => {
        end();
        if (data.error) no(Error("road file"));
        else yes(data.route);
      };
      deadline = window.setTimeout(() => {
        end();
        no(Error("timeout"));
      }, 25000);
      job.postMessage({
        area,
        from: coordinate(from),
        to: coordinate(to),
        car: true,
      });
    });
  }

  // A direct bus itinerary is an on-demand text lookup, not a player mode.
  // Never transfer stops, times or scheduled lines to the 3D scene.
  function busLookup(from: Point, to: Point, area: number, token: number) {
    const container = box("rideTransit");
    container.innerHTML = `<details class="ride-bus-info">
      <summary>${icon("bus", 18)}直通バスの乗り降りを確認${icon("down", 16)}</summary>
      <div class="bus-result" aria-live="polite"></div></details>`;
    const details = container.querySelector("details")!;
    const result = details.querySelector<HTMLElement>(".bus-result")!;
    let loaded = false;
    details.ontoggle = async () => {
      if (!details.open || loaded || token !== task) return;
      loaded = true;
      result.textContent = "直通バスを調べています…";
      const data = await request({
        mode: "bus",
        from: coordinate(from),
        to: coordinate(to),
        area,
        pace: input.pace,
        noSteps: input.noSteps,
      });
      if (finished || token !== task || !details.isConnected) return;
      const trips = data.trips ?? [];
      if (data.error) {
        loaded = false;
        result.textContent =
          "バス情報を読み込めませんでした。閉じてからもう一度お試しください。";
        return;
      }
      if (!trips.length) {
        result.textContent =
          "収録データに直通バスの候補がありません。乗り換えには対応していません。";
        return;
      }
      result.innerHTML = `${
        trips.length > 1
          ? `<label>直通候補を選択<select>${options(
              trips.map((trip, i) => [String(i), trip.line] as const),
              "0",
            )}</select></label>`
          : ""
      }
        <div class="bus-choice"></div>
        <p>乗車時間・待ち時間は含みません。運行状況や時刻は各事業者にご確認ください。</p>`;
      const selector = result.querySelector("select");
      const show = () => {
        result.querySelector(".bus-choice")!.innerHTML = busJourney(
          trips[selector?.selectedIndex ?? 0],
          input.pace,
        );
      };
      if (selector) selector.onchange = show;
      show();
    };
  }
  async function resolve() {
    const token = ++task;
    prepared = undefined;
    reviewOnly = undefined;
    if (!custom) {
      prepared = preview;
      arm(true);
      return;
    }
    const { from, to, route: reuse } = points();
    const summary = box("rideSummary");
    if (!from || !to) {
      summary.textContent =
        "地図のピンや検索で、行きたい場所を自由に選べます。";
      return;
    }
    const area = areaOf(from);
    if (area < 0 || area !== areaOf(to)) {
      summary.textContent =
        "同じ島で２地点を選んでください。船・航空路には対応していません。";
      return;
    }
    if (same(from, to) || separation(from, to) < 2) {
      summary.textContent =
        "出発地と目的地が近すぎます。別の場所を選んでください。";
      return;
    }
    if (ends[0] && ends[1]) busLookup(ends[0], ends[1], area, token);
    summary.innerHTML = `<span class="loading-spinner"></span> ${label[mode]}の経路を調べています…`;
    try {
      let route: Route | null | undefined;
      if (reuse) route = reuse;
      else if (mode === "car") route = await computeCar(area, from, to);
      else {
        const result = await request({
          mode,
          area,
          from: coordinate(from),
          to: coordinate(to),
          pace: input.pace,
          noSteps: input.noSteps,
        });
        if (result.error) throw Error("request");
        route = result.route;
      }
      if (token !== task) return;
      const airport = mode === "car" && [from, to].some(nahaAirport);
      const hint = rideEntryHint(mode, from, to);
      const note = hint ? `<span>${safe(hint)}${airport ? " " + external(...nahaRoadGuide) : ""}</span>` : "";
      if (route && sameAccess(route)) {
        // Available for inspection, never for 3D playback.
        reviewOnly=route;
        summary.innerHTML=sharedAccessView(route,input.pin ? "drive" : "noMap") + (airport ? note : "");
        return;
      }
      if (!route || route.length < 1 || route.path.length < 2) {
        summary.innerHTML =
          `<strong>移動できる道が見つかりません。</strong>
           <span>道路に近い場所を選ぶか、移動手段を変更してください。</span>
           ${airport ? note : ""}
           ${input.pin ? `<div class="ride-relocate">${title.map((t,i) => `<button data-ride="adjust" data-i="${i}">${icon("pin", 16)}${t}を調整</button>`).join("")}</div>` : ""}`;
        return;
      }
      summary.innerHTML = checkSummary(route, mode, input) + note +
        (input.noSteps && mode === "walk" ? "<span>階段の回避を適用（記録のある範囲）</span>" : "");
      prepared = {
        area,
        mode,
        route,
        name: to.name,
        to: coordinate(to),
        noSteps: input.noSteps,
        walkPace: input.pace,
        carKph: input.carKph,
      };
      if (stationGoal(mode, ends[1], to)) prepared.stationGoal = true;
      arm(true);
    } catch {
      if (token === task)
        summary.innerHTML =
          '経路を読み込めません。通信状態をご確認ください。<button class="text-link" data-ride="retry">もう一度試す</button>';
    }
  }
  function choose(n: End) {
    cancelTask();
    const token = task;
    searching = false;
    choosing = n;
    level(
      title[n] + "を選ぶ",
      `<div class="dialog-body">
   <label class="search">${icon("search", 19)}<input id="rideSearch" type="search" placeholder="住所・施設名・駅・高校" aria-label="${title[n]}を検索" autocomplete="off"></label>
   <div class="ride-tools">${input.pin ? `<button class="light" data-ride="pin">${icon("pick", 17)}地図で指定</button>` : ""}
   <button class="light" data-ride="gps">${icon("gps", 17)}現在地</button>
   ${input.home ? `<button class="light" data-ride="home">${icon("home", 17)}自宅</button>` : ""}</div>
   ${searchGuide}
   <p id="rideStatus" role="status"></p>
   <div id="rideNearTools" hidden></div><div id="rideMatches"></div></div>`,
      true,
    );
    const q = box("rideSearch") as HTMLInputElement;
    attachPlaces(q, savedPlaces(), true);
    const other = ends[n ? 0 : 1];
    const ref = other ?? ends[n];
    const list = box("rideMatches");
    // Edits always compare against the opposite endpoint. A different
    // search centre (e.g. a hotel) filters places, not the route itself.
    const compare = placeTimes(q, list, box("rideNearTools"), other, n === 0, {
      mode, kph: input.carKph, pace: input.pace, noSteps: input.noSteps,
    });
    searchAt(q,ref,true,(ps,note,hints) => {
      if (token !== task) return;
      const key = q.value.trim();
      choices = ps;
      if (!searching)
        box("rideStatus").textContent = note || (!choices.length
          ? "見つかりません。短い地名や施設名でもお試しください。"
          : key
            ? "候補 " +
              (choices.length === 24 ? "上位" : "") +
              choices.length +
              "件"
            : ref
              ? ref.name + "の周辺"
              : "地図の中心付近");
      list.innerHTML = choices
        .map(
          (p, i) =>
            `<button class="place-row" data-ride="select" data-i="${i}"><span class="kind">${safe(p.kind)}</span><span>${pointName(p)}<small>${addressCaption(p.kind) || safe(officeCaption(p) || placeDistrict(p) || "沖縄県")}${p.ref ? "・2022年度資料" : ""}</small>${placeHint(hints[i])}${p.amenity?`<small class="amenity-info">${safe(p.amenity)}</small>`:""}</span>${icon("right", 16)}</button>`,
        )
        .join("");
      compare?.(ps);
    }, { ends, changing: n, status: box("rideStatus") });
  }
  function select(n: End, p?: Point) {
    if (p) ends[n] = p;
    render();
  }
  function gps(n: End) {
    if (searching) return;
    const state = box("rideStatus");
    if (!navigator.geolocation) {
      state.textContent = "この端末では現在地を取得できません。";
      return;
    }
    const token = task;
    searching = true;
    state.textContent = "現在地を確認しています…";
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (task !== token) return;
        searching = false;
        const p = {
          name: "現在地",
          kind: "現在地",
          lon: coords.longitude,
          lat: coords.latitude,
        };
        if (areaOf(p) < 0) {
          state.textContent =
            "対象地域の外です。沖縄県内で場所を選んでください。";
          return;
        }
        select(n, p);
      },
      () => {
        if (task === token) {
          searching = false;
          state.textContent =
            "現在地を取得できません。検索や地図から指定してください。";
        }
      },
      { timeout: 12000, maximumAge: 30000, enableHighAccuracy: true },
    );
  }

  function start(ride: Ride) {
    if (cancelPlayback) return;
    message("");
    const session = new AbortController();
    const screen = document.createElement("dialog");
    screen.id = "rideScreen";
    screen.setAttribute("aria-label", "３Ｄドライブ 試験版");
    const origin = ride.pilot ? "那覇市" : input.parking
      ? previewLeg(input.parking, ride.mode).from.name
      : points().from?.name;
    const metres = ride.pilot ? "約500 m" : meters(ride.route.length);
    const gaps = ride.pilot ? "" : rideGapLine(ride.route);
    screen.innerHTML = `<div class="ride-starting">
     <div class="ride-loading">
      <div class="ride-card">
       <div class="ride-glance" aria-hidden="true">${icon(ride.mode, 47)}<canvas width="220" height="220" hidden></canvas></div>
       <div class="ride-itinerary">
        <span>${icon(ride.mode, 16)} ${label[ride.mode]}<i></i>${metres}</span>
        <b>${safe(ride.name)}${ride.pilot ? "" : " まで"}</b>
        <span class="ride-origin">${ride.pilot ? "那覇市の実証区間" : origin ? safe(origin) + " から" : "出発地点"}</span>
       </div>
      </div>
      <div role="status" aria-atomic="true">
       <strong>地図を読み込んでいます</strong>
       <div class="ride-stages"><span aria-current="step">地図</span><span>街並み</span><span>描画</span></div>
      </div>
      <p class="ride-hint">景色をドラッグすると、周囲を見渡せます</p>
      <small>試験版 ・ 運転案内には使えません${gaps ? "<br>" + safe(gaps) + "<br>計算できた区間のみを再生します" : ""}</small>
      <div class="ride-courtesy" hidden>出発地点付近　© OpenStreetMap contributors</div>
     </div>
     <button class="light" id="rideCancel">中止</button>
   </div>`;
    const advance = (step: 1 | 2) => {
      screen.querySelectorAll(".ride-stages span").forEach((label, i) => {
        label.classList.toggle("done", i < step);
        if (i === step) label.setAttribute("aria-current", "step");
        else label.removeAttribute("aria-current");
      });
      screen.querySelector(".ride-loading strong")!.textContent =
        step === 1 ? "街並みを準備しています" : "最初の景色を描いています";
    };
    const frame = document.createElement("iframe");
    frame.inert = true;
    frame.id = "rideFrame";
    frame.title = "沖縄の街を３Ｄで体験（試験版）";
    frame.referrerPolicy = "no-referrer";
    screen.prepend(frame);
    document.body.append(screen);
    const exit = (failed = false) => {
      if (session.signal.aborted) return;
      cancelPlayback = undefined;
      session.abort();
      screen.close();
      screen.remove();
      if (finished) return;
      if (failed)
        message(
          "３Ｄを表示できませんでした。通信状態や端末のWebGL対応をご確認ください。通常の地図と通学検索は引き続き使えます。",
        );
      dialog
        .querySelector<HTMLButtonElement>("[data-ride=start]")
        ?.focus({ preventScroll: true });
    };
    // Copy the real inset before the street is complete, then refresh it
    // once as the detailed tiles arrive. No extra map or GPU context.
    // The rendering message alone still works with a cached player.
    function departure() {
      try {
        const host = screen.querySelector<HTMLCanvasElement>(".ride-glance canvas");
        const mini = frame.contentDocument?.querySelector<HTMLCanvasElement>("#mini canvas");
        if (!host || !mini || mini.width < 100 || mini.width !== mini.height) return;
        const ctx = host.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(mini, 0, 0, 220, 220);
        host.hidden = false;
        screen.querySelector<HTMLElement>(".ride-courtesy")!.hidden = false;
      } catch {
        // Even a discarded or detached canvas can't stop a launch.
      }
    }
    const stage = watchPaint(session.signal, () => exit(true));
    let phase = 0, glanced = false;
    cancelPlayback = () => exit();
    box("rideCancel").onclick = cancelPlayback;
    screen.addEventListener("cancel", (e) => {
      e.preventDefault();
      exit();
    });
    let sent = false;
    window.addEventListener(
      "message",
      (event) => {
        if (
          event.source !== frame.contentWindow ||
          event.origin !== location.origin
        )
          return;
        switch (event.data?.player) {
          case "ready":
            if (!sent) {
              sent = true;
              stage(1);
              frame.contentWindow?.postMessage({ ride }, location.origin);
            }
            break;
          case "terrain":
            if (sent && phase < 1) {
              phase = 1;
              stage(2);
              advance(1);
            }
            break;
          case "inset":
            if (sent && phase === 1 && !glanced) {
              glanced = true;
              departure();
            }
            break;
          case "rendering":
            if (sent && phase < 2) {
              phase = 2;
              stage(3);
              advance(2);
              departure();
            }
            break;
          case "painted":
            if (!sent || phase === 3) return;
            phase = 3;
            stage(4);
            screen.classList.add("arrived");
            frame.inert = false;
            frame.focus();
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                if (!session.signal.aborted)
                  frame.contentWindow?.postMessage(
                    { action: "play" },
                    location.origin,
                  );
              }),
            );
            break;
          case "parked": {
            const next = nextParkingMode(ride);
            if (!sent || !screen.classList.contains("arrived") || !input.parking || !next) return;
            exit();
            mode = next;
            render();
            break;
          }
          case "ended":
            exit();
            break;
          case "error":
            exit(true);
            break;
        }
      },
      { signal: session.signal },
    );
    frame.addEventListener("error", () => exit(true));
    frame.addEventListener("load", () => {
      // A failed script or a missing document can still fire a frame load.
      if (frame.contentDocument?.URL === "about:blank") return;
      window.setTimeout(() => {
        if (!sent) exit(true);
      }, 1500);
    });
    frame.src = "./drive.html";
    screen.showModal();
  }
  dialog.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>(
      "button[data-ride]",
    );
    if (!b || b.disabled) return;
    const act = b.dataset.ride!,
      i = Number(b.dataset.i);
    switch (act) {
      case "close":
        finish();
        break;
      case "back":
        back();
        break;
      case "sample":
      case "custom":
        custom = act === "custom";
        render();
        break;
      case "example":
        ends[0] = samples[i][0];
        ends[1] = samples[i][1];
        custom = true;
        mode = "car";
        render();
        break;
      case "point":
        choose(i as End);
        break;
      case "swap":
        ends.reverse();
        render();
        break;
      case "car":
      case "walk":
        mode = act;
        render();
        if(input.parking)dialog.querySelector<HTMLButtonElement>('[data-ride="'+mode+'"]')?.focus({preventScroll:true});
        break;
      case "retry":
        render();
        break;
      case "review": {
        const { from, to } = points();
        const leg=prepared?.route ?? reviewOnly;
        if (!input.pin || !leg || !custom || !from || !to || finished) return;
        // Suspend this dialog rather than rebuilding it. Keep scroll, bus
        // choice, the exact computed route and the already selected mode.
        const review = routeCheck(from, to, leg, mode);
        dialog.close();
        input.pin(0, from, (p, n) => {
          if (finished) return;
          if (p && n !== undefined) {
            select(n, p);
          } else {
            dialog.showModal();
            b.focus({ preventScroll: true });
          }
        }, review);
        break;
      }
      case "adjust":
      case "pin": {
        const n = act === "adjust" && (i === 0 || i === 1) ? i : choosing;
        if (!input.pin || n === undefined) return;
        cancelTask();
        dialog.close();
        const { from, to } = points();
        input.pin(n, n ? to ?? from : from ?? to, (p) => {
          if (!finished) select(n, p);
        });
        break;
      }
      case "bookmark": {
        if (choosing === undefined) return;
        const record = findSaved(savedPlaces(), b.dataset.key ?? "");
        if (record) select(choosing, bookmarked(record));
        else choose(choosing);
        break;
      }
      case "select":
        if (choosing !== undefined) select(choosing, choices[i]);
        break;
      case "gps":
        if (choosing !== undefined) gps(choosing);
        break;
      case "home":
        if (choosing !== undefined) select(choosing, input.home);
        break;
      case "start":
        if (prepared) start(prepared);
        break;
    }
  });
  window.addEventListener("pagehide", finish, { signal });
  window.addEventListener("popstate", finish, { signal });
  render();
  return finish;
}
