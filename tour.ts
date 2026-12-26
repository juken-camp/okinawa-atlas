import { roadSpan } from "./street-profile";
import { tripMap } from "./trip-map";
import { stroll } from "./roam";
import { assetsPending, streetImage, dashboard } from "./drive-assets";
import type { districtScene } from "./kokusai";
type District = Awaited<ReturnType<typeof districtScene>>;
import { maneuvers, guidance, distanceText } from "./guidance";
import { sky } from "./light";
import { instruments, movable } from "./cockpit";
import { corridor } from "./clearance";
import { deck } from "./profile";
import { roadMaterial } from "./road";
import { points, loadPlaces, schoolPoint } from "./explore";
import { scenery } from "./scenery";
import { guide, type Street, type Town } from "./street-guide";
import { schools } from "./motifs";
import { district, packed } from "./locality";
import * as T from "three";
import type { Route } from "./foot";
import type { Trip } from "./transit";
import "./tour.css";

const el = (id: string) => document.getElementById(id)!;
const format = (seconds: number) =>
  Math.floor(seconds / 60) +
  ":" +
  String(Math.floor(seconds % 60)).padStart(2, "0");
export function tour(
  scene: T.Scene,
  project: (lon: number, lat: number) => T.Vector3,
  height: (x: number, z: number) => number,
  schedule: () => void,
  terrain: HTMLImageElement[],
  goal: () =>
    | { area: number; to: { lon: number; lat: number; campus: boolean } }
    | undefined,
) {
  const panel = document.createElement("section");
  panel.id = "tour";
  panel.hidden = true;
  panel.innerHTML = `<div id="waitingStreet" role="status"><div><i></i><strong>出発地点の街並みを準備中</strong><span id="waitingName"></span></div></div><div id="look" tabindex="0" aria-label="ドラッグや矢印キーで見回す"></div>
 <div id="vehicle"><div class="wheel"></div><div class="busCabin" aria-hidden="true"><i class="windowSill"></i><i class="strap"></i><div class="busRail"><i>とまります</i></div></div></div>
 <div class="tripTop"><span id="cueIcon" aria-hidden="true"></span><div><b id="cueText"></b><div id="tripName"></div><div id="stage"></div></div><button id="switchMode">徒歩へ</button><button id="endTour">終了</button>
 <button id="streetGuide" aria-haspopup="dialog" aria-controls="tripMap" hidden><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg><span><strong id="guideAddress"></strong><span id="guideNote"></span></span><span id="guideHeading"></span></button></div>
 <button id="panorama" hidden>風景のみ</button><span id="pCredit" hidden>PLATEAU · 国土地理院<span class="coverBy"> · © ESA WorldCover 2021</span> · © OpenStreetMap contributors</span>
 <button id="windowView" hidden>左の車窓</button>
 <button id="mini" aria-label="周辺地図と全経路を開く" aria-haspopup="dialog" aria-controls="tripMap"><canvas width="220" height="220"></canvas><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 5h5v5m0-5-5 5m-5 0v5h5m-5 0 5-5"/></svg></button>
 <div id="landmark" hidden></div><div id="tripCompass"></div><button id="front">正面へ</button>
 <div class="cockpit"><div id="tripTools"><button id="moveControls" aria-label="操作パネルを移動。ドラッグまたはタップ">⠿ 移動</button><div id="lookTip"></div><select id="weather" aria-label="時間帯・天候の演出"><option value="sun">☀ 昼</option><option value="sunset">夕暮れ</option><option value="night">夜</option><option value="rain">雨</option></select><button id="fold" aria-expanded="true" aria-label="操作をたたむ">⌄</button></div><span id="routeStatus" role="status"></span><div><b id="remain"></b><span id="clock"></span></div>
 <input id="seek" type="range" aria-label="再生位置" min="0" max="10000" value="0">
 <div class="playRow"><button id="play"></button><label><span id="paceLabel">徒歩</span> <input id="pace" type="number" min="1" max="12" step=".1" value="4.8"> km/h</label>
 <select id="speed" aria-label="再生速度"><option value="1">等速</option><option value="2">2倍</option><option value="5" selected>5倍</option><option value="10">10倍</option><option value="30">30倍</option><option value="60">60倍</option><option value="0">全体を1分</option></select>
 <button id="view">上空</button></div>
 <div id="transfers" hidden><button id="board"></button><button id="alight"></button></div><div class="tourInfo"><span id="notice"></span><button id="extraBuildings" aria-pressed="false">建物補完 ・ 切</button></div><small>© OpenStreetMap contributors · 国土地理院 · PLATEAU<span class="coverBy"> · © ESA WorldCover 2021</span> <a id="pilotSources" href="./kokusai/credits.txt" target="_blank" rel="noopener" hidden>出典詳細</a></small></div>`;
  document.querySelector("main")!.append(panel);
  const guideBar = el("streetGuide");
  const street = guide();
  let roadData: Promise<void> | undefined,
    townData: Promise<void> | undefined,
    placesData: Promise<void> | undefined;
  guideBar.onclick = () => el("mini").click();
  const top = panel.querySelector<HTMLElement>(".tripTop")!;
  new ResizeObserver(() => {
    if (top.offsetHeight && !panel.classList.contains("warming"))
      panel.style.setProperty(
        "--guide-end",
        top.offsetTop + top.offsetHeight + 9 + "px",
      );
  }).observe(top);
  const extra = el("extraBuildings");
  extra.onclick = () => {
    if (
      !cam.userData.infill &&
      !confirm(
        "国土地理院に周辺の区画番号を送信し、地図に足りない建物を補います。高さや外観は推定です。このページを開いている間、有効にしますか？",
      )
    )
      return;
    cam.userData.infill = !cam.userData.infill;
    extra.setAttribute("aria-pressed", String(cam.userData.infill));
    extra.textContent = cam.userData.infill
      ? "建物補完 ・ 読込中"
      : "建物補完 ・ 切";
    schedule();
  };
  const gauge = instruments(panel.querySelector(".wheel")!);
  const controls = panel.querySelector<HTMLElement>(".cockpit")!;
  movable(controls, el("moveControls"));
  el("fold").onclick = () => {
    const folded = controls.classList.toggle("compact");
    el("fold").setAttribute("aria-expanded", String(!folded));
    el("fold").setAttribute(
      "aria-label",
      folded ? "操作を広げる" : "操作をたたむ",
    );
    el("fold").textContent = folded ? "⌃" : "⌄";
  };
  let switching: Worker | undefined;
  const toggle = el("switchMode") as HTMLButtonElement;
  function cancelSwitch() {
    switching?.terminate();
    switching = undefined;
    toggle.disabled = false;
    el("routeStatus").textContent = "";
  }
  toggle.onclick = () => {
    if (roam.active) return;
    if (active && city) {
      // Both lanes use the same surveyed station. Preserve progress and pause.
      car = !car;
      toggle.textContent = car ? "徒歩へ" : "車へ";
      last = 0;
      faceForward();
      schedule();
      return;
    }
    const dest = goal();
    if (!active || !dest || switching) return;
    const pos = legs[leg].at(fraction),
      byCar = !car;
    const wasPlaying = playing;
    pause();
    toggle.disabled = true;
    el("routeStatus").textContent =
      "この地点からの" + (byCar ? "車道" : "徒歩経路") + "を検索中…";
    const worker = (switching = new Worker(
      new URL("./foot.worker.ts", import.meta.url),
      { type: "module" },
    ));
    worker.onmessage = ({ data }) => {
      if (switching !== worker) return;
      cancelSwitch();
      const r: Route | undefined = data.route;
      if (!r || r.length < 1 || r.gaps[0] > 40) {
        el("routeStatus").textContent =
          "付近に接続できる道がありません。位置を変えてお試しください";
        return;
      }
      start(r, destination, undefined, byCar);
      if (!wasPlaying) pause();
      el("routeStatus").textContent =
        "ここから再計算" +
        (r.gaps[0] >= 2
          ? "・開始地点まで約" + Math.round(r.gaps[0]) + " mを省略"
          : "");
    };
    worker.onerror = () => {
      if (switching === worker) {
        cancelSwitch();
        el("routeStatus").textContent = "経路を取得できませんでした";
      }
    };
    worker.postMessage({
      ...dest,
      from: unproject(pos),
      car: byCar,
      ticket: 1,
    });
  };
  function unproject(p: T.Vector3) {
    return {
      lon: ((1752 + p.x / 256) / 2048) * 360 - 180,
      lat:
        (Math.atan(Math.sinh((1 - (868 + p.z / 256) / 1024) * Math.PI)) * 180) /
        Math.PI,
    };
  }
  const seek = el("seek") as HTMLInputElement,
    pace = el("pace") as HTMLInputElement,
    speed = el("speed") as HTMLSelectElement;
  const mini = tripMap(
    project,
    terrain,
    () => {
      const resume = playing;
      pause();
      return resume;
    },
    () => {
      playing = true;
      last = 0;
      schedule();
    },
  );
  const cam = new T.PerspectiveCamera(68, 1, 0.002, 12);
  const roam = stroll(
    panel,
    scene,
    cam,
    () => {
      cancelSwitch();
      pause();
    },
    schedule,
  );
  let warming = false,
    deadline = 0,
    wake = 0;
  function readyForPaint(canvas: HTMLCanvasElement) {
    return (
      !warming ||
      performance.now() >= deadline ||
      (!assetsPending() && (!!city || canvas.dataset.mapReady === "true"))
    );
  }
  function painted() {
    if (!warming) return;
    warming = false;
    last = 0;
    clearTimeout(wake);
    panel.classList.remove("warming");
    schedule();
  }
  let active = false,
    playing = false,
    high = false,
    lift = 0,
    windowSide = 0,
    windowAngle = 0,
    cameraTime = 0,
    progress = 0,
    last = 0,
    leg = 0,
    fraction = 0;
  let trip: Trip | undefined,
    destination = "",
    legs: ReturnType<typeof prepare>[] = [];
  function prepare(route: Route, index: number) {
    const points = route.path.map((p) => project(p.lon, p.lat));
    const lengths = [0];
    for (let i = 1; i < points.length; i++)
      lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
    const size = lengths[lengths.length - 1];
    function at(t: number) {
      const d = T.MathUtils.clamp(t, 0, 1) * size;
      let lo = 0,
        hi = points.length - 1;
      while (hi - lo > 1) {
        const mid = (hi + lo) >> 1;
        if (lengths[mid] < d) lo = mid;
        else hi = mid;
      }
      return points[lo]
        .clone()
        .lerp(points[hi], (d - lengths[lo]) / (lengths[hi] - lengths[lo] || 1));
    }
    // Follow the actual polyline, sampling the terrain between junctions.
    const walking = !car && index !== 1;
    const vertices: number[] = [],
      uv: number[] = [];
    const count = Math.min(100000, Math.max(2, Math.ceil(route.length / 1.5)));
    for (let i = 0; i <= count; i++) {
      const p = at(i / count),
        v = at((i + 1) / count)
          .sub(at((i - 1) / count))
          .normalize()
          .multiplyScalar(roadSpan / 138);
      // Cut a level road cross-section through sloping terrain.
      const y = height(p.x, p.z) + 0.002;
      uv.push(0, (i * route.length) / count, 1, (i * route.length) / count);
      vertices.push(p.x - v.z, y, p.z + v.x, p.x + v.z, y, p.z - v.x);
    }
    const g = new T.BufferGeometry(),
      idx: number[] = [];
    for (let i = 0; i < count * 2; i += 2)
      idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    g.userData.deck = deck(vertices, route.length);
    g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
    g.setIndex(idx);
    g.userData.walk = walking;
    g.setAttribute(
      "offsetM",
      new T.BufferAttribute(
        new Float32Array((count + 1) * 2).fill(walking ? 0 : 1.17),
        1,
      ),
    );
    g.setAttribute(
      "crossingM",
      new T.BufferAttribute(new Float32Array((count + 1) * 2).fill(20), 1),
    );
    g.userData.under = new Uint8Array(count + 1);
    g.userData.tags = new Uint16Array(count + 1);
    g.setAttribute(
      "streetInfo",
      new T.BufferAttribute(new Uint8Array((count + 1) * 8), 4),
    );
    g.userData.fallback = car || index === 1 ? 5.8 : 2;
    g.setAttribute(
      "roadWidth",
      new T.BufferAttribute(
        new Float32Array((count + 1) * 2).fill(g.userData.fallback),
        1,
      ),
    );
    g.setAttribute(
      "junction",
      new T.BufferAttribute(new Float32Array((count + 1) * 4), 2),
    );
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    const road = roadMaterial(schedule, walking, points[0]);
    const ribbon = new T.Mesh(g, road.m);
    ribbon.renderOrder = 10;
    ribbon.receiveShadow = true;
    g.computeVertexNormals();
    scene.add(ribbon);
    return {
      at,
      size,
      points,
      lengths,
      ribbon,
      road,
      length: route.length,
      turns: maneuvers(at, route.length),
      blocked: corridor(at, route.length, walking ? 5.85 / 69 : undefined),
    };
  }
  let box = new T.Box3();
  let landmarks: { name: string; position: T.Vector3 }[] = [];
  const sign = el("landmark");
  function nearbySigns() {
    let best = Infinity;
    sign.hidden = true;
    for (const item of landmarks) {
      const d = cam.position.distanceTo(item.position);
      if (d > 2.4 || d < 0.15 || d >= best) continue;
      const v = item.position.clone().project(cam);
      if (
        v.z > 1 ||
        v.z < 0 ||
        Math.abs(v.x) > 0.59 ||
        v.y < -0.24 ||
        v.y > 0.68
      )
        continue;
      best = d;
      sign.hidden = false;
      sign.textContent = item.name;
      sign.style.left = 50 + v.x * 50 + "%";
      sign.style.top = Math.max(34, 47 - v.y * 50) + "%";
    }
  }

  let car = false,
    yaw = 0,
    tilt = 0,
    decor: ReturnType<typeof scenery> | undefined;
  const look = el("look");
  let drag: { x: number; y: number; id: number } | undefined;
  function faceForward() {
    yaw = tilt = 0;
    schedule();
  }
  el("front").onclick = () => {
    windowSide = 0;
    faceForward();
  };
  look.onpointerdown = (e) => {
    if (!e.isPrimary) return;
    if (switching) cancelSwitch();
    pause();
    look.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  look.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    yaw += (e.clientX - drag.x) * 0.008;
    tilt = high
      ? 0
      : T.MathUtils.clamp(tilt + (e.clientY - drag.y) * 0.006, -0.95, 1.1);
    drag.x = e.clientX;
    drag.y = e.clientY;
    schedule();
  };
  look.onpointerup = look.onpointercancel = () => {
    drag = undefined;
  };
  look.onkeydown = (e) => {
    if (roam.active && e.key === " ") return;
    if (e.key === " ") {
      e.preventDefault();
      el("play").click();
      return;
    }
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    pause();
    yaw += e.key === "ArrowLeft" ? 0.15 : e.key === "ArrowRight" ? -0.15 : 0;
    tilt = high
      ? 0
      : T.MathUtils.clamp(
          tilt + (e.key === "ArrowUp" ? 0.1 : e.key === "ArrowDown" ? -0.1 : 0),
          -0.95,
          1.1,
        );
  };
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let walkSpeed = "4.8",
    carSpeed = "30",
    busSpeed = "24";

  const dome = new T.Mesh(
    new T.SphereGeometry(10, 64, 36),
    new T.MeshBasicMaterial({
      side: T.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  dome.renderOrder = -10;
  const lighting = sky(scene, dome, schedule);
  let streetTime = 0,
    previousProgress = 0;
  let city: District | undefined,
    oldFactor = speed.value;
  el("panorama").onclick = () => {
    const hide = panel.classList.toggle("panorama");
    el("panorama").textContent = hide ? "操作を表示" : "風景のみ";
    el("pCredit").hidden = !hide;
    schedule();
  };
  function stop() {
    if (!active) return;
    cancelSwitch();
    if (roam.active) roam.leave();
    clearTimeout(wake);
    warming = false;
    panel.classList.remove("warming", "panorama");
    el("panorama").hidden = el("pCredit").hidden = true;
    if (city) {
      city.dispose();
      city = undefined;
      cam.layers.set(0);
      panel.classList.remove("pilot");
      speed.value = oldFactor;
    }
    decor?.dispose();
    decor = undefined;
    delete cam.userData.roadside;
    delete cam.userData.road;
    delete cam.userData.blocked;
    drag = undefined;
    active = playing = false;
    panel.hidden = true;
    document.body.classList.remove("touring");
    lighting.stop();
    scene.fog = null;
    dome.removeFromParent();
    scene.background = null;
    for (const l of legs) {
      l.ribbon.removeFromParent();
      l.ribbon.geometry.dispose();
      l.ribbon.material.dispose();
    }
    mini.stop();
    legs = [];
    schedule();
  }
  function start(
    r: Route,
    name: string,
    bus?: Trip,
    byCar = false,
    district?: District,
  ) {
    stop();
    city = district;
    streetTime = previousProgress = 0;
    warming = true;
    deadline = performance.now() + 12000;
    wake = window.setTimeout(schedule, 12050);
    panel.classList.add("warming");
    el("waitingName").textContent = name;
    el("panorama").hidden = false;
    el("panorama").textContent = "風景のみ";
    if (byCar) dashboard(schedule);

    if (city) {
      scene.add(city.root);
      cam.layers.set(1);
      panel.classList.add("pilot");

      oldFactor = speed.value;
      speed.value = "1";
    }
    trip = bus;
    destination = name;
    car = byCar;
    el("pilotSources").hidden = false;
    toggle.hidden = !!bus;
    toggle.textContent = car ? "徒歩へ" : "車へ";
    high = false;
    lift = windowAngle = windowSide = cameraTime = 0;
    panel.classList.remove("overhead");
    el("view").textContent = "上空";
    faceForward();
    panel.dataset.mode = "";
    pace.value = car ? carSpeed : walkSpeed;
    pace.max = car ? "80" : "12";
    el("paceLabel").textContent = car ? "車" : "徒歩";
    extra.hidden = !!city;
    if (!city) decor = scenery(scene, height, schedule);
    legs = (bus?.legs || [r]).map(prepare);
    mini.start(legs);
    street.reset();
    guideBar.hidden = true;
    townData ??= packed<Town[]>("guide-towns")
      .then(street.areas)
      .then(schedule)
      .catch(() => {
        townData = undefined;
      });
    roadData ??= packed<Street[]>("guide-roads")
      .then(street.roads)
      .then(schedule)
      .catch(() => {
        roadData = undefined;
      });
    placesData ??= loadPlaces()
      .then(() => {
        street.landmarks([...schools.map((_, i) => schoolPoint(i)), ...points]);
        schedule();
      })
      .catch(() => {
        placesData = undefined;
      });
    box = new T.Box3().setFromPoints(legs.flatMap((l) => l.points));
    landmarks = points
      .filter((p) =>
        [
          "駅",
          "バス停",
          "観光",
          "学校",
          "公園",
          "公共施設",
          "病院",
          "コンビニ",
        ].includes(p.kind),
      )
      .map((p) => ({
        name: p.name + (p.kind === "バス停" ? "（バス停）" : ""),
        position: project(p.lon, p.lat),
      }))
      .filter((p) => box.distanceToPoint(p.position) < 2.5);
    for (const { position: v } of landmarks) v.y = height(v.x, v.z) + 0.109;
    active = playing = true;
    el("routeStatus").textContent = "";
    progress = last = fraction = 0;
    leg = 0;
    el("transfers").hidden = !bus;
    if (bus) {
      el("board").textContent = "乗車 › " + bus.board;
      el("alight").textContent = "下車 › " + bus.exit;
    }
    panel.hidden = false;
    document.body.classList.add("touring");
    scene.fog = new T.Fog(0xd9f3ff, 1.1, 8);
    scene.background = new T.Color(0xc7eeff);
    if (!dome.material.map) {
      const texture = streetImage("trip-sky.webp", "#87d9fc", schedule);
      texture.wrapS = T.MirroredRepeatWrapping;
      texture.repeat.set(4, 3.4);
      texture.offset.set(0.3, -1.7);
      texture.colorSpace = T.SRGBColorSpace;
      dome.material.map = texture;
    }
    scene.add(dome);
    lighting.start(!!city);
    if (city)
      for (const o of scene.children)
        if (o instanceof T.Light || o === dome || o instanceof T.LineSegments)
          o.layers.enable(1);
    el("notice").textContent = city
      ? "建物はPLATEAU・OSM。店先・人・車は演出"
      : car
        ? "店先・人・信号・車は演出。運転案内には使えません"
        : bus
          ? "店先・人・車は演出。待ち時間を除く／運行は要確認"
          : "店先・人・車は演出。信号待ちや道路までの移動を除く";
    schedule();
  }
  el("endTour").onclick = stop;
  function pause() {
    playing = false;
    last = 0;
    schedule();
  }
  el("play").onclick = () => {
    if (switching) cancelSwitch();
    if (progress >= 1) {
      progress = 0;
      streetTime = previousProgress = 0;
    }
    playing = !playing;
    if (playing) faceForward();
    last = 0;
    schedule();
  };
  el("windowView").onclick = () => {
    cameraTime = performance.now();
    windowSide = windowSide === 0 ? 1 : windowSide === 1 ? -1 : 0;
    faceForward();
  };
  el("view").onclick = () => {
    cameraTime = performance.now();
    high = !high;
    faceForward();
    panel.classList.toggle("overhead", high);
    el("view").textContent = high ? "目線" : "上空";
    schedule();
  };
  seek.oninput = () => {
    cancelSwitch();
    street.reset();
    progress = Number(seek.value) / 10000;
    previousProgress = progress;
    streetTime = progress * durations().reduce((a, b) => a + b, 0);
    last = 0;
    schedule();
  };
  speed.onchange = () => {
    last = 0;
    schedule();
  };
  function durations() {
    return legs.map(
      (l, i) =>
        (l.length * 3.6) /
        (i === 1 ? Number(busSpeed) : Number(car ? carSpeed : walkSpeed)),
    );
  }
  function jump(i: number) {
    const d = durations();
    progress = Math.min(
      1,
      (d.slice(0, i).reduce((a, b) => a + b, 0) + 0.01) /
        d.reduce((a, b) => a + b, 0),
    );
    last = 0;
    schedule();
  }
  el("board").onclick = () => jump(1);
  el("alight").onclick = () => jump(2);
  pace.onchange = () => {
    pace.value = String(
      T.MathUtils.clamp(
        Number(pace.value) || (car ? 30 : leg === 1 ? 24 : 4.8),
        1,
        car || leg === 1 ? 80 : 12,
      ),
    );
    if (car) carSpeed = pace.value;
    else if (leg === 1) busSpeed = pace.value;
    else walkSpeed = pace.value;
    const d = durations();
    if (active)
      progress =
        (d.slice(0, leg).reduce((a, b) => a + b, 0) + fraction * d[leg]) /
        d.reduce((a, b) => a + b, 0);
    previousProgress = progress;
    last = 0;
    schedule();
  };
  document.addEventListener("visibilitychange", () => {
    if (active && document.hidden) pause();
  });
  document.addEventListener("keydown", (e) => {
    if (active && !mini.open && e.key === "Escape")
      roam.active ? roam.leave() : stop();
  });
  function frame(now: number, w: number, h: number, canvas: HTMLCanvasElement) {
    const times = durations(),
      total = times.reduce((a, b) => a + b, 0) || 1;
    const factor = Number(speed.value) || total / 60;
    if (!warming && last && playing && now >= last)
      progress = Math.min(
        1,
        progress +
          (Math.min(500, Math.max(0, now - last)) * factor) / 1000 / total,
      );
    let time = progress * total;
    leg = 0;
    while (leg < times.length - 1 && time >= times[leg]) time -= times[leg++];
    const l = legs[leg];
    fraction = Math.min(1, time / (times[leg] || 1));
    const p = l.at(fraction);
    const dt = cameraTime ? T.MathUtils.clamp(now - cameraTime, 0, 180) : 0;
    cameraTime = now;
    const slide = (current: number, target: number, ms: number) =>
      reduced.matches
        ? target
        : current + T.MathUtils.clamp(target - current, -dt / ms, dt / ms);
    lift = slide(lift, Number(high), 1150);
    const blend = T.MathUtils.smootherstep(lift, 0, 1);
    const ahead = T.MathUtils.lerp(0.095, 0.22, blend) / (l.size || 1);
    const dir = l
      .at(fraction + ahead)
      .sub(l.at(fraction - ahead * 0.55))
      .normalize();
    if (!dir.lengthSq()) dir.z = -1;
    cam.userData.blocked = l.blocked;
    cam.userData.road = {
      at: l.at,
      t: fraction,
      length: l.length,
      deck: l.ribbon.geometry.userData.deck,
    };
    const mode = car ? "car" : leg === 1 ? "bus" : "walk";
    if (panel.dataset.mode !== mode) {
      panel.dataset.mode = mode;
      pace.max = mode === "walk" ? "12" : "80";
      el("paceLabel").textContent = car ? "車" : leg === 1 ? "バス" : "徒歩";
      pace.value = car ? carSpeed : leg === 1 ? busSpeed : walkSpeed;
    }
    if (mode !== "bus") windowSide = 0;
    const windowTarget = high ? 0 : windowSide;
    windowAngle = slide(windowAngle, windowTarget, 520);
    el("windowView").hidden = mode !== "bus" || high;
    el("windowView").textContent =
      windowSide === 0
        ? "左の車窓"
        : windowSide === 1
          ? "右の車窓"
          : "前を見る";
    panel.dataset.side = String(windowSide);
    l.road.overhead.value = blend;
    l.road.guide.value =
      roam.active || panel.classList.contains("panorama") ? 0 : 1;
    const segments = l.ribbon.geometry.getAttribute("position").count / 2 - 1;
    const first = Math.max(
      0,
      Math.floor((fraction - 410 / l.length) * segments),
    );
    const end = Math.min(
      segments,
      Math.ceil((fraction + 560 / l.length) * segments),
    );
    l.ribbon.geometry.setDrawRange(first * 6, (end - first) * 6);

    decor?.update(l.at, l.length, fraction, l.ribbon.geometry, high);
    if (decor)
      cam.userData.roadside = (
        revision: number,
        local: Iterable<T.Mesh>,
        extra: Iterable<T.Mesh>,
      ) =>
        decor?.detail(
          revision,
          local,
          extra,
          cam,
          canvas,
          l.at,
          l.length,
          fraction,
          l.ribbon.geometry,
          streetTime,
        );
    const widths = l.ribbon.geometry.getAttribute("roadWidth");
    const atIndex = fraction * (widths.count / 2 - 1);
    const offsets = l.ribbon.geometry.getAttribute("offsetM");
    const roadData = l.ribbon.geometry.userData;
    canvas.dataset.oncoming = String(roadData.oncoming ?? 0);
    canvas.dataset.roadTags = String(roadData.tags[Math.round(atIndex)]);
    canvas.dataset.lighting = String(roadData.roadLights ?? 0);
    canvas.dataset.flowers = String(roadData.planters ?? 0);
    canvas.dataset.roadMetres = widths.getX(Math.round(atIndex) * 2).toFixed(2);
    const sideMeters = city
      ? car
        ? 1.78
        : 6.88
      : T.MathUtils.lerp(
          offsets.getX(Math.floor(atIndex) * 2),
          offsets.getX(Math.ceil(atIndex) * 2),
          atIndex % 1,
        );
    const stride = fraction * l.length * 4.25;
    if (mode === "bus" && !reduced.matches)
      panel.style.setProperty(
        "--swing",
        Math.sin(fraction * l.length * 0.23) * 3 + "deg",
      );
    const sway =
      mode === "walk" && !reduced.matches
        ? (1 - blend) * Math.min(1, 1.8 / factor)
        : 0;
    const side = sideMeters / 69 + 0.00048 * Math.sin(stride) * sway;
    p.x += dir.z * side;
    p.z -= dir.x * side;
    const roadAt = (t: number) => {
      if (city) return city.profile(60 + 500 * t) / 69;
      const i = T.MathUtils.clamp(t, 0, 1) * (widths.count / 2 - 1);
      const vertices = l.ribbon.geometry.getAttribute("position");
      return T.MathUtils.lerp(
        vertices.getY(Math.floor(i) * 2),
        vertices.getY(Math.ceil(i) * 2),
        i % 1,
      );
    };
    const ground = city && !car ? city.groundAt(p) : roadAt(fraction);
    cam.aspect = w / h;
    cam.fov = T.MathUtils.lerp(w < h ? 83 : 62, 60, blend);
    cam.position.copy(p);
    const eye = leg === 1 ? 0.039 : car ? 0.021 : 0.024;
    cam.position.y =
      ground +
      T.MathUtils.lerp(eye, 1.65, blend * blend) +
      0.00053 * Math.sin(stride * 2) * sway;
    const rise = roadAt(fraction + 0.23 / (l.size || 1)) - ground;
    const grade = Math.atan2(
      T.MathUtils.clamp(rise, -0.045, 0.045) - eye - 0.009,
      0.23,
    );
    const heading = Math.atan2(-dir.x, -dir.z);
    cam.rotation.set(
      T.MathUtils.lerp(
        (city ? grade + (car ? 0.105 : 0.093) : grade + 0.041) + tilt,
        -Math.PI / 2,
        blend,
      ),
      heading +
        yaw +
        windowAngle * 1.32 +
        (city && !car && !roam.active ? 0.135 * (1 - blend) : 0),
      0,
      "YXZ",
    );
    if (roam.active) {
      // Follow the street crown near the route, terrain farther into side streets.
      const attr = l.ribbon.geometry.getAttribute("position");
      roam.step(dt, heading + yaw, (point) => {
        if (city) return city.groundAt(point);
        let sq = 0.4 ** 2,
          y = ground;
        for (
          let i = Math.max(0, Math.floor(atIndex) - 38);
          i <= Math.min(segments, atIndex + 38);
          i++
        ) {
          const j = i * 2;
          const d =
            ((attr.getX(j) + attr.getX(j + 1)) * 0.5 - point.x) ** 2 +
            ((attr.getZ(j) + attr.getZ(j + 1)) * 0.5 - point.z) ** 2;
          if (d < sq) {
            sq = d;
            y = attr.getY(j);
          }
        }
        return T.MathUtils.lerp(
          y,
          height(point.x, point.z),
          T.MathUtils.smoothstep(Math.sqrt(sq), 0.085, 0.4),
        );
      });
      cam.rotation.x = tilt - 0.045;
    }
    dome.position.copy(cam.position);
    panel.style.setProperty(
      "--cab-opacity",
      String(Math.max(0, 1 - blend * 6)),
    );
    panel.classList.toggle("birdEye", lift === 1);
    panel.dataset.lift = lift.toFixed(3);
    panel.dataset.offset = sideMeters.toFixed(2);
    if (lift !== Number(high) || windowAngle !== windowTarget) schedule();
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    lighting.frame(cam, now, playing, high, blend, ground);
    // Advance background traffic in simulated seconds. Switching speed or
    // stepping onto the sidewalk at rest should not teleport pedestrians.
    streetTime += (progress - previousProgress) * total;
    previousProgress = progress;
    if (city) {
      city.frame(60 + fraction * 500, canvas, streetTime, !car);
      panel.dataset.streetTime = streetTime.toFixed(3);
      el("landmark").hidden = true;
    } else nearbySigns();
    legs.forEach((v, i) => (v.ribbon.visible = !city && i === leg));
    const remaining =
      l.length * (1 - fraction) +
      legs.slice(leg + 1).reduce((s, v) => s + v.length, 0);
    const done = progress >= 1;
    if (done) playing = false;
    toggle.disabled = done || !!switching;
    if (car)
      gauge(playing && !warming ? Number(carSpeed) : 0, l.length * fraction);
    const facing = cam.getWorldDirection(new T.Vector3());
    if (lift === 1)
      facing.copy(dir).applyAxisAngle(new T.Vector3(0, 1, 0), yaw);
    const bearing =
      ((Math.atan2(facing.x, -facing.z) * 180) / Math.PI + 360) % 360;
    const here = unproject(roam.active ? cam.position : p);
    const location = district(here);

    const update = street.sample(
      here,
      () => {
        // Route tangent, independent of free look, passenger windows and camera lift.
        const delta = 2 / (l.length || 1);
        const travel = l.at(fraction + delta).sub(l.at(fraction - delta));
        return Math.atan2(travel.x, -travel.z);
      },
      roam.active ? "roam" : done ? "done" : mode,
      location,
      (meters) => unproject(l.at(fraction + meters / (l.length || 1))),
      l.length * (1 - fraction),
    );
    if (update) {
      guideBar.hidden = !update.address && !update.note;
      el("guideAddress").textContent = update.address || "経路周辺";
      el("guideNote").textContent = update.note;
      el("guideHeading").textContent = done ? "到着" : update.compass + "へ";
      if (roam.active)
        panel.querySelector("#onFoot strong")!.textContent =
          update.address || "周辺を散策";
    }
    el("tripCompass").textContent =
      (l.ribbon.geometry.userData.under[Math.round(atIndex)]
        ? "トンネル"
        : location || "") +
      "　" +
      ["北", "北東", "東", "南東", "南", "南西", "西", "北西"][
        Math.round(bearing / 45) % 8
      ] +
      " " +
      Math.floor(bearing) +
      "°";
    el("front").hidden = !yaw && !tilt;
    el("lookTip").textContent = done
      ? "到着 ・ 再生で最初から"
      : playing
        ? "街をドラッグして見回す"
        : "一時停止中 ・ ドラッグで360°見回す";
    panel.classList.toggle("looking", !!yaw || !!tilt);
    const traveled = l.length * fraction;
    const rest = l.length - traveled;
    let cue = guidance(
      l.turns,
      traveled,
      rest,
      trip && leg === 0 ? "バス停に到着" : "到着します",
    );
    if (trip && leg === 1) {
      const next = trip.stops.find((stop) => stop.distance > traveled);
      cue = {
        icon: "◉",
        text: next
          ? "次は " +
            next.name +
            "・約" +
            distanceText(next.distance - traveled)
          : "下車まで約" + distanceText(rest),
      };
    }
    if (done) cue = { icon: "✓", text: "到着しました" };
    el("cueText").textContent = cue.text;
    const bend = cue.icon === "↰" || cue.icon === "↱";
    el("cueIcon").textContent = bend ? "" : cue.icon;
    if (bend)
      el("cueIcon").innerHTML =
        '<svg width="28" height="28" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.3" fill="none" stroke-linejoin="round" stroke-linecap="round"><path transform="' +
        (cue.icon === "↱" ? "translate(24 0) scale(-1 1)" : "") +
        '" d="M18 21V10Q18 7 15 7H4M9 2L4 7L9 12"/></svg>';
    el("stage").textContent = done
      ? "到着地点"
      : trip
        ? [
            "徒歩 → " + trip.board + " で乗車",
            "バス → " + trip.exit + " で下車",
            trip.exit + " で下車 → 徒歩",
          ][leg]
        : car
          ? "車で街を進む"
          : "徒歩で街を進む";
    el("tripName").textContent = city
      ? car
        ? "那覇・国際通り　500 m 実証区間"
        : "国際通りの歩道　500 m 実証区間"
      : trip
        ? leg === 1
          ? trip.line + "・" + trip.exit + "で下車"
          : el("stage").textContent
        : (car ? "車" : "徒歩") + "　" + destination + " まで";
    if (trip) {
      el("board").classList.toggle("current", leg === 1);
      el("alight").classList.toggle("current", leg === 2);
    }
    el("remain").textContent =
      "残り " +
      (remaining >= 1000
        ? (remaining / 1000).toFixed(2) + " km"
        : Math.round(remaining) + " m");
    el("clock").textContent =
      format(progress * total) +
      " / " +
      format(total) +
      "　" +
      Number(factor.toFixed(1)) +
      "倍";
    seek.value = String(Math.round(progress * 10000));
    el("play").textContent = done ? "再び" : playing ? "一時停止" : "再生";
    if (!panel.classList.contains("panorama") && !roam.active)
      mini.frame(
        {
          at: p,
          heading: Math.atan2(dir.x, -dir.z),
          look: (bearing * Math.PI) / 180,
          leg,
          fraction,
          walking: mode === "walk",
        },
        now,
        playing,
      );
    last = warming ? 0 : now;
    if (playing && !warming) schedule();
    return cam;
  }
  return {
    start,
    stop,
    frame,
    readyForPaint,
    painted,
    get city() {
      return city;
    },
    get moving() {
      return active && (playing || roam.moving) && !warming;
    },
    get active() {
      return active;
    },
  };
}
