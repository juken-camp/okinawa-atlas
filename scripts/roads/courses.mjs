// Public destinations and road pins only. Use the same graph and coordinate
// projection as switch.worker and tour.prepare, including endpoint snapping.
import {
  accessRoutes,
  exitRoutes,
  landingRoutes,
  shoreRoutes,
} from "./shore-routes.mjs";
import { bridgeWalks } from "./bridge-walks.mjs";
import { shortApproaches } from "./short-approaches.mjs";
import { shelfRoutes } from "./shelf-routes.mjs";
import { channelRoutes } from "./channel-routes.mjs";
import { heightRoutes } from "./height-routes.mjs";
import {
  approachRoutes,
  reverseApproaches,
  checkPassRoute,
} from "./approach-routes.mjs";
import { surfaceRoutes } from "./surface-routes.mjs";
import { gradeRoutes } from "./grade-routes.mjs";
import { throughRoutes, tunnelRoutes } from "./tunnel-routes.mjs";
import { lightRoutes } from "./light-routes.mjs";
import { supportRoutes } from "./support-routes.mjs";
import { barrierRoutes } from "./barrier-routes.mjs";
import { archRoutes, bridgeRoutes, causewayRoutes } from "./bridge-routes.mjs";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { Vector3 } from "three";
import { Network } from "../../foot.ts";
import { samples } from "../../drive/samples.ts";
import { maneuvers } from "../../drive/guidance.ts";
import schools from "../../schools.json" with { type: "json" };

const pin = (name, lon, lat) => ({ name, lon, lat });
function school(name) {
  const { lon, lat } = schools.find((s) => s.name === name);
  return { name: name + "高校付近", lon, lat, campus: true };
}
const prefecture = samples[0][0];
const kume = samples[7];
const toKouri = [
  pin("屋我地島側", 128.01165, 26.67634),
  pin("古宇利島側", 128.0218, 26.69474),
];
const nagoTunnel = [
  pin("名護東側", 128.023067, 26.603222),
  pin("名護西側", 128.019476, 26.60571),
];
const kurima = [
  pin("来間大橋・宮古島側", 125.27228, 24.73133),
  pin("来間大橋・来間島側", 125.25542, 24.72024),
];
const divided = [
  pin("北谷南側", 127.76208, 26.303817),
  pin("北谷北側", 127.758953, 26.320369),
];

// Task, region, graph, mode, stations (m), origin, destination and holdout.
export const courses = [
  ["chatan", "中部", 0, "car", 25, ...samples[1]],
  ["itoman", "南部", 0, "car", 0, ...samples[6]],
  ["nago", "北部", 0, "walk", 26, ...samples[5]],
  ["naha", "南部", 0, "car", 310, ...samples[2]],
  ["shuri", "南部", 0, "walk", 3400, prefecture, school("首里")],
  ["route58", "中部", 0, "car", 705, ...divided],
  ["tunnel", "北部", 0, "car", 44, ...nagoTunnel],
  ["boundary", "南部", 0, "walk", 2837, prefecture, school("首里")],
  ["kouri", "北部", 0, "car", 220, ...toKouri],
  ["kume", "久米島", 1, "car", 415, ...kume],
  ["kume-school", "久米島", 1, "walk", 370, kume[1], school("久米島")],
  ["miyako", "宮古", 2, "car", 135, ...samples[3]],
  ["kurima", "宮古", 2, "car", 145, ...kurima],
  ["ishigaki", "石垣", 3, "car", 130, ...samples[4]],
  ["yaeyama", "石垣", 3, "walk", 50, school("八重山農林"), school("八重山")],
  ["nago-school", "北部", 0, "car", 100, school("名護"), samples[5][0], true],
  ["koza", "中部", 0, "walk", 165, school("コザ"), school("美里工業"), true],
  ["nahasho", "南部", 0, "car", 120, school("那覇商業"), school("那覇"), true],
  ["kume-port", "久米島", 1, "walk", 75, school("久米島"), kume[0], true],
  [
    "hirara",
    "宮古",
    2,
    "walk",
    80,
    school("宮古"),
    school("宮古総合実業"),
    true,
  ],
  [
    "ishigaki-east",
    "石垣",
    3,
    "car",
    140,
    school("八重山商工"),
    samples[4][0],
    true,
  ],
].map(([id, region, area, mode, metres, from, to, holdout = false]) => ({
  id,
  region,
  area,
  mode,
  metres,
  from,
  to,
  holdout,
}));

export function project({ lon, lat }) {
  return new Vector3(
    (((lon + 180) / 360) * 2048 - 1752) * 256,
    0,
    ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 1024 - 868) *
      256,
  );
}
export function coord({ x, z }) {
  return {
    lon: ((1752 + x / 256) / 2048) * 360 - 180,
    lat:
      (Math.atan(Math.sinh((1 - (868 + z / 256) / 1024) * Math.PI)) * 180) /
      Math.PI,
  };
}
export function pathAt(route) {
  const points = route.path.map(project),
    lengths = [0];
  for (let i = 1; i < points.length; i++)
    lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
  const size = lengths.at(-1);
  const at = (t) => {
    const s = Math.max(0, Math.min(1, t)) * size;
    let lo = 0,
      hi = points.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (lengths[mid] < s) lo = mid;
      else hi = mid;
    }
    return points[lo]
      .clone()
      .lerp(points[hi], (s - lengths[lo]) / (lengths[hi] - lengths[lo] || 1));
  };
  return { at, size, points, lengths };
}
let recent;
export function plan(c) {
  const { from, to, area, mode } = c;
  const file = `public/${mode}-${area}.bin`;
  if (recent?.file !== file) {
    const data = gunzipSync(readFileSync(file));
    recent = { file, graph: new Network(Uint8Array.from(data).buffer, mode) };
  }
  const route = recent.graph.route(from, to);
  if (!route || route.length < 1 || c.metres > route.length)
    throw Error(`${c.id}: invalid station or route (length ${route?.length})`);
  return { mode, area, name: to.name, to, route, walkPace: 80 };
}
// Check both directions with a new pedestrian search, including routes
// that normally use the driving graph in the comparison panel.
export function controlRoutes() {
  const trips = [];
  for (const id of [
    "shuri",
    "nago",
    "kume-school",
    "yaeyama",
    "chatan",
    "itoman",
    "naha",
    "ishigaki",
    "miyako",
    "route58",
    "kouri",
    "kurima",
  ]) {
    const src = courses.find((c) => c.id === id && !c.holdout);
    for (const reverse of [false, true]) {
      const key = src.mode === "walk" ? id : id + "-foot";
      trips.push({
        ...src,
        mode: "walk",
        metres: 2,
        id: key + (reverse ? "-rev" : ""),
        from: reverse ? src.to : src.from,
        to: reverse ? src.from : src.to,
        reverse,
      });
    }
  }
  return trips;
}
// Secondary panel for assessing a change on fresh public school walks.
// None is one of the six held-out routes used by the overall comparison.
export function extraControls() {
  const tests = [
    ["oru", "小禄", "那覇西"],
    ["han", "南風原", "沖縄尚学"],
    ["tomi", "豊見城", "豊見城南"],
    ["marin", "糸満", "沖縄水産"],
    ["yoyo", "陽明", "浦添"],
    ["tech", "浦添工業", "浦添商業"],
    ["uruma", "中部農林", "具志川"],
    ["kdn", "嘉手納", "読谷"],
    ["com", "中部商業", "沖縄カトリック"],
    ["gino", "普天間", "中部商業"],
    ["kita", "北中城", "球陽"],
    ["forest", "南部農林", "南部商業"],
  ];
  return tests.flatMap(([key, a, b]) =>
    [false, true].map((reverse) => ({
      id: "light-" + key + (reverse ? "-rev" : ""),
      from: school(reverse ? b : a),
      to: school(reverse ? a : b),
      area: 0,
      mode: "walk",
      metres: 2,
      region: "沖縄本島",
      reverse,
      holdout: false,
    })),
  );
}
export function selected() {
  const list = process.env.COURSES?.split(",");
  const panel = list
    ? [
        ...courses,
        ...bridgeRoutes(),
        ...causewayRoutes(),
        ...archRoutes(),
        ...barrierRoutes(),
        ...supportRoutes(),
        ...extraControls(),
        ...(list.some((id) => id.startsWith("waylight-"))
          ? lightRoutes(plan, coord)
          : []),
        ...controlRoutes().filter((c) => c.reverse || c.id.endsWith("-foot")),
        ...tunnelRoutes(),
        ...throughRoutes(),
        ...gradeRoutes(),
        ...shoreRoutes(),
        ...channelRoutes(),
        ...shelfRoutes(),
        ...bridgeWalks(),
        ...shortApproaches(),
        ...heightRoutes(),
        ...approachRoutes(),
        ...reverseApproaches(),
        checkPassRoute(),
        ...landingRoutes(),
        // A last partial span changes the spacing of stations at the joint.
        {
          id: "entry-coast1196396507",
          region: "海中道路",
          area: 0,
          way: 1196396507,
          mode: "walk",
          metres: 61,
          from: pin("海中道路", 127.94070218213074, 26.336482829125757),
          to: pin("世開橋の途中", 127.93971693600491, 26.33574673550484),
        },
        {
          id: "end5.5-sesoko-rev",
          region: "本部町",
          area: 0,
          way: 1137988004,
          mode: "walk",
          metres: 64,
          from: pin("本部町", 127.88097895605375, 26.650084357466053),
          to: pin("瀬底大橋", 127.8804974855812, 26.65035435783702),
        },
        {
          id: "end5.5-kurima-rev",
          region: "来間大橋",
          way: 1135091056,
          area: 2,
          mode: "walk",
          metres: 69,
          reverse: true,
          from: pin("来間大橋・B", 125.25675842404351, 24.720948381430794),
          to: pin("来間大橋", 125.25739394510981, 24.72118452857448),
        },
        ...accessRoutes(),
        ...exitRoutes(),
        ...surfaceRoutes(),
        // Three tagged crossings on the same public road in Miyako.
        // Lane tile 3473-1757, edges 576 to 580.
        {
          id: "miyako-bars",
          region: "宮古",
          area: 2,
          mode: "car",
          metres: 60,
          from: pin("横断手前", 125.28690040111542, 24.742388152170708),
          to: pin("西側交差点", 125.28568804264069, 24.742812011788935),
          holdout: false,
        },
        // A lowland reference route picked from the car graph.
        {
          id: "city-probe-01",
          region: "南部市街",
          area: 0,
          mode: "car",
          metres: 331,
          from: pin("道路網A", 127.65666961669922, 26.16745586309853),
          to: pin("道路網B", 127.66216278076172, 26.16745586309853),
          holdout: false,
        },
      ]
    : courses;
  const set = panel.filter((c) =>
    list
      ? list.includes(c.id)
      : process.env.SET === "all" ||
        c.holdout === (process.env.SET === "holdout"),
  );
  if (!set.length || (list && set.length !== list.length))
    throw Error("Unknown course");
  return set;
}
export function station(c, route) {
  const { at, size } = pathAt(route);
  const seek = Math.round((10000 * c.metres) / route.length);
  const t = seek / 10000,
    a = at(t),
    d = at(t + 0.095 / size).sub(at(t - (0.095 * 0.55) / size));
  const p = coord(a);
  return {
    seek,
    lon: +p.lon.toFixed(7),
    lat: +p.lat.toFixed(7),
    bearing: +(((Math.atan2(d.x, -d.z) * 180) / Math.PI + 360) % 360).toFixed(
      2,
    ),
    metresPerUnit: +(
      (40075017 * Math.cos((p.lat * Math.PI) / 180)) /
      524288
    ).toFixed(3),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected()) {
    const { route } = plan(c);
    const { at } = pathAt(route),
      { length } = route;
    const turns = maneuvers(at, length).map((x) => x.icon + x.distance);
    const tiles = [];
    let last = "";
    for (let i = 0; i < length; i += 2) {
      const { x, z } = at(i / length);
      const tile =
        3504 + Math.floor(x / 128) + "-" + (1736 + Math.floor(z / 128));
      if (tile !== last) tiles.push(tile + "@" + i);
      last = tile;
    }
    console.log(
      c.id,
      Math.round(length),
      route.gaps.map(Math.round),
      turns.join(" "),
      [...tiles].join(" "),
      station(c, route),
    );
  }
}
