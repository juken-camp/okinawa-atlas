import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./walk.css";
import {
  closeStreet,
  points,
  loadPlaces,
  distance,
  meters,
  safe,
  schoolPoint,
  setCenter,
  type Point,
} from "./explore";
import { schools } from "./motifs";
import { paint } from "./streets";
import index from "./map-index.json";
import terrain from "./tiles.json";
const campuses = schools.map((_, i) => schoolPoint(i));
const coords = (p: Point): L.LatLngTuple => [p.lat, p.lon];
const pair = (p: Point) => coords(p).join(",");
const sorted = campuses
  .slice()
  .sort((a, b) => a.name.localeCompare(b.name, "ja"));
function backup() {
  const cache = new Map<string, Promise<Parameters<typeof paint>[0]>>();
  class Local extends L.GridLayer {
    createTile(c: L.Coords, done: L.DoneCallback) {
      const tile = document.createElement("canvas");
      tile.width = tile.height = 256;
      const k = 2 ** (c.z - 12),
        key = Math.floor(c.x / k) + "-" + Math.floor(c.y / k);
      if (!index.includes(key)) {
        const ctx = tile.getContext("2d")!;
        ctx.fillStyle = "#416077";
        ctx.font = "12px sans-serif";
        ctx.fillText("背景地図を取得できません", 52, 128);
        setTimeout(() => done(undefined, tile), 0);
        return tile;
      }
      if (!cache.has(key)) {
        if (cache.size > 12) cache.delete(cache.keys().next().value!);
        cache.set(
          key,
          fetch("./map/" + key + ".bin").then((r) =>
            new Response(
              r.body!.pipeThrough(new DecompressionStream("gzip")),
            ).json(),
          ),
        );
      }
      cache
        .get(key)!
        .then((f) => {
          tile
            .getContext("2d")!
            .drawImage(
              paint(f, k * 256, 256, (c.x % k) * 256, (c.y % k) * 256),
              0,
              0,
            );
          done(undefined, tile);
        })
        .catch(() => done(Error("地図データ"), tile));
      return tile;
    }
  }
  return new Local({
    minZoom: 12,
    minNativeZoom: 12,
    maxNativeZoom: 18,
    maxZoom: 19,
    keepBuffer: 1,
  });
}
export function mount(
  root: HTMLElement,
  initial: Point,
  z: number,
  origin: number,
) {
  root.innerHTML = `<div id="streetMap" aria-label="街歩き地図"></div><div class="walkBar"><button id="leaveWalk">‹ アトラス</button><button id="findWalk">高校・場所を検索</button><button id="locate">◎ 現在地</button></div><div id="mapStatus" role="status"></div><div id="trip"></div>`;
  const get = (id: string) => document.getElementById(id)!;
  let active = true,
    destination = initial,
    mode = "transit",
    expanded = origin >= 0,
    start = String(origin),
    gps: Point | undefined;
  const map = L.map("streetMap", {
    center: coords(initial),
    zoom: z,
    minZoom: 10,
    maxZoom: 19,
    zoomControl: false,
    attributionControl: false,
    maxBounds: [
      [23.8, 122.7],
      [27.95, 132],
    ],
    maxBoundsViscosity: 1,
  });
  L.control
    .zoom({ position: "topright", zoomInTitle: "拡大", zoomOutTitle: "縮小" })
    .addTo(map);
  L.control.scale({ imperial: false, maxWidth: 90 }).addTo(map);
  const status = get("mapStatus");
  const gsi = L.tileLayer(
    "https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png",
    {
      maxNativeZoom: 18,
      maxZoom: 19,
      attribution:
        '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>',
    },
  );
  L.control
    .attribution({ prefix: false })
    .addTo(map)
    .addAttribution(
      '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
    );
  let fallback: L.GridLayer | undefined;
  const islands = L.layerGroup();
  function overview() {
    if (!fallback) return;
    if (map.getZoom() >= 12) {
      islands.remove();
      return;
    }
    if (!islands.getLayers().length)
      terrain.forEach(([x, y, w, h], i) => {
        const nw = map.unproject([x * 256, y * 256], 11),
          se = map.unproject([x * 256 + w, y * 256 + h], 11);
        L.imageOverlay("./" + i + ".webp", L.latLngBounds(nw, se), {
          pane: "tilePane",
          zIndex: 0,
        }).addTo(islands);
      });
    islands.addTo(map);
  }
  map.on("zoomend", overview);
  gsi.on("tileerror", () => {
    if (!active || fallback) return;
    fallback = backup().addTo(map);
    fallback.setZIndex(1);
    overview();
    gsi.setZIndex(2);
    status.textContent = "地理院タイル未取得・収録地図で補完中";
    setTimeout(() => {
      if (active && status.textContent?.startsWith("地理院"))
        status.textContent = "";
    }, 4000);
  });
  gsi.addTo(map);
  const layer = L.layerGroup().addTo(map);
  const icon = (html: string, cls: string) =>
    L.divIcon({
      className: cls,
      html,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });
  const marker = L.marker(coords(initial), {
    icon: icon("<i></i>", "destination"),
    zIndexOffset: 1000,
    interactive: false,
  }).addTo(map);
  function renderPins() {
    if (!active) return;
    layer.clearLayers();
    const bounds = map.getBounds(),
      c = map.getCenter(),
      level = map.getZoom(),
      occupied: L.Point[] = [map.latLngToContainerPoint(coords(destination))];
    setCenter(c.lng, c.lat, 2 ** (12 - level));
    const colors: Record<string, string> = {
      駅: "#7250ae",
      バス停: "#3567b5",
      公園: "#12845e",
      観光: "#9f438b",
      学校: "#b46922",
      高校: "#007879",
      病院: "#c64053",
      飲食店: "#c66720",
      コンビニ: "#147c96",
      カフェ: "#905339",
    };
    const labels: number[][] = [];
    const add = (p: Point) => {
      if (!bounds.contains(coords(p))) return;
      const screen = map.latLngToContainerPoint(coords(p)),
        school = p.school != null;
      if (
        occupied.some(
          (a) => a.distanceTo(screen) < (school ? 28 : level >= 18 ? 42 : 65),
        )
      )
        return;
      const label = p.name.length > 13 ? p.name.slice(0, 12) + "…" : p.name;
      const w = label.length * 12 + 10;
      const color = colors[school ? "高校" : p.kind] ?? "#375c76";
      const y = screen.y,
        x = screen.x;
      const right = x + w + 15 < map.getSize().x,
        left = right ? x + 10 : x - 10 - w;
      const display =
        level >= (school ? 13 : 15) &&
        left > 2 &&
        y > 65 &&
        y < map.getSize().y - 80 &&
        !labels.some(
          ([a, b, c, d]) => left < c && left + w > a && y < d && y > b,
        );
      if (display) labels.push([left, y - 28, left + w, y + 28]);
      if (!display && !school && level < 17) return;
      occupied.push(screen);
      const html =
        `<i style="background:${color}">${school ? "高" : ""}</i>` +
        (display
          ? `<span class="${right ? "east" : "west"}" style="color:${color}">${safe(label)}</span>`
          : "");
      const m = L.marker(coords(p), {
        title: p.name,
        icon: icon(html, "walkPin"),
      }).addTo(layer);
      m.on("click", () => select(p));
    };
    campuses.forEach(add);
    if (level >= 14)
      for (const p of points) {
        if (occupied.length > 65) break;
        add(p);
      }
  }
  const trip = get("trip");
  let departure: L.Marker | undefined;
  function endpoints(from: Point) {
    const wide = map.getSize().x > 930;
    map.fitBounds([coords(from), coords(destination)], {
      animate: false,
      paddingTopLeft: [wide ? 450 : 36, 90],
      paddingBottomRight: [
        55,
        wide ? 55 : Math.min(trip.offsetHeight + 18, map.getSize().y * 0.54),
      ],
      maxZoom: 17,
    });
  }
  function select(p: Point) {
    if (
      !expanded &&
      destination.school != null &&
      p.school !== destination.school
    ) {
      start = String(destination.school);
      expanded = true;
    }
    destination = p;
    marker.setLatLng(coords(p));
    draw();
    renderPins();
    recenter();
  }
  function recenter() {
    const height = trip.offsetHeight;
    const shift = Math.max(0, (height - 60) / 2);
    map.panTo(map.unproject(map.project(coords(destination)).add([0, shift])), {
      animate: false,
    });
  }
  function draw() {
    departure?.remove();
    trip.innerHTML =
      `<div class="destHead"><div><small>${safe(destination.kind)}　·　${destination.lat.toFixed(5)}, ${destination.lon.toFixed(5)}</small><strong>${safe(destination.name)}</strong></div><button id="plan" aria-expanded="${expanded}">${expanded ? "閉じる" : "行き方"}</button></div>` +
      (expanded
        ? `<label>出発地<select id="origin"><option value="-1">現在地（Google マップで取得）</option>${gps ? '<option value="-2">取得した現在地</option>' : ""}<optgroup label="高校から出発">${sorted.map((s) => `<option value="${s.school}">${safe(s.name)}</option>`).join("")}</optgroup></select></label><div class="travel">${Object.entries(
            { transit: "公共交通", walking: "徒歩", driving: "車" },
          )
            .map(
              ([m, name]) =>
                `<button data-travel="${m}" aria-pressed="${mode === m}">${name}</button>`,
            )
            .join(
              "",
            )}</div><div id="summary"></div><a id="directions" rel="noopener" target="_blank">Google マップで経路を見る ↗</a>`
        : "");
    get("plan").onclick = () => {
      expanded = !expanded;
      draw();
      recenter();
    };
    if (!expanded) return;
    const select = get("origin") as HTMLSelectElement;
    select.value = start;
    function update() {
      const from = start === "-2" ? gps : campuses[Number(start)];
      departure?.remove();
      if (from?.school != null)
        departure = L.marker(coords(from), {
          interactive: false,
          zIndexOffset: 900,
          icon: icon("発", "originPin"),
        }).addTo(map);
      const params = new URLSearchParams({
        api: "1",
        destination: pair(destination),
        travelmode: mode,
      });
      if (from) params.set("origin", pair(from));
      const a = get("directions") as HTMLAnchorElement;
      a.href = "https://www.google.com/maps/dir/?" + params;
      get("summary").textContent =
        (from ? "直線距離 " + meters(distance(from, destination)) + "　" : "") +
        "道順・所要時間は外部地図で確認";
      if (from && from.school != null) {
        const fit = document.createElement("button");
        fit.textContent = "2地点を表示";
        fit.onclick = () => endpoints(from);
        get("summary").replaceChildren(
          "直線距離 " + meters(distance(from, destination)),
          fit,
        );
      }
    }
    select.onchange = () => {
      start = select.value;
      update();
    };
    trip.querySelectorAll<HTMLButtonElement>("[data-travel]").forEach(
      (b) =>
        (b.onclick = () => {
          mode = b.dataset.travel!;
          draw();
        }),
    );
    update();
  }
  get("leaveWalk").onclick = closeStreet;
  map.on("zoomend", () => {
    if (fallback && map.getZoom() < 12)
      status.textContent = "背景を取得できない場合は拡大してください";
    else if (status.textContent?.startsWith("背景を")) status.textContent = "";
  });
  get("findWalk").onclick = () => get("search").click();
  let dot: L.CircleMarker | undefined;
  get("locate").onclick = () => {
    if (!navigator.geolocation) {
      status.textContent =
        "現在地が利用できません。行き方から出発地を選べます。";
      return;
    }
    status.textContent = "現在地を確認中…";
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        if (!active) return;
        gps = {
          name: "現在地",
          lat: c.latitude,
          lon: c.longitude,
          kind: "現在地",
        };
        start = "-2";
        expanded = true;
        draw();
        dot?.remove();
        dot = L.circleMarker(coords(gps), {
          radius: 8,
          color: "white",
          fillColor: "#146df3",
          fillOpacity: 1,
        }).addTo(map);
        if (
          L.latLngBounds([
            [23.8, 122.7],
            [27.95, 132],
          ]).contains(coords(gps))
        ) {
          endpoints(gps);
          status.textContent =
            "青い点が現在地です（精度 約" + Math.round(c.accuracy) + " m）";
        } else
          status.textContent =
            "現在地は表示範囲外です。経路は外部地図で確認できます。";
      },
      () => {
        if (active)
          status.textContent =
            "現在地を取得できません。位置情報の許可を確認するか、高校を選んでください。";
      },
      { timeout: 10000, maximumAge: 30000, enableHighAccuracy: true },
    );
  };
  map.on("click", (e: L.LeafletMouseEvent) =>
    select({
      name: "地図で選んだ地点",
      kind: "指定地点",
      lon: e.latlng.lng,
      lat: e.latlng.lat,
    }),
  );
  map.on("moveend", renderPins);
  draw();
  recenter();
  renderPins();
  loadPlaces()
    .then(renderPins)
    .catch(() => {
      if (active) status.textContent = "一部のスポットを読み込めませんでした。";
    });
  return {
    dispose: () => {
      active = false;
      map.remove();
    },
    choose: (p: Point) => {
      map.setView(coords(p), 16, { animate: false });
      select(p);
    },
  };
}
