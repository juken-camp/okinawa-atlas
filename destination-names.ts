// Reviewed spellings are attached to a specific entry in the local catalogue.
// The coordinates are identity checks, never fallback positions. See
// docs/destination-names.md for the sources and three additional search points.
import points from "./destination-points.json" with { type: "json" };
import type { Point } from "./explore.ts";

type Site = Pick<Point, "name" | "kind" | "lon" | "lat">;
type Entry = Site & {
  aliases: string[];
  district?: string;
  branch?: { chain: string; zone: string; note: string };
};
const entries: [name: string, kind: string, lon: number, lat: number, ...aliases: string[]][] = [
  ["那覇空港", "空港", 127.65117, 26.20629, "なはくうこう", "Naha Airport", "OKA", "OKA Airport", "那霸機場"],
  ["宮古空港", "空港", 125.297422, 24.779375, "宮古島空港", "みやこくうこう", "みやこじまくうこう", "みやこ島空港", "Miyako Airport", "Miyakojima Airport", "MMY", "MMY Airport"],
  ["下地島空港", "空港", 125.146841, 24.824533, "みやこ下地島空港", "みやこしもじしまくうこう", "しもじしまくうこう", "SHI", "SHI Airport", "Shimojishima Airport", "Miyako Shimojishima Airport"],
  ["新石垣空港", "空港", 124.245669, 24.390709, "南ぬ島石垣空港", "石垣空港", "石垣島空港", "いしがきくうこう", "しんいしがきくうこう", "ぱいぬしまいしがきくうこう", "新石垣空港国内線ターミナル", "Ishigaki Airport", "New Ishigaki Airport", "Painushima Ishigaki Airport", "New Ishigaki Airport Terminal", "Ishigaki Airport Domestic Terminal", "New Ishigaki Airport Domestic Terminal", "ISG", "ISG Airport", "しん石垣空港", "新いしがき空港", "いしがきじまくうこう", "いしがき島空港"],
  ["新石垣空港 国際線ターミナル", "旅客棟", 124.246407, 24.391691, "新石垣空港国際線", "石垣空港国際線", "Ishigaki Airport International Terminal", "New Ishigaki Airport International Terminal", "しんいしがきくうこう国際線", "新いしがき空港国際線"],
  ["久米島空港", "空港", 126.717604, 26.364887, "くめじまくうこう", "Kumejima Airport", "UEO", "UEO Airport"],
  ["那覇バスターミナル", "バス停", 127.67664, 26.21121, "なはばすたーみなる", "Naha Bus Terminal"],
  ["那覇港フェリーターミナル", "港", 127.6702, 26.21076, "那覇ふ頭", "那覇埠頭", "那覇港船客待合所", "那覇埠頭旅客待合所", "なはこうふぇりーたーみなる", "Naha Port Ferry Terminal"],
  ["本部港", "港", 127.88012, 26.64125, "もとぶこう", "Motobu Port", "Motobu Harbor"],
  ["本部港 旅客待合所 中央出入口", "出入口", 127.88013, 26.640534, "本部旅客待合所", "本部港旅客待合所", "本部港フェリーターミナル", "本部港旅客ターミナル", "Motobu Port Ferry Terminal", "もとぶ港フェリーターミナル", "もとぶ港旅客待合所"],
  ["運天港", "港", 127.997613, 26.677467, "うんてんこう", "Unten Port"],
  ["座間味港フェリーターミナル", "港", 127.302004, 26.226644, "座間味港", "ざまみこう", "Zamami Port", "Zamami Ferry Terminal"],
  ["安座真港カーフェリー乗場", "港", 127.826965, 26.179588, "安座真港", "あざまこう", "Azama Port"],
  ["徳仁港", "港", 127.884801, 26.153845, "久高島徳仁港"],
  ["平良港", "港", 125.278, 24.807, "宮古島平良港", "ひららこう", "Hirara Port"],
  ["石垣港離島ターミナル", "港", 124.15553, 24.33755, "石垣港", "石垣島離島ターミナル", "いしがきこうりとうたーみなる", "ユーグレナ石垣港離島ターミナル", "ユーグレナ石垣島離島ターミナル", "Ishigaki Ferry Terminal", "Ishigaki Island Ferry Terminal", "Ishigaki Port Remote Island Terminal", "いしがき港", "いしがき港離島ターミナル", "いしがきこう", "いしがき港りとうターミナル"],
  ["上原港フェリターミナル", "港", 123.799924, 24.418249, "上原港", "上原港フェリーターミナル", "西表島上原港", "うえはらこう", "Uehara Port", "Iriomote Uehara Port"],
  ["大原港", "港", 123.884104, 24.271894, "西表島大原港", "おおはらこう", "Ohara Port", "Iriomote Ohara Port"],
  ["竹富", "港", 124.093568, 24.336462, "竹富港", "たけとみこう", "Taketomi Port"],
  ["小浜", "港", 123.991675, 24.344437, "小浜港", "こはまこう", "Kohama Port"],
  ["黒島", "港", 124.001472, 24.253444, "黒島港", "くろしまこう", "Kuroshima Port"],
  ["波照間島", "港", 123.76577, 24.067313, "波照間港", "はてるまこう", "Hateruma Port"],
  ["鳩間港", "港", 123.820541, 24.466474, "はとまこう", "Hatoma Port"],

  ["琉球大学病院", "病院", 127.76689, 26.29025, "琉大病院", "りゅうだいびょういん", "りゅうきゅうだいがくびょういん", "琉球大学医学部附属病院", "琉球大学医学部付属病院", "琉大附属病院", "University of the Ryukyus Hospital", "Ryukyu University Hospital", "Ryukyu Daigaku Byoin"],
  ["琉球大学　千原キャンパス", "学校", 127.76416, 26.24938, "琉大", "りゅうだい", "りゅうきゅうだいがく", "University of the Ryukyus", "Ryukyu University"],
  ["那覇市立病院", "病院", 127.70973, 26.22717, "なはしりつびょういん", "Naha City Hospital", "なは市立病院", "那覇しりつ病院"],
  ["沖縄県立南部医療センター・こども医療センター", "病院", 127.72367, 26.20588, "南部医療センター", "こども医療センター", "なんぶいりょうせんたー"],
  ["沖縄県庁", "公共施設", 127.6809, 26.21243, "県庁", "けんちょう", "おきなわけんちょう", "Okinawa Prefectural Government", "おきなわ県庁", "沖縄けんちょう"],
  ["沖縄県立図書館", "図書館", 127.67655, 26.21121, "県立図書館", "けんりつとしょかん", "おきなわけんりつとしょかん", "Okinawa Prefectural Library"],
  ["沖縄県立博物館・美術館 (おきみゅー)", "博物館", 127.693718, 26.227159, "沖縄県立博物館・美術館", "県立博物館", "おきみゅー", "おきみゅ", "OkiMu", "OkiMyu", "Okinawa Prefectural Museum and Art Museum", "おきなわ県立博物館", "沖縄県立博物館", "おきなわけんりつはくぶつかんびじゅつかん"],
  ["沖縄アリーナ", "観光", 127.78357, 26.33278, "沖縄サントリーアリーナ", "Okinawa Suntory Arena", "Okinawa Arena"],
  ["沖縄県総合運動公園", "公園", 127.82402, 26.3079, "県総", "けんそう", "Okinawa Comprehensive Athletic Park"],

  ["那覇メインプレイス", "商店", 127.69391, 26.22578, "メインプレイス", "サンエー那覇メインプレイス", "Naha Main Place", "San-A Naha Main Place"],
  ["パルコシティ", "商店", 127.69899, 26.26282, "サンエー浦添西海岸", "サンエー浦添西海岸パルコシティ", "サンエー浦添西海岸 PARCO CITY", "サンエーパルコシティ", "PARCO CITY", "サンエーうらそえ西海岸パルコシティ"],
  ["イオンモール沖縄ライカム", "商店", 127.7955, 26.3143, "イオンライカム", "イオンモールライカム", "AEON Mall Rycom", "AEON MALL Okinawa Rycom", "イオンモールおきなわライカム"],
  ["iias沖縄豊崎", "商店", 127.6506, 26.15747, "イーアス", "イーアス沖縄豊崎", "iias Okinawa Toyosaki"],
  ["沖縄アウトレットモールあしびなー", "商店", 127.6574, 26.15863, "あしびなー", "Ashibinaa", "Okinawa Outlet Mall Ashibinaa"],
  ["リウボウ", "商店", 127.67958, 26.21374, "デパートリウボウ", "Ryubo Department Store"],
  ["パレットくもじ", "商店", 127.67931, 26.21384, "Palette Kumoji"],
  ["サンエー宜野湾コンベンションシティ", "商店", 127.72971, 26.27479, "宜野湾コンベンションシティ", "San-A Ginowan Convention City"],

  ["沖縄美ら海水族館", "観光", 127.87804, 26.69437, "美ら海水族館", "ちゅらうみ", "ちゅら海水族館", "ちゅらうみ水族館", "ちゅらうみすいぞくかん", "おきなわちゅらうみすいぞくかん", "Churaumi Aquarium", "Okinawa Churaumi Aquarium", "ちゅら海", "美ら海すいぞくかん", "沖縄ちゅらうみ水族館", "沖縄ちゅら海水族館", "おきなわちゅら海水族館", "おきなわ美ら海水族館", "おきなわちゅらうみ水族館"],
  ["海洋博公園", "公園", 127.87668, 26.6897, "かいようはくこうえん", "Ocean Expo Park"],
  ["首里城", "観光", 127.71937, 26.217, "しゅりじょう", "Shuri Castle", "Shurijo", "しゅり城"],
  ["国際通り", "商店", 127.68538, 26.21537, "こくさいどおり", "Kokusai Dori", "Kokusai Street"],
  ["アメリカンビレッジ", "商店", 127.75737, 26.31652, "アメリカンヴィレッジ", "美浜アメリカンビレッジ", "美浜アメリカンヴィレッジ", "北谷アメリカンビレッジ", "American Village", "Mihama American Village", "American Village Chatan", "ちゃたんアメリカンビレッジ", "ちゃたんアメリカンヴィレッジ"],
  ["ウミカジテラス", "観光", 127.64128, 26.17696, "瀬長島ウミカジテラス", "Umikaji Terrace", "Senagajima Umikaji Terrace", "せなが島ウミカジテラス", "せながじまウミカジテラス"],
  ["万座毛", "公園", 127.85, 26.505, "まんざもう", "Cape Manzamo", "Manzamo"],
  ["古宇利島", "地名", 128.015, 26.705, "こうりじま", "Kouri Island"],
  ["斎場御嶽", "観光", 127.826373, 26.172358, "せーふぁうたき", "Sefa Utaki", "Seifa Utaki"],
  ["おきなわワールド", "テーマパーク", 127.750429, 26.13944, "沖縄ワールド", "Okinawa World"],
  ["平和祈念公園", "公園", 127.723727, 26.095601, "沖縄県営平和祈念公園", "沖縄平和祈念公園", "沖縄平和記念公園", "へいわきねんこうえん", "Okinawa Peace Memorial Park"],
  ["川平湾", "公園", 124.145, 24.462, "かびらわん", "Kabira Bay", "かびら湾"],
  ["伊良部大橋", "観光", 125.240951, 24.796276, "いらぶおおはし", "Irabu Bridge"],
  ["与那覇前浜", "ビーチ", 125.261195, 24.736045, "与那覇前浜ビーチ", "前浜ビーチ", "まえはまビーチ", "よなはまえはま", "Yonaha Maehama Beach"],

  ["首里城公園", "公園", 127.7191, 26.21744, "しゅりじょうこうえん", "しゅり城公園", "Shuri Castle Park", "Shurijo Castle Park"],
  ["識名園", "公園", 127.71573, 26.20407, "しきなえん", "Shikinaen", "Shikinaen Royal Garden"],
  ["沖縄こどもの国", "公園", 127.8035, 26.3277, "沖縄子供の国", "おきなわこどものくに", "おきなわこどもの国", "Okinawa Children’s Zoo & Museum", "Okinawa Children's Zoo & Museum"],
  ["DMMかりゆし水族館", "水族館", 127.650706, 26.156325, "ディーエムエムかりゆし水族館", "ディーエムエムかりゆしすいぞくかん", "DMMかりゆしすいぞくかん", "DMM Kariyushi Aquarium"],
  ["古宇利大橋", "観光", 128.016945, 26.685982, "こうり大橋", "こうりおおはし", "Kouri Bridge"],
  ["道の駅許田", "商店", 127.96995, 26.55204, "道の駅きょだ", "みちのえききょだ"],
  // Municipal offices with identically named bus stops / bicycle stations.
  // Match the catalogue record, not a nearby stop or an official map pin.
  ["宮古島市役所", "公共施設", 125.29471, 24.78999, "宮古島市総合庁舎", "宮古島市役所総合庁舎", "宮古島市役所本庁舎", "みやこじましやくしょ", "みやこじま市役所", "Miyakojima City Hall", "Miyakojima City Office"],
  ["浦添市役所", "公共施設", 127.72178, 26.24577],
  ["糸満市役所", "公共施設", 127.66581, 26.12354],
  ["豊見城市役所", "公共施設", 127.68123, 26.17713],
  ["南城市役所", "公共施設", 127.77066, 26.16319],
  ["今帰仁村役場", "公共施設", 127.97292, 26.68279],
  ["読谷村役場", "公共施設", 127.74457, 26.3962],
  ["北谷町役場", "公共施設", 127.76382, 26.32012],
  ["西原町役場", "公共施設", 127.75881, 26.22276],
  ["石垣市役所", "公共施設", 124.1852, 24.34436, "いしがき市役所", "いしがきしやくしょ", "Ishigaki City Hall"],
  ["プラザハウス", "商店", 127.79375, 26.31936, "Plaza House"],
  ["天久りうぼう楽市", "商店", 127.68962, 26.23066, "あめくりうぼう楽市", "Ameku Ryubo Rakuichi", "Ameku Riubou Rakuichi"],
  ["ホテル日航アリビラ", "宿泊", 127.715692, 26.414861, "ホテルニッコウアリビラ", "ホテルニッコーアリビラ", "Hotel Nikko Alivila"],
  ["ハレクラニ沖縄", "宿泊", 127.923088, 26.526608, "ハレクラニおきなわ", "Halekulani Okinawa"],
  ["ヒルトン沖縄北谷リゾート", "宿泊", 127.75485, 26.31867, "ヒルトンおきなわちゃたんリゾート", "Hilton Okinawa Chatan Resort"],
  ["ダブルツリーbyヒルトン沖縄北谷リゾート", "宿泊", 127.75389, 26.31755, "ダブルツリー・バイ・ヒルトン沖縄北谷リゾート", "DoubleTree by Hilton Okinawa Chatan Resort"],
  ["Hilton Okinawa Sesoko Resort", "宿泊", 127.858462, 26.649665, "ヒルトン沖縄瀬底リゾート", "ヒルトンおきなわせそこリゾート"],
  ["Hilton Okinawa Miyako Island Resort", "宿泊", 125.25963, 24.80098, "ヒルトン沖縄宮古島リゾート", "ヒルトンおきなわみやこじまリゾート"],
  ["ダブルツリー・バイ・ヒルトン那覇", "宿泊", 127.67502, 26.21205, "ダブルツリーbyヒルトン那覇", "DoubleTree by Hilton Hotel Naha", "DoubleTree by Hilton Naha"],
  ["ダブルツリー by ヒルトンホテル那覇首里城", "宿泊", 127.71069, 26.22065, "ダブルツリーbyヒルトン那覇首里城", "ダブルツリー・バイ・ヒルトン那覇首里城", "DoubleTree by Hilton Naha Shuri Castle"],
  ["ホテルモントレ沖縄 スパリゾート", "宿泊", 127.805828, 26.453673, "ホテルモントレ沖縄スパ＆リゾート", "ホテルモントレ沖縄スパアンドリゾート", "Hotel Monterey Okinawa Spa & Resort"],
  ["琉球ホテル&リゾート 名城ビーチ", "宿泊", 127.6597, 26.09983, "琉球ホテルアンドリゾート名城ビーチ", "Ryukyu Hotel & Resort Nashiro Beach"],
  ["オリオンホテル モトブ リゾート＆スパ", "宿泊", 127.87939, 26.69851, "オリオンホテルモトブリゾートアンドスパ"],
];

const byName = new Map<string, Entry>();
const bySpelling = new Map<string, Entry>();
const key = (s: string) => s.normalize("NFKD").replace(/\u0304/g, "").normalize("NFC")
  .toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96))
  .replace(/[・.,、\s‐‑–-]/gu, "").replaceAll("&", "and");
function register(site: Entry) {
  // A named branch is a view of an existing catalogue item. Its name
  // alone must never certify a saved label or become a new map record.
  if (!site.branch) byName.set(site.name, site);
  // An island or town name on its own does not specify the ferry landing.
  if (site.kind !== "港" || site.name.includes("港"))
    bySpelling.set(key(site.name), site);
  for (const variant of site.aliases) bySpelling.set(key(variant), site);
  // Exact mixed-script forms of full reviewed spellings only. A short
  // island name, an airport code and a partial school name stay distinct.
  const suffix = site.kind === "空港" ? "くうこう" :
    site.kind === "港" ? "こう" : site.kind === "病院" ? "びょういん" : "";
  if (suffix) for (const variant of [site.name, ...site.aliases]) {
    const full = key(variant);
    if (full.endsWith(suffix)) bySpelling.set(full.slice(0, -suffix.length) + site.kind, site);
    if (full.endsWith(site.kind)) bySpelling.set(full.slice(0, -site.kind.length) + suffix, site);
  }
}
for (const [name, kind, lon, lat, ...aliases] of entries)
  register({ name, kind, lon, lat, aliases });
for (const site of points) register(site);

// Existing supermarket records retain the chain but omit OSM's branch tag.
// The official address and the local record were checked independently.
// These keys constrain an exact search. They never supply a new position.
const branches: [chain: string, label: string, lon: number, lat: number, zone: string,
  note: string, ...aliases: string[]][] = [
  ["イオン", "那覇店", 127.66579, 26.19694, "那覇市 金城五丁目",
    "那覇市金城5-10-2。店舗の代表点です。小禄駅2階の連絡通路に直結しています。",
    "いおんなはてん", "AEON Naha", "AEON Naha Shopping Center"],
  ["イオン", "名護店", 127.98475, 26.60984, "名護市 字名護",
    "名護市字名護見取川原4472。店舗の代表点です。", "いおんなごてん", "AEON Nago", "AEON Nago Shopping Center"],
  ["イオンスタイル", "てだこ浦西駅前", 127.74106, 26.24314, "浦添市 前田三丁目",
    "浦添市前田3-19-40。店舗の代表点です。駅とバス停は別に選べます。",
    "いおんすたいるてだこうらにしえきまえ", "AEON Style Tedako Uranishi"],
  ["マックスバリュ", "牧志店", 127.69082, 26.21878, "那覇市 牧志二丁目",
    "那覇市牧志2-10-1。店舗の代表点です。", "まっくすばりゅまきしてん", "MaxValu Makishi"],
  ["マックスバリュ", "若狭店", 127.67362, 26.22104, "那覇市 若狭一丁目",
    "那覇市若狭1-19-1。店舗の代表点です。", "まっくすばりゅわかさてん", "MaxValu Wakasa"],
  ["ユニオン", "津嘉山店", 127.71396, 26.1929, "南風原町 字津嘉山",
    "南風原町字津嘉山1324。店舗の代表点です。駐車場は別に選べます。",
    "フレッシュプラザユニオン津嘉山店", "ゆにおんつかざんてん", "Union Tsukazan Store"],
  ["サンエー", "石嶺店", 127.72833, 26.23346, "那覇市 首里石嶺町三丁目",
    "那覇市首里石嶺町3-4-1（V21食品館 石嶺店）。店舗の代表点です。",
    "サンエーV21食品館石嶺店", "V21食品館石嶺店", "さんえーいしみねてん"],
];
for (const [chain, label, lon, lat, zone, note, ...aliases] of branches)
  register({ name: chain + label, kind: "スーパー", lon, lat, aliases, branch: { chain, zone, note } });

export const extraDestinations: Point[] = points.map(({ name, kind, lon, lat, amenity }) =>
  ({ name, kind, lon, lat, amenity }));
export const namedDestination = (query: string) => bySpelling.get(key(query));
export function reviewedDestination(p: Site) {
  const site = byName.get(p.name);
  return site && site.kind === p.kind && site.lon === p.lon && site.lat === p.lat ? site : undefined;
}

// These paired records describe the same public destinations in the
// existing landmark, places and multilingual files. Match each precision
// explicitly. Don't merge other outlets, gates, parking or separate stops.
const copies = new Map<string, [kind: string, lon: number, lat: number][]>([
  ["石垣市役所", [["公共施設", 124.18457, 24.34451]]],
  ["那覇メインプレイス", [["商店", 127.69505, 26.22568], ["商業施設", 127.695053, 26.225682]]],
  ["プラザハウス", [["商店", 127.79385, 26.31863], ["商業施設", 127.793856, 26.318634]]],
  ["天久りうぼう楽市", [["商店", 127.69083, 26.22975], ["商業施設", 127.690828, 26.229746]]],
]);
export function sameDestination(first: Site, next: Site) {
  return first.name === next.name && copies.get(first.name)?.some(
    ([kind, lon, lat]) => next.kind === kind && next.lon === lon && next.lat === lat,
  ) && !!reviewedDestination(first);
}

// Two precisions of the same obsolete OSM node, in places and destinations.
// Do not discard bus stops, university buildings or another hospital.
export function formerHospital(p: Site) {
  return p.name === "琉球大学医学部附属病院" && p.kind === "病院" &&
    ((p.lon === 127.75986 && p.lat === 26.24189) ||
     (p.lon === 127.759857 && p.lat === 26.241892));
}

// Only suppress the two exact public-office records near the former address.
// The parcel, similarly named branches, saved pins and transport are separate.
export function formerOffice(p: Site) {
  return p.name === "宮古島市役所" && p.kind === "公共施設" &&
    ((p.lon === 125.28115 && p.lat === 24.80549) ||
     (p.lon === 125.28115 && p.lat === 24.805486));
}
