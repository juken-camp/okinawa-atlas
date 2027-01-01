import { reviewedDestination } from "./destination-names.ts";
import type { Point } from "./explore.ts";

// Official addresses were checked against the numbered parcel or house
// records. Chatan's current number isn't in that index. Never move the point
// or feed a displayed address back to geocoding. See docs/destination-names.md.
const offices = new Map([
  ["宮古島市役所", "宮古島市平良字西里1140付近（総合庁舎）"],
  ["浦添市役所", "浦添市安波茶1-1-1付近"],
  ["糸満市役所", "糸満市潮崎町1-1付近"],
  ["豊見城市役所", "豊見城市宜保1-1-1付近"],
  ["南城市役所", "南城市佐敷字新里1870付近"],
  ["今帰仁村役場", "今帰仁村字仲宗根219付近"],
  ["読谷村役場", "読谷村字座喜味2901-1付近"],
  ["北谷町役場", "北谷町桑江付近"],
  ["西原町役場", "西原町字与那城140-1付近"],
]);

export function officeCaption(point: Point) {
  if (point.kind === "公共施設" && reviewedDestination(point))
    return offices.get(point.name);
}
