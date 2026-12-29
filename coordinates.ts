import type { Point } from "./explore.ts";
import { areaOf } from "./map-state.ts";

const outside =
  "この座標は対応エリアの外です。沖縄の地図で位置をご確認ください。";
const invalid = "緯度・経度をご確認ください。例　26.21438, 127.67933";
type Result = { points: Point[]; note: string };
type Axis = "N" | "E" | undefined;
type Part = { v: number; axis: Axis };

// Accept pasted survey points, never resolve a link, a tracking ID or a
// plus code. Geo URIs mandate latitude first. Unlabelled numeric pairs can
// be reversed only if the first number cannot possibly be a latitude.
function resolve(a: Part, b: Part, geo: boolean): Result {
  let lat = a,
    lon = b;
  if (
    !geo &&
    (a.axis === "E" ||
      b.axis === "N" ||
      (!a.axis && !b.axis && a.v > 90 && b.v <= 90))
  ) {
    lat = b;
    lon = a;
  }
  if (
    lat.axis === "E" ||
    lon.axis === "N" ||
    !Number.isFinite(lat.v + lon.v) ||
    Math.abs(lat.v) > 90 ||
    Math.abs(lon.v) > 180
  )
    return { points: [], note: invalid };
  const coords = { lat: lat.v, lon: lon.v };
  if (areaOf(coords) < 0) return { points: [], note: outside };
  const label = (n: number) =>
    n.toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
  return {
    points: [
      {
        ...coords,
        name: label(coords.lat) + ", " + label(coords.lon),
        kind: "座標",
      },
    ],
    note: "緯度・経度で指定した地点です。地図で位置をご確認ください。",
  };
}

function part(
  axis: string | undefined,
  degrees: string,
  minutes = "0",
  seconds = "0",
): Part {
  const valid = +minutes < 60 && +seconds < 60;
  return {
    v: valid ? +degrees + (+minutes * 60 + +seconds) / 3600 : NaN,
    axis: axis as Axis,
  };
}
const sep = String.raw`(?:\s*[,、/]\s*|\s+)`;
const dd = String.raw`([NE])?\s*([+-]?\d{1,3}(?:\.\d{1,14})?)\s*°?\s*([NE])?`;
const dms = String.raw`([NE])?\s*(\d{1,3})\s*°\s*(\d{1,2})\s*'\s*(\d{1,2}(?:\.\d{1,9})?)\s*"\s*([NE])?`;
const decimal = new RegExp("^" + dd + sep + dd + "$");
const sexagesimal = new RegExp("^" + dms + sep + dms + "$");
export function coordinateSearch(raw: string): Result | undefined {
  if (!raw || raw.length > 128) return;
  const text = raw
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase()
    .replace(/北緯/g, "N")
    .replace(/東経/g, "E")
    .replace(/度/g, "°")
    .replace(/[分′’]/g, "'")
    .replace(/''|[秒″”]/g, '"')
    .replace(/−/g, "-");
  if (text.startsWith("GEO:")) {
    const pair =
      /^GEO:([+-]?\d{1,2}(?:\.\d{1,14})?),([+-]?\d{1,3}(?:\.\d{1,14})?)(?:;U=\d+(?:\.\d+)?)?$/.exec(
        text,
      );
    return pair
      ? resolve(part(undefined, pair[1]), part(undefined, pair[2]), true)
      : { points: [], note: invalid };
  }
  // Do not take over plain bus numbers, house numbers or numeric names.
  if (!/[.°]/.test(text)) return;
  const d = decimal.exec(text);
  if (d) {
    if ((d[1] && d[3]) || (d[4] && d[6])) return { points: [], note: invalid };
    return resolve(part(d[1] || d[3], d[2]), part(d[4] || d[6], d[5]), false);
  }
  const s = sexagesimal.exec(text);
  if (s) {
    if ((s[1] && s[5]) || (s[6] && s[10])) return { points: [], note: invalid };
    return resolve(
      part(s[1] || s[5], s[2], s[3], s[4]),
      part(s[6] || s[10], s[7], s[8], s[9]),
      false,
    );
  }
}
