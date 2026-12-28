import type {StopRecord,PlaceRecord} from "./school-access.ts"
import {areaOf} from "./map-state.ts"
import education from "./education.json" with {type:"json"};
import addresses from "./addresses.json" with {type:"json"};

import { district, loadDistricts, packed } from "./locality.ts";
import { schools } from "./motifs.ts";
import landmarks from "./map-places.ts";
import { places } from "./towns.ts";



export type Point = {
  name: string;
  lon: number;
  lat: number;
  kind: string;
  school?: number;
  ref?: string; // stop in MLIT P11, 2022 edition
};
export function routeLocation(p:Point) {
  const campus=p.school!=null
  const facility=!campus && !["ピン","地図上の地点","地図で指定","指定地点","現在地","自宅","道路","地名","住所","バス停","駅"].includes(p.kind)
  return {lon:p.lon,lat:p.lat,campus,facility}
}
const types: Record<string, string> = {
  air: "空港",
  rail: "駅",
  bus: "バス停",
  port: "港",
  sight: "観光",
  park: "公園",
  school: "学校",
  shop: "商店",
  health: "病院",
  city: "公共施設",
  road: "道路",
};
export function schoolPoint(i: number): Point {
  const s = schools[i];
  return {
    name: s.name + (s.name.endsWith("学院") ? "" : "高校"),
    lat: s.lat,
    lon: s.lon,
    kind: s.private ? "私立" : "県立",
    school: i,
  };
}
export const landmarkPoints: Point[] = landmarks.map(([name, x, y, type]) => ({
  name: String(name),
  lon: Number(x),
  lat: Number(y),
  kind: types[type],
}));
export const points: Point[] = [
  ...landmarkPoints,
  ...places.map(([name, lon, lat]) => ({ name, lon, lat, kind: "地名" })),
];
const townsReady = loadDistricts().catch(() => {});
let loading: Promise<void> | undefined;
let namesOfStops:PlaceRecord[]=[]
let extraStops:Point[]=[]
let reference:Promise<StopRecord[]>|undefined
let indexed=false
export function stopRecords(){
  return reference??=fetch("./p11-22.bin").then(async r=>{
    if(!r.ok||!r.body)throw Error("bus stops")
    return await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).json() as StopRecord[]
  }).catch(err=>{reference=undefined;throw err})
}
// Historical locations are search results, never part of the direct-bus graph.
export async function loadStopIndex(){
  if(indexed)return
  const [ref,{listedStops}]=await Promise.all([stopRecords(),import("./school-access.ts"),loadPlaces()])
  extraStops=listedStops(namesOfStops,ref).filter(p=>p.ref&&areaOf(p)>=0)
  searchable=undefined
  indexed=true
}

export function loadPlaces() {
  return (loading ??= Promise.all([fetch("./places.bin"), townsReady])
    .then(([r]) => r)
    .then(async (r) => {
      if (!r.ok || !r.body) throw Error("施設データ");
      const items: [string, number, number, string][] = await new Response(
        r.body.pipeThrough(new DecompressionStream("gzip")),
      ).json();
      namesOfStops=items.filter(item=>item[3]==="バス停")
      const seen = new Map<string, Point[]>();
      for (const p of points) {
        const group = seen.get(p.name) ?? [];
        group.push(p);
        seen.set(p.name, group);
      }
      for (const [name, lon, lat] of education)
        items.push([String(name), Number(lon), Number(lat), "学校"]);
      for (const [name, lon, lat, kind] of items) {
        const p = { name, lon, lat, kind },
          group = seen.get(name) ?? [];
        if (
          group.some(
            (other) => distance(other, p) < (kind === "バス停" ? 9 : 35),
          )
        )
          continue;
        group.push(p);
        seen.set(name, group);
        points.push(p);
        searchable=undefined
      }
    })
    .catch((e) => {
      loading = undefined;
      throw e;
    }));
}
let center = { lon: 127.683, lat: 26.214 };
export function setCenter(lon: number, lat: number) {
  center = { lon, lat };
}
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("高等学校", "高校")
    .replace(/[ァ-ヶ]/g, (x) => String.fromCharCode(x.charCodeAt(0) - 96));
export function distance(
  a: { lon: number; lat: number },
  b: { lon: number; lat: number },
) {
  const d = Math.PI / 180;
  return (
    12742000 *
    Math.asin(
      Math.sqrt(
        Math.sin(((a.lat - b.lat) * d) / 2) ** 2 +
          Math.cos(a.lat * d) *
            Math.cos(b.lat * d) *
            Math.sin(((a.lon - b.lon) * d) / 2) ** 2,
      ),
    )
  );
}
export const meters = (m: number) =>
  m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(1) + " km";
export const safe = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const addressKey = (s: string) =>
  normalize(s)
    .replace(/^沖縄県/, "")
    .replace(/[^ ]+郡/, "")
    .replace(/字|\s/g, "")
    .replace(
      /([一二三四五六七八九十])丁目/g,
      (_, n) => String("〇一二三四五六七八九十".indexOf(n)) + "丁目",
    )
    .replace(/(\d+)(?:丁目|[-ー－]\d.*)$/, "$1丁目");
const towns = addresses.map(([name, lon, lat]) => ({
  name: String(name),
  key: addressKey(String(name)),
  lon: Number(lon),
  lat: Number(lat),
  kind: "住所",
}));
type PlaceName = { p: Point; name: string; words: string; aliases: string; primary: boolean };
const aliases: Record<string,string> = {
  "那覇空港":"なはくうこう Naha Airport OKA 那霸機場",
  "首里城":"しゅりじょう Shuri Castle Shurijo",
  "国際通り":"こくさいどおり Kokusai Dori Kokusai Street",
  "アメリカンビレッジ":"あめりかんびれっじ 美浜アメリカンヴィレッジ American Village Chatan",
  "沖縄美ら海水族館":"ちゅらうみ水族館 ちゅらうみすいぞくかん Churaumi Aquarium",
  "新石垣空港":"南ぬ島石垣空港 石垣空港 Ishigaki Airport ISG",
  "宮古空港":"宮古島空港 Miyako Airport MMY",
  "久米島空港":"Kumejima Airport UEO",
  "パルコシティ":"サンエー浦添西海岸 PARCO CITY",
  "イオンモール沖縄ライカム":"イオンライカム AEON Mall Rycom",
  "石垣港離島ターミナル":"石垣港 Ishigaki Ferry Terminal",
};
const categories: Record<string,string> = {
  "宿泊":"ホテル 旅館 hotel hostel", "観光":"観光地 名所", "ビーチ":"海水浴場 beach",
  "カフェ":"喫茶店 cafe coffee", "飲食店":"食事 レストラン ランチ グルメ restaurant",
  "薬局":"薬店 pharmacy", "病院":"hospital", "駐車場":"parking", "空港":"airport",
  "スーパー":"スーパー 食料品 supermarket", "駅":"ゆいレール 駅 モノレール station",
  "バス停":"バス乗り場 bus stop", "コンビニ":"コンビニエンスストア convenience store",
  "ガソリンスタンド":"給油所 ガソリン fuel", "公園":"park", "レンタカー":"car rental",
  "展望台":"景色 絶景 観光", "史跡":"遺跡 観光", "商業施設":"ショッピング モール",
};

let searchable: PlaceName[] | undefined;
let named: Promise<void> | undefined;
let extras: [string,number,number,string,string][] = [];

// Only the search dialogs need multilingual names. Do not increase the
// number of labels, nearby actors or buildings in a moving 3D scene.
export function loadDestinations(){
  return named ??= packed<typeof extras>("destinations").then(items=>{
    extras=items
    searchable=undefined
  }).catch(e=>{named=undefined;throw e})
}

const simple = (s:string) => normalize(s).replace(/[・･,、.]/g,"").replace(/\s+/g," ")
function buildNames() {
  const index: PlaceName[] = [], seen = new Map<string,PlaceName[]>()
  function add(p:Point,extra="",primary=false){
    const name=simple(p.name), group=seen.get(name) ?? []
    const same=group.find(r=>p.kind!=="バス停" && r.p.kind!=="バス停" && distance(r.p,p)<(r.primary?100:35))
    const terms=simple([extra,aliases[p.name]||"",categories[p.kind]||"",p.kind].join(" "))
    if(same) {
      same.words+=" "+terms
      same.aliases+=" "+simple(extra)
      if(!same.primary && same.p.kind==="スポット") same.p=p
      return
    }
    const aliasesText=simple([aliases[p.name]||"",extra].join(" "))
    const key=simple(district(p)||"")
    const r={p,name,words:[name,key+name,key.replace(/[市町村]$/,""),terms].join(" "),aliases:aliasesText,primary}
    group.push(r);seen.set(name,group);index.push(r)
  }
  points.forEach((p,i)=>add(p,"",i<landmarks.length&&Number(landmarks[i][4])>=9))
  for (const [name,lon,lat,kind,other] of extras) {
    // Named aerodromes are often runway centroids. Prefer the public terminal.
    if(kind==="空港" && (["那覇空港","宮古空港","石垣空港","久米島空港","AMC Terminal"].includes(name)))continue
    add({name,lon,lat,kind},other)
  }
  for(const p of extraStops) add(p)
  return index
}

export function findPlaces(query:string,ref:Point|undefined=undefined,limit=24):Point[]{
 const q=simple(query.trim()).replace(/(\S)ばす停$/,"$1 ばす停")
 const street=addressKey(q)
 const addresses=street.length>=2?towns.filter(t=>t.key.includes(street)).slice(0,Math.min(limit,5)):[]
 const words=q.split(/\s+/).filter(Boolean)
 const result:{p:Point; rank:number; d:number}[]=[]
 const origin=ref??center
 const nearKind=q && Object.keys(categories).find(k=>simple(k)===q)
 for(const item of searchable??=buildNames()){
   const {p,name,primary}=item
   if(!q && p.ref) continue
   if(!words.every(w=>item.words.includes(w))) continue
   const term = words[words.length-1]
   // A sightseeing landmark takes precedence over e.g. a named bus stop
   // or a restaurant whose name includes it. Category browsing is by proximity.
   let rank=0
   if(q){
     if(nearKind) rank=p.kind===nearKind ? 0 : 1
     else if(name===q)rank=primary?-.1:0
     else if(name===term) rank=.15
     else if(primary && (name.includes(term)||item.aliases.includes(term)))rank=.3
     else if(name.startsWith(q)) rank=1
     else if(name.includes(q)) rank=2
     else if(item.aliases.includes(q)) rank=2.2
     else rank=3
     if(p.ref) rank+=.25
     else if(p.kind==="バス停" && !q.includes("ばす") && name!==q)rank+=.5
   }
   result.push({p,rank,d:distance(origin,p)})
 }
 result.sort((a,b)=>a.rank-b.rank||a.d-b.d)
 return [...addresses,...result.slice(0,limit-addresses.length).map(r=>r.p)]
}
