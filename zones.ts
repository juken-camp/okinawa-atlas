// 沖縄県立高等学校の通学区域に関する規則 第2条〜第4条・別表第1,2と県の区域図。
// The name of an enrolled junior high or the coordinates of a selected point
// cannot establish the guardian's legal home or its designated school area.
export const areas:Record<string,{towns:string[], schools:string[]}> = {
  国頭: {towns:"国頭村 大宜味村 東村 今帰仁村 本部町 名護市 宜野座村 金武町".split(" "), schools:"辺土名 北山 本部 名護 宜野座".split(" ")},
  中頭: {towns:"恩納村 うるま市 読谷村 嘉手納町 沖縄市 北谷町 宜野湾市 北中城村 中城村".split(" "), schools:"石川 前原 具志川 与勝 読谷 美里 コザ 北中城 北谷 普天間 宜野湾".split(" ")},
  那覇: {towns:["西原町","浦添市","那覇市"], schools:"西原 浦添 那覇国際 首里 首里東 那覇 小禄 那覇西".split(" ")},
  島尻: {towns:"豊見城市 糸満市 南城市 八重瀬町 与那原町 南風原町".split(" "),schools:"豊見城 豊見城南 糸満 向陽 知念 南風原".split(" ")},
  久米島: {towns:["久米島町"],schools:["久米島"]},
  宮古: {towns:["宮古島市"],schools:["宮古"]},
  八重山: {towns:["石垣市"],schools:["八重山"]},
};
export const outlying="伊平屋村 伊是名村 伊江村 南大東村 北大東村 座間味村 渡嘉敷村 粟国村 渡名喜村 多良間村 竹富町 与那国町".split(" ");
const islandArea: Record<string,string> = {本部町:"水納中",うるま市:"津堅中",南城市:"久高中"};
// Additional *school zones*, not a listing of qualifying individual students.
const extras:Record<string,Record<string,string[]>> = {
  名護:{恩納村:["安富祖小","恩納小"]},
  宜野座:{恩納村:["喜瀬武原小"]},
  石川:{金武町:["嘉芸小"]},
  宜野湾:{浦添市:["港川中"]},
  西原:{中城村:[],宜野湾市:["嘉数中"]},
  首里:{南風原町:[]}, 首里東:{南風原町:[]},
  那覇:{豊見城市:[]},小禄:{豊見城市:[]},那覇西:{豊見城市:[]},
  豊見城:{那覇市:"那覇中 上山中 神原中 鏡原中 小禄中 金城中 古蔵中 寄宮中 仲井真中".split(" ")},
  豊見城南:{那覇市:["鏡原中","小禄中","金城中"]},
  知念:{西原町:[]},
  南風原:{那覇市:"松島中 真和志中 石田中 首里中 城北中 石嶺中 松城中 安岡中 寄宮中 仲井真中".split(" ")},
};
export const cities = [...Object.values(areas).flatMap(a=>a.towns),...outlying];
export const subdivisions = (town:string) => Array.from(new Set([islandArea[town],...Object.values(extras).flatMap(m=>m[town]||[])].filter(Boolean)));
export function zoneOf(name:string, id:string, track:string, subject:string){
 if(track!=="全日制"||subject!=="普通科"||id==="oroku-gei"||id==="haebaru-kyodo") return "";
 const district=Object.keys(areas).find(k=>areas[k].schools.includes(name));
 if(!district)throw Error("学区要確認 "+name);
 return district;
}
export function exceptions(name:string){
 return Object.entries(extras[name]??{}).map(([town,schools])=>town+(schools.length?"の"+schools.join("・")+"学校区":"全域")).join("、");
}
export type ZoneState="outside"|"within"|"wide"|"special"|"check"|"unset"|"private";
export function districtState(name:string,zone:string,town:string,section:string):ZoneState{
 if(zone==="private")return "private";
 if(!zone)return "wide";
 if(!cities.includes(town))return "unset";
 if(areas[zone].towns.includes(town))return "within";
 if(outlying.includes(town)||(islandArea[town]&&islandArea[town]===section))return "special";
 const sections=extras[name]?.[town];
 if(sections&&(!sections.length||sections.includes(section)))return "special";
 if((sections||islandArea[town])&&!section)return "check";
 return "outside";
}
export const zoneLabel:Record<ZoneState,string>={
 private:"私立・学校別", wide:"県全域", within:"学区内", special:"追加区域・特例", check:"校区を確認",outside:"学区外枠",unset:"未指定"
};
export const zoneCaution="県立全日制の普通科は保護者の生活の本拠地で確認します。学区外からも原則として入学定員の10％以内で入学でき、学区内の志願者が定員の90％未満の場合はこの限りではありません。第2次募集は県全域です。転居予定などの特例は中学校に相談してください。";
