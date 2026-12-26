import schools from "./schools.json" with { type: "json" };
const groups = [
  ["灯台", "沖縄水産 宮古総合実業 八洲学園大学国際 瑞穂MSC 沖縄中央"],
  ["温室", "北部農林 中部農林 南部農林 八重山農林 久米島 辺土名"],
  ["天文ドーム", "球陽 北山 向陽 宮古 昭和薬科大学附属 N"],
  ["ガラスの塔", "那覇商業 南部商業 浦添商業 中部商業 具志川商業 コザ"],
  [
    "工房",
    "沖縄工業 那覇工業 浦添工業 名護商工 美来工科 美里工業 南部工業 宮古工業 八重山商工",
  ],
  ["アートホール", "開邦 小禄 真和志 嘉手納 仙台育英学園沖縄"],
  ["グラウンド", "那覇西 宜野湾 本部 前原 西原 エナジックスポーツ高等学院"],
  ["赤瓦の楼閣", "首里 南風原 知念 読谷 北中城"],
  ["時計塔", "那覇 普天間 名護 糸満 具志川 沖縄カトリック"],
  ["ヤシの中庭", "那覇国際 八重山 北谷 与勝 宜野座 ヒューマンキャンパス"],
  ["回廊", "浦添 豊見城 美里 首里東 沖縄尚学"],
  ["テラス", "陽明 豊見城南 石川 泊 興南 つくば開成国際"],
] as const;
export const motifs = schools.map(({ name }) => {
  const group = groups.find(([, names]) => names.split(" ").includes(name));
  if (!group) throw Error("模型未設定 " + name);
  return { kind: group[0], variant: group[1].split(" ").indexOf(name) };
});

export { schools };
