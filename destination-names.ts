// Reviewed spellings are attached to a specific entry in the local catalogue.
// The coordinates are identity checks, never fallback positions. See
// docs/destination-names.md for the sources and three additional search points.
import points from "./destination-points.json" with { type: "json" };
import type { Point } from "./explore.ts";

type Site = Pick<Point, "name" | "kind" | "lon" | "lat">;
type Entry = Site & { aliases: string[]; district?: string };
const entries: [name: string, kind: string, lon: number, lat: number, ...aliases: string[]][] = [
  ["那覇空港", "空港", 127.65117, 26.20629, "なはくうこう", "Naha Airport", "OKA", "OKA Airport", "那霸機場"],
  ["宮古空港", "空港", 125.297422, 24.779375, "宮古島空港", "みやこくうこう", "みやこじまくうこう", "Miyako Airport", "Miyakojima Airport", "MMY", "MMY Airport"],
  ["下地島空港", "空港", 125.146841, 24.824533, "みやこ下地島空港", "みやこしもじしまくうこう", "しもじしまくうこう", "SHI", "SHI Airport", "Shimojishima Airport", "Miyako Shimojishima Airport"],
  ["新石垣空港", "空港", 124.245669, 24.390709, "南ぬ島石垣空港", "石垣空港", "石垣島空港", "いしがきくうこう", "しんいしがきくうこう", "ぱいぬしまいしがきくうこう", "新石垣空港国内線ターミナル", "Ishigaki Airport", "New Ishigaki Airport", "Painushima Ishigaki Airport", "New Ishigaki Airport Terminal", "Ishigaki Airport Domestic Terminal", "New Ishigaki Airport Domestic Terminal", "ISG", "ISG Airport"],
  ["新石垣空港 国際線ターミナル", "旅客棟", 124.246407, 24.391691, "新石垣空港国際線", "石垣空港国際線", "Ishigaki Airport International Terminal", "New Ishigaki Airport International Terminal"],
  ["久米島空港", "空港", 126.717604, 26.364887, "くめじまくうこう", "Kumejima Airport", "UEO", "UEO Airport"],
  ["那覇バスターミナル", "バス停", 127.67664, 26.21121, "なはばすたーみなる", "Naha Bus Terminal"],
  ["那覇港フェリーターミナル", "港", 127.6702, 26.21076, "那覇ふ頭", "那覇埠頭", "那覇港船客待合所", "那覇埠頭旅客待合所", "なはこうふぇりーたーみなる", "Naha Port Ferry Terminal"],
  ["本部港", "港", 127.88012, 26.64125, "もとぶこう", "Motobu Port", "Motobu Harbor"],
  ["本部港 旅客待合所 中央出入口", "出入口", 127.88013, 26.640534, "本部旅客待合所", "本部港旅客待合所", "本部港フェリーターミナル", "本部港旅客ターミナル", "Motobu Port Ferry Terminal"],
  ["運天港", "港", 127.997613, 26.677467, "うんてんこう", "Unten Port"],
  ["座間味港フェリーターミナル", "港", 127.302004, 26.226644, "座間味港", "ざまみこう", "Zamami Port", "Zamami Ferry Terminal"],
  ["安座真港カーフェリー乗場", "港", 127.826965, 26.179588, "安座真港", "あざまこう", "Azama Port"],
  ["徳仁港", "港", 127.884801, 26.153845, "久高島徳仁港"],
  ["平良港", "港", 125.278, 24.807, "宮古島平良港", "ひららこう", "Hirara Port"],
  ["石垣港離島ターミナル", "港", 124.15553, 24.33755, "石垣港", "石垣島離島ターミナル", "いしがきこうりとうたーみなる", "ユーグレナ石垣港離島ターミナル", "ユーグレナ石垣島離島ターミナル", "Ishigaki Ferry Terminal", "Ishigaki Island Ferry Terminal", "Ishigaki Port Remote Island Terminal"],
  ["上原港フェリターミナル", "港", 123.799924, 24.418249, "上原港", "上原港フェリーターミナル", "西表島上原港", "うえはらこう", "Uehara Port", "Iriomote Uehara Port"],
  ["大原港", "港", 123.884104, 24.271894, "西表島大原港", "おおはらこう", "Ohara Port", "Iriomote Ohara Port"],
  ["竹富", "港", 124.093568, 24.336462, "竹富港", "たけとみこう", "Taketomi Port"],
  ["小浜", "港", 123.991675, 24.344437, "小浜港", "こはまこう", "Kohama Port"],
  ["黒島", "港", 124.001472, 24.253444, "黒島港", "くろしまこう", "Kuroshima Port"],
  ["波照間島", "港", 123.76577, 24.067313, "波照間港", "はてるまこう", "Hateruma Port"],
  ["鳩間港", "港", 123.820541, 24.466474, "はとまこう", "Hatoma Port"],

  ["琉球大学病院", "病院", 127.76689, 26.29025, "琉大病院", "りゅうだいびょういん", "りゅうきゅうだいがくびょういん", "琉球大学医学部附属病院", "琉球大学医学部付属病院", "琉大附属病院", "University of the Ryukyus Hospital", "Ryukyu University Hospital", "Ryukyu Daigaku Byoin"],
  ["琉球大学　千原キャンパス", "学校", 127.76416, 26.24938, "琉大", "りゅうだい", "りゅうきゅうだいがく", "University of the Ryukyus", "Ryukyu University"],
  ["那覇市立病院", "病院", 127.70973, 26.22717, "なはしりつびょういん", "Naha City Hospital"],
  ["沖縄県立南部医療センター・こども医療センター", "病院", 127.72367, 26.20588, "南部医療センター", "こども医療センター", "なんぶいりょうせんたー"],
  ["沖縄県庁", "公共施設", 127.6809, 26.21243, "県庁", "けんちょう", "おきなわけんちょう", "Okinawa Prefectural Government"],
  ["沖縄県立図書館", "図書館", 127.67655, 26.21121, "県立図書館", "けんりつとしょかん", "おきなわけんりつとしょかん", "Okinawa Prefectural Library"],
  ["沖縄県立博物館・美術館 (おきみゅー)", "博物館", 127.693718, 26.227159, "沖縄県立博物館・美術館", "県立博物館", "おきみゅー", "おきみゅ", "OkiMu", "OkiMyu", "Okinawa Prefectural Museum and Art Museum"],
  ["沖縄アリーナ", "観光", 127.78357, 26.33278, "沖縄サントリーアリーナ", "Okinawa Suntory Arena", "Okinawa Arena"],
  ["沖縄県総合運動公園", "公園", 127.82402, 26.3079, "県総", "けんそう", "Okinawa Comprehensive Athletic Park"],

  ["那覇メインプレイス", "商店", 127.69391, 26.22578, "メインプレイス", "サンエー那覇メインプレイス", "Naha Main Place", "San-A Naha Main Place"],
  ["パルコシティ", "商店", 127.69899, 26.26282, "サンエー浦添西海岸", "サンエー浦添西海岸パルコシティ", "サンエー浦添西海岸 PARCO CITY", "サンエーパルコシティ", "PARCO CITY"],
  ["イオンモール沖縄ライカム", "商店", 127.7955, 26.3143, "イオンライカム", "イオンモールライカム", "AEON Mall Rycom", "AEON MALL Okinawa Rycom"],
  ["iias沖縄豊崎", "商店", 127.6506, 26.15747, "イーアス", "イーアス沖縄豊崎", "iias Okinawa Toyosaki"],
  ["沖縄アウトレットモールあしびなー", "商店", 127.6574, 26.15863, "あしびなー", "Ashibinaa", "Okinawa Outlet Mall Ashibinaa"],
  ["リウボウ", "商店", 127.67958, 26.21374, "デパートリウボウ", "Ryubo Department Store"],
  ["パレットくもじ", "商店", 127.67931, 26.21384, "Palette Kumoji"],
  ["サンエー宜野湾コンベンションシティ", "商店", 127.72971, 26.27479, "宜野湾コンベンションシティ", "San-A Ginowan Convention City"],

  ["沖縄美ら海水族館", "観光", 127.87804, 26.69437, "美ら海水族館", "ちゅらうみ", "ちゅら海水族館", "ちゅらうみ水族館", "ちゅらうみすいぞくかん", "おきなわちゅらうみすいぞくかん", "Churaumi Aquarium", "Okinawa Churaumi Aquarium"],
  ["海洋博公園", "公園", 127.87668, 26.6897, "かいようはくこうえん", "Ocean Expo Park"],
  ["首里城", "観光", 127.71937, 26.217, "しゅりじょう", "Shuri Castle", "Shurijo"],
  ["国際通り", "商店", 127.68538, 26.21537, "こくさいどおり", "Kokusai Dori", "Kokusai Street"],
  ["アメリカンビレッジ", "商店", 127.75737, 26.31652, "アメリカンヴィレッジ", "美浜アメリカンビレッジ", "美浜アメリカンヴィレッジ", "北谷アメリカンビレッジ", "American Village", "Mihama American Village", "American Village Chatan"],
  ["ウミカジテラス", "観光", 127.64128, 26.17696, "瀬長島ウミカジテラス", "Umikaji Terrace", "Senagajima Umikaji Terrace"],
  ["万座毛", "公園", 127.85, 26.505, "まんざもう", "Cape Manzamo", "Manzamo"],
  ["古宇利島", "地名", 128.015, 26.705, "こうりじま", "Kouri Island"],
  ["斎場御嶽", "観光", 127.826373, 26.172358, "せーふぁうたき", "Sefa Utaki", "Seifa Utaki"],
  ["おきなわワールド", "テーマパーク", 127.750429, 26.13944, "沖縄ワールド", "Okinawa World"],
  ["平和祈念公園", "公園", 127.723727, 26.095601, "沖縄県営平和祈念公園", "沖縄平和祈念公園", "沖縄平和記念公園", "へいわきねんこうえん", "Okinawa Peace Memorial Park"],
  ["川平湾", "公園", 124.145, 24.462, "かびらわん", "Kabira Bay"],
  ["伊良部大橋", "観光", 125.240951, 24.796276, "いらぶおおはし", "Irabu Bridge"],
  ["与那覇前浜", "ビーチ", 125.261195, 24.736045, "与那覇前浜ビーチ", "前浜ビーチ", "まえはまビーチ", "よなはまえはま", "Yonaha Maehama Beach"],
];

const byName = new Map<string, Entry>();
const bySpelling = new Map<string, Entry>();
const key = (s: string) => s.normalize("NFKD").replace(/\u0304/g, "").normalize("NFC")
  .toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96))
  .replace(/[・.,、\s‐‑–-]/gu, "").replaceAll("&", "and");
function register(site: Entry) {
  byName.set(site.name, site);
  // An island or town name on its own does not specify the ferry landing.
  if (site.kind !== "港" || site.name.includes("港"))
    bySpelling.set(key(site.name), site);
  for (const variant of site.aliases) bySpelling.set(key(variant), site);
}
for (const [name, kind, lon, lat, ...aliases] of entries)
  register({ name, kind, lon, lat, aliases });
for (const site of points) register(site);

export const extraDestinations: Point[] = points.map(({ name, kind, lon, lat, amenity }) =>
  ({ name, kind, lon, lat, amenity }));
export const namedDestination = (query: string) => bySpelling.get(key(query));
export function reviewedDestination(p: Site) {
  const site = byName.get(p.name);
  return site && site.kind === p.kind && site.lon === p.lon && site.lat === p.lat ? site : undefined;
}

// Two precisions of the same obsolete OSM node, in places and destinations.
// Do not discard bus stops, university buildings or another hospital.
export function formerHospital(p: Site) {
  return p.name === "琉球大学医学部附属病院" && p.kind === "病院" &&
    ((p.lon === 127.75986 && p.lat === 26.24189) ||
     (p.lon === 127.759857 && p.lat === 26.241892));
}
