import { packed } from "./locality.ts";

// OSM reference points. Never a verified boarding gate or a route vertex.
export type ShoreMark = [
  name: string,
  lon: number,
  lat: number,
  kind: "港" | "桟橋" | "岬" | "ビーチ" | "灯台",
  aliases: string,
  nearbyDistrict: string,
];
let data: Promise<ShoreMark[]> | undefined;
export function loadShoreMarks() {
  return (data ??= packed<ShoreMark[]>("guide-shores")
    .then((rows) => {
      if (
        !Array.isArray(rows) ||
        !rows.every(
          (r) =>
            Array.isArray(r) &&
            r.length === 6 &&
            typeof r[0] === "string" &&
            r[0].length > 0 &&
            r[0].length <= 24 &&
            Number.isFinite(r[1]) &&
            r[1] > 122 &&
            r[1] < 132 &&
            Number.isFinite(r[2]) &&
            r[2] > 23 &&
            r[2] < 28 &&
            ["港", "桟橋", "岬", "ビーチ", "灯台"].includes(r[3]) &&
            typeof r[4] === "string" &&
            typeof r[5] === "string" &&
            (!r[5] || /^[一-龠ぁ-んァ-ヶ]{1,10}[市町村]$/u.test(r[5])),
        )
      )
        throw Error("海岸の目印を取得できませんでした");
      return rows;
    })
    .catch((error) => {
      data = undefined;
      throw error;
    }));
}
