import { instanceView } from "./instance-view";
import { aerial, nahaTerrain, inNahaCore } from "./twin";
import { planner, samples } from "./travel";
import { tour } from "./tour";
import type { Trip } from "./transit";
import { photoCover, bindPhoto } from "./photos";
import { regions, navigation, labelOrder, mainlandArea } from "./regions";
import type { Route, Coord } from "./foot";
import { district } from "./locality";
import { places } from "./towns";
import {
  explore,
  points as allPoints,
  loadPlaces,
  safe,
  schoolPoint,
  setCenter,
  distance,
  meters,
  type Point,
} from "./explore";
import { motifs } from "./motifs";
import { campusKit } from "./campus";
import { streets } from "./streets";
import { nearby, prepare, roadPoints } from "./marks";
import * as T from "three";
import schools from "./schools.json" with { type: "json" };
import tiles from "./tiles.json";
const el = (id: string) => document.getElementById(id)!;
const path = (d: string) =>
  '<svg class="icon" viewBox="0 0 24 24"><path d="' + d + '"/></svg>';
const icons = [
  "M4 20v-6m7 6V4m7 16V9",
  "M8 5H5v16h14V5h-3M9 3h6v4H9zM8 14l3 3 5-6",
  "M3 18l7-8 4 4 7-9m-6 0h6v6",
  "M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21a7 7 0 0 1 14 0m0-17q7 4 0 8m1 3q5 1 5 6",
  "M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z",
];
el("reset").innerHTML = path("M4 11a8 8 0 1 1 2 7M4 4v7h7");
el("locate").innerHTML = path(
  "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M12 1v5m0 12v5M1 12h5m12 0h5M12 11v2",
);
el("locate").append("現在地");
const metrics = ["偏差値", "内申点", "志願倍率", "募集定員", "特色選抜"];

const limits = [
  [35, 67],
  [60, 150],
  [0, 1.7],
  [0, 400],
  [20, 50],
];
const units = ["", "点", "倍", "人", "%"];
const colors = ["#3061df", "#0096bc", "#029974", "#f28a16", "#ed395f"];
const nav = document.querySelector("nav")!,
  dialog = document.querySelector("dialog")!;
const articles = [...document.querySelectorAll("article")];
const mobile = () => matchMedia("(max-width:850px),(max-height:620px)").matches;

let metric = 0,
  region = 0,
  selected = -1,
  fly = (idx: number) => {},
  redraw = () => {};
const scope = el("scope") as HTMLSelectElement;
const schoolName = (i: number) =>
  schools[i].name + (schools[i].name.endsWith("学院") ? "" : "高校");
function matches(i: number, group = scope.value) {
  const info = schools[i].private;
  return (
    group === "all" ||
    (group === "public"
      ? !info
      : group === "private"
        ? !!info
        : !!info?.track.includes("通信"))
  );
}
const privateOnly = () => scope.value === "private" || scope.value === "remote";
function setScope(group: string) {
  scope.value = group;
  if (selected >= 0 && !matches(selected)) selected = -1;
  const priv = privateOnly();
  document.body.classList.toggle("privateOnly", priv);
  if (priv) el("display").querySelector("button")!.click();
  el("privateInfo").textContent =
    group === "remote"
      ? "私立通信制 6校　｜　本校の一覧を見る ›"
      : "私立 11校　｜　課程・入学案内を見る ›";
  redraw();
}
scope.onchange = () => {
  setScope(scope.value);
  if ((region === 1 || region === 2 || region === 7) && privateOnly())
    enterMap(0);
};
el("privateInfo").onclick = () => list(false);
function value(i: number) {
  const vals = schools[i].courses
    .map((c) => c.v[metric])
    .filter((x): x is number => x != null);
  return vals.length
    ? metric === 3
      ? vals.reduce((a, b) => a + b, 0)
      : Math.max(...vals)
    : null;
}
const format = (v: number | null) =>
  v == null ? "—" : (metric === 2 ? v.toFixed(2) : v) + units[metric];
const fraction = (v: number | null) =>
  v == null
    ? 0
    : T.MathUtils.clamp(
        (v - limits[metric][0]) / (limits[metric][1] - limits[metric][0]),
        0,
        1,
      );
function color(v: number | null) {
  const f = fraction(v) * 4,
    k = Math.min(3, Math.floor(f));
  return v == null
    ? "#b4bfd0"
    : "#" +
        new T.Color(colors[k])
          .lerp(new T.Color(colors[k + 1]), f - k)
          .getHexString();
}
function buttons(
  node: HTMLElement,
  names: string[],
  active: number,
  click: (n: number) => void,
) {
  node.replaceChildren(
    ...names.map((name, i) => {
      const b = document.createElement("button");
      b.innerHTML = (node.id === "metrics" ? path(icons[i]) : "") + name;
      b.setAttribute("aria-pressed", String(i === active));
      b.onclick = () => {
        [...node.children].forEach((c) =>
          c.setAttribute("aria-pressed", String(c === b)),
        );
        click(i);
      };
      return b;
    }),
  );
}
function change(n: number) {
  metric = n;
  el("legend").innerHTML =
    (n < 3 ? "2026" : "2027") +
    "年度 ・ " +
    [
      "校内最高値",
      "校内最高値",
      "一般選抜の最高値",
      "全学科合計",
      "募集割合の上限・最大",
    ][n] +
    '<div style="background:linear-gradient(90deg,' +
    colors.join(",") +
    ')"></div><span>' +
    limits[n].map((v) => "<b>" + format(v) + "</b>").join("") +
    "</span>";
  redraw();
}
buttons(el("metrics"), metrics, 0, change);
change(0);
buttons(
  nav,
  navigation.map((i) => regions[i]),
  0,
  (index) => {
    const n = navigation[index];
    if ((n === 1 || n === 2 || n === 7) && privateOnly()) setScope("all");
    pickAnchor = undefined;
    clearPoint();
    region = n;
    selected = -1;
    stamp();
    fly(-1);
  },
);
Array.from(nav.children).forEach((b, index) => {
  const n = navigation[index];
  b.setAttribute("data-region", String(n));
  if (n === 0) {
    b.innerHTML = "<span>沖縄</span>本島";
    b.setAttribute("aria-label", "沖縄本島");
  }
});
const area = (i: number) =>
  schools[i].lon > 127
    ? 0
    : schools[i].lon > 126
      ? 1
      : schools[i].lon > 125
        ? 2
        : 3;
const districts = schools.map((s, i) => area(i) || mainlandArea(s.address));
function show(html: string) {
  el("content").innerHTML = html;
  dialog.showModal();
  dialog.scrollTop = 0;
  redraw();
}
const key = "atlas.saved.v1";
let saved = new Set<string>();
try {
  const data = JSON.parse(localStorage.getItem(key) || "[]");
  saved = new Set(
    schools
      .map((s) => s.name)
      .filter((n) => Array.isArray(data) && data.includes(n)),
  );
} catch {}
function counter() {
  const b = el("saved").querySelector("b")!;
  b.hidden = !saved.size;
  b.textContent = String(saved.size);
}
counter();
function stamp() {
  el("islandStamp").className = "area" + (region < 4 ? region : 0);
  el("islandStamp").querySelector("strong")!.textContent = regions[region];
}
let target: Point | undefined,
  locationRequest = 0;
const pin = el("targetPin"),
  card = el("placeCard"),
  origin = el("origin") as HTMLSelectElement;
const originOptions = schools
  .map((_, i) => new Option(schoolPoint(i).name, String(i)))
  .sort((a, b) => a.text.localeCompare(b.text, "ja"));
const homeKey = "atlas.home.v1";
let home: Coord | undefined;
try {
  const data = JSON.parse(localStorage.getItem(homeKey) || "null");
  if (
    Number.isFinite(data?.lat) &&
    Number.isFinite(data?.lon) &&
    areaOf(data) >= 0
  )
    home = { lat: data.lat, lon: data.lon };
} catch {}
el("homeSettings").onclick = () => {
  const p = target;
  if (!p) return;
  const canSave = p.school == null && p.kind !== "自宅";
  show(`<h2>自宅設定</h2>
  <p>このブラウザだけに位置を保存します。共有端末では近くの施設を使うと安心です。</p>
  ${canSave ? `<button class="route" id="saveHome">「${safe(p.name)}」を自宅に${home ? "変更" : "登録"}</button>` : "<p>現在地または検索した施設の「自宅設定」から登録・変更できます。</p>"}
  ${home ? '<button class="back" id="viewHome">自宅を地図で見る</button><button class="back" id="removeHome">自宅を削除</button>' : ""}
  <p id="homeNotice" role="status"></p>`);
  function save(next?: Coord) {
    try {
      if (next) localStorage.setItem(homeKey, JSON.stringify(next));
      else localStorage.removeItem(homeKey);
    } catch {
      el("homeNotice").textContent = "ブラウザの保存設定をご確認ください";
      return;
    }
    home = next;
    dialog.close();
    if (next) locate({ ...next, name: "自宅", kind: "自宅" });
    else if (p?.kind === "自宅") clearPoint();
    else if (p) locate(p);
  }
  if (canSave) el("saveHome").onclick = () => save({ lat: p.lat, lon: p.lon });
  if (home) {
    el("viewHome").onclick = () => {
      if (home) locate({ ...home, name: "自宅", kind: "自宅" });
    };
    el("removeHome").onclick = () => save();
  }
};
function clearPoint() {
  locationRequest++;
  el("locationStatus").textContent = "";
  target = undefined;
  resetRoute();
  pin.hidden = card.hidden = true;
  document.body.classList.remove("hasPoint");
  redraw();
}
function locate(p: Point, from = -1) {
  dialog.close();
  clearPoint();
  el("gesture")?.remove();
  target = p;
  card.hidden = false;
  document.body.classList.add("hasPoint");
  pin.classList.toggle("gps", p.kind === "現在地");
  pin.querySelector("span")!.textContent = p.name;
  card.querySelector("strong")!.textContent = p.name;
  card.querySelector("small")!.textContent =
    p.kind === "現在地" ? "GPS" : p.kind;
  const group = document.createElement("optgroup");
  group.label = "高校から";
  group.append(...originOptions.filter((o) => Number(o.value) !== p.school));
  origin.replaceChildren(
    new Option("出発地を選択", ""),
    new Option("住所・場所を検索…", "search"),
    ...(home && p.kind !== "自宅" ? [new Option("自宅から", "home")] : []),
    ...(p.kind === "現在地" ? [] : [new Option("現在地から", "gps")]),
    ...(p.school == null ? [group] : []),
  );
  el("stops").textContent = "駅・バス停";
  (el("stops") as HTMLButtonElement).disabled = true;
  loadPlaces()
    .then(() => {
      if (target === p) addStops(p);
    })
    .catch(() => {});
  origin.value =
    from >= 0 && from !== p.school
      ? String(from)
      : home && p.school != null
        ? "home"
        : "";
  updateRange();
  enterMap(p.lon > 127 ? 0 : p.lon > 126 ? 1 : p.lon > 125 ? 2 : 3);
}
let route: Route | null = null,
  worker: Worker | undefined,
  requestNumber = 0;
let frameRoute = () => {};
const summary = el("range"),
  footnote = el("footnote"),
  fit = el("fitRoute");
let carWorker: Worker | undefined, driveRoute: Route | undefined;
const drive = el("drive") as HTMLButtonElement;
drive.onclick = () => {
  if (!target || !departure || !player) return;
  if (driveRoute) {
    player?.start(driveRoute, target.name, undefined, true);
    return;
  }
  const ticket = requestNumber;
  busButton.disabled = drive.disabled = true;
  el("busInfo").textContent = "車道を調べています…";
  carWorker ??= new Worker(new URL("./foot.worker.ts", import.meta.url), {
    type: "module",
  });
  carWorker.onmessage = ({ data }) => {
    if (ticket !== data.ticket || ticket !== requestNumber || !target) return;
    drive.disabled = busButton.disabled = false;
    driveRoute = data.route;
    if (!driveRoute || driveRoute.length < 1) {
      driveRoute = undefined;
      el("busInfo").textContent = "この区間の車道経路は見つかりません";
      return;
    }
    el("busInfo").textContent =
      "車道 " +
      meters(driveRoute.length) +
      "・交通規制は一部のみ反映。運転案内には使えません";
    player?.start(driveRoute, target.name, undefined, true);
  };
  carWorker.onerror = () => {
    drive.disabled = busButton.disabled = false;
    carWorker?.terminate();
    carWorker = undefined;
    el("busInfo").textContent = "車道を読み込めませんでした";
  };
  carWorker.postMessage({
    from: { ...departure, campus: departure.school != null },
    to: { ...target, campus: target.school != null },
    car: true,
    area: areaOf(target),
    ticket,
  });
};
let pickCallback: ((p?: Point) => void) | undefined;
let pickCenter: Point | undefined;
let pickAnchor: Point | undefined;
function leavePicker() {
  pickAnchor = undefined;
  const cb = pickCallback;
  pickCallback = undefined;
  document.body.classList.remove("picking");
  el("pickBar").hidden = el("pickPin").hidden = true;
  return cb;
}
el("pickCancel").onclick = () => leavePicker()?.();
el("pickDone").onclick = () => {
  if (!pickCenter || areaOf(pickCenter) < 0) {
    el("pickLabel").textContent = "地図の収録範囲外です";
    return;
  }
  leavePicker()?.(pickCenter);
};
const travel = planner(
  show,
  setPair,
  (label, cb, near) => {
    dialog.close();
    clearPoint();
    pickCallback = cb;
    pickCenter = undefined;
    document.body.classList.add("picking");
    el("pickBar").hidden = el("pickPin").hidden = false;
    el("pickLabel").textContent = label + "にピンを合わせる";
    if (near) {
      pickAnchor = near;
      enterMap(
        near.lon > 127 ? 0 : near.lon > 126 ? 1 : near.lon > 125 ? 2 : 3,
      );
    } else enterMap(region);
    redraw();
  },
  (p) => {
    locate(p);
    origin.value = "gps";
    updateRange();
  },
);
el("travelEntry").onclick = () => travel();
el("editTrip").onclick = () => travel(departure, target);
function setPair(from: Point, to: Point) {
  locate(to);
  custom = from;
  origin.insertBefore(
    new Option(from.name + "から", "custom"),
    origin.children[1],
  );
  origin.value = "custom";
  updateRange();
}
el("swap").onclick = () => {
  if (departure && target) setPair(target, departure);
};
let player: ReturnType<typeof tour> | undefined;
let departure: Point | undefined,
  trip: Trip | undefined,
  custom: Point | undefined;
const busButton = el("busRide") as HTMLButtonElement;
el("walkRide").onclick = () => {
  if (route && target) player?.start(route, target.name);
};
busButton.onclick = () => {
  if (!departure || !target || !worker || !player) return;
  if (trip) {
    player.start(trip.legs[0], target.name, trip);
    return;
  }
  drive.disabled = busButton.disabled = true;
  el("busInfo").textContent = "直通の乗降候補を検索中…";
  worker.postMessage({
    from: departure,
    to: { lon: target.lon, lat: target.lat, campus: target.school != null },
    ticket: requestNumber,
    area: areaOf(target),
    bus: true,
  });
};
function resetRoute() {
  player?.stop();
  trip = departure = driveRoute = undefined;
  drive.disabled = false;
  el("swap").hidden = true;
  el("tourButtons").hidden = true;
  el("busInfo").textContent = "";
  busButton.textContent = "バス";
  busButton.disabled = false;
  requestNumber++;
  route = null;
  fit.hidden = true;
  summary.textContent = "徒歩ルート";
  footnote.textContent = "出発地を選ぶと道路に沿った目安を表示します";
  redraw();
}
function areaOf(p: Coord) {
  const { x, z } = project(p.lon, p.lat);
  return tiles.findIndex(
    ([a, b, w, h]) =>
      x >= (a - 1752) * 256 &&
      x < (a - 1752) * 256 + w &&
      z >= (b - 868) * 256 &&
      z < (b - 868) * 256 + h,
  );
}
function unavailable(reason: string) {
  summary.textContent = "徒歩経路なし";
  footnote.textContent = reason;
}
function calculate(from: Coord) {
  if (!target) return;
  departure =
    "name" in from ? (from as Point) : { ...from, name: "自宅", kind: "自宅" };
  el("swap").hidden = false;
  const to = target,
    area = areaOf(to);
  if (area < 0 || areaOf(from) !== area) {
    unavailable("別の島や収録範囲外の徒歩経路には対応していません");
    return;
  }
  summary.textContent = "計算中…";
  footnote.textContent = "周辺の道路を調べています";
  if (!worker) {
    worker = new Worker(new URL("./foot.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onerror = () => {
      worker?.terminate();
      worker = undefined;
      if (target) unavailable("道路を読み込めませんでした");
    };
    worker.onmessage = ({ data }) => {
      if (data.ticket !== requestNumber || !target) return;
      if ("trip" in data || (data.error && busButton.disabled)) {
        drive.disabled = busButton.disabled = false;
        trip = data.trip;
        el("busInfo").textContent = trip
          ? trip.line +
            " ｜ " +
            trip.board +
            " 乗車 → " +
            trip.exit +
            " 下車（体験用・運行は要確認）"
          : data.error
            ? "路線を読み込めませんでした"
            : "収録した直通区間に候補がありません。乗換・時刻検索は未対応です。";
        if (trip) {
          busButton.textContent = "▶ バス";
          player?.start(trip.legs[0], target.name, trip);
        }
        return;
      }
      route = data.route;
      if (!route) {
        el("tourButtons").hidden = !player;
        (el("walkRide") as HTMLButtonElement).disabled = true;
        unavailable(
          data.error
            ? "道路データを読み込めませんでした"
            : "付近の道路がつながらないため計算できません",
        );
        return;
      }
      const minutes = Math.max(1, Math.ceil(route.length / 80));
      summary.textContent = "徒歩 約" + minutes + "分";
      const gap = Math.round(route.gaps[0] + route.gaps[1]);
      footnote.textContent =
        "道路上 " +
        meters(route.length) +
        "\n" +
        (gap > 5 ? "道路まで計" + gap + " mを除く" : "分速80 mの目安");
      fit.hidden = false;
      el("tourButtons").hidden = !player;
      (el("walkRide") as HTMLButtonElement).disabled = route.length < 1;
      redraw();
    };
  }
  worker.postMessage({
    from: { lon: from.lon, lat: from.lat, campus: from.campus },
    to: { lon: to.lon, lat: to.lat, campus: to.school != null },
    area,
    ticket: requestNumber,
  });
}
fit.onclick = () => frameRoute();
function updateRange() {
  resetRoute();
  if (!target || !origin.value) return;
  if (origin.value === "search") {
    origin.value = "";
    const choose = (p: Point) => {
      dialog.close();
      custom = p;
      origin.querySelector('[value="custom"]')?.remove();
      origin.insertBefore(
        new Option(p.name + "から", "custom"),
        origin.children[1],
      );
      origin.value = "custom";
      updateRange();
    };
    explore(show, (i) => choose(schoolPoint(i)), choose, target.school != null);
    dialog.querySelector("h2")!.textContent = "出発地を探す";
  } else if (origin.value === "custom" && custom)
    calculate({ ...custom, campus: custom.school != null });
  else if (origin.value === "home" && home) calculate(home);
  else if (origin.value === "gps") gps(true);
  else if (origin.value.startsWith("stop-"))
    calculate(allPoints[Number(origin.value.slice(5))]);
  else calculate({ ...schoolPoint(Number(origin.value)), campus: true });
}
function addStops(p: Point) {
  const group = document.createElement("optgroup");
  group.label = "近くの駅・バス停から";
  const stops = allPoints
    .map((point, i) => ({ point, i }))
    .filter(
      ({ point }) =>
        ["駅", "バス停"].includes(point.kind) && point.name !== p.name,
    )
    .map((v) => ({ ...v, d: distance(p, v.point) }))
    .filter((v) => v.d < 3500)
    .sort((a, b) => a.d - b.d);
  const seen = new Set<string>();
  for (const { point, i } of stops) {
    if (seen.has(point.name)) continue;
    group.append(
      new Option(point.name + "（" + point.kind + "）", "stop-" + i),
    );
    seen.add(point.name);
    if (seen.size >= 8) break;
  }
  if (group.childElementCount)
    origin.insertBefore(group, origin.querySelector("optgroup"));
  const button = el("stops") as HTMLButtonElement;
  button.disabled = !group.childElementCount;
  button.textContent = button.disabled
    ? "駅・バス停なし"
    : "駅・バス停 " + seen.size + " ›";
  button.onclick = () => {
    show(
      "<h2>近くの駅・バス停</h2><p>「" +
        safe(p.name) +
        '」周辺の候補です。選ぶと、その駅・バス停からの徒歩ルートを調べます。</p><div id="stopList"></div><p>停留所の方向・運行状況は現地でご確認ください。</p>',
    );
    for (const option of group.querySelectorAll("option")) {
      const b = document.createElement("button");
      b.textContent = option.text + "　›";
      b.onclick = () => {
        dialog.close();
        origin.value = option.value;
        origin.dispatchEvent(new Event("change"));
      };
      el("stopList").append(b);
    }
  };
}
function gps(asOrigin: boolean) {
  const ticket = ++locationRequest,
    status = el("locationStatus");
  const fail = (message: string) => {
    if (ticket !== locationRequest) return;
    status.textContent = message;
    if (asOrigin) {
      origin.value = "";
      updateRange();
    }
    window.setTimeout(() => {
      if (ticket === locationRequest) status.textContent = "";
    }, 4500);
  };
  if (!navigator.geolocation) return fail("現在地を利用できません");
  status.textContent = "現在地を確認中…";
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      if (ticket !== locationRequest) return;
      status.textContent = "";
      const p = {
        name: "現在地",
        kind: "現在地",
        lon: coords.longitude,
        lat: coords.latitude,
      };
      if (asOrigin && target) {
        calculate(p);
        return;
      }
      const { x, z } = project(p.lon, p.lat);
      if (
        !tiles.some(
          ([a, b, w, h]) =>
            x >= (a - 1752) * 256 &&
            x < (a - 1752) * 256 + w &&
            z >= (b - 868) * 256 &&
            z < (b - 868) * 256 + h,
        )
      )
        return fail("現在地は地図の収録範囲外です");
      locate(p, selected);
    },
    () => fail("現在地を取得できません。位置情報の許可をご確認ください。"),
    { timeout: 10000, maximumAge: 30000 },
  );
}
origin.onchange = () => {
  locationRequest++;
  el("locationStatus").textContent = "";
  updateRange();
};
el("locate").onclick = () => gps(false);
el("clearPoint").onclick = clearPoint;
el("returnPoint").onclick = () => fly(-1);

let pendingPilot = false;
async function openPilot() {
  dialog.close();
  clearPoint();
  enterMap(1);
  if (!player) {
    pendingPilot = true;
    return;
  }
  show(
    '<h2>国際通りをドライブ</h2><p role="status">那覇市の3D建物と街路を読み込んでいます…</p><p>PLATEAUの建物形状・壁面写真と地理院の航空写真を使用。店先や人、車の動きは演出です。</p><div id="cityLoading"></div>',
  );
  const ticket = el("cityLoading");
  try {
    const [{ districtScene }, { default: path }] = await Promise.all([
      import("./kokusai"),
      import("./kokusai-route.json"),
    ]);
    const city = await districtScene();
    if (!dialog.open || !ticket.isConnected) {
      city.dispose();
      return;
    }
    dialog.close();
    player.start(
      { path, length: 500, gaps: [0, 0] },
      "国際通り",
      undefined,
      true,
      city,
    );
  } catch (e) {
    console.error(e);
    if (dialog.open && ticket.isConnected)
      show(
        '<h2>街を読み込めませんでした</h2><p>通信状況を確認してください。</p><button class="route" data-pilot>もう一度試す</button>',
      );
  }
}
const tripLinks = ["#naha", "#chatan", "#naminoue", "#miyako", "#ishigaki", "#nago", "#itoman", "#kume"];
function openSample(){
  const [from,to]=samples[tripLinks.indexOf(location.hash)];
  setPair(from,to);
}
let started = false;
function enterMap(n: number, i = -1) {
  const opening = document.body.classList.contains("welcome");
  if (["#commute", ...tripLinks, "#kokusai"].includes(location.hash))
    history.replaceState(null, "", "#map");
  else if (location.hash !== "#map") history.pushState(null, "", "#map");
  document.body.classList.remove("welcome");
  window.scrollTo(0, 0);
  if ((n === 1 || n === 2 || n === 7) && privateOnly()) setScope("all");
  region = n;
  selected = i;
  stamp();
  [...nav.children].forEach((c, j) =>
    c.setAttribute("aria-pressed", String(region === navigation[j])),
  );
  if (!started) {
    started = true;
    init().catch((e) => {
      console.error(e);
      el("loading").textContent =
        "3Dを表示できません。高校一覧から検索できます。";
    });
  } else if (opening) {
    window.dispatchEvent(new Event("resize"));
  } else fly(i);
}
el("explore").onclick = el("begin").onclick = () => enterMap(0);
el("islandStamp").onclick = () => (location.hash = "home");
document
  .querySelectorAll<HTMLButtonElement>("[data-island]")
  .forEach((b) => (b.onclick = () => enterMap(Number(b.dataset.island))));
window.addEventListener("hashchange", () => {
  dialog.close();
  clearPoint();
  leavePicker();
  if (location.hash === "#kokusai") void openPilot();
  else if (location.hash === "#trip") travel();
  else if (tripLinks.includes(location.hash)) openSample();
  else if (location.hash === "#commute") sampleTrip();
  else if (location.hash === "#map") enterMap(region, selected);
  else {
    document.body.classList.add("welcome");
    window.scrollTo(0, 0);
  }
});
function displayName(i: number) {
  return safe(schoolName(i))
    .replace(
      "エナジックスポーツ高等学院",
      "エナジック<wbr>スポーツ<wbr>高等学院",
    )
    .replace("ヒューマンキャンパス高校", "ヒューマン<wbr>キャンパス高校")
    .replace("八洲学園大学国際高校", "八洲学園大学<wbr>国際高校")
    .replace("昭和薬科大学附属高校", "昭和薬科大学<wbr>附属高校")
    .replace("つくば開成国際高校", "つくば開成<wbr>国際高校")
    .replace("仙台育英学園沖縄高校", "仙台育英学園<wbr>沖縄高校");
}
function thumbnail(i: number) {
  return `<span class="model" aria-hidden="true" style="background-position:${((i % 9) * 100) / 8}% ${(Math.floor(i / 9) * 100) / 8}%"></span>`;
}
function detail(i: number, fromSaved = false, back?: () => void) {
  clearPoint();
  if (!matches(i)) setScope("all");
  enterMap(area(i), i);
  const article = articles[i].cloneNode(true) as HTMLElement;
  const h = article.querySelector("h2")!,
    p = article.querySelector("p")!;
  const theme = ["#006865", "#173f81", "#88401f", "#08567b", "#80325b"][
    motifs[i].variant % 5
  ];
  h.innerHTML = displayName(i);
  const photo = photoCover(schools[i].name);
  h.outerHTML = `<div class="spot${photo ? " photographed" : ""}" style="--theme:${theme}"><small>${regions[districts[i]]}　/　${schools[i].private ? "私立" : schools[i].courses.length + "課程"}</small>${h.outerHTML}${photo || thumbnail(i)}</div>`;
  p.outerHTML =
    '<div class="placeLine">' +
    p.outerHTML +
    '<button id="star"></button></div>' +
    '<button class="route" id="schoolPoint">' +
    (home ? "通学トリップ・自宅から" : "通学トリップ・周辺と徒歩ルート") +
    "　›</button>";
  article.insertAdjacentHTML(
    "beforeend",
    nearby(schools[i].lon, schools[i].lat),
  );

  show(
    article.outerHTML +
      '<button class="back">' +
      (fromSaved ? "気になる高校" : "高校一覧") +
      "に戻る</button>",
  );
  el("schoolPoint").onclick = () => locate(schoolPoint(i));
  dialog
    .querySelectorAll<HTMLElement>("[data-near]")
    .forEach(
      (b) => (b.onclick = () => locate(allPoints[Number(b.dataset.near)], i)),
    );
  const cover = dialog.querySelector<HTMLElement>(".spot")!;
  if (photo) bindPhoto(cover, schools[i].name, thumbnail(i));
  cover.onpointerdown = (event) => {
    if ((event.target as Element).closest("button")) return;
    if (innerWidth > 850 || !event.isPrimary) return;
    cover.setPointerCapture(event.pointerId);
    const start = event.clientY + dialog.scrollTop;
    cover.onpointermove = (e) => {
      if (e.pointerId !== event.pointerId) return;
      dialog.scrollTop = Math.max(0, start - e.clientY);
      dialog.style.translate = "0 " + Math.max(0, e.clientY - start) + "px";
    };
    cover.onlostpointercapture = () => {
      cover.onpointermove = null;
      dialog.style.translate = "";
    };
    cover.onpointerup = (e) => {
      if (e.pointerId === event.pointerId && e.clientY - start > 70)
        dialog.close();
    };
  };
  const star = el("star"),
    name = schools[i].name;
  function refresh() {
    const active = saved.has(name);
    star.setAttribute("aria-pressed", String(active));
    star.innerHTML =
      el("saved").querySelector("svg")!.outerHTML +
      (active ? "保存済み" : "保存");
    counter();
  }
  refresh();
  star.onclick = () => {
    if (saved.has(name)) saved.delete(name);
    else saved.add(name);
    refresh();
    try {
      localStorage.setItem(key, JSON.stringify([...saved]));
    } catch {
      star.insertAdjacentText("beforeend", "（今回のみ）");
    }
  };
  dialog.querySelector<HTMLButtonElement>(".back")!.onclick = () =>
    back ? back() : list(false, fromSaved);
}
function list(
  focus = true,
  onlySaved = false,
  query = "",
  gallery = false,
  scroll = 0,
  group = onlySaved ? "all" : scope.value,
) {
  show(
    "<h2>" +
      (onlySaved ? "気になる高校" : "高校一覧") +
      '</h2><input type="search" aria-label="高校名・学科・住所・模型" placeholder="高校名・学科・住所・模型を検索"><div id="filters"></div><div class="listbar"><p id="count" aria-live="polite"></p><button id="gallery"></button></div><div id="rows"></div>',
  );
  const q = dialog.querySelector("input")!;
  q.value = query;
  const options = Array.from(scope.options);
  buttons(
    el("filters"),
    options.map((o) => o.text),
    options.findIndex((o) => o.value === group),
    (n) => {
      group = options[n].value;
      filter();
    },
  );
  const normalize = (s: string) =>
    s.normalize("NFKC").toLowerCase().replaceAll("高等学校", "高校");
  function layout() {
    el("rows").classList.toggle("gallery", gallery);
    el("gallery").innerHTML = gallery
      ? path("M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13") + "一覧へ"
      : path("M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z") +
        "模型で探す";
  }
  layout();
  el("gallery").onclick = () => {
    gallery = !gallery;
    layout();
    filter();
  };
  function filter() {
    let count = 0;
    el("rows").replaceChildren();
    schools.forEach((s, i) => {
      if (!matches(i, group) || (onlySaved && !saved.has(s.name))) return;
      if (
        !normalize(
          schoolName(i) +
            " " +
            (s.private ? "私立 普通科 " + s.private.track + " " : "県立 ") +
            s.address +
            " " +
            motifs[i].kind +
            " " +
            regions[area(i)] +
            " " +
            regions[districts[i]] +
            " " +
            s.courses.map((c) => c.dept).join(" "),
        ).includes(normalize(q.value.trim()))
      )
        return;
      const b = document.createElement("button");
      b.className = "row";
      const name = displayName(i);
      const city =
        s.address.replace(/^沖縄県(?:.*?郡)?/, "").match(/^.+?[市町村]/)?.[0] ??
        regions[area(i)];
      const v = value(i);
      b.innerHTML = `${thumbnail(i)}<strong>${name}${s.private?.note.startsWith("高校入試なし") ? '<span class="noExam">高校入試なし</span>' : ""}<span>${city}　<span class="track">${s.private ? s.private.track : s.courses.length + "課程"}</span></span><em>${motifs[i].kind}</em></strong>${s.private ? `<b class="privateBadge">私立</b>` : `<b>${format(v)}<i style="--level:${fraction(v) * 100}%;--tone:${color(v)}"></i></b>`}`;
      b.onclick = () => {
        const top = dialog.scrollTop;
        detail(i, onlySaved, () =>
          list(false, onlySaved, q.value, gallery, top, group),
        );
      };
      el("rows").append(b);
      count++;
    });
    if (!count)
      el("rows").innerHTML =
        onlySaved && !saved.size
          ? ""
          : "<p>該当する高校がありません。別の言葉で検索してください。</p>";
    el("count").textContent =
      group === "private" || group === "remote"
        ? count + " 校"
        : gallery
          ? count + " 校　／　創作模型"
          : count +
            "校 ｜ 県立" +
            metrics[metric] +
            (metric === 3 ? "（合計）" : "（校内最高）");
  }
  if (onlySaved) {
    q.insertAdjacentHTML(
      "beforebegin",
      "<p>学校の詳細で♡を押すと、このブラウザに保存できます。</p>",
    );
    q.hidden = !saved.size;
    el("gallery").hidden = !saved.size;
  }
  q.oninput = filter;
  filter();
  if (focus) q.focus();
  else dialog.scrollTop = scroll;
}
el("list").onclick = () => list(false);
el("search").onclick = () =>
  explore(show, detail, (p) => locate(p, target?.school ?? selected));
el("lines").onclick = (e) => {
  const id = (e.target as Element).closest<SVGElement>("[data-poi]")?.dataset
    .poi;
  if (id != null)
    locate(
      Number(id) < 0 ? roadPoints[-Number(id) - 1] : allPoints[Number(id)],
      target?.school ?? selected,
    );
};
el("saved").onclick = () => list(false, true);
el("about").onclick =
  el("help").onclick =
  el("credit").onclick =
    () => show(el("guide").innerHTML);
dialog.onclose = () => {
  dialog.style.translate = "";
  redraw();
};
el("close").onclick = () => dialog.close();
// A touchscreen can dispatch the click to the newly opened backdrop after a
// canvas pointerup. Close only if this gesture also started on the backdrop.
let backdropStart = false;
dialog.addEventListener("pointerdown", (e) => {
  backdropStart = e.target === dialog;
});
dialog.onclick = (e) => {
  const fromBackdrop = backdropStart;
  backdropStart = false;
  if (
    fromBackdrop &&
    e.target === dialog &&
    !(
      e.clientX >= dialog.offsetLeft &&
      e.clientX <= dialog.offsetLeft + dialog.offsetWidth &&
      e.clientY >= dialog.offsetTop &&
      e.clientY <= dialog.offsetTop + dialog.offsetHeight
    )
  )
    dialog.close();
};
el("directory").hidden = true;
function project(lon: number, lat: number) {
  return new T.Vector3(
    (((180 + lon) / 360) * 2048 - 1752) * 256,
    0,
    ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 1024 - 868) *
      256,
  );
}
async function init() {
  const scene = new T.Scene();
  const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 1, 20000),
    perspective = new T.PerspectiveCamera();
  let cam: T.PerspectiveCamera | T.OrthographicCamera = ortho;
  const samples: ((x: number, z: number) => number | undefined)[] = [];
  function height(x: number, z: number) {
    for (const sample of samples) {
      const result = sample(x, z);
      if (result !== undefined) return result;
    }
    return 0;
  }
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.addEventListener("webglcontextlost", () => {
    el("loading").hidden = false;
    el("loading").textContent =
      "3D描画を再開しています。高校一覧も利用できます。";
  });
  canvas.addEventListener("webglcontextrestored", () => {
    el("loading").hidden = true;
    redraw();
  });
  el("world").append(canvas);
  const loader = new T.TextureLoader();
  const precise = nahaTerrain().catch(() => undefined);
  const terrain = await Promise.all(
    tiles.map(async ([x, y, w, h], i) => {
      const img = new Image();
      img.src = "./" + i + ".png";
      const [texture] = await Promise.all([
        loader.loadAsync("./" + i + ".webp"),
        img.decode(),
      ]);
      texture.colorSpace = T.SRGBColorSpace;
      texture.anisotropy = 2;
      const c = document.createElement("canvas"),
        a = (c.width = img.width),
        b = (c.height = img.height),
        ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, a, b).data;
      const g = new T.PlaneGeometry(w, h, a - 1, b - 1);
      g.rotateX(-Math.PI / 2);
      for (let n = 0; n < a * b; n++)
        g.attributes.position.setY(n, (data[4 * n] / 11) ** 2 * 0.019);
      // Merge contiguous sea cells into two triangles per run.
      const indices: number[] = [];
      for (let row = 0; row < b - 1; row++) {
        for (let col = 0; col < a - 1;) {
          const left = row * a + col;
          function flat(n: number) {
            return !data[n * 4] && !data[(n + a) * 4];
          }
          if (flat(left))
            while (
              col < a - 2 &&
              flat(row * a + col + 1) &&
              flat(row * a + col + 2)
            )
              col++;
          const right = row * a + ++col;
          indices.push(left, left + a, right, left + a, right + a, right);
        }
      }
      g.setIndex(indices);
      g.computeVertexNormals();
      const m = new T.Mesh(
        g,
        new T.MeshLambertMaterial({
          map: texture,
          transparent: true,
          side: T.FrontSide,
          alphaTest: 0.02,
        }),
      );
      m.position.set((x - 1752) * 256 + w / 2, 0, (y - 868) * 256 + h / 2);
      m.renderOrder = -5;
      m.material.depthWrite = false;
      samples.push((wx, wz) => {
        const u = ((wx - m.position.x) / w + 0.5) * (a - 1),
          v = ((wz - m.position.z) / h + 0.5) * (b - 1);
        if (u < 0 || v < 0 || u >= a - 1 || v >= b - 1) return;
        const ix = Math.floor(u),
          iy = Math.floor(v),
          index = iy * a + ix;
        const row = (k: number) =>
          T.MathUtils.lerp(
            g.attributes.position.getY(k),
            g.attributes.position.getY(k + 1),
            u - ix,
          );
        return T.MathUtils.lerp(row(index), row(index + a), v - iy);
      });
      scene.add(m);
      return m;
    }),
  );
  const dem = await precise;
  if (dem) samples.unshift(dem);
  canvas.dataset.nahaDem = String(!!dem);
  const photo = aerial(scene, height, schedule);
  let imagery = false;
  el("imagery").onclick = () => {
    imagery = !imagery;
    el("imagery").setAttribute("aria-pressed", String(imagery));
    el("imagery").textContent = imagery ? "地図" : "航空";
    if (imagery) {
      const core = inNahaCore(state.x, state.z);
      animate({
        ...state,
        extent: Math.max(
          12,
          Math.min(state.extent, (core ? 19 : 36) * Math.min(1, H / W)),
        ),
        pitch: core ? 0.76 : 1.18,
      });
    } else schedule();
  };
  scene.add(new T.AmbientLight(0xffffff, 2.15));
  const sun = new T.DirectionalLight(0xffffff, 1.3);
  sun.position.set(-5, 7, -4);
  scene.add(sun);
  const clip = instanceView();
  scene.onBeforeRender = (_, root, camera) => {
    if (player?.active) clip.start(root, camera, sun);
  };
  const overlay = new T.Scene();
  overlay.add(new T.AmbientLight(0xffffff, 1.92));
  const keyLight = new T.DirectionalLight(0xfff7e9, 2.14);
  keyLight.position.set(-4, 8, 5);
  overlay.add(keyLight);
  const makeSchool = campusKit();
  const focusRing = new T.Mesh(
    new T.RingGeometry(5.7, 6.15, 64).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0xffffff }),
  );
  const focusWash = new T.Mesh(
    new T.RingGeometry(5.25, 7, 64).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  );
  focusRing.add(focusWash);
  overlay.add(focusRing);

  let chart = false;
  const modes = el("display").querySelectorAll("button");
  modes.forEach(
    (button, j) =>
      (button.onclick = () => {
        chart = j === 1;
        if (chart && (motion ?? state).pitch > 1.1)
          animate({ ...state, pitch: 0.56 });
        modes.forEach((b, k) =>
          b.setAttribute("aria-pressed", String(j === k)),
        );
        schedule();
      }),
  );
  const scale = document.createElement("div");
  scale.id = "scale";
  el("world").append(scale);
  const overviewImages = terrain.map((m) => m.material.map!.image as HTMLImageElement);
  player = tour(scene, project, height, schedule, overviewImages, () =>
    target
      ? {
          area: areaOf(target),
          to: {
            lon: target.lon,
            lat: target.lat,
            campus: target.school != null,
          },
        }
      : undefined,
  );
  if (
    departure &&
    target &&
    areaOf(target) === areaOf(departure) &&
    summary.textContent !== "計算中…"
  )
    el("tourButtons").hidden = false;
  const drawStreets = streets(scene, height, schedule);
  const drawMarks = prepare(project, height, schedule);
  const bars = schools.map((s, i) => {
    const pos = project(s.lon, s.lat);
    const kit = makeSchool(motifs[i]);
    overlay.add(kit.model, kit.pin, kit.column);
    return { ...kit, pos, x: 0, y: 0, r: 0 };
  });
  let W = 0,
    H = 0,
    pending = 0;
  const views = [
    [127.949, 26.47, 1080],
    [126.755, 26.34, 370],
    [125.295, 24.797, 605],
    [124.19, 24.423, 560],
    [127.706, 26.212, 202],
    [127.81, 26.338, 365],
    [128.004, 26.603, 640],
    [127.708, 26.151, 335],
  ];
  function preset(i: number) {
    const focus = target ?? pickAnchor;
    if (focus) {
      const { x, z } = project(focus.lon, focus.lat);
      return {
        x,
        z,
        extent: focus.kind === "地名" ? 150 : Math.max(24, (16 * H) / W),
        pitch: 0.79,
        yaw: -0.32,
      };
    }
    const [lon, lat, size] = views[region],
      portrait = W / H < 1;
    const center = i < 0 ? project(lon, lat) : bars[i].pos.clone();
    const overview = region === 0 && i < 0;
    const yaw = overview
      ? portrait
        ? -0.52
        : 0.3
      : region === 6 && i < 0
        ? -0.08
        : -0.42;
    const extent =
      i >= 0
        ? Math.max(71, (64 * H) / W)
        : overview
          ? portrait
            ? Math.max(2090, (800 * H) / W)
            : Math.max(size, (1860 * H) / W)
          : region >= 4
            ? Math.max(size, ((region === 4 ? 146 : size * 0.84) * H) / W)
            : Math.max(size, (size * 1.25 * H) / W);
    return {
      x: center.x,
      z: center.z,
      yaw,
      pitch: overview ? (portrait ? 0.89 : 0.68) : i >= 0 ? 0.49 : 0.5,
      extent,
    };
  }
  W = innerWidth;
  H = innerHeight;
  let state = preset(-1),
    motion: ReturnType<typeof preset> | null = null,
    last = 0;
  function schedule() {
    if (!pending) pending = requestAnimationFrame(render);
  }
  function animate(to: typeof state) {
    motion = to;
    canvas.dataset.moving = "true";
    last = performance.now();
    schedule();
  }
  fly = (i) => animate(preset(i));
  frameRoute = () => {
    if (!route || !target) return;
    const box = new T.Box3();
    for (const p of [...route.path, target])
      box.expandByPoint(project(p.lon, p.lat));
    const size = box.getSize(new T.Vector3()),
      middle = box.getCenter(new T.Vector3());
    animate({
      x: middle.x,
      z: middle.z,
      yaw: 0,
      pitch: Math.PI / 2,
      extent: Math.max(
        12,
        (1.45 * size.x * H) / Math.max(100, W - 100),
        (1.28 * size.z * H) / Math.max(100, H - 340),
      ),
    });
  };
  function resize() {
    if (document.body.classList.contains("welcome")) return;
    W = el("world").clientWidth;
    H = el("world").clientHeight;
    renderer.setPixelRatio(
      Math.min(devicePixelRatio, 2, Math.sqrt(3400000 / (W * H))),
    );
    renderer.setSize(W, H);
    state = preset(selected);
    motion = null;
    schedule();
  }
  window.addEventListener("resize", resize);
  resize();
  const order = labelOrder(districts);
  const tags = bars.map((_, i) => {
    const b = document.createElement("button");
    b.className = "tag";
    b.onclick = () => detail(i);
    b.hidden = true;
    el("labels").append(b);
    return b;
  });
  function update() {
    bars.forEach(({ tint, pin }, i) => {
      const v = value(i),
        col = schools[i].private ? "#8852c2" : color(v);
      tint.color.set(col);
      pin.material.color.set(col);
      tags[i].innerHTML =
        schoolName(i) +
        '<b style="background:' +
        new T.Color(col).multiplyScalar(0.52).getStyle() +
        '">' +
        (schools[i].private ? "私立" : format(v)) +
        "</b>";
    });
    schedule();
  }
  redraw = update;
  update();
  let previousFrame = 0,
    slow = 0,
    tourScale = 1;
  function render(now: number) {
    pending = 0;
    const movingTour = player?.moving;
    if (movingTour && previousFrame) {
      const dt = now - previousFrame;
      slow = dt > 65 ? slow + 1 : 0;
      if (slow >= 4) {
        tourScale = Math.max(0.62, tourScale * 0.8);
        slow = 0;
      }
    }
    previousFrame = movingTour ? now : 0;
    if (!player?.active) {
      tourScale = 1;
      slow = 0;
    }
    const ratio =
      Math.min(
        devicePixelRatio,
        2,
        Math.sqrt((movingTour ? 1250000 : 3400000) / (W * H)),
      ) * (movingTour ? tourScale : 1);
    if (W && H && renderer.getPixelRatio() !== ratio)
      renderer.setPixelRatio(ratio);
    if (player?.active) {
      const eye = player.frame(now, W, H, canvas);
      photo(false, 0, 0, 0, false);
      if (!player.city) drawStreets(eye, 0.01, false, false, canvas, true);
      if (!player.readyForPaint(canvas)) return;
      // Skip the island-wide mesh while the local street terrain is resident.
      for (const m of terrain) m.visible = !player.city && !Number(canvas.dataset.tiles);
      renderer.autoClear = true;
      renderer.toneMapping = T.NeutralToneMapping;
      renderer.toneMappingExposure = 1.08;
      try {
        renderer.render(scene, eye);
      } finally {
        clip.restore();
      }
      renderer.toneMapping = T.NoToneMapping;
      renderer.toneMappingExposure = 1;
      player.painted();
      player.city?.report(canvas);
      return;
    }
    if (motion) {
      const t = matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 1
        : 1 - Math.exp(-Math.max(8, now - last) / 120);
      last = now;
      let error = 0;
      for (const k of Object.keys(state) as (keyof typeof state)[]) {
        const diff = motion[k] - state[k];
        state[k] += diff * t;
        error += Math.abs(diff);
      }
      if (error < 0.015 || t === 1) {
        state = motion;
        motion = null;
      } else schedule();
    }
    const { x, z, pitch, yaw, extent } = state,
      px = extent / H,
      c = Math.cos(yaw),
      s = Math.sin(yaw),
      cp = Math.cos(pitch);
    const lon = ((1752 + x / 256) / 2048) * 360 - 180,
      lat =
        (Math.atan(Math.sinh((1 - (868 + z / 256) / 1024) * Math.PI)) * 180) /
        Math.PI;
    setCenter(lon, lat);
    const place = el("locality"),
      area = district({ lon, lat });
    place.hidden = !area || (!target && px > 0.19);
    place.textContent = area || "地図の中心";
    const overhead = cp < 0.01;
    canvas.dataset.tilt = String(Math.round(90 - (pitch * 180) / Math.PI));
    const reading = dialog.open && !!dialog.querySelector("article");
    const off =
      reading && W > 850 ? -Math.min(124, W * 0.095) : mobile() ? 0 : 90;
    const centerY =
      reading && W <= 850
        ? 0.325
        : mobile() && H > W
          ? target
            ? 0.46
            : 0.535
          : 0.5;
    const distance =
      (extent * (1.86 + 1.54 * T.MathUtils.smoothstep(px, 0.42, 1.2))) /
      Math.max(cp, 0.001);
    if (overhead) {
      cam = ortho;
      cam.left = (-W / 2 - off) * px;
      cam.right = (W / 2 - off) * px;
      cam.top = extent * centerY;
      cam.bottom = cam.top - extent;
    } else {
      cam = perspective;
      cam.fov = (2 * Math.atan(extent / (2 * distance)) * 180) / Math.PI;
      cam.aspect = W / H;
      cam.near = distance * 0.08;
      cam.far = distance * 6 + 200;
    }
    const range = cam === ortho ? 9000 : distance;
    const elevation =
      height(x, z) * (1 - T.MathUtils.smoothstep(extent, 18, 45));
    cam.position.set(
      x + range * s * cp,
      range * Math.sin(pitch) + elevation,
      z + range * c * cp,
    );

    cam.up.set(-s * Math.sin(pitch), cp, -c * Math.sin(pitch));
    cam.lookAt(x, elevation, z);
    cam.updateProjectionMatrix();
    if (cam === perspective) {
      cam.projectionMatrix.elements[8] = (-2 * off) / W;
      cam.projectionMatrix.elements[9] = 2 * centerY - 1;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    }
    cam.updateMatrixWorld();
    if (pickCallback) {
      const pos = new T.Vector3(x, elevation, z).project(cam);
      el("pickPin").style.left = ((pos.x + 1) * W) / 2 + "px";
      el("pickPin").style.top = ((1 - pos.y) * H) / 2 + "px";
      pickCenter = {
        lon,
        lat,
        kind: "ピン",
        name:
          (district({ lon, lat }) || "指定地点") +
          " " +
          lat.toFixed(5) +
          ", " +
          lon.toFixed(5),
      };
      (el("pickDone") as HTMLButtonElement).disabled = !!motion;
    }
    const photoSpan = extent * Math.max(W / H, 1);
    const usePhoto = imagery && photoSpan <= 128;
    drawStreets(
      cam,
      px,
      overhead || usePhoto,
      !!motion,
      canvas,
      false,
      usePhoto,
    );
    photo(imagery, x, z, photoSpan, !!motion);
    const meters =
      (40075017 / 524288 / Math.cosh((1 - (868 + z / 256) / 1024) * Math.PI)) *
      px;
    const len =
      [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000]
        .filter((m) => m / meters < 96)
        .pop() || 10;
    scale.style.width = len / meters + "px";
    scale.textContent = len >= 1000 ? len / 1000 + " km" : len + " m";
    el("north").style.transform = "rotate(" + yaw + "rad)";
    if (canvas.parentElement!.hasAttribute("data-detail") !== px < 0.79)
      canvas.parentElement!.toggleAttribute("data-detail", px < 0.79);
    terrain.forEach((m, i) => {
      m.material.alphaTest = px < 0.79 ? 0.975 : 0.02;
      m.visible =
        Math.abs(m.position.x - x) < tiles[i][2] * 0.6 + W * px &&
        Math.abs(m.position.z - z) < tiles[i][3] * 0.6 + extent * 2;
    });
    const small = mobile();
    const points: { i: number; x: number; y: number }[] = [];
    const graph = chart && !reading;
    focusRing.visible = false;
    canvas.dataset.selectedWidth = "0";
    const eye = new T.Vector3();
    bars.forEach((o, i) => {
      const { pos, column, model, pin } = o;
      const ground = height(pos.x, pos.z);
      const h =
        graph && value(i) != null
          ? (21 + fraction(value(i)) * 86) * (small ? 0.72 : 1) * px
          : 0;
      column.visible = model.visible = pin.visible = false;
      column.position.set(pos.x, ground + h / 2, pos.z);
      column.scale.set(12 * px, h, 12 * px);
      model.position.set(pos.x, ground, pos.z);
      pin.position.copy(model.position);
      const p = eye.set(pos.x, ground + h, pos.z).project(cam);
      o.x = o.y = -1e6;
      o.r = 0;
      if (!matches(i) || Math.abs(p.z) > 1) return;
      o.x = ((p.x + 1) * W) / 2;
      o.y = ((1 - p.y) * H) / 2;
      if (o.x > 0 && o.x < W && o.y > 0 && o.y < H)
        points.push({ i, x: o.x, y: o.y });
    });
    for (const { i, x: sx, y: sy } of points) {
      const o = bars[i];
      let gap = Infinity;
      for (const q of points)
        if (i !== q.i) gap = Math.min(gap, Math.hypot(sx - q.x, sy - q.y));
      const focus = i === selected;
      const base =
        (small ? 58 : 71) -
        (small ? 27 : 32) * T.MathUtils.smoothstep(px, 0.14, 1.36);
      const width =
        focus && reading
          ? small
            ? Math.min(78, W * 0.2, H * 0.118)
            : 96
          : Math.min(base * (focus ? 1.14 : 1), gap * (focus ? 0.74 : 0.87));
      o.column.visible = graph && value(i) != null;
      o.model.visible =
        !graph &&
        width >= (px > 1 ? 25 : 30) &&
        (focus ||
          (sy > (small ? 211 : 120) &&
            sy < H - (small ? 120 : 100) &&
            !(sx > W - 69 && sy > H - 370)));
      o.pin.visible = !o.column.visible && !o.model.visible;
      const diameter = focus
        ? T.MathUtils.clamp(gap * 0.72, 13, 22)
        : T.MathUtils.clamp(gap * 0.6, 10, overhead ? (small ? 19 : 24) : 18);
      o.pin.scale.setScalar(diameter * px);
      const depth = -eye
        .copy(o.model.position)
        .applyMatrix4(cam.matrixWorldInverse).z;
      const perspectiveScale = overhead ? 1 : depth / distance;
      o.model.scale.setScalar((width * px * perspectiveScale) / 10.7);
      o.pin.scale.multiplyScalar(perspectiveScale);
      if (focus && o.model.visible) {
        focusRing.visible = true;
        focusRing.position.copy(o.model.position);
        focusRing.scale.copy(o.model.scale);
        focusWash.material.color.copy(o.tint.color);
      }
      if (focus)
        canvas.dataset.selectedWidth = String(
          Math.round(o.model.visible ? width : diameter),
        );
      o.r = o.column.visible
        ? 9
        : o.model.visible
          ? width * 0.51
          : diameter * 0.5;
    }
    canvas.dataset.campuses = String(
      bars.filter((o) => o.model.visible).length,
    );
    canvas.dataset.chart = String(graph);
    renderer.autoClear = true;
    renderer.render(scene, cam);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(overlay, cam);
    const panel = document.querySelector("aside")!.getBoundingClientRect();
    const rects: number[][] = [];
    for (const control of reading ? [] : [scale, el("locate")]) {
      const r = control.getBoundingClientRect();
      if (r.width) rects.push([r.left, r.top, r.right, r.bottom]);
    }
    if (target) {
      const pos = project(target.lon, target.lat);
      pos.y = height(pos.x, pos.z);
      pos.project(cam);
      const x = ((pos.x + 1) * W) / 2,
        y = ((1 - pos.y) * H) / 2;
      pin.hidden = Math.abs(pos.z) > 1 || x < 0 || x > W || y < 0 || y > H;
      pin.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
      rects.push([x - 90, y - 72, x + 90, y + 15]);
    }
    let lines = "";
    if (route) {
      const projected = new T.Vector3();
      let shape = "",
        connected = false;
      for (const point of route.path) {
        projected.copy(project(point.lon, point.lat));
        projected.y = height(projected.x, projected.z);
        projected.project(cam);
        if (Math.abs(projected.z) > 1) {
          connected = false;
          continue;
        }
        const x = Math.round(((1 + projected.x) * W) / 2),
          y = Math.round(((1 - projected.y) * H) / 2);
        if (point === route.path[0])
          lines += `<circle cx="${x}" cy="${y}" r="8" fill="#135ddd" stroke="white" stroke-width="3"/>`;
        shape += (connected ? "L" : "M") + x + " " + y;
        connected = true;
      }
      lines =
        `<g id="footpath" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="${shape}" stroke="white" stroke-width="9"/><path d="${shape}" stroke="#1563db" stroke-width="5"/></g>` +
        lines;
    }
    tags.forEach((t) => (t.hidden = true));
    for (const i of [
      ...new Set([
        selected,

        ...order.filter((i) => region >= 4 && districts[i] === region),
        ...order.filter((i) => region !== 0 && px < 1 && bars[i].model.visible),
        ...order,
      ]),
    ]) {
      if (reading && i !== selected) continue;
      const p = points.find((p) => p.i === i);
      if (!p) continue;
      if (rects.length >= (small ? 7 : 12) && points.length > 12) break;
      const w =
          (schools[i].name.length + 2) * (small ? 11 : 13) +
          (schools[i].private ? 26 : format(value(i)).length * 9) +
          (small ? 34 : 45),
        h = small ? 28 : 32;
      const sign = p.x > W * 0.57 ? 1 : -1;
      const radius = bars[i].r;
      if (i === selected && bars[i].pin.visible) {
        lines += `<circle cx="${p.x}" cy="${p.y}" r="${radius + 2}" fill="none" stroke="white" stroke-width="5"/><circle cx="${p.x}" cy="${p.y}" r="${radius + 2}" fill="none" stroke="#093c54" stroke-width="2.5"/>`;
      }
      const above = radius * (bars[i].model.visible ? 1.62 : 1) + h / 2 + 6;
      for (const [dx, dy, extra = 0] of [
        [0, -above],
        [0, radius + h / 2 + 6],
        [sign, -34],
        [-sign, -38],
        [sign, 32],
        [-sign, 36],
        [sign, -76],
        [-sign, -86],
        [sign, 74],
        [-sign, 80],
        ...(i === selected
          ? [54, -54, 102, -102, 134, -134, 165, -165].flatMap((d) => [
              [sign, d, 24],
              [-sign, d, 24],
              [sign, d],
              [-sign, d],
            ])
          : []),
      ]) {
        const X = Math.round(
            p.x +
              (dx === 0
                ? -w / 2
                : dx > 0
                  ? radius + 9 + extra
                  : -radius - 9 - w - extra),
          ),
          Y = Math.round(p.y + dy - h / 2);
        if (
          X < 8 ||
          Y < (reading ? 75 : small ? (H < 500 ? 66 : 188) : 94) ||
          X + w > W - 8 ||
          Y + h > H - (small ? 121 : 127) ||
          (!small &&
            X < panel.right + 10 &&
            Y < panel.bottom + 10 &&
            Y + h > panel.top - 10) ||
          (X + w > W - 80 && Y > H - 370)
        )
          continue;
        if (
          rects.some(
            ([l, t, r, b]) =>
              X < r + 10 && X + w > l - 10 && Y < b + 10 && Y + h > t - 10,
          ) ||
          points.some(
            (q) =>
              q.x > X - bars[q.i].r &&
              q.x < X + w + bars[q.i].r &&
              q.y > Y - bars[q.i].r &&
              q.y < Y + h + bars[q.i].r * 1.4,
          )
        )
          continue;
        rects.push([X, Y, X + w, Y + h]);
        const tag = tags[i];
        tag.hidden = false;
        tag.style.left = X + "px";
        tag.style.top = Y + "px";
        tag.style.width = w + "px";
        tag.classList.toggle("focus", i === selected);
        tag.dataset.anchor = [Math.round(p.x), Math.round(p.y)].join(",");
        tag.dataset.align = dx ? "side" : dy < 0 ? "above" : "below";
        if (dx) {
          const tx = X + (dx > 0 ? 0 : w),
            ty = Y + h / 2;
          const f = radius / Math.hypot(tx - p.x, ty - p.y);
          lines += `<path stroke="#184560a8" stroke-width="1.4" fill="none" d="M${p.x + (tx - p.x) * f} ${p.y + (ty - p.y) * f} L${tx} ${ty}"/>`;
        }
        break;
      }
    }
    if (H > 500)
      rects.push([
        0,
        H - (small ? 146 : 114),
        W * 0.03 + len / meters + 4,
        H - (small ? 121 : 90),
      ]);
    for (const p of points) {
      const r = bars[p.i].r;
      rects.push([p.x - r, p.y - r * 1.38, p.x + r, p.y + r]);
    }
    for (const control of [place, card, el("tools")]) {
      const r = control.getBoundingClientRect();
      if (r.width) rects.push([r.left, r.top, r.right, r.bottom]);
    }
    lines += drawMarks(
      cam,
      px,
      W,
      H,
      small,
      rects,
      graph ? points : [],
      overhead,
      x,
      z,
      target,
    );
    for (const [name, lon, lat] of places) {
      const screen = project(lon, lat).project(cam);
      if (Math.abs(screen.z) > 1 || name === "那覇空港") continue;
      const cx = ((screen.x + 1) * W) / 2,
        cy = ((1 - screen.y) * H) / 2;
      const half = name.length * (small ? 6 : 8);
      if (
        cx < half + 10 ||
        cx > W - half - 10 ||
        cy < (small ? 188 : 110) ||
        cy > H - 110 ||
        (!small &&
          cx < panel.right + 45 &&
          cy > panel.top - 20 &&
          cy < panel.bottom + 20) ||
        (cx > W - 85 && cy > H - 370)
      )
        continue;
      if (
        rects.some(
          ([l, t, r, b]) =>
            cx + half + 6 > l &&
            cx - half - 6 < r &&
            cy + 14 > t &&
            cy - 14 < b,
        ) ||
        points.some(
          (q) =>
            Math.abs(cx - q.x) < half + 5 &&
            cy > q.y - 12 &&
            cy < q.y + (graph ? 54 : 13),
        )
      )
        continue;
      rects.push([cx - half, cy - 10, cx + half, cy + 10]);
      lines +=
        '<text text-anchor="middle" x="' +
        cx +
        '" y="' +
        (cy + 5) +
        '">' +
        name +
        "</text>";
    }
    el("lines").innerHTML = lines;
    canvas.dataset.visible = points.map((p) => p.i).join(",");
    canvas.dataset.moving = String(!!motion);
  }
  function zoom(f: number) {
    animate({
      ...state,
      extent: T.MathUtils.clamp(state.extent * f, 12, 3600),
    });
  }
  el("plus").onclick = () => zoom(0.65);
  el("minus").onclick = () => zoom(1.5);
  el("reset").onclick = () => {
    clearPoint();
    selected = -1;
    fly(-1);
  };
  const setPitch = (angle: number) =>
    T.MathUtils.clamp(angle, 0.34, chart ? 1.1 : Math.PI / 2);
  canvas.tabIndex = 0;
  canvas.setAttribute(
    "aria-label",
    "高校地図。上下で傾き、左右で回転、プラスとマイナスで拡大縮小",
  );
  canvas.onkeydown = (e) => {
    if (e.key === "+" || e.key === "-") zoom(e.key === "+" ? 0.65 : 1.5);
    else if (e.key === "ArrowUp" || e.key === "ArrowDown")
      animate({
        ...(motion ?? state),
        pitch: setPitch(
          (motion ?? state).pitch + (e.key === "ArrowUp" ? 0.23 : -0.23),
        ),
      });
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight")
      animate({
        ...(motion ?? state),
        yaw: (motion ?? state).yaw + (e.key === "ArrowLeft" ? 0.23 : -0.23),
      });
    else return;
    e.preventDefault();
  };
  el("north").onclick = () => animate({ ...state, yaw: 0 });
  canvas.onwheel = (e) => {
    e.preventDefault();
    motion = null;
    state.extent = T.MathUtils.clamp(
      state.extent * Math.exp(e.deltaY * 0.0013),
      12,
      3600,
    );
    schedule();
  };
  canvas.oncontextmenu = (e) => e.preventDefault();
  const pointers = new Map<number, PointerEvent>();
  let moved = 0;
  canvas.onpointerdown = (e) => {
    motion = null;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
    moved = pointers.size > 1 ? 20 : 0;
  };
  canvas.onpointermove = (e) => {
    const old = pointers.get(e.pointerId);
    if (!old) return;
    const dx = e.clientX - old.clientX,
      dy = e.clientY - old.clientY;
    moved += Math.hypot(dx, dy);
    const other = [...pointers.values()].find(
      (p) => p.pointerId !== e.pointerId,
    );
    if (other || e.buttons === 2 || e.shiftKey) {
      if (other) {
        const dist = (p: PointerEvent) =>
          Math.max(
            1,
            Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY),
          );
        state.extent = T.MathUtils.clamp(
          (state.extent * dist(old)) / dist(e),
          12,
          3600,
        );
      }
      const f = state.extent / H / (other ? 2 : 1),
        u = dy / Math.sin(state.pitch),
        c = Math.cos(state.yaw),
        s = Math.sin(state.yaw);
      state.x -= f * (dx * c + u * s);
      state.z -= f * (u * c - dx * s);
    } else {
      state.yaw -= dx * 0.006;
      state.pitch = setPitch(state.pitch + dy * 0.006);
    }
    pointers.set(e.pointerId, e);
    schedule();
  };
  canvas.onpointercancel = (e) => pointers.delete(e.pointerId);
  canvas.onpointerup = (e) => {
    pointers.delete(e.pointerId);
    if (moved > 6 || e.button !== 0) return;
    if (pickCallback) {
      const ray = new T.Raycaster();
      ray.setFromCamera(
        new T.Vector2((e.clientX / W) * 2 - 1, 1 - (e.clientY / H) * 2),
        cam,
      );
      const v = new T.Vector3();
      if (ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), v)) {
        if (state.extent < 45)
          ray.ray.intersectPlane(
            new T.Plane(new T.Vector3(0, 1, 0), -height(v.x, v.z)),
            v,
          );
        animate({
          ...state,
          x: v.x,
          z: v.z,
          extent: Math.max(
            8,
            Math.min(state.extent, Math.max(12, state.extent * 0.35)),
          ),
        });
      }
      return;
    }
    const d = (o: (typeof bars)[number]) =>
      Math.hypot(o.x - e.clientX, o.y - e.clientY);
    const closest = bars.slice().sort((a, b) => d(a) - d(b))[0];
    if (d(closest) < Math.max(17, closest.r)) detail(bars.indexOf(closest));
    else {
      const ray = new T.Raycaster();
      ray.setFromCamera(
        new T.Vector2((e.clientX / W) * 2 - 1, 1 - (e.clientY / H) * 2),
        cam,
      );
      const hit = ray.intersectObjects(
        bars.flatMap((o) =>
          o.column.visible ? [o.column] : o.model.visible ? [o.model] : [],
        ),
      )[0];
      if (hit)
        detail(
          bars.findIndex(
            (o) =>
              o.column === hit.object ||
              o.model === hit.object ||
              o.model === hit.object.parent,
          ),
        );
    }
  };
  el("loading").hidden = true;
  if (pendingPilot) {
    pendingPilot = false;
    if (location.hash === "#map") void openPilot();
    return;
  }
  if (!dialog.open && !target) {
    const tip = document.createElement("div");
    tip.id = "gesture";
    tip.textContent = mobile()
      ? "1本指で回転・傾き　2本指で移動・拡大"
      : "上下にドラッグで傾き、左右で回転";
    el("world").append(tip);
    const hide = () => {
      tip.remove();
      window.removeEventListener("pointerdown", hide);
    };
    window.addEventListener("pointerdown", hide);
    setTimeout(hide, 3600);
  }
}
el("tripEntry").onclick = () => {
  show(
    `<h2>通学トリップ</h2><p>高校を選んで、通学路を歩いたり、車やバスの車窓を体験したりできます。</p><label>通いたい高校<select id="tripSchool"></select></label><button class="route" id="tripSearch">住所・場所から探す</button><button class="back" id="tripGps">現在地から</button>${home ? '<button class="back" id="tripHome">自宅から</button>' : ""}<p>⇅ で帰り道に切り替えられます。</p><button class="route" data-commute>お試し　県庁前駅 → 首里高校</button>`,
  );
  const school = el("tripSchool") as HTMLSelectElement;
  for (const item of originOptions)
    school.add(new Option(item.text, item.value));
  school.value = String(schools.findIndex((s) => s.name === "首里"));
  const to = () => schoolPoint(Number(school.value));
  el("tripSearch").onclick = () => {
    const dest = to();
    explore(
      show,
      () => {},
      (p) => setPair(p, dest),
      true,
    );
    dialog.querySelector("h2")!.textContent = "出発地を探す";
  };
  el("tripGps").onclick = () => {
    locate(to());
    origin.value = "gps";
    updateRange();
  };
  if (home) el("tripHome").onclick = () => locate(to());
};
function sampleTrip() {
  setPair(
    { name: "県庁前駅", kind: "駅", lon: 127.67933, lat: 26.21438 },
    schoolPoint(schools.findIndex((s) => s.name === "首里")),
  );
}
if (location.hash === "#kokusai") void openPilot();
else if (location.hash === "#map") enterMap(0);
else if (location.hash === "#commute") sampleTrip();
else if (location.hash === "#trip") travel();
else if (tripLinks.includes(location.hash)) openSample();
document.addEventListener("click", (e) => {
  if ((e.target as Element).closest("[data-pilot]")) void openPilot();
  if ((e.target as Element).closest("[data-commute]")) sampleTrip();
});
