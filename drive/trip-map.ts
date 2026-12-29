import { cachedFeatures, mapFeatures, paint } from "./streets";
import index from "../map-index.json";
import tiles from "../tiles.json";
import { points, schoolPoint } from "../explore.ts";
import { schools } from "../motifs.ts";
import {
  intersects,
  fitRoute,
  scaleBar,
  transform,
  type Location2,
} from "./inset-view";
import { tapStation, routeDistance, type Track } from "./route-playback";

type Section = Track & { length: number; at(fraction: number): Location2 };
type Position = {
  at: Location2;
  heading: number;
  look: number;
  fraction: number;
  walking: boolean;
};
type Sheet = { x: number; z: number; scale: number };
const keys = new Set(index);
const blue = "#1265ea",
  ink = "#073752";
const categories: Record<string, string> = {
  県立: "#00716d",
  私立: "#704d9d",
  駅: "#804da3",
  空港: "#205ba1",
  港: "#15749d",
  観光: "#9c4885",
  公園: "#307648",
  病院: "#ad4242",
  公共施設: "#406381",
  学校: "#126f7e",
  道路: "#5a6a74",
  地名: ink,
  バス停: "#985015",
  コンビニ: "#107953",
};
const el = (id: string) => document.getElementById(id)!;
export function tripMap(
  project: (lon: number, lat: number) => Location2,
  terrain: HTMLImageElement[],
  pause: () => boolean,
  resume: () => void,
  describe: (target: number) => string,
  jump: (target: number) => void,
) {
  const trigger = el("mini"),
    small = trigger.querySelector("canvas")!;
  const modal = document.createElement("dialog");
  modal.id = "tripMap";
  modal.setAttribute("aria-labelledby", "mapTitle");
  modal.innerHTML = `<div class="mapHeader"><div><strong id="mapTitle">経路マップ</strong><span id="mapContext"></span><span id="mapDescription"></span></div><button id="closeTripMap" aria-label="地図を閉じる" autofocus>✕</button></div>
 <div class="mapPane"><canvas id="tripAtlas" aria-label="北が上の経路地図。ドラッグまたは矢印キーで移動。経路の線か下のスライダーで移動先を選択" tabindex="0"></canvas>
 <div class="mapZoom"><button id="mapPlus" aria-label="地図を拡大">＋</button><button id="mapMinus" aria-label="地図を縮小">−</button></div></div>
 <div class="mapKeys"><span id="mapCurrent">再生位置</span><span>通過済み</span><span id="onward">これから</span><span>目的地</span></div>
 <div class="mapPicker">
   <div id="pickSummary"><span id="pickTitle"></span><b id="pickDistance"></b></div>
   <input type="range" id="mapProgress" aria-label="経路上の移動先" min="0" max="10000" step="1">
 </div>
 <div class="mapActions"><button id="mapHere">現在位置</button><button id="mapEntire">全経路</button><button id="mapReturn"></button></div>
 <small>試験版 ・ 運転案内不可<br>© OpenStreetMap contributors ・ 国土地理院 ・ PLATEAU</small>`;
  document.body.append(modal);
  const large = el("tripAtlas") as HTMLCanvasElement;
  const picker = el("mapProgress") as HTMLInputElement;
  let selected: number | undefined;
  let route: Section | undefined,
    state: Position | undefined,
    overview: Sheet,
    view: Sheet,
    playing = false,
    mode = "here",
    raf = 0;
  let places: { p: Location2; name: string; kind: string }[] = [];
  let visible: typeof places = [];
  const cache = document.createElement("canvas"),
    base = cache.getContext("2d")!;
  let anchor: Sheet | undefined,
    revision = 0;
  // Render just the visible part of the original map. Keep extra margin for
  // rotation and movement, without a second WebGL context or remote map tiles.
  function background(center: Location2, scale: number, side: number) {
    if (
      anchor &&
      anchor.scale === scale &&
      side === cache.width &&
      Math.max(Math.abs(anchor.x - center.x), Math.abs(anchor.z - center.z)) *
        scale <
        side * 0.115
    )
      return;
    anchor = { ...center, scale };
    const ticket = ++revision;
    cache.width = cache.height = side;
    const left = center.x - side / 2 / scale,
      top = center.z - side / 2 / scale;
    base.fillStyle = "#8cd9ed";
    base.fillRect(0, 0, side, side);
    tiles.forEach(([x, z, w, h], i) => {
      const a = ((x - 1752) * 256 - left) * scale,
        b = ((z - 868) * 256 - top) * scale;
      if (
        terrain[i] &&
        a < side &&
        b < side &&
        a + w * scale > 0 &&
        b + h * scale > 0
      )
        base.drawImage(terrain[i], a, b, w * scale, h * scale);
    });
    base.fillStyle = "rgba(255,255,255,.20)";
    base.fillRect(0, 0, side, side);
    // Select labels only when the cached background changes, not on every
    // animation frame. POIs and headings are drawn upright on the overlay.
    const span = side / scale;
    visible = places.filter(
      ({ p }) =>
        p.x >= left && p.z >= top && p.x <= left + span && p.z <= top + span,
    );
    const size = 128 * scale;
    // Keep cross-island views on the island overview. At town scale
    // retain the major street network even on a low-DPR display.
    if (size < Math.max(340, side * 0.39)) return;
    for (
      let i = Math.floor(left / 128);
      i <= Math.floor((left + side / scale) / 128);
      i++
    )
      for (
        let j = Math.floor(top / 128);
        j <= Math.floor((top + side / scale) / 128);
        j++
      ) {
        const key = 3504 + i + "-" + (1736 + j);
        if (!keys.has(key)) continue;
        const x = Math.round((i * 128 - left) * scale),
          y = Math.round((j * 128 - top) * scale);
        // Draw cached tiles in this frame, otherwise the island overview
        // flashes between detailed frames at boundaries and during a pinch.
        const render = (data: ReturnType<typeof cachedFeatures>) => {
          if (ticket !== revision || !data) return;
          base.save();
          base.beginPath();
          base.rect(x, y, Math.round(size), Math.round(size));
          base.clip();
          paint(data, Math.round(size), side, -x, -y, cache);
          base.restore();
        };
        const cached = cachedFeatures(key);
        if (cached) render(cached);
        else
          mapFeatures(key).then((data) => {
            if (ticket !== revision || !data) return;
            render(data);
            redraw();
          });
      }
  }
  function redraw() {
    if (!raf)
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (state) draw(state);
      });
  }
  function draw(s: Position) {
    if (!route) return;
    const l = route;
    const full = modal.open,
      canvas = full ? large : small;
    const w = full ? canvas.clientWidth : 110,
      h = full ? canvas.clientHeight : 110;
    if (!w || !h) return;
    const resolution = full ? Math.min(2, devicePixelRatio) : 2;
    if (
      canvas.width !== Math.round(w * resolution) ||
      canvas.height !== Math.round(h * resolution)
    ) {
      canvas.width = Math.round(w * resolution);
      canvas.height = Math.round(h * resolution);
    }
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(resolution, 0, 0, resolution, 0, 0);
    const center = full ? view : s.at,
      scale = full ? view.scale : s.walking ? 36 : 21;
    const angle = full ? 0 : s.heading,
      cx = w / 2,
      cy = h * (full ? 0.5 : 0.604);
    const screen = transform(center, scale, angle, cx, cy);
    const side = full ? Math.ceil(Math.max(w, h) * resolution * 1.34) : 500;
    background(center, scale * resolution, side);
    const pivot = screen(anchor!);
    ctx.save();
    ctx.translate(pivot.x, pivot.y);
    ctx.rotate(-angle);
    ctx.drawImage(
      cache,
      -side / 2 / resolution,
      -side / 2 / resolution,
      side / resolution,
      side / resolution,
    );
    ctx.restore();
    ctx.lineJoin = ctx.lineCap = "round";
    const stroke = (color: string, size: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = size;
      ctx.stroke();
    };
    const dot = (x: number, y: number, r: number, col: string, border = 0) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.fill();
      if (border) stroke("white", border);
    };
    const text = (
      v: string,
      x: number,
      y: number,
      size: number,
      color: string,
    ) => {
      ctx.font = "bold " + size + "px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.strokeStyle = "#ffffffef";
      ctx.lineWidth = 3;
      ctx.strokeText(v, x, y);
      ctx.fillStyle = color;
      ctx.fillText(v, x, y);
    };
    const lineWork: number[][] = [];
    // Split the stroke at the exact camera position, including on short paths.
    for (const passed of [true, false]) {
      ctx.beginPath();
      const cursor = s.fraction * l.size;
      let prev = screen(l.points[0]),
        linked = false;
      for (let j = 1; j < l.points.length; j++) {
        const point = screen(l.points[j]);
        let a = prev,
          b = point;
        prev = point;
        if (passed ? l.lengths[j - 1] >= cursor : l.lengths[j] <= cursor)
          continue;
        if (passed && l.lengths[j] > cursor) b = screen(s.at);
        if (!passed && l.lengths[j - 1] < cursor) a = screen(s.at);
        if (
          Math.max(a.x, b.x) < -6 ||
          Math.max(a.y, b.y) < -6 ||
          Math.min(a.x, b.x) > w + 6 ||
          Math.min(a.y, b.y) > h + 6
        ) {
          linked = false;
          continue;
        }
        lineWork.push([a.x, a.y, b.x, b.y]);
        if (!linked) ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        linked = true;
      }
      const line = passed ? 3 : full ? 5 : 4;
      stroke("#ffffffef", line + 2.6);
      stroke(passed ? "#78909f" : blue, line);
    }
    const pos = screen(s.at);
    const avoid = [
      [pos.x - 16, pos.y - 16, pos.x + 16, pos.y + 16],
      [0, 0, 31, 30],
      [0, h - 34, full ? 95 : 38, h],
      [w - 52, full ? h / 2 - 58 : h - 26, w, full ? h / 2 + 58 : h],
    ];
    const target =
      full && selected !== undefined ? screen(l.at(selected)) : undefined;
    if (target)
      avoid.push([target.x - 16, target.y - 16, target.x + 16, target.y + 16]);
    const pins: { x: number; y: number; col: string; title: string }[] = [];
    function pin(p: Location2, col: string, title: string) {
      const { x, y } = screen(p);
      if (x < 0 || y < 0 || x > w || y > h) return;
      dot(x, y, full ? 8 : 5, col, 2);
      if (full) dot(x, y, 3, "white");
      pins.push({ x, y, col, title });
      avoid.push([x - 9, y - 9, x + 9, y + 9]);
    }
    if (full) pin(l.points[0], "#00756b", "出発");
    pin(l.points.at(-1)!, "#d4374b", "目的地");
    // The endpoints can be separated by only a few metres.
    // Reserve the pin positions first, then try opposite sides for captions.
    if (full)
      for (const { x, y, title, col } of pins.reverse()) {
        const half = title.length * 6 + 3;
        const candidates = [
          [0, -27],
          [0, 27],
          [-half - 18, 0],
          [half + 18, 0],
          [-half, -31],
          [half, 31],
        ];
        for (const [dx, dy] of candidates) {
          const tx = x + dx,
            ty = y + dy;
          if (tx - half < 2 || tx + half > w - 2 || ty < 10 || ty > h - 10)
            continue;
          if (
            avoid.some(
              ([a, b, c, d]) =>
                tx - half < c && tx + half > a && ty - 9 < d && ty + 9 > b,
            )
          )
            continue;
          text(title, tx, ty, 12, col);
          avoid.push([tx - half, ty - 10, tx + half, ty + 10]);
          break;
        }
      }
    const shown = new Set<string>();
    for (const { p, name, kind } of visible) {
      if (shown.has(name)) continue;
      const { x, y } = screen(p);
      if (x < 6 || x > w - 6 || y < 10 || y > h - 10) continue;
      if (scale < 3 && !["地名", "空港", "港", "駅"].includes(kind)) continue;
      const font = full ? 12 : 10;
      ctx.font = "bold " + font + "px sans-serif";
      const width = ctx.measureText(name).width;
      if (width > w - 10) continue;
      const tx = Math.max(6 + width / 2, Math.min(w - 6 - width / 2, x));
      const ty = y > 25 ? y - 12 : y + 12;
      const rect = [
        tx - width / 2 - 3,
        Math.min(ty - 8, y - 4),
        tx + width / 2 + 3,
        Math.max(ty + 8, y + 4),
      ];
      if (
        avoid.some(
          ([a, b, c, d]) =>
            rect[0] < c && rect[2] > a && rect[1] < d && rect[3] > b,
        )
      )
        continue;
      // Keep directions legible even when a station sits directly on the line.
      if (
        lineWork.some(([a, b, c, d]) =>
          intersects(a, b, c, d, rect[0], ty - 9, rect[2], ty + 9),
        )
      )
        continue;
      avoid.push(rect);
      shown.add(name);
      dot(x, y, full ? 3.6 : 2.4, categories[kind], 1.6);
      text(name, tx, ty, font, categories[kind]);
      if (shown.size >= (full ? 15 : 1)) break;
    }
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(s.look - angle);
    const gradient = ctx.createRadialGradient(0, 0, 4, 0, 0, 33);
    gradient.addColorStop(0, "#116dea80");
    gradient.addColorStop(1, "#116dea00");
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 33, -2.21, -0.93);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.rotate(s.heading - s.look);
    if (full) ctx.scale(1.2, 1.2);
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(8, 8);
    ctx.lineTo(0, 5);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.shadowColor = "#0c466c91";
    ctx.shadowBlur = 6;
    ctx.fillStyle = "#0252c4";
    ctx.fill();
    stroke("white", 2.2);
    ctx.restore();
    if (target) {
      dot(target.x, target.y, 19, "#00686235");
      dot(target.x, target.y, 11, "#006862", 2.6);
      dot(target.x, target.y, 4, "#fff");
    }
    ctx.save();
    ctx.translate(16, 16);
    dot(0, 0, 10.5, "#073752ed", 1.3);
    ctx.rotate(-angle);
    ctx.beginPath();
    ctx.moveTo(-3, -6);
    ctx.lineTo(0, -13);
    ctx.lineTo(3, -6);
    ctx.fillStyle = "#ff796f";
    ctx.fill();
    ctx.rotate(angle);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 10px sans-serif";
    ctx.fillStyle = "white";
    ctx.fillText("N", 0, 1);
    ctx.restore();
    if (full) {
      const bar = scaleBar(scale, center.z, 85);
      ctx.fillStyle = "#ffffffed";
      ctx.fillRect(7, h - 35, bar.width + 16, 28);
      text(bar.label, 15 + bar.width / 2, h - 25, 11, ink);
      ctx.beginPath();
      ctx.moveTo(15, h - 18);
      ctx.lineTo(15, h - 14);
      ctx.lineTo(15 + bar.width, h - 14);
      ctx.lineTo(15 + bar.width, h - 18);
      stroke(ink, 1.7);
    }
  }
  const all = () =>
    fitRoute(route?.points ?? [], large.clientWidth, large.clientHeight);
  function set(next: Sheet, choice = "free") {
    view = next;
    mode = choice;
    for (const [id, v] of [
      ["mapHere", "here"],
      ["mapEntire", "all"],
    ])
      el(id).setAttribute("aria-pressed", String(choice === v));
    (el("mapPlus") as HTMLButtonElement).disabled = view.scale >= 220;
    (el("mapMinus") as HTMLButtonElement).disabled =
      view.scale <= overview.scale;
    redraw();
  }
  const here = () =>
    set(
      {
        ...state!.at,
        scale: Math.max(overview.scale, state!.walking ? 66 : 40),
      },
      "here",
    );
  function preview(target?: number, snap = false) {
    if (!state || !route) return;
    selected = target;
    el("mapHere").setAttribute(
      "aria-pressed",
      String(mode === "here" && target === undefined),
    );
    const at = target ?? state.fraction;
    const distance = routeDistance(route.length * at);
    const picked = target !== undefined;
    picker.valueAsNumber = Math.round(at * 10000);
    const hint = picked
      ? describe(at) || "経路上の地点"
      : "経路をタップして移動先を選択";
    const detail = picked ? "出発から " + distance : "";
    el("pickTitle").textContent = hint;
    el("pickDistance").textContent = detail;
    picker.setAttribute(
      "aria-valuetext",
      picked ? hint + "、" + detail : "現在位置、出発から " + distance,
    );
    modal.classList.toggle("picked", picked);
    el("mapReturn").textContent = picked
      ? at === 1
        ? "終点を見る"
        : playing
          ? "ここから再生"
          : "ここを見る"
      : playing
        ? "再生に戻る"
        : "地図を閉じる";
    if (picked) {
      const point = route.at(at);
      if (
        snap &&
        mode !== "all" &&
        (Math.abs(point.x - view.x) * view.scale > large.clientWidth * 0.32 ||
          Math.abs(point.z - view.z) * view.scale > large.clientHeight * 0.34)
      ) {
        set({ x: point.x, z: point.z, scale: view.scale });
        return;
      }
    }
    redraw();
  }
  picker.oninput = () => preview(picker.valueAsNumber / 10000, true);
  picker.onkeydown = (e) => {
    if (!route) return;
    if (e.key === "Enter") {
      e.preventDefault();
      closeMap(true);
      return;
    }
    const sign = ["ArrowUp", "ArrowRight"].includes(e.key)
      ? 1
      : ["ArrowDown", "ArrowLeft"].includes(e.key)
        ? -1
        : 0;
    if (!sign) return;
    e.preventDefault();
    const delta = Math.max(
      1,
      Math.round((10000 * (e.shiftKey ? 100 : 10)) / (route.length || 1)),
    );
    picker.valueAsNumber = Math.max(
      0,
      Math.min(10000, picker.valueAsNumber + sign * delta),
    );
    preview(picker.valueAsNumber / 10000, true);
  };
  trigger.onclick = () => {
    if (!state) return;
    playing = pause();
    preview();
    el("mapTitle").textContent = el("guideAddress").textContent || "経路マップ";
    const context = el("guideNote").textContent;
    const direction = el("guideHeading").textContent;
    el("mapContext").textContent =
      (direction === "到着" ? "到着" : "進行方向　" + direction) +
      (context ? "　" + context : "");
    el("mapDescription").textContent =
      el("remain").textContent + "　" + el("tripName").textContent;
    modal.showModal();
    overview = all();
    here();
  };
  modal.oncancel = (e) => {
    e.preventDefault();
    closeMap();
  };
  function closeMap(confirm = false) {
    if (!modal.open) return;
    const target = confirm ? selected : undefined;
    fingers.clear();
    tap = undefined;
    selected = undefined;
    modal.close();
    if (target !== undefined) jump(target);
    if (playing && !document.hidden && target !== 1) resume();
    playing = false;
    redraw();
  }
  el("closeTripMap").onclick = () => closeMap();
  el("mapReturn").onclick = () => closeMap(true);
  modal.addEventListener("click", (e) => {
    if (
      e.target === modal &&
      !(
        e.clientX >= modal.offsetLeft &&
        e.clientX <= modal.offsetLeft + modal.offsetWidth &&
        e.clientY >= modal.offsetTop &&
        e.clientY <= modal.offsetTop + modal.offsetHeight
      )
    )
      closeMap();
  });
  el("mapHere").onclick = () => {
    preview();
    here();
  };
  el("mapEntire").onclick = () => set(overview, "all");
  function zoom(factor: number) {
    const scale = Math.min(220, view.scale * factor);
    if (scale <= overview.scale) set(overview, "all");
    else if (route && selected !== undefined) {
      const p = route.at(selected);
      set({ x: p.x, z: p.z, scale });
    } else set({ ...view, scale });
  }
  el("mapPlus").onclick = () => zoom(2);
  el("mapMinus").onclick = () => zoom(0.5);
  const fingers = new Map<number, { x: number; y: number }>();
  let tap: { x: number; y: number } | undefined;
  large.onpointerdown = (e) => {
    if (fingers.size >= 2 || e.button !== 0) return;
    tap = fingers.size ? undefined : { x: e.clientX, y: e.clientY };
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    large.setPointerCapture(e.pointerId);
  };
  function pan(x: number, y: number) {
    set({
      x: view.x - x / view.scale,
      z: view.z - y / view.scale,
      scale: view.scale,
    });
  }
  large.onpointermove = (e) => {
    const finger = fingers.get(e.pointerId);
    if (!finger) return;
    // A finger can drift a few pixels during a tap. Once a drag or
    // pinch starts, neither release is allowed to select a station.
    if (tap) {
      if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= 7) return;
      tap = undefined;
    }
    const other = Array.from(fingers.values()).find((pt) => pt !== finger);
    if (!other) pan(e.clientX - finger.x, e.clientY - finger.y);
    else {
      // Anchor the world point between the two fingers while zooming.
      const rect = large.getBoundingClientRect();
      const dx = (finger.x + other.x) / 2 - rect.left - rect.width / 2;
      const dy = (finger.y + other.y) / 2 - rect.top - rect.height / 2;
      const ratio =
        Math.hypot(e.clientX - other.x, e.clientY - other.y) /
        Math.max(1, Math.hypot(finger.x - other.x, finger.y - other.y));
      const scale = Math.min(220, view.scale * ratio);
      if (scale <= overview.scale) set(overview, "all");
      else
        set({
          x:
            view.x +
            dx / view.scale -
            (dx + (e.clientX - finger.x) / 2) / scale,
          z:
            view.z +
            dy / view.scale -
            (dy + (e.clientY - finger.y) / 2) / scale,
          scale,
        });
    }
    finger.x = e.clientX;
    finger.y = e.clientY;
  };
  large.onpointerup = (e) => {
    if (!fingers.delete(e.pointerId) || !tap || !state || !route) return;
    const down = tap;
    tap = undefined;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) return;
    const rect = large.getBoundingClientRect();
    const pointer = {
      x: view.x + (e.clientX - rect.left - rect.width / 2) / view.scale,
      z: view.z + (e.clientY - rect.top - rect.height / 2) / view.scale,
    };
    const target = tapStation(
      route,
      pointer,
      view.scale,
      selected ?? state.fraction,
      e.pointerType === "mouse" ? 13 : 24,
    );
    preview(target);
  };
  large.onpointercancel = large.onlostpointercapture = (e) => {
    if (fingers.delete(e.pointerId)) tap = undefined;
  };
  large.onkeydown = (e) => {
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    pan(
      e.key === "ArrowLeft" ? 45 : e.key === "ArrowRight" ? -45 : 0,
      e.key === "ArrowUp" ? 45 : e.key === "ArrowDown" ? -45 : 0,
    );
  };
  new ResizeObserver(() => {
    if (!modal.open) return;
    overview = all();
    if (mode === "all") set(overview, "all");
    else redraw();
  }).observe(large);
  let last = 0;
  return {
    get open() {
      return modal.open;
    },
    start(section: Section) {
      route = section;
      const order = Object.keys(categories);
      places = [...schools.map((_, i) => schoolPoint(i)), ...points]
        .filter((item) => Object.hasOwn(categories, item.kind))
        .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
        .map(({ name, kind, lon, lat }) => ({
          name,
          kind,
          p: project(lon, lat),
        }));
      last = 0;
    },
    frame(s: Position, now: number, moving: boolean) {
      if (modal.open) return;
      state = s;
      if (!moving || now - last >= 65 || !last) {
        last = now;
        draw(s);
      }
    },
    stop() {
      playing = false;
      tap = undefined;
      selected = undefined;
      fingers.clear();
      if (modal.open) modal.close();
      revision++;
      anchor = state = undefined;
      route = undefined;
      places = visible = [];
      cache.width = cache.height = large.width = large.height = 1;
    },
  };
}
