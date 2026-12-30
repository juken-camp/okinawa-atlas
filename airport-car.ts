import { sourceLandmark, type Point } from "./explore.ts";
import { parentPlace } from "./passenger-access.ts";

// Only the airport record and its reviewed doors. A station, P11 stop,
// parking lot or saved pin can share the name or coordinates.
export function nahaAirport(point: Point) {
  return (parentPlace(point) ?? sourceLandmark(point)?.name) === "那覇空港";
}

// The operator links to the Naha Airport Office's vehicle-specific rules.
// The road graph cannot establish the level, lane or a legal place to stop.
export const nahaRoadGuide = [
  "https://www.naha-airport.co.jp/access/car/",
  "那覇空港の公式道路案内",
] as const;

export function nahaCarHint(points: readonly Point[]) {
  if (!points.some(nahaAirport)) return "";
  const door = points.some(point => parentPlace(point) === "那覇空港");
  return (door ? "選んだ出入口は歩行者用です。" : "") +
    "那覇空港の一般車用車寄せは国内線前のみ（3階・乗降専用、駐車場側）。経路の端は乗降場所を示しません。人を待つ場合は駐車場へ。";
}
