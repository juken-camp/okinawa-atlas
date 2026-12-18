import { points, loadPlaces, type Point } from "./explore";
import { packed } from "./locality";
import landmarks from "./landmarks.json";
import * as T from "three";
const symbols: Record<string, [string, string]> = {
  cafe: [
    "#96592b",
    "M3 6h14v7a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6zM17 7h2a3 3 0 0 1 0 6h-2M4 22h14",
  ],
  food: ["#b85921", "M6 3v18m-3-18v6h6V3m8 0v18m0-18q-6 6 0 10"],
  place: [
    "#315f77",
    "M5 9a7 7 0 1 1 14 0q0 5-7 12Q5 14 5 9zm5 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  ],
  air: [
    "#2561af",
    "M3 12l7-4V3q2-3 4 0v5l7 4v3l-7-2v5l3 2v2l-5-1-5 1v-2l3-2v-5l-7 2z",
  ],
  rail: [
    "#7750ae",
    "M5 4Q12 1 19 4v13H5z M5 12h14M9 17l-3 4m9-4 3 4M8 15h1m6 0h1",
  ],
  bus: ["#326db2", "M4 3h16v15H4zM5 12h14M7 15h1m8 0h1M7 18v3m10-3v3"],
  port: ["#167fb7", "M3 13l9-4 9 4-3 6H6zM7 10V5h10v5M12 5V2M2 22h20"],
  sight: [
    "#9147a8",
    "M3 7h5l2-3h4l2 3h5v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  ],
  park: ["#188551", "M12 2l-6 8h3l-5 7h16l-5-7h3zM12 17v5"],
  school: ["#b56625", "M2 9l10-5 10 5-10 5zM6 12v5l6 3 6-3v-5M22 10v6"],
  shop: ["#ce4978", "M5 8h14l2 13H3zM9 10V6a3 3 0 1 1 6 0v4"],
  health: ["#da5057", "M12 5v14M5 12h14"],
  city: ["#42688c", "M3 8l9-5 9 5zM6 11v7m6-7v7m6-7v7M3 21h18"],
  road: ["#496f98", "M6 21L9 3m9 18L15 3m-3 1v2m0 5v2m0 5v2"],
};
const items = landmarks as [string, number, number, string, number][];
function escapeText(t: string) {
  return t
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
export function nearby(lon: number, lat: number) {
  const rows = items
    .map(([name, x, y, type], id) => {
      const d = Math.PI / 180;
      const km =
        12742 *
        Math.asin(
          Math.sqrt(
            Math.sin(((y - lat) * d) / 2) ** 2 +
              Math.cos(lat * d) *
                Math.cos(y * d) *
                Math.sin(((x - lon) * d) / 2) ** 2,
          ),
        );
      return { name, km, type, id };
    })
    .filter((p) => p.km < 8 && p.type !== "road")
    .sort((a, b) => a.km - b.km);
  const used = new Set<string>();
  const hits = rows
    .filter((p) => {
      if (used.has(p.type)) return false;
      used.add(p.type);
      return true;
    })
    .slice(0, 3);
  if (!hits.length) return "";
  return (
    '<div class="near"><strong>周辺の目印</strong>　徒歩ルートを調べる' +
    hits
      .map(
        (p) =>
          '<button data-near="' +
          p.id +
          '"><span>' +
          escapeText(p.name) +
          "</span>徒歩で見る　›</button>",
      )
      .join("") +
    "</div>"
  );
}
export const roadPoints: Point[] = [];
export function prepare(
  project: (x: number, y: number) => T.Vector3,
  height: (x: number, z: number) => number,
  redraw: () => void,
) {
  const marks = items
    .map(([name, x, y, type, zoom], id) => {
      const pos = project(x, y);
      pos.y = height(pos.x, pos.z);
      return { pos, name, type, zoom, id };
    })
    .sort((a, b) => b.zoom - a.zoom);
  const local: typeof marks = [];
  const styles: Record<string, string> = {
    道路: "road",
    駅: "rail",
    バス停: "bus",
    公園: "park",
    公共施設: "city",
    観光: "sight",
    コンビニ: "shop",
    スーパー: "shop",
    学校: "school",
    カフェ: "cafe",
    飲食店: "food",
    病院: "health",
    薬局: "health",
    郵便局: "city",
    商店: "shop",
  };
  function index(p: Point, id: number) {
    const pos = project(p.lon, p.lat);
    pos.y = height(pos.x, pos.z);
    const type = styles[p.kind] ?? "place";
    const zoom =
      type === "road"
        ? 0.18
        : type === "bus" || type === "rail"
          ? 0.14
          : type === "place"
            ? 0.048
            : 0.078;
    local.push({ name: p.name, pos, id, type, zoom });
  }
  loadPlaces()
    .then(() => {
      points.forEach((p, i) => {
        if (i >= items.length) index(p, i);
      });
      redraw();
      return packed<[string, number, number, string][]>("road-labels");
    })
    .then((roads) => {
      for (const [name, lon, lat, kind] of roads) {
        const p = { name, lon, lat, kind };
        const id = roadPoints.push(p) - 1;
        index(p, -id - 1);
      }
      redraw();
    })
    .catch(() => {});
  return (
    camera: T.Camera,
    px: number,
    W: number,
    H: number,
    small: boolean,
    rects: number[][],
    pins: { x: number; y: number }[],
    flat: boolean,
    centerX: number,
    centerZ: number,
    target?: Point,
  ) => {
    let html = "",
      num = 0;
    const used = new Set<string>();
    if (target) used.add(target.name);
    const radius = px * (W + H) * 1.8;
    const near =
      px > 0.18
        ? []
        : local.filter(
            (m) =>
              m.zoom >= px &&
              Math.abs(m.pos.x - centerX) < radius &&
              Math.abs(m.pos.z - centerZ) < radius,
          );
    const rank = (m: (typeof marks)[number]) =>
      Math.hypot(m.pos.x - centerX, m.pos.z - centerZ) / m.zoom;
    near.sort((a, b) => rank(a) - rank(b));
    for (const { pos, name, type, zoom, id } of [...marks, ...near]) {
      if (num >= (small ? 12 : 26)) break;
      if (px > zoom || used.has(name)) continue;
      const p = pos.clone().project(camera);
      if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || Math.abs(p.z) > 1) continue;
      const px0 = Math.round(((p.x + 1) * W) / 2),
        py0 = Math.round(((1 - p.y) * H) / 2);
      if (px0 < 5 || px0 > W - 5 || py0 < 104 || py0 > H - 82) continue;
      const label = name.length > 13 ? name.slice(0, 12) + "…" : name;
      const [color, path] = symbols[type],
        w = label.length * (small ? 11.5 : 13.3) + 5;
      const priority =
        px < 0.075 || zoom >= 1.4 || (type === "rail" && px < 0.27);
      for (const [dx, dy] of priority
        ? [
            [0, 0],
            [0, -24],
            [0, 24],
            [-25, -19],
            [25, 19],
            [-40, 18],
            [-51, 0],
            [51, 0],
            [40, -18],
          ]
        : [[0, 0]]) {
        const x = px0 + dx,
          y = py0 + dy;
        if (
          y < (small ? (H < 500 ? 130 : 135) : 104) ||
          y > H - (target ? 158 : 126) ||
          x < 14 ||
          x > W - 14
        )
          continue;
        for (const dir of [1, -1]) {
          const left = dir > 0 ? x - 10 : x - 13 - w,
            right = dir > 0 ? x + 13 + w : x + 10;
          if (
            left < 4 ||
            right > W - 4 ||
            (!small && left < 264 && Math.abs(y - H * 0.48) < 222) ||
            (small && H > 500 && y < (target ? 136 : 190)) ||
            (right > W - 80 && y > H - 368)
          )
            continue;
          if (
            rects.some(
              ([l, t, r, b]) =>
                left < r + 7 && right > l - 7 && y > t - 16 && y < b + 16,
            ) ||
            pins.some(
              (q) =>
                q.x > left - 7 &&
                q.x < right + 7 &&
                y > q.y - 15 &&
                y < q.y + (flat ? 15 : 72),
            )
          )
            continue;
          rects.push([left, y - 11, right, y + 11]);
          if (dx || dy)
            html +=
              '<path d="M' +
              px0 +
              " " +
              py0 +
              "L" +
              x +
              " " +
              y +
              '" stroke="' +
              color +
              '" stroke-width="1.3"/><circle cx="' +
              px0 +
              '" cy="' +
              py0 +
              '" r="2.6" fill="' +
              color +
              '" stroke="white"/>';
          html +=
            '<g class="poi" data-poi="' +
            id +
            '" transform="translate(' +
            x +
            " " +
            y +
            ')"><circle r="9" fill="' +
            color +
            '" stroke="white" stroke-width="1.8"/><path transform="translate(-6,-6) scale(.5)" d="' +
            path +
            '" fill="none" stroke="white" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.4"/><text x="' +
            dir * 12 +
            '" y="4" text-anchor="' +
            (dir === 1 ? "start" : "end") +
            '" style="fill:' +
            color +
            '">' +
            escapeText(label) +
            "</text></g>";
          used.add(name);
          num++;
          break;
        }
        if (used.has(name)) break;
      }
    }
    return html;
  };
}
