import education from "./education.json";
import addresses from "./addresses.json";
import { regions, mainlandArea } from "./regions";
import { district, loadDistricts } from "./locality";
import { schools } from "./motifs";
import landmarks from "./landmarks.json";
import { places } from "./towns";
import { motifs } from "./motifs";
import "./explore.css";

export type Point = {
  name: string;
  lon: number;
  lat: number;
  kind: string;
  school?: number;
};
const types: Record<string, string> = {
  air: "空港",
  rail: "駅",
  bus: "バス停",
  port: "港",
  sight: "観光",
  park: "公園",
  school: "学校",
  shop: "商店",
  health: "病院",
  city: "公共施設",
  road: "道路",
};
export function schoolPoint(i: number): Point {
  const s = schools[i];
  return {
    name: s.name + (s.name.endsWith("学院") ? "" : "高校"),
    lat: s.lat,
    lon: s.lon,
    kind: s.private ? "私立" : "県立",
    school: i,
  };
}
export const landmarkPoints: Point[] = landmarks.map(([name, x, y, type]) => ({
  name: String(name),
  lon: Number(x),
  lat: Number(y),
  kind: types[type],
}));
export const points: Point[] = [
  ...landmarkPoints,
  ...places.map(([name, lon, lat]) => ({ name, lon, lat, kind: "地名" })),
];
const townsReady = loadDistricts().catch(() => {});
let loading: Promise<void> | undefined;
export function loadPlaces() {
  return (loading ??= Promise.all([fetch("./places.bin"), townsReady])
    .then(([r]) => r)
    .then(async (r) => {
      if (!r.ok || !r.body) throw Error("施設データ");
      const items: [string, number, number, string][] = await new Response(
        r.body.pipeThrough(new DecompressionStream("gzip")),
      ).json();
      const seen = new Map<string, Point[]>();
      for (const p of points) {
        const group = seen.get(p.name) ?? [];
        group.push(p);
        seen.set(p.name, group);
      }
      for (const [name, lon, lat] of education)
        items.push([String(name), Number(lon), Number(lat), "学校"]);
      for (const [name, lon, lat, kind] of items) {
        const p = { name, lon, lat, kind },
          group = seen.get(name) ?? [];
        if (
          group.some(
            (other) => distance(other, p) < (kind === "バス停" ? 9 : 35),
          )
        )
          continue;
        group.push(p);
        seen.set(name, group);
        points.push(p);
      }
    })
    .catch((e) => {
      loading = undefined;
      throw e;
    }));
}
let center = { lon: 127.683, lat: 26.214 };
export function setCenter(lon: number, lat: number) {
  center = { lon, lat };
}
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("高等学校", "高校")
    .replace(/[ァ-ヶ]/g, (x) => String.fromCharCode(x.charCodeAt(0) - 96));
export function distance(
  a: { lon: number; lat: number },
  b: { lon: number; lat: number },
) {
  const d = Math.PI / 180;
  return (
    12742000 *
    Math.asin(
      Math.sqrt(
        Math.sin(((a.lat - b.lat) * d) / 2) ** 2 +
          Math.cos(a.lat * d) *
            Math.cos(b.lat * d) *
            Math.sin(((a.lon - b.lon) * d) / 2) ** 2,
      ),
    )
  );
}
export const meters = (m: number) =>
  m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(1) + " km";
export const safe = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const schoolIndex = schools.map((s, i) => ({
  p: schoolPoint(i),
  key: normalize(
    [
      schoolPoint(i).name,
      schoolPoint(i).kind,
      s.address,
      s.lon > 127
        ? "沖縄本島 " + regions[mainlandArea(s.address)]
        : regions[s.lon > 126 ? 1 : s.lon > 125 ? 2 : 3],
      motifs[i].kind,
      s.private?.track,
      s.private ? "普通科" : "",
      ...s.courses.map((c) => c.dept),
    ].join(" "),
  ),
}));
let keys: string[] = [];
const addressKey = (s: string) =>
  normalize(s)
    .replace(/^沖縄県/, "")
    .replace(/[^ ]+郡/, "")
    .replace(/字|\s/g, "")
    .replace(
      /([一二三四五六七八九十])丁目/g,
      (_, n) => String("〇一二三四五六七八九十".indexOf(n)) + "丁目",
    )
    .replace(/(\d+)(?:丁目|[-ー－]\d.*)$/, "$1丁目");
const towns = addresses.map(([name, lon, lat]) => ({
  name: String(name),
  key: addressKey(String(name)),
  lon: Number(lon),
  lat: Number(lat),
  kind: "住所",
}));
export function explore(
  show: (html: string) => void,
  detail: (i: number) => void,
  locate: (point: Point) => void,
  placesOnly = false,
) {
  show(
    `<h2>高校・場所を探す</h2><input type="search" id="find" aria-label="高校・場所を検索" placeholder="住所（町名・丁目）、駅、お店…"><div class="chips">${["駅", "バス停", "コンビニ", "カフェ", "公園", "病院"].map((k) => "<button>" + k + "</button>").join("")}</div><div id="found"></div>`,
  );
  const input = document.querySelector<HTMLInputElement>("#find")!,
    out = document.getElementById("found")!;
  let limit = 24,
    failed = false,
    category = "";
  function render() {
    const q = normalize(input.value.trim()),
      words = q.split(/\s+/),
      match = (k: string) => words.every((w) => k.includes(w));
    const hits = placesOnly ? [] : schoolIndex.filter((s) => match(s.key));
    const nearby = points
      .filter((p, i) =>
        category
          ? p.kind === category
          : q
            ? match(
                (keys[i] ??= normalize(
                  p.name + " " + p.kind + " " + district(p),
                )),
              )
            : i < 8,
      )
      .map((p) => ({
        p,
        d: distance(center, p),
        rank:
          normalize(p.name) === q
            ? 0
            : normalize(p.name).startsWith(q)
              ? 1
              : normalize(p.name).includes(q)
                ? 2
                : 3,
      }))
      .sort((a, b) => a.rank - b.rank || a.d - b.d);
    out.replaceChildren();
    function row(p: Point, caption: string) {
      const b = document.createElement("button");
      b.className = p.school != null ? "row searchSchool" : "result";
      b.innerHTML = `<b>${safe(p.kind)}</b><strong>${safe(p.name)}<small>${safe(caption)}</small></strong>›`;
      b.onclick = () => {
        if (p.school != null) detail(p.school);
        else locate(p);
      };
      out.append(b);
    }
    const street = addressKey(q);
    const matches =
      street.length >= 2 && !category
        ? towns.filter((t) => t.key.includes(street)).slice(0, 6)
        : [];
    for (const t of matches) row(t, "町名・丁目の代表地点（番地は未対応）");
    if (q && !category)
      for (const { p } of hits) row(p, schools[p.school!].address);
    const heading = document.createElement("p");
    heading.textContent = q
      ? "地図のスポット　" + nearby.length + " 件　·　市町村・方角"
      : "沖縄のスポット";
    out.append(heading);
    for (const { p, d } of nearby.slice(0, limit)) {
      const bearing = Math.atan2(
        (p.lon - center.lon) * Math.cos((center.lat * Math.PI) / 180),
        p.lat - center.lat,
      );
      const direction = [
        "北",
        "北東",
        "東",
        "南東",
        "南",
        "南西",
        "西",
        "北西",
      ][(Math.round((bearing * 4) / Math.PI) + 8) % 8];
      row(
        p,
        [
          district(p),
          d < 1 ? "地図の中心" : "地図中心の" + direction,
          p.lat.toFixed(4) + ", " + p.lon.toFixed(4),
        ]
          .filter(Boolean)
          .join("　"),
      );
    }
    if (nearby.length > limit) {
      const more = document.createElement("button");
      more.textContent = "さらに表示";
      more.onclick = () => {
        limit += 24;
        render();
      };
      out.append(more);
    }
    if (failed)
      out.insertAdjacentHTML(
        "beforeend",
        "<p>一部の施設を読み込めませんでした。</p>",
      );
    if (q && !matches.length && !nearby.length && !hits.length)
      out.insertAdjacentHTML(
        "beforeend",
        "<p>収録範囲に見つかりません。施設名の一部や別の表記をお試しください。</p>",
      );
  }
  input.oninput = () => {
    category = "";
    limit = 24;
    render();
  };
  document.querySelectorAll<HTMLButtonElement>(".chips button").forEach(
    (b) =>
      (b.onclick = () => {
        category = input.value = b.textContent!;
        limit = 24;
        render();
      }),
  );
  render();
  input.focus();
  loadPlaces()
    .then(() => {
      keys = [];
    })
    .catch(() => (failed = true))
    .finally(() => {
      if (input.isConnected) render();
    });
}
