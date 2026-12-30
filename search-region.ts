// Exact, standalone area tokens only. Keep short names such as Ie and Kin
// out of free-form substring matching for businesses and addresses.
const names: Record<string, string> = {
  那覇市: "なは naha",
  宜野湾市: "ぎのわん ginowan",
  石垣市: "石垣島 いしがき いしがきじま ishigaki",
  浦添市: "うらそえ urasoe",
  名護市: "なご nago",
  糸満市: "いとまん itoman",
  沖縄市: "おきなわし okinawacity",
  豊見城市: "とみぐすく tomigusuku",
  うるま市: "うるま uruma",
  宮古島市: "みやこじま miyakojima miyako",
  南城市: "なんじょう nanjo nanjou",
  国頭村: "くにがみ kunigami",
  大宜味村: "おおぎみ ogimi oogimi",
  東村: "ひがしそん higashi",
  今帰仁村: "なきじん nakijin",
  本部町: "もとぶ motobu",
  恩納村: "おんな onna",
  宜野座村: "ぎのざ ginoza",
  金武町: "きん kin",
  伊江村: "いえ ie iejima",
  読谷村: "よみたん yomitan",
  嘉手納町: "かでな kadena",
  北谷町: "ちゃたん chatan",
  北中城村: "きたなかぐすく kitanakagusuku",
  中城村: "なかぐすく nakagusuku",
  西原町: "にしはら nishihara",
  与那原町: "よなばる yonabaru",
  南風原町: "はえばる haebaru",
  渡嘉敷村: "とかしき tokashiki",
  座間味村: "ざまみ zamami",
  粟国村: "あぐに aguni",
  渡名喜村: "となき tonaki",
  南大東村: "みなみだいとう minamidaito",
  北大東村: "きただいとう kitadaito",
  伊平屋村: "いへや iheya",
  伊是名村: "いぜな izena",
  久米島町: "くめじま kumejima",
  八重瀬町: "やえせ yaese",
  多良間村: "たらま tarama",
  竹富町: "たけとみ taketomi",
  与那国町: "よなぐに yonaguni",
};
const lookup = new Map<string, string>();
const prefixes = new Map<string, string>();
for (const [city, words] of Object.entries(names)) {
  for (const term of words.split(" ")) lookup.set(term, city);
  lookup.set(city, city);
  // An address needs the full suffix. In particular, おきなわ on its
  // own may refer to the prefecture and いえ may mean a home.
  const suffix = city.slice(-1);
  const unit = suffix === "市" ? "し" : suffix === "町" ? "ちょう" : "そん";
  const kana = words.match(/[ぁ-ん]+/)![0];
  const stem = city === "沖縄市" || city === "東村" ? kana.slice(0, -unit.length) : kana;
  for (const alias of [stem + unit, stem + suffix, city.slice(0, -1) + unit]) {
    prefixes.set(alias, city);
    lookup.set(alias, city);
  }
  if (city !== "沖縄市" && city.length >= 3)
    lookup.set(city.slice(0, -1), city);
}
export function addressMunicipality(text: string) {
  for (const [alias, city] of prefixes)
    if (text.startsWith(alias)) return city + text.slice(alias.length);
  return text;
}
export function municipality(word: string) {
  const key = word
    .trim()
    .normalize("NFKD")
    .replace(/\u0304/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
  const term = key.replace(/(?: |-)(?:city|town|village)$/, "");
  return lookup.get(term === "okinawa" && key !== term ? "okinawacity" : term);
}

// Only interpret the whole remainder as a municipality. A ward, a shop
// name and a house number still go through the normal name/address index.
export function serviceRegion(text: string) {
  const t = text
    .trim()
    .replace(/(?:付近|周辺|近く)?の?$/u, "")
    .trim();
  return t ? municipality(t) : undefined;
}

export function regionalCategory(q: string, categories: Map<string, string>) {
  for (const [label, kind] of categories) {
    let zone: string;
    if (q.endsWith(label) &&
        (/[ 市町村の]$/.test(q.slice(0, -label.length)) ||
         prefixes.has(q.slice(0, -label.length))))
      zone = q.slice(0, -label.length);
    else if (q.startsWith(label + " ")) zone = q.slice(label.length);
    else continue;
    const city = serviceRegion(zone);
    if (city) return { city, kind };
  }
}
