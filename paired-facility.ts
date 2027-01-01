import { publishedFacility, publishedNames } from "./address-facilities.ts";
import { tidyAddress, type Query } from "./address-labels.ts";
import { parseAddress } from "./address-search.ts";
import { namedDestination } from "./destination-names.ts";

// Explicit pairs only. The extra addresses below do NOT change the result
// of an address alone. See docs/destination-names.md and docs/places.md.
// Keep the block/parcel structure, optional county and complete postal code.
// Romanisations and neighbourhood postcodes match address-labels.bin.
// Additional organisation codes come from the published office addresses.
const pairs: [name: string, street: string, postal: string, latin: string][] = [
  ["イオン名護店", "名護市字名護見取川原4472", "9050012", ""],
  ["イオン名護店", "名護市字名護4472", "9050012", "nago"],
  ["マックスバリュ牧志店", "那覇市牧志2丁目10-1", "9000013", "makishi"],
  ["マックスバリュ若狭店", "那覇市若狭1丁目19-1", "9000031", "wakasa"],
  ["ユニオン津嘉山店", "島尻郡南風原町字津嘉山1324", "9011117", "tsukazan"],
  ["サンエー石嶺店", "那覇市首里石嶺町3丁目4-1", "9030804", "shuriishiminecho shuriishiminechou"],
  ["宮古島市役所", "宮古島市平良字西里1140", "9060012 9068501", "hiraranishizato"],
  ["浦添市役所", "浦添市安波茶1丁目1-1", "9012114 9012501", "ahacha"],
  ["糸満市役所", "糸満市潮崎町1丁目1", "9010364 9010392", "shiozakicho shiozakichou"],
  ["豊見城市役所", "豊見城市宜保1丁目1-1", "9010244 9010292", "gibo"],
  ["南城市役所", "南城市佐敷字新里1870", "9011412 9011495", "sashikishinzato"],
  ["今帰仁村役場", "国頭郡今帰仁村字仲宗根219", "9050401 9050492", "nakasone"],
  ["読谷村役場", "中頭郡読谷村字座喜味2901-1", "9040301 9040392", "zakimi"],
  ["北谷町役場", "中頭郡北谷町桑江1丁目1-1", "9040103 9040192", "kuwae"],
  ["西原町役場", "中頭郡西原町字与那城140-1", "9030111 9030220", "yonagusuku"],
  ["沖縄県立中部病院", "うるま市字宮里281", "9042243 9042293", "miyazato"],
  ["琉球大学病院", "宜野湾市字喜友名1076", "9012222 9012725", "kiyuna kiyuuna"],
  ["ガンガラーの谷", "南城市玉城字前川202", "9010616", "tamagusukumaekawa"],
  ["宮古空港", "宮古島市平良字下里1657-128", "9060013", "hirarashimozato"],
  // 2027-01-01: each current hotel contact below publishes this name,
  // street and postcode. The date is the check date, not a revision date.
  // Japan Post confirms each locality or the dedicated organisation number.
  // This only associates a complete name/address pair with an existing map
  // record. It does not locate an entrance or change standalone geocoding.
  // https://www.alivila.co.jp/
  ["ホテル日航アリビラ", "中頭郡読谷村字儀間600", "9040393", "gima"],
  // https://www.okinawa.halekulani.com/
  ["ハレクラニ沖縄", "国頭郡恩納村名嘉真1967-1", "9040401", "nakama"],
  // https://chatan.hiltonjapan.co.jp/
  ["ヒルトン沖縄北谷リゾート", "中頭郡北谷町美浜40-1", "9040115", "mihama"],
  // https://doubletree-chatan.hiltonjapan.co.jp/
  ["ダブルツリーbyヒルトン沖縄北谷リゾート", "中頭郡北谷町美浜43", "9040115", "mihama"],
  // https://sesoko.hiltonjapan.co.jp/
  ["Hilton Okinawa Sesoko Resort", "国頭郡本部町瀬底5750", "9050227", "sesoko"],
  // https://miyakojima.hiltonjapan.co.jp/
  ["Hilton Okinawa Miyako Island Resort", "宮古島市平良久貝550-7", "9060015", "hirarakugai"],
  // https://doubletree-naha.hiltonjapan.co.jp/
  ["ダブルツリー・バイ・ヒルトン那覇", "那覇市東町3-15", "9000034", "higashimachi"],
  // https://www.hotelmonterey.co.jp/okinawa/
  ["ホテルモントレ沖縄 スパリゾート", "国頭郡恩納村字冨着1550-1", "9040413", "fuchaku"],
];

const compact = (s: string) => s.normalize("NFKC").toLowerCase()
  .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96))
  .replace(/\s/g, "");
type Site = NonNullable<ReturnType<typeof namedDestination>>;
const names = new Map<string, Site>();
const lengths: number[] = [];
function index() {
  for (const name of new Set([...publishedNames, ...pairs.map(([n]) => n)])) {
    const site = namedDestination(name);
    if (!site) continue;
    for (const variant of [name, ...site.aliases]) {
      const key = compact(variant);
      if (namedDestination(variant) !== site) continue;
      names.set(key, site);
      if (!lengths.includes(key.length)) lengths.push(key.length);
    }
  }
  lengths.sort((a, b) => b - a);
}

const numbers = (q: Query) => [q.chome, ...q.tail].filter(Boolean).join("-");
function matches(site: Site, address: string, q: Query) {
  if (publishedFacility(address, q)?.name === site.name) return true;
  // The generic parser intentionally ignores certain organisation ZIPs.
  // An explicitly supplied code must still agree with this venue.
  const post = /^〒?\s*(\d{3})\s*-?\s*(\d{4})/.exec(address);
  const zip = q.zip ?? (post && post[1] + post[2]);
  return pairs.some(([name, street, postal, latin]) => {
    if (name !== site.name || (zip && !postal.split(" ").includes(zip))) return false;
    const known = parseAddress(street);
    if (!known || (q.chome && q.chome !== known.chome) || numbers(known) !== numbers(q))
      return false;
    if (!q.city)
      return known.key === q.key && (!q.county || street.startsWith(q.county));
    const county = street.startsWith("中頭郡") ? "nakagami" :
      street.startsWith("島尻郡") ? "shimajiri" :
      street.startsWith("国頭郡") ? "kunigami" : "";
    return known.key.startsWith(q.city) && (!q.county || county === q.county) &&
      !!latin && latin.split(" ").includes(q.key);
  });
}

// A known facility can be pasted at either edge of an address. Preserve
// spaces between numbers: "1 1" must never become the number 11.
// undefined keeps ordinary search. null rejects a conflicting pair.
export function pairedFacility(raw: string, showLevelCaution = false):
  (Site & { unverifiedLevel?: true }) | null | undefined {
  if (raw.length > 200 || !/[\d０-９]|丁目|番地|[一二三四五六七八九十][番号]/u.test(raw)) return;
  const text = tidyAddress(raw);
  if (!names.size) index();
  const direct = exactPair(text);
  if (direct !== undefined) return direct;
  // Only a separate, explicit floor suffix may follow a verified pair.
  // Do not guess a tenant, room number, floor or entrance.
  const core = showLevelCaution
    ? text.replace(/\s+(?:B?[1-9]\d?F|(?:地下)?[1-9]\d?階)$/iu, "")
    : text;
  const wrapped = /^\(([^()]+)\)\s*,?\s*(.+)$/s.exec(core) ??
    /^(.+?)\s*,?\s*\(([^()]+)\)$/s.exec(core);
  const bare = wrapped && (names.has(compact(wrapped[1])) || names.has(compact(wrapped[2])))
    ? wrapped[1] + " " + wrapped[2]
    : core;
  if (bare === text) return;
  const site = exactPair(bare);
  return site && core !== text ? { ...site, unverifiedLevel: true } : site;
}

function exactPair(text: string): Site | null | undefined {
  const key = compact(text);
  for (const n of lengths) {
    if (n >= key.length - 1) continue;
    for (const first of [true, false]) {
      const site = names.get(first ? key.slice(0, n) : key.slice(-n));
      if (!site) continue;
      const positions = [...text.matchAll(/\S/g)];
      const address = tidyAddress(first
        ? text.slice(positions[n - 1].index! + 1).replace(/^\s*,/, "")
        : text.slice(0, positions[positions.length - n].index).replace(/,\s*$/, ""));
      const q = parseAddress(address);
      if (!q?.tail.length) continue;
      if (matches(site, address, q)) return site;
      if (q.city || q.zip || /[市町村郡県〒]|丁目|らいかむ/.test(q.key))
        return null;
    }
  }
}
