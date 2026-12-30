import { tidyAddress, type Query } from "./address-labels.ts";

// Only for complete, published addresses whose number is missing from the
// address data. No position is assigned to the number. See docs/places.md.
type Published = {
  city: string;
  town: string;
  latin: string[];
  county?: [string, string];
  zip: string;
  chome?: number;
  numbers: string;
  name: string;
  kind: string;
};
const addresses: Published[] = [
  {
    city: "北中城村", town: "ライカム", latin: ["rycom", "raikamu"],
    county: ["中頭郡", "nakagami"], zip: "9012306", numbers: "1",
    name: "イオンモール沖縄ライカム", kind: "商店",
  },
  {
    city: "宜野湾市", town: "真志喜", latin: ["mashiki"],
    zip: "9012224", chome: 4, numbers: "4-3-1",
    name: "沖縄コンベンションセンター", kind: "会議場",
  },
  {
    city: "南城市", town: "玉城前川", latin: ["tamagusukumaekawa"],
    zip: "9010616", numbers: "1336",
    name: "おきなわワールド", kind: "テーマパーク",
  },
  {
    city: "沖縄市", town: "山内", latin: ["yamauchi"],
    zip: "9040034", chome: 1, numbers: "1-16-1",
    name: "沖縄アリーナ", kind: "観光",
  },
  {
    city: "沖縄市", town: "比屋根", latin: ["hiyagon"],
    zip: "9042173", chome: 5, numbers: "5-3-1",
    name: "沖縄県総合運動公園", kind: "公園",
  },
];

export function publishedFacility(input: string, q: Query) {
  if (!q.tail.length) return;
  const numbers = (q.chome ? [q.chome, ...q.tail] : q.tail).join("-");
  // A regular Japanese search can omit an organisation's postal prefix or
  // county. A published facility must still match all supplied components.
  const prefix = /^(?:〒?(\d{3})-?(\d{4}),?)?(?:沖縄県)?((?:島尻|中頭|国頭|宮古|八重山)郡)?/.exec(
    tidyAddress(input).replace(/\s/g, ""),
  )!;
  const zip = q.zip ?? (prefix[1] ? prefix[1] + prefix[2] : undefined);
  return addresses.find(site => {
    if (site.numbers !== numbers || (q.chome && q.chome !== site.chome)) return false;
    if (zip && site.zip !== zip) return false;
    if (q.city) return site.city === q.city &&
      (!q.county || q.county === site.county?.[1]) && site.latin.includes(q.key);
    if (prefix[3] && prefix[3] !== site.county?.[0]) return false;
    const town = site.town.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
    return q.key === site.city + town ||
      ((site.town === "ライカム" || zip === site.zip) && q.key === town);
  });
}
