import { solarView } from "./solar-view.ts";
import { solarPanel } from "./solar-panel";
import { enclosureAt } from "./enclosure";
import { streetWalls } from "./skyline";
import { ambience } from "./ambience";
import { streetClock } from "./street-clock.ts";
import { advanceLift, bearings, cameraPath, driverHeading, steadyCamera, smoothReturn } from "./journey-camera";
import { canLook, cockpitExposure, eyeFov, lookDrag, lookTilt } from "./camera-look";
import { viewerPoint } from "./camera-track.ts";
import { walkFocus } from "./walk-focus.ts";
import { roadGeometry } from "./roads/ribbon.ts";
import { tripMap } from "./trip-map";
import { openingRate, rateLabel, routeDistance, tripArrival, approachingEnd, seekGesture } from "./route-playback";
import { stroll } from "./roam";
import { eyeCorrection, localFloor } from "./walk-height.ts";
import { departureWait, seekPreview } from "./frame-budget.ts";
import { assetRevision, assetsPending, dashboard } from "./drive-assets";
import type { districtScene } from "./kokusai";
type District = Awaited<ReturnType<typeof districtScene>>;
import { cueGraphic, maneuvers, guidance } from "./guidance";
import { sky, wet, evening } from "./light";
import { vegetationAt } from "./relief";
import { instruments, movable } from "./cockpit";
import { sightline } from "./sightline";
import { roadMaterial } from "./road";
import { loadShoreMarks } from "../shore-marks.ts";
import { points, loadPlaces, schoolPoint } from "../explore.ts";
import { scenery } from "./scenery";
import {
  guide,
  type Street,
  type Town,
  type StructureNames,
} from "./street-guide";
import { BRIDGE } from "./street-profile";
import type { LandLevel } from "./land-contact";
import { schools } from "../motifs.ts";
import { district, packed } from "../locality.ts";
import * as T from "three";
import type { Route } from "../foot.ts";
import type { switchGoal } from "./ride-access.ts";
import "./tour.css";

const el = (id: string) => document.getElementById(id)!;
// Keep each text-only label and its touch target intact during a drag, tap
// or async map update. Avoid writing the same text into live controls every frame.
function label(id: string, value: string) {
  const node = el(id);
  if (node.textContent === value) return;
  const text = node.firstChild;
  if (text?.nodeType === Node.TEXT_NODE && !text.nextSibling)
    text.nodeValue = value;
  else node.textContent = value;
}
const format = (seconds: number) =>
  Math.floor(seconds / 60) +
  ":" +
  String(Math.floor(seconds % 60)).padStart(2, "0");
const supportCounts = [
  "mappedSupports", "openFrames", "hardware", "taggedTowers", "taggedPoles",
];

export function tour(
  scene: T.Scene,
  project: (lon: number, lat: number) => T.Vector3,
  height: (x: number, z: number) => number,
  schedule: () => void,
  terrain: HTMLImageElement[],
  goal: (byCar: boolean) => ReturnType<typeof switchGoal>,
  walkPace = 80,
  previewMs = 96,
  carKph = 30,
  transfer?: { next: "car" | "walk"; open: () => void },
) {
  const panel = document.createElement("section");
  panel.id = "tour";
  panel.hidden = true;
  panel.innerHTML = `<div id="waitingStreet" role="status"><div><i></i><strong>出発地点の街並みを準備中</strong><span id="waitingName"></span></div></div><div id="look" tabindex="0" aria-label="ドラッグや矢印キーで見回す"></div>
 <div id="vehicle"><div class="wheel"></div></div>
 <div class="tripTop"><span id="cueIcon" aria-hidden="true"></span><div><span id="prototype">試験版 ・ 運転案内不可</span><b id="cueText"></b><div id="tripName"></div><div id="stage"></div></div><button id="switchMode">徒歩へ</button><button id="endTour">終了</button>
 <button id="streetGuide" aria-haspopup="dialog" aria-controls="tripMap" hidden><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg><span><strong id="guideAddress"></strong><span id="guideNote"></span></span><span id="guideHeading"></span></button></div>
 <button id="panorama" hidden>風景のみ</button><span id="pCredit" hidden>試験版 ・ 運転案内不可　PLATEAU · 国土地理院<span class="coverBy"> · © ESA WorldCover 2021</span> · © OpenStreetMap contributors</span>
 <button id="mini" aria-label="周辺地図と全経路を開く" aria-haspopup="dialog" aria-controls="tripMap"><canvas width="220" height="220"></canvas><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 5h5v5m0-5-5 5m-5 0v5h5m-5 0 5-5"/></svg></button>
 <div id="landmark" hidden></div><div id="tripCompass"></div><button id="front">正面へ</button>
 <div class="cockpit"><div id="tripTools"><button id="moveControls" aria-label="操作パネルを移動。ドラッグまたはタップ">⠿ 移動</button><div id="lookTip"></div><button id="tripSound" aria-label="環境音" title="街や車、足音などの環境音を切り替え" aria-pressed="false"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4 5.5 9H2v6h3.5l5.5 5Z"/><path class="muted" d="m16 9 6 6m0-6-6 6"/><path class="audible" d="M15.5 8a6 6 0 0 1 0 8M19 4a11 11 0 0 1 0 16"/></svg><span>音なし</span></button><select id="weather" aria-label="時間帯・天候の演出"><option value="sun">昼</option><option value="sunset">夕暮れ</option><option value="night">夜</option><option value="rain">雨</option></select><button id="fold" aria-expanded="true" aria-label="操作をたたむ">⌄</button></div><span id="routeStatus" role="status"></span><div><b id="remain"></b><span id="clock"></span></div>
 <input id="seek" type="range" aria-label="再生位置" min="0" max="10000" value="0">
 <div class="playRow"><button id="play"></button><label><span id="paceLabel">徒歩</span> <input id="pace" aria-label="移動速度（km/h）" type="number" min="1" max="12" step=".1" value="4.8"> km/h</label>
 <select id="speed" aria-label="再生速度"><option value="1">等速</option><option value="2">最大2倍</option><option value="5" selected>最大5倍</option><option value="10">最大10倍</option><option value="30">最大30倍</option><option value="60">最大60倍</option><option value="0">全体を1分</option></select>
 <button id="view">上空</button></div>
 <div class="tourInfo"><span id="notice"></span><button id="extraBuildings" aria-pressed="false">建物補完 ・ 切</button></div><small><span>© OpenStreetMap contributors</span> <span>· 国土地理院 · PLATEAU</span> <span class="coverBy">· © ESA WorldCover 2021</span> <a id="pilotSources" href="./kokusai/credits.txt" target="_blank" rel="noopener" hidden>出典詳細</a></small></div>`;
  document.querySelector("main")!.append(panel);
  const guideBar = el("streetGuide");
  const street = guide();
  let roadData: Promise<void> | undefined,
    townData: Promise<void> | undefined,
    structureData: Promise<void> | undefined,
    shoreData: Promise<void> | undefined,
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
  const audio = ambience(el("tripSound") as HTMLButtonElement, schedule);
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
  let switchTimeout = 0;
  const toggle = el("switchMode") as HTMLButtonElement;
  function cancelSwitch() {
    clearTimeout(switchTimeout);
    switching?.terminate();
    switching = undefined;
    toggle.disabled = false;
    el("routeStatus").textContent = "";
  }
  toggle.onclick = () => {
    if (roam.active) return;
    roam.cancelPending();
    if (active && progress >= 1 && transfer) {
      stop();
      transfer.open();
      return;
    }
    if (active && city) {
      // Both lanes use the same surveyed station. Preserve progress and pause.
      car = !car;
      toggle.textContent = car ? "徒歩へ" : "車へ";
      last = 0;
      faceForward();
      schedule();
      return;
    }
    if (!active || switching || !currentRoute) return;
    const pos = currentRoute.at(fraction),
      byCar = !car,
      dest = goal(byCar);
    const wasPlaying = playing;
    pause();
    toggle.disabled = true;
    el("routeStatus").textContent =
      "この地点からの" + (byCar ? "車道" : "徒歩経路") + "を検索中…";
    let worker: Worker;
    try {
      worker = switching = new Worker(
        new URL("./switch.worker.ts", import.meta.url),
        { type: "module" },
      );
    } catch {
      cancelSwitch();
      el("routeStatus").textContent =
        "経路検索を開始できません。元の経路を再生できます";
      return;
    }
    worker.onmessage = ({ data }) => {
      if (switching !== worker) return;
      cancelSwitch();
      const r: Route | undefined = data.route;
      if (data.error) {
        el("routeStatus").textContent =
          "経路の取得に失敗しました。再生か切り替えをお試しください";
        return;
      }
      if (!r || r.length < 1 || r.gaps[0] > 40) {
        el("routeStatus").textContent =
          "付近に接続できる道がありません。位置を変えてお試しください";
        return;
      }
      start(r, dest.name, byCar);
      if (!wasPlaying) pause();
      el("routeStatus").textContent =
        "ここから再計算" +
        (r.gaps[0] >= 2
          ? "・開始地点まで約" + Math.round(r.gaps[0]) + " mを省略"
          : "");
    };
    const failed = () => {
      if (switching === worker) {
        cancelSwitch();
        el("routeStatus").textContent = "経路を取得できませんでした";
      }
    };
    worker.onerror = worker.onmessageerror = failed;
    switchTimeout = window.setTimeout(failed, 25000);
    worker.postMessage({
      ...dest.request,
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
  speed.title = "早送りの倍率は上限です。急カーブや描画が遅いときは、進みすぎないように再生速度を抑えます";
  speed.setAttribute("aria-description", speed.title);
  const mini = tripMap(
    project,
    terrain,
    () => {
      const resume = playing;
      roam.cancelPending();
      cancelSwitch();
      pause();
      return resume;
    },
    () => {
      playing = true;
      last = 0;
      schedule();
    },
    (target) => {
      if (!currentRoute) return "";
      const l = currentRoute;
      const blend = T.MathUtils.smootherstep(lift, 0, 1);
      const { lane } = bearings(
        l,
        target,
        car,
        Number(car ? carSpeed : walkSpeed),
        blend,
      );
      const { p, atIndex } = riderAt(
        l,
        target,
        lane,
        Number(speed.value) || (duration() || 1) / 60,
        blend,
      );
      const here = unproject(p);
      return street.preview(
        here,
        headingAt(l, target),
        target === 1 ? "done" : car ? "car" : "walk",
        district(here),
        unproject(l.at(target)),
        crossingAt(l, atIndex),
      );
    },
    (target) => {
      faceForward(false);
      seekTo(target);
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
    () => !high && lift === 0,
  );
  const preview = seekPreview();
  const departure = departureWait();
  let warming = false,
    wake = 0;
  function readyForPaint(canvas: HTMLCanvasElement, repaintQueued: boolean) {
    updateSound();
    const mapReady = !!city || canvas.dataset.mapReady === "true";
    // The final ground tile starts the matching habitat and aerial loads.
    // Once these are ready the refreshed street furniture can invalidate
    // the same frame again. Coalesce both steps before revealing the street.
    const settled = mapReady && !assetsPending() && !repaintQueued;
    // mapReady covers the terrain queue. GLBs, aerial textures and their
    // follow-up rebuilds can finish later, especially after a long seek.
    // This is a capture signal only. Never delay playback for diagnostics.
    const still = settled && !playing && !drag && !roam.active;
    if (canvas.dataset.streetSettled !== String(still))
      canvas.dataset.streetSettled = String(still);
    if (!warming) {
      const waiting = !settled && !playing && !drag && !roam.active &&
        !recenter.active && lift === Number(high);
      const ms = preview.wait(performance.now(), waiting, previewMs);
      if (!ms) return true;
      wake ||= window.setTimeout(() => {
        wake = 0;
        schedule();
      }, Math.ceil(ms));
      return false;
    }
    const ms = departure.wait(
      performance.now(), settled, assetRevision(),
      Number(canvas.dataset.tiles) || 0, mapReady,
    );
    if (!ms) return true;
    // The deadline may have moved since the previous wakeup. Only arm
    // one timer. New assets already request their own redraw.
    wake ||= window.setTimeout(() => {
      wake = 0;
      schedule();
    }, Math.ceil(ms));
    return false;
  }
  function painted() {
    preview.reset();
    currentRoute?.focus?.painted();
    if (wake) clearTimeout(wake);
    wake = 0;
    if (!warming) return;
    warming = false;
    last = 0;
    panel.classList.remove("warming");
    schedule();
  }
  let active = false,
    playing = false,
    high = false,
    lift = 0,
    cameraTime = 0,
    progress = 0,
    last = 0,
    fraction = 0;
  let destinationGap = 0;
  let destination = "";
  let currentRoute: ReturnType<typeof prepare> | undefined;
  // Route tangent is independent of free look, camera lift and zoom.
  function headingAt(l: ReturnType<typeof prepare>, t: number) {
    const delta = 2 / (l.length || 1);
    const travel = l.at(t + delta).sub(l.at(t - delta));
    return Math.atan2(travel.x, -travel.z);
  }
  // Administrative boundaries often run down the middle of a street.
  // The map preview and the live guide must locate the observer on the
  // same side, but match street names against the underlying route.
  function riderAt(
    l: ReturnType<typeof prepare>,
    fraction: number,
    dir: T.Vector3,
    factor: number,
    blend: number,
  ) {
    const p = l.at(fraction);
    const widths = l.ribbon.geometry.getAttribute("roadWidth");
    const atIndex = fraction * (widths.count / 2 - 1);
    const offsets = l.ribbon.geometry.getAttribute("offsetM");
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
    const sway =
      !car && !reduced.matches ? (1 - blend) * Math.min(1, 1.8 / factor) : 0;
    const side = sideMeters / 69 + 0.00048 * Math.sin(stride) * sway;
    const eye = !city && viewerPoint(l, offsets, fraction, car
      ? { x: p.x + dir.z * side, z: p.z - dir.x * side }
      : undefined);
    if (eye) {
      p.x = eye.x + dir.z * (side - sideMeters / 69);
      p.z = eye.z - dir.x * (side - sideMeters / 69);
    } else {
      p.x += dir.z * side;
      p.z -= dir.x * side;
    }
    return { p, atIndex, sideMeters, side, stride, sway, widths };
  }
  function crossingAt(l: ReturnType<typeof prepare>, atIndex: number) {
    const data = l.ribbon.geometry.userData;
    const idx = Math.round(atIndex);
    return data.under[idx]
      ? "tunnel"
      : data.tags[idx] & BRIDGE
        ? "bridge"
        : undefined;
  }
  function prepare(route: Route) {
    const points = route.path.map((p) => project(p.lon, p.lat));
    const { lengths, size, at, meanYaw } = cameraPath(points);
    // Follow the actual polyline, sampling the terrain between junctions.
    const walking = !car;
    const g = roadGeometry(at, route.length, walking, height);
    const road = roadMaterial(schedule, walking, points[0]);
    const ribbon = new T.Mesh(g, road.m);
    ribbon.renderOrder = 10;
    ribbon.receiveShadow = true;
    scene.add(ribbon);
    return {
      at,
      meanYaw,
      size,
      points,
      lengths,
      ribbon,
      road,
      length: route.length,
      focus: walking && !city
        ? walkFocus({ at, points, lengths, length: route.length })
        : undefined,
      turns: maneuvers(at, route.length),
      blocked: sightline(at, route.length, walking, g, lengths),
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
  let drag: ReturnType<typeof lookDrag> | undefined;
  const stabilize = steadyCamera(),
    recenter = smoothReturn();
  function faceForward(animate = true) {
    // Ignore subsequent moves from a finger still on the old view.
    drag = undefined;
    if (animate && recenter.active && !reduced.matches) return;
    recenter.start(yaw, tilt, !animate || reduced.matches);
    if (recenter.active) cameraTime = performance.now();
    else yaw = tilt = 0;
    schedule();
  }
  el("front").onclick = () => {
    faceForward();
  };
  look.onpointerdown = (e) => {
    if (drag || !canLook(e, roam.active)) return;
    if (switching) cancelSwitch();
    if (roam.active) recenter.cancel();
    else pause();
    look.setPointerCapture(e.pointerId);
    drag = lookDrag(e, yaw, tilt, look.clientWidth, look.clientHeight, cam.fov);
  };
  look.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const next = drag.move(e.clientX, e.clientY, high, lift);
    if (next.yaw === yaw && next.tilt === tilt) return;
    ({ yaw, tilt } = next);
    schedule();
  };
  look.onpointerup = look.onpointercancel = look.onlostpointercapture = (e) => {
    if (drag?.id === e.pointerId) drag = undefined;
  };
  look.onkeydown = (e) => {
    if (roam.active && e.key === " ") return;
    if (e.key === " ") {
      e.preventDefault();
      if (!e.repeat) el("play").click();
      return;
    }
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    pause();
    drag = undefined;
    yaw += e.key === "ArrowLeft" ? 0.15 : e.key === "ArrowRight" ? -0.15 : 0;
    tilt = lookTilt(
      tilt, e.key === "ArrowUp" ? 0.1 : e.key === "ArrowDown" ? -0.1 : 0,
      high, lift,
    );
  };
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const touchLook = matchMedia("(pointer: coarse)");
  let walkSpeed = (walkPace * 0.06).toFixed(1),
    carSpeed = String(carKph);

  const dome = new T.Mesh(
    new T.SphereGeometry(10, 64, 36),
    new T.MeshBasicMaterial({
      side: T.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  // Draw the sky behind opaque surfaces. Shaded pixels can then be
  // rejected by the depth buffer before sampling the atmospheric dome.
  dome.renderOrder = 100;
  const lighting = sky(scene, dome, schedule);
  const sunPreview = solarView();
  const timeOfDay = solarPanel(panel, {
    apply: lighting.apply,
    position: lighting.position,
    redraw: schedule,
    halt: () => {
      const resume = playing;
      roam.cancelPending();
      cancelSwitch();
      pause();
      return resume;
    },
    resume: () => {
      playing = true;
      last = 0;
      schedule();
    },
  });
  const timeline = streetClock();
  let previousProgress = 0;
  let city: District | undefined,
    oldFactor = speed.value,
    chosenRate = false;
  el("panorama").onclick = () => {
    const hide = panel.classList.toggle("panorama");
    el("panorama").textContent = hide ? "操作を表示" : "風景のみ";
    el("pCredit").hidden = !hide;
    schedule();
  };
  function stop(transition = false) {
    if (!active) return;
    scrub.reset();
    timeOfDay.stop(transition);
    sunPreview.restore(cam);
    if (transition) audio.mute();
    else audio.close();
    cancelSwitch();
    roam.cancelPending();
    if (roam.active) roam.leave();
    clearTimeout(wake);
    wake = 0;
    preview.reset();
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
    if (currentRoute) {
      const l = currentRoute;
      l.ribbon.removeFromParent();
      l.ribbon.geometry.dispose();
      l.ribbon.material.dispose();
    }
    mini.stop();
    currentRoute = undefined;
    schedule();
  }
  function start(r: Route, name: string, byCar = false, district?: District) {
    stop(true);
    city = district;
    timeline.reset();
    previousProgress = 0;
    warming = true;
    departure.reset();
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
    destination = name;
    destinationGap = r.gaps[1];
    car = byCar;
    el("pilotSources").hidden = false;
    toggle.textContent = car ? "徒歩へ" : "車へ";
    high = false;
    lift = cameraTime = 0;
    stabilize.reset();
    panel.classList.remove("overhead");
    el("view").textContent = "上空";
    faceForward(false);
    panel.dataset.mode = "";
    pace.value = car ? carSpeed : walkSpeed;
    pace.max = car ? "80" : "12";
    el("paceLabel").textContent = car ? "車" : "徒歩";
    extra.hidden = !!city;
    if (!city) decor = scenery(scene, height, schedule);
    currentRoute = prepare(r);
    if (!city && !chosenRate) speed.value = openingRate(duration());
    mini.start(currentRoute);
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
    structureData ??= packed<StructureNames>("guide-structures")
      .then(street.structures)
      .then(schedule)
      .catch(() => {
        structureData = undefined;
      });
    shoreData ??= loadShoreMarks()
      .then(street.shores)
      .then(schedule)
      .catch(() => {
        shoreData = undefined;
      });
    placesData ??= loadPlaces()
      .then(() => {
        street.landmarks([...schools.map((_, i) => schoolPoint(i)), ...points]);
        schedule();
      })
      .catch(() => {
        placesData = undefined;
      });
    box = new T.Box3().setFromPoints(currentRoute.points);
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
    panel.hidden = false;
    document.body.classList.add("touring");
    scene.fog = new T.Fog(0xd9f3ff, 1.1, 8);
    scene.background = new T.Color(0xc7eeff);
    scene.add(dome);
    lighting.start(!!city, timeOfDay.preset);
    if (city)
      for (const o of scene.children)
        if (o instanceof T.Light || o === dome || o instanceof T.LineSegments)
          o.layers.enable(1);
    el("notice").textContent = city
      ? "建物はPLATEAU・OSM。店先・人・車は演出"
      : car
        ? "人・車・信号・店先は演出です"
        : "人・車・店先は演出。信号待ちは除きます";
    schedule();
  }
  el("endTour").onclick = () => stop();
  function pause() {
    recenter.cancel();
    audio.mute();
    playing = false;
    last = 0;
    schedule();
  }
  el("play").onclick = () => {
    roam.cancelPending();
    if (switching) cancelSwitch();
    if (progress >= 1) {
      progress = 0;
      stabilize.reset();
      timeline.reset();
      previousProgress = 0;
    }
    if (playing) return pause();
    playing = true;
    faceForward();
    last = 0;
    schedule();
  };
  el("view").onclick = () => {
    roam.cancelPending();
    cameraTime = performance.now();
    high = !high;
    faceForward();
    panel.classList.toggle("overhead", high);
    el("view").textContent = high ? "目線" : "上空";
    schedule();
  };
  const scrub = seekGesture(seek, audio.mute, () => {
    last = 0;
    schedule();
  });
  function seekTo(target: number) {
    scrub.changed();
    roam.cancelPending();
    audio.mute();
    cancelSwitch();
    street.reset();
    stabilize.seek();
    progress = T.MathUtils.clamp(target, 0, 1);
    if (!playing && !warming) preview.queue();
    previousProgress = progress;
    timeline.reset(progress * duration());
    last = 0;
    schedule();
  }
  seek.oninput = () => seekTo(Number(seek.value) / 10000);
  speed.onchange = () => {
    if (!city) chosenRate = true;
    last = 0;
    schedule();
  };
  function duration() {
    return (
      ((currentRoute?.length ?? 0) * 3.6) / Number(car ? carSpeed : walkSpeed)
    );
  }
  pace.onchange = () => {
    pace.value = String(
      T.MathUtils.clamp(
        Number(pace.value) || (car ? carKph : walkPace * 0.06),
        1,
        car ? 80 : 12,
      ),
    );
    if (car) carSpeed = pace.value;
    else walkSpeed = pace.value;
    // Speed affects elapsed time, never the current position.
    previousProgress = progress;
    last = 0;
    schedule();
  };
  document.addEventListener("visibilitychange", () => {
    if (active && document.hidden) {
      if (warming) departure.hide(performance.now());
      scrub.reset();
      pause();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (active && !mini.open && !timeOfDay.open && e.key === "Escape")
      roam.active ? roam.leave() : stop();
  });
  // drawStreets updates the neighbourhood *after* frame() positions the
  // camera. Read both the shoreline and the wall pairs after that rebuild.
  function updateSound() {
    const sound = audio.scene;
    if (!sound) return;
    if (sound.moving) {
      sound.evening = evening.value;
      sound.month = timeOfDay.month;
      sound.vegetation = decor?.vegetation ?? vegetationAt;
      sound.shore = decor?.shore(sound.camera.x, sound.camera.z);
      sound.walls = city ? undefined : streetWalls();
    }
    audio.update();
  }
  function frame(now: number, w: number, h: number, canvas: HTMLCanvasElement) {
    if (!currentRoute) return cam;
    const l = currentRoute;
    const total = duration() || 1;
    const rate = Number(speed.value);
    // Play stays cancellable during the return. Keep progress, the
    // street clock, sound and instruments still until facing forward.
    const advancing = !scrub.waiting() && playing && !recenter.aligning;
    const elapsed =
      !warming && last && advancing ? T.MathUtils.clamp(now - last, 0, 500) : 0;
    const dt = cameraTime ? T.MathUtils.clamp(now - cameraTime, 0, 180) : 0;
    cameraTime = now;
    lift = advanceLift(lift, high, dt, reduced.matches);
    const blend = T.MathUtils.smootherstep(lift, 0, 1);
    const kph = Number(car ? carSpeed : walkSpeed);
    const {
      fraction: nextStation,
      factor,
      paced,
      swayRate,
      lane: dir,
      yaw: gaze,
      speed: viewSpeed, near,
      liftTurn,
      turn,
    } = stabilize.follow(l, progress, {
      car,
      kph,
      lift: blend,
      rate, total, elapsed, dt,
      instant: reduced.matches,
    });
    progress = fraction = nextStation;
    cam.userData.blocked = l.blocked;
    cam.userData.road = {
      at: l.at,
      t: fraction,
      length: l.length,
      deck: l.ribbon.geometry.userData.deck,
    };
    const mode = car ? "car" : "walk";
    if (panel.dataset.mode !== mode) {
      panel.dataset.mode = mode;
      pace.max = mode === "walk" ? "12" : "80";
      el("paceLabel").textContent = car ? "車" : "徒歩";
      pace.value = car ? carSpeed : walkSpeed;
    }
    l.road.overhead.value = blend;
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

    const changed = decor?.prepare(l.at, l.length, fraction, l.ribbon.geometry, high);
    if (decor)
      cam.userData.roadside = (
        revision: number,
        local: Iterable<T.Mesh>,
        extra: Iterable<T.Mesh>,
        terrain?: LandLevel,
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
          timeline.seconds,
          terrain,
        );
    const { p, atIndex, sideMeters, side, stride, sway, widths } = riderAt(
      l,
      fraction,
      dir,
      swayRate,
      blend,
    );
    const roadData = l.ribbon.geometry.userData;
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
    cam.fov = T.MathUtils.lerp(eyeFov(w, h), 60, blend);
    cam.position.copy(p);
    const eye = car ? 0.021 : 0.024;
    cam.position.y =
      ground +
      T.MathUtils.lerp(eye, 1.65, blend * blend) +
      0.00053 * Math.sin(stride * 2) * sway;
    // Walking at an offset follows the visible surface under the camera.
    // Pitch still uses the unmodified longitudinal grade. At full height,
    // and in a car or the separately surveyed pilot, keep the same framing.
    if (!city && !car && !roam.active && blend < 1) {
      cam.position.y +=
        ((1 - blend) *
          eyeCorrection(
            l.ribbon.geometry,
            l.length,
            fraction,
            side * 69,
            p.x,
            p.z,
            ground,
          )) /
        69;
    }
    const rise = roadAt(fraction + 0.23 / (l.size || 1)) - ground;
    const wantedGrade = Math.atan2(
      T.MathUtils.clamp(rise, -0.045, 0.045) - eye - 0.009,
      0.23,
    );
    const { heading: nominal, grade } = stabilize.advance(
      gaze,
      wantedGrade,
      fraction * l.length,
      dt,
      reduced.matches,
    );
    const heading = car && !city
      ? driverHeading(l, fraction, nominal, gaze, viewSpeed, near, blend, liftTurn)
      : l.focus?.heading(
          l.ribbon.geometry.getAttribute("offsetM"), fraction, nominal, blend, liftTurn,
        ) ?? nominal;
    const bank =
      reduced.matches || roam.active
        ? 0
        : (1 - blend) * (car ? turn * 0.021 : 0.005 * Math.sin(stride) * sway);
    panel.dataset.gaze = heading.toFixed(4);
    const forward = heading + (city && !car ? 0.135 * (1 - blend) : 0);
    if (recenter.active) {
      ({ yaw, tilt } = recenter.step(dt, forward + yaw - cam.rotation.y));
      if (recenter.active) schedule();
    }
    if (lift === 1) tilt = 0;
    cam.rotation.set(
      T.MathUtils.lerp(
        (city ? grade + (car ? 0.105 : 0.093) : grade + 0.041) + tilt,
        -Math.PI / 2,
        blend,
      ),
      forward + yaw,
      bank,
      "YXZ",
    );
    if (!warming && !playing) roam.land();
    l.road.guide.value =
      roam.active || panel.classList.contains("panorama") ? 0 : 1;
    let shelter =
      city || roam.active ? 0 : enclosureAt(l.ribbon.geometry, atIndex);
    let walked = 0;
    if (roam.active) {
      walked = roam.step(dt, cam.rotation.y, Number(walkSpeed), (point) => {
        if (city) return city.groundAt(point);
        let shift = 0;
        const floor = localFloor(
          l.ribbon.geometry,
          l.length,
          fraction,
          point.x,
          point.z,
          ground,
          height(point.x, point.z),
          (station, distance, eyeOffset) => {
            shelter = enclosureAt(l.ribbon.geometry, station, distance);
            shift = eyeOffset;
          },
        );
        return shift ? { floor, eye: floor + shift } : floor;
      }, now);
    }
    // Only actual travel advances the street. The observer can walk away
    // from a paused route while keeping its original station and speed.
    timeline.advance(
      !warming && !document.hidden, advancing, (progress - previousProgress) * total, dt, walked,
    );
    previousProgress = progress;
    const streetTime = timeline.seconds;
    panel.dataset.streetTime = streetTime.toFixed(3);
    const here = unproject(roam.active ? cam.position : p);
    timeOfDay.frame(here, streetTime);
    decor?.update(
      l.at, l.length, fraction, l.ribbon.geometry, !!changed, streetTime,
      roam.active ? 0 : Number(car ? carSpeed : walkSpeed) / 3.6,
    );
    canvas.dataset.oncoming = String(roadData.oncoming ?? 0);
    canvas.dataset.compacts = String(roadData.compacts ?? 0);
    canvas.dataset.roadTags = String(roadData.tags[Math.round(atIndex)]);
    canvas.dataset.lighting = String(roadData.roadLights ?? 0);
    canvas.dataset.flowers = String(roadData.planters ?? 0);
    canvas.dataset.treeBeds = String(roadData.treeBeds ?? 0);
    for (const k of supportCounts) {
      const count = String(roadData[k] ?? 0);
      if (canvas.dataset[k] !== count) canvas.dataset[k] = count;
    }
    canvas.dataset.reflectedTrees = String(roadData.reflectedTrees ?? 0);
    canvas.dataset.roadMetres = widths.getX(Math.round(atIndex) * 2).toFixed(2);
    if (sunPreview.align(cam, timeOfDay.look, w, h, dt, reduced.matches))
      schedule();
    dome.position.copy(cam.position);
    panel.style.setProperty(
      "--cab-opacity",
      String(cockpitExposure(yaw, tilt, blend)),
    );
    panel.classList.toggle("birdEye", lift === 1);
    panel.dataset.lift = lift.toFixed(3);
    panel.dataset.offset = sideMeters.toFixed(2);
    if (lift !== Number(high)) schedule();
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const slope = T.MathUtils.clamp(rise / 0.23, -0.19, 0.19);
    const glow = lighting.frame(
      cam,
      timeline.weather,
      blend,
      roam.active ? roam.floor : ground,
      car && !roam.active,
      dir,
      slope,
      shelter,
      !timeOfDay.look && !yaw && !tilt && !panel.classList.contains("panorama"),
    );
    const shade = shelter.toFixed(3);
    if (canvas.dataset.shelter !== shade) canvas.dataset.shelter = shade;
    canvas.dataset.litPools = String(glow?.lamps ?? 0);
    canvas.dataset.litEntries = String(glow?.shopLights ?? 0);
    const skyGlow = (glow?.city ?? 0).toFixed(2);
    if (canvas.dataset.skyGlow !== skyGlow) canvas.dataset.skyGlow = skyGlow;
    canvas.dataset.litSources = String(glow?.halos ?? 0);
    const sound = audio.scene;
    const done = progress >= 1;
    const audible = timeline.moving && (!done || roam.active);
    let passing = roadData.passing;
    if (city) {
      passing = city.frame(
        60 + fraction * 500, canvas, streetTime, !car,
        sound && audible ? (roam.active ? 0 : 500 / total) : undefined,
      );
      el("landmark").hidden = true;
    } else nearbySigns();
    l.ribbon.visible = !city;
    const remaining = l.length * (1 - fraction);
    canvas.dataset.passing = String(passing?.length ?? 0);
    if (done && !scrub.held) playing = false;
    if (sound) {
      sound.moving = audible;
      sound.camera.x = cam.position.x * 69;
      sound.camera.y = cam.position.y * 69;
      sound.camera.z = cam.position.z * 69;
      sound.yaw = cam.rotation.y;
      sound.seconds = streetTime;
      sound.metres = roam.active ? roam.metres : fraction * l.length;
      sound.speed = roam.active ? roam.velocity : kph;
      sound.walk = !car || roam.active;
      sound.stepPhase = roam.active ? roam.metres * 8 : stride * 2;
      // The multiplier thins footfalls. Keep the same alternating steps
      // through a bend, using the actual station above for their phase.
      sound.playback = roam.active ? 1 : factor;
      sound.slope = slope;
      sound.lift = blend;
      sound.wet = Boolean(wet.value);
      sound.shelter = shelter;
      sound.traffic = passing;
    }
    const follow = done && !!transfer;
    const arrival = done ? tripArrival(destination, destinationGap, follow) : undefined;
    const next = follow ? (transfer.next === "car" ? "車区間へ" : "徒歩区間へ") : car ? "徒歩へ" : "車へ";
    if (toggle.textContent !== next) toggle.textContent = next;
    toggle.disabled = (done && !follow) || !!switching;
    if (car)
      gauge(advancing && !warming && !done ? kph : 0, l.length * fraction);
    const facing = cam.getWorldDirection(new T.Vector3());
    if (lift === 1)
      facing.set(-Math.sin(heading + yaw), 0, -Math.cos(heading + yaw));
    const bearing =
      ((Math.atan2(facing.x, -facing.z) * 180) / Math.PI + 360) % 360;
    const location = district(here);

    const update = street.sample(
      here,
      () => headingAt(l, fraction),
      roam.active ? "roam" : done ? "done" : mode,
      location,
      (meters) => unproject(l.at(fraction + meters / (l.length || 1))),
      l.length * (1 - fraction),
      roam.active ? undefined : crossingAt(l, atIndex),
    );
    if (update) {
      guideBar.hidden = !update.address && !update.note;
      label("guideAddress", update.address || "経路周辺");
      const parked = follow && !roam.active;
      label("guideNote", parked ? destination : update.note);
      label("guideHeading", !roam.active && arrival ? arrival.heading : update.compass + "へ");
      if (roam.active)
        panel.querySelector("#onFoot strong")!.textContent =
          update.address || "周辺を散策";
    }
    const area = l.ribbon.geometry.userData.under[Math.round(atIndex)]
      ? "トンネル"
      : street.municipality ?? location;
    label(
      "tripCompass",
      (area ? area + "　" : "") +
        ["北", "北東", "東", "南東", "南", "南西", "西", "北西"][
          Math.round(bearing / 45) % 8
        ] +
        " " +
        Math.floor(bearing) +
        "°",
    );
    el("front").hidden = !yaw && !tilt;
    label("front", recenter.active ? "戻り中" : "正面へ");
    label(
      "lookTip",
      done ? "再生で出発点へ" : recenter.aligning ? "正面に戻ります"
        : touchLook.matches ? "指で見回す" : "ドラッグで見回す",
    );
    panel.classList.toggle("looking", !!yaw || !!tilt);
    const traveled = l.length * fraction;
    const rest = l.length - traveled;
    let cue = guidance(l.turns, traveled, rest, approachingEnd(destinationGap));
    if (arrival) cue = { icon: "✓", text: arrival.title };
    const cueLabel =
      w <= 376 || h <= 520
        ? cue.text
            .replace("先で右に曲がります", "先を右へ")
            .replace("先で左に曲がります", "先を左へ")
            .replace("右に曲がります", "右へ")
            .replace("左に曲がります", "左へ")
            .replace("折り返します", "折り返し")
            .replace("この道を約", "直進 約")
            .replace("進みます", "")
            .replace("先で到着します", "先で到着")
        : cue.text;
    if (el("cueText").textContent !== cueLabel)
      el("cueText").textContent = cueLabel;
    const arrow = el("cueIcon");
    if (arrow.dataset.symbol !== cue.icon) {
      arrow.dataset.symbol = cue.icon;
      arrow.innerHTML = cueGraphic(cue.icon);
    }
    label("stage", arrival ? (arrival.line ? "再生の終点" : "到着地点") : car ? "車で街を進む" : "徒歩で街を進む");
    label(
      "tripName",
      arrival?.line ||
        (city
          ? car
            ? "那覇・国際通り　500 m 実証区間"
            : "国際通りの歩道　500 m 実証区間"
          : (car ? "車" : "徒歩") + "　" + destination + " まで"),
    );
    label("remain", "残り " + routeDistance(remaining));
    // Speed limits stay on the selector even with a folded panel.
    // The one-minute option is the only one without its own multiplier.
    // The one-minute rate describes the whole journey. On short screens
    // the clock shares a row with the controls, and only the times fit.
    const compactClock =
      (h <= 520 && w <= (paced ? 819 : 680)) ||
      (paced && factor >= 1000 && (h <= 520 || w < 410));
    const rateText = rate === 0 ? (paced ? "平均" : "") + rateLabel(factor) : "";
    const clock = el("clock");
    const detail = compactClock && paced ? rateText : "";
    if (clock.title !== detail) {
      clock.title = detail;
      clock.setAttribute("aria-description", detail);
    }
    label(
      "clock",
      format(progress * total) +
        " / " +
        format(total) +
        (compactClock || !rateText ? "" : "　" + rateText),
    );
    const tick = Math.round(progress * 10000);
    if (seek.valueAsNumber !== tick) seek.valueAsNumber = tick;
    label("play", done ? "再び" : playing ? "一時停止" : "再生");
    if (!panel.classList.contains("panorama") && !roam.active)
      mini.frame(
        {
          at: p,
          heading: Math.atan2(dir.x, -dir.z),
          look: (bearing * Math.PI) / 180,
          fraction,
          walking: mode === "walk",
        },
        now,
        advancing && !done,
      );
    last = warming ? 0 : now;
    if (playing && !warming && !scrub.held) schedule();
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
      return active && ((playing && !scrub.held) || roam.moving) && !warming;
    },
    get active() {
      return active;
    },
  };
}
