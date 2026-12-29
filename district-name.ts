// 2020 census subdivisions sometimes append a neighbourhood to a complete
// address district without any separator. Preserve the raw lookup keys.
// Only split an audited city, district and suffix triple. A true name like
// 大里字大里 or 伊良部字伊良部 is never deduplicated generically.
const parts: [string, string, string][] = [
  ["名護市", "字古我知", "内原区"],
  ["名護市", "字田井等", "山田区"],
  ["名護市", "字天仁屋", "底仁屋区"],
  [
    "糸満市",
    "字糸満",
    "南区 前端区 新川区 新島区 新屋敷区 上之平区 西区 町端区",
  ],
  ["糸満市", "字潮平", "県営団地"],
  ["糸満市", "字束里", "旧束辺名区 旧上里区"],
  ["うるま市", "石川", "宮前区 東山区"],
  ["うるま市", "石川伊波", "嘉手苅区 城北区 伊波区 前原区 山城区"],
  ["うるま市", "石川東恩納", "曙区 前原区 東恩納区 美原区"],
  ["うるま市", "石川山城", "伊波区 山城区 前原区"],
  ["南城市", "大里字大里", "西原 南風原 平良"],
  ["南城市", "大里字嶺井", "嶺井 嶺井団地"],
  ["南城市", "大里字古堅", "古堅 福原 島袋"],
  [
    "南城市",
    "大里字仲間",
    "当間 大里団地 仲程 銭又 グリーンタウン 大里ニュータウン",
  ],
  ["南城市", "大里字高平", "高宮城 銭又 平川 仲程 グリーンタウン"],
  ["南城市", "大里字稲嶺", "稲嶺 グリーンタウン 目取真 湧稲国 平川"],
  [
    "南城市",
    "大里字大城",
    "大城 稲福 東雲の丘 こう生のむら 真境名 大里第二団地",
  ],
  ["金武町", "字金武", "喜瀬武原区 中川区 並里区 金武区"],
  ["北中城村", "字安谷屋", "石平行政区"],
];
const captions = new Map<string, string>();
for (const [city, parent, areas] of parts) {
  for (const sub of areas.split(" ")) {
    const caption = parent.endsWith("字" + sub)
      ? parent
      : parent + "（" + sub + "）";
    captions.set(city + " " + parent + sub, caption);
  }
}
export function districtName({ city, name }: { city: string; name: string }) {
  return captions.get(city + " " + name) ?? name;
}
