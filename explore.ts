import { branchCaption, branchHit, branchQuery } from "./branch-search.ts";
import { extraDestinations, formerHospital, formerOffice, namedDestination, reviewedDestination, sameDestination } from "./destination-names.ts";
import { districtName } from "./district-name.ts";
import {loadShoreMarks,type ShoreMark} from "./shore-marks.ts";
import type {StopRecord,PlaceRecord} from "./school-access.ts"
import {regionalCategory} from "./search-region.ts";
import { venueArea } from "./venue-area.ts";
import {areaOf} from "./map-state.ts"
import education from "./education.json" with {type:"json"};
import {neighbourhoods} from "./address-labels.ts";
import { parentPlace, passengerPoints, passengerRank, stationAccess } from "./passenger-access.ts";

import {decodePlaceDistricts,type PlaceDistricts} from "./place-areas.ts";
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
  vicinity?: string; // A unique nearby municipality when the reference point is offshore.
  carExit?: { lon:number; lat:number }; // A separate outbound access, inferred only for car departures.
  byAddress?: true; // Published address matched, but only a facility point is available.
  amenity?: string; // Extra location detail and data source in facility search.
};
export function routeLocation(p:Point) {
  const campus=p.school!=null
  // Numbered address records are fixed points. A facility matched by its
  // published address (byAddress) still represents the named facility.
  const facility=!campus && !["ピン","座標","地図上の地点","地図で指定","指定地点","現在地","自宅","道路","地名","住所","住居表示","地番","バス停","駅","出入口","通路"].includes(p.kind)
  const coord={lon:p.lon,lat:p.lat,campus,facility}
  return facility && p.kind!=="駐車場" && !p.carExit
    ? {...coord,approximateArrival:true} : coord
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
for (const p of landmarkPoints) {
  if (p.name === "琉球大学病院" && reviewedDestination(p))
    p.amenity = "2025年1月に西普天間へ移転。宜野湾市字喜友名1076番地の病院の代表点です。";
}
// Keep the provenance of map records when search adds a shoreline hint.
// A saved alias, pasted address or moved pin must never become a landmark
// just because its coordinates or display text happen to match one.
const landmarkSources = new WeakMap(landmarkPoints.map(p => [p,p]));
export const sourceLandmark = (p:Point) => landmarkSources.get(p);
// Only canonical stations have automatic foot access. A saved alias,
// matching address or pin must keep its own coordinates.
export function walkingPoint(p: Point) {
  const source = sourceLandmark(p);
  return source?.kind === "駅" ? stationAccess(source.name) ?? p : p;
}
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
  // The two P11 records at this terminal have identical names and coordinates.
  // Retain the operators and year instead of implying a current bus service.
  for(const stop of extraStops)if(stop.name==="みやこ下地島空港"){
    const operator=ref.find(row=>row[0]===stop.ref)?.[4]
    if(operator)stop.amenity=operator+"の記録。旅客棟付近の目印です。運行状況は別途ご確認ください。"
  }
  for(const stop of extraStops)if(stop.ref==="bs1343" && stop.name==="琉球大学病院前")
    stop.amenity="移転前の西原町の停留所です。現在の琉球大学病院は宜野湾市にあります。"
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
export const mapCentre = () => ({ ...center });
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
    .replace(/(\d+)(?:丁目|(?:[-ー－]\d+){1,3})$/, "$1丁目");
const towns = neighbourhoods.map(point => ({
  ...point,
  key: addressKey(point.name),
}));
type PlaceName = { p: Point; name: string; words: string; area: string; city: string; aliases: string; primary: boolean; shoreKind?: string };
// The rail stops are available before the optional OSM name dictionary.
// Use exact name variants only, so an east exit, park-and-ride lot or bus
// stop sharing the station's name keeps its own identity.
const stations: Record<string,string[]> = {
  "那覇空港駅":["なはくうこう","なは空港","那覇くうこう","Naha Airport","Naha Kuko"],
  "赤嶺駅":["あかみね","Akamine"],
  "小禄駅":["おろく","Oroku"],
  "奥武山公園駅":["おうのやまこうえん","Onoyama Park","Onoyama Koen"],
  "壺川駅":["つぼがわ","Tsubogawa"],
  "旭橋駅":["あさひばし","Asahibashi"],
  "県庁前駅":["けんちょうまえ","Kencho-mae"],
  "美栄橋駅":["みえばし","Miebashi"],
  "牧志駅":["まきし","Makishi"],
  "安里駅":["あさと","Asato"],
  "おもろまち駅":["おもろまち","Omoromachi"],
  "古島駅":["ふるじま","Furujima"],
  "市立病院前駅":["しりつびょういんまえ","Shiritsu-byoin-mae"],
  "儀保駅":["ぎぼ","Gibo"],
  "首里駅":["しゅり","Shuri"],
  "石嶺駅":["いしみね","Ishimine"],
  "経塚駅":["きょうづか","Kyozuka"],
  "浦添前田駅":["うらそえまえだ","Urasoe-Maeda"],
  "てだこ浦西駅":["てだこうらにし","Tedako-Uranishi"],
};
const stationKey = (s:string) => normalize(s.normalize("NFKD").replace(/\u0304/g,"")).replace(/[.\s‐‑–-]/g,"");
const stationNames = new Map<string,string>();
const stationSigns = new Map([["prefecturaloffice","県庁前駅"],["nahacityhospital","市立病院前駅"],["那覇市立病院前","市立病院前駅"],["なは市立病院前","市立病院前駅"]]);
const stationVenues = new Map(landmarkPoints.filter(p=>p.kind==="空港"||p.kind==="公園").map(p=>[p.name+"駅",p]));
for(const [name,forms] of Object.entries(stations)){
  for(const text of [name.slice(0,-1),...forms])stationNames.set(stationKey(text),name)
}
export function stationQuery(query:string){
  const key=stationKey(query)
  const bare=key.replace(/^(?:ゆいれーる|yuirail)/,"").replace(/(?:駅|えき|station|sta)$/,"")
  // Require a station marker for translated office and hospital signs.
  // Onoyama Park and Naha Airport also exist as distinct destinations.
  const explicit=bare!==key
  const name=stationNames.get(bare) ?? (explicit?stationSigns.get(bare):undefined)
  return name ? {name,explicit,venue:explicit?undefined:stationVenues.get(name)} : undefined
}
export function landmarkAliases(p: Point) {
  if (p.kind === "駅" && sourceLandmark(p)) return stations[p.name]?.join(" ") ?? "";
  // Only the two reviewed 2022 records represent the passenger building.
  if (p.kind === "バス停" && p.name === "みやこ下地島空港" &&
      (p.ref === "bs2486" || p.ref === "bs2487") && p.lon === 125.1489344 && p.lat === 24.8304603)
    return "みやこ下地島空港ターミナル 下地島空港旅客ターミナル SHI Miyako Shimojishima Airport Terminal";
  return reviewedDestination(p)?.aliases.join(" ") ?? "";
}
const categories: Record<string,string> = {
  "宿泊":"ホテル 旅館 hotel hostel", "観光":"観光地 名所 sightseeing attraction", "ビーチ":"海水浴場 beach",
  "岬":"cape", "灯台":"lighthouse", "桟橋":"pier",
  "カフェ":"喫茶店 cafe coffee", "飲食店":"食事 レストラン ランチ グルメ restaurant",
  "薬局":"薬店 pharmacy", "病院":"hospital", "駐車場":"parking", "空港":"airport",
  "スーパー":"スーパー 食料品 supermarket", "駅":"ゆいレール 駅 モノレール station",
  "バス停":"バス乗り場 bus stop", "コンビニ":"コンビニエンスストア convenience store",
  "ガソリンスタンド":"給油所 ガソリン fuel", "公園":"park","港":"港湾 船乗り場 port ferry","郵便局":"postoffice","図書館":"library","銀行":"bank", "レンタカー":"car rental",
  "展望台":"景色 絶景 観光", "史跡":"遺跡 観光", "商業施設":"ショッピング モール",
};

let searchable: PlaceName[] | undefined;
let named: Promise<void> | undefined;
let extras: [string,number,number,string,string][] = [];
let shoreline: ShoreMark[] = [];
async function coastNames(){
  shoreline = await loadShoreMarks();
  searchable = undefined;
}

// Only the search dialogs need multilingual names. Do not increase the
// number of labels, nearby actors or buildings in a moving 3D scene.
export function loadDestinations(){
  return named ??= packed<typeof extras>("destinations").then(items=>{
    extras=items
    searchable=undefined
  }).catch(e=>{named=undefined;throw e})
}

let labels:ReturnType<typeof decodePlaceDistricts>|undefined;
let labelsReady:Promise<void>|undefined;
export function loadPlaceDistricts(){
 return labelsReady??=packed<PlaceDistricts>("place-areas").then(rows=>{
   labels=decodePlaceDistricts(rows)
   searchable=undefined
 }).catch(e=>{labelsReady=undefined;throw e})
}
// Statistical areas of facility representatives are useful for identifying
// branches of the same chain. They are never presented as house numbers.
export function placeDistrict(p:Point){
 if(p.kind==="駐車場"&&p.vicinity)return p.vicinity
 return labelDistrict(p,false)
}
function labelDistrict(p:Point,raw:boolean){
 const site=reviewedDestination(p)
 if(site?.district)return site.district
 // The statistical boundary still says 普天間二丁目 after the relocation.
 if(site?.name==="琉球大学病院")return "宜野湾市 字喜友名"
 const city=district(p);
 const t=labels?.(p);
 if(!t || city&&t.city!==city)return city || (p.vicinity ? p.vicinity+"周辺" : "");
 return t.city+" "+(raw?t.name:districtName(t));
}

const simple = (s:string) => normalize(s).replace(/[・･,、.]/g,"").replace(/\s+/g," ")
const airportCodes = new Map([["oka","那覇空港"],["ueo","久米島空港"],["mmy","宮古空港"],["isg","新石垣空港"],["shi","下地島空港"]])
export const airportForCode = (query:string) => airportCodes.get(simple(query.trim()))
const entranceGroups = new Map(passengerPoints.filter(({p})=>p.kind!=="港")
  .map(({p})=>[simple(parentPlace(p)!)+"出入口",parentPlace(p)!]))
// These are numbered building entrances, not airline boarding gates.
const numberedDoors = new Map<string,Point|null>()
for(const {p} of passengerPoints){
  if(parentPlace(p)!=="那覇空港" || p.kind!=="出入口")continue
  const door=/^那覇空港 (国内線|国際線側) (\d+)階 (\d+)番出入口$/.exec(p.name)
  if(!door)continue
  for(const prefix of new Set(["",door[1],door[1].replace(/側$/,"")]))
    for(const label of ["出入口","入口","出口",""]){
      const key="那覇空港"+prefix+door[2]+"階"+door[3]+"番"+label
      // A missing terminal is acceptable only for a unique floor and door.
      numberedDoors.set(key,numberedDoors.has(key) ? null : p)
    }
}
const terminalNames = new Map<string,string>([
  ["naha bus terminal","那覇バスターミナル"],
  ...["那覇港","なは港","那覇ふ頭","那覇埠頭","なはこう","なはふとう","Naha Port","Naha Ferry Terminal"].map(q=>[simple(q),"那覇港フェリーターミナル"] as const),
  ...["泊港","とまり港","泊ふ頭","泊埠頭","とまりん","とまりこう","Tomari","Tomarin","Tomari Port","Tomari Wharf","Tomari Ferry Terminal"].map(q=>[simple(q),"とまりん"] as const),
]);
// A full destination spelling outranks a partial school reading, e.g.
// とまりこう (泊港) versus とまりこうこう (泊高校).
export function exactDestination(query:string) {
  return namedDestination(query) !== undefined || terminalNames.has(simple(query.trim()))
}
const kindWords = new Map<string,string>()
const byKind = new Map<string,string>()
for (const [key, other] of Object.entries(categories)) {
  const words = simple(key + " " + other)
  for (const term of words.split(" ")) byKind.set(term, key)
  kindWords.set(key, words)
}
byKind.set("bus stop","バス停")
byKind.set("yui rail","駅")
byKind.set("yuirail","駅")
byKind.set("car rental","レンタカー")
byKind.set("post office","郵便局")
byKind.set("観光","観光")
// Okinawa alone can mean the whole prefecture. Offer passenger airports
// without assuming a particular island or a car-rental branch.
const provinceAirport = /^(?:okinawaairports?|(?:沖縄|おきなわ)(?:県|けん)?の?(?:空港|くうこう))$/
byKind.set("convenience store","コンビニ")
export const stationCategory = (query:string) => byKind.get(simple(query.trim()))==="駅";
const endings = [...byKind.keys()].filter(q => q.length >= 2 && /[ぁ-んァ-ヶ一-龠]/.test(q)).sort((a,b)=>b.length-a.length)

const basicCount = points.length
function nameBuilder() {
  const index: PlaceName[] = [], seen = new Map<string,PlaceName[]>()
  const areas=new Map<string,{key:string,terms:string}>()
  function add(p:Point,extra="",primary=false,shore=false){
    if(formerHospital(p) || formerOffice(p))return
    const name=simple(p.name), identity=name.replaceAll(" ","")
    // OSM labels the same 19 stations without 駅, 2–11 m from the
    // timetable stops. Match station to station only. Keep the rail point.
    const station=p.kind==="駅"
    const key=station ? "駅\0"+identity.replace(/駅$/,"") : identity
    const group=seen.get(key) ?? []
    const same=group.find(r=>p.kind!=="バス停" && r.p.kind!=="バス停" &&
      (distance(r.p,p)<(station?20:r.primary?100:35) || sameDestination(r.p,p)))
    const variants=landmarkAliases(p)
    const aliasesText=extra||variants?simple(variants+" "+extra):""
    const words=kindWords.get(p.kind)??simple(p.kind)
    const terms=aliasesText+" "+words
    if(same) {
      same.words+=" "+name+" "+terms
      same.aliases+=" "+aliasesText
      if(!same.primary && same.p.kind==="スポット") same.p=p
      if(shore) {
        // Keep the preferred landmark and coordinate. Also find a lighthouse
        // listed as an observation deck, without adding a duplicate row.
        same.shoreKind=p.kind
        if(!same.primary && distance(same.p,p)<35) {
          const hint=p.vicinity && !same.city ? p.vicinity : undefined
          const source=sourceLandmark(same.p)
          same.p={...same.p,amenity:p.amenity,vicinity:hint}
          if(source)landmarkSources.set(same.p,source)
          if(hint){
            same.city=hint
            same.area+= " "+simple(hint)
            same.words+=" "+simple(hint)
          }
        }
      }
      return
    }
    const zone=labelDistrict(p,true), city=district(p)||zone.split(" ")[0].replace(/周辺$/,"")
    let area=areas.get(zone)
    if(!area) {
      const key=simple(city),place=simple(zone).replaceAll(" ","")
      const address=place!==key ? addressKey(place) : ""
      area={key,terms:[key.replace(/[市町村]$/,""),place,address].join(" ")}
      areas.set(zone,area)
    }
    const r={p,name,city,words:[name,identity,area.key+name,area.terms,terms].join(" "),area:area.terms,aliases:aliasesText,primary}
    group.push(r);seen.set(key,group);index.push(r)
  }
  // Search-only. Don't increase map labels, building counts or actors.
  for(const {p,alias} of passengerPoints)add(p,alias)
  for(const p of extraDestinations)add(p)
  const known=(p:Point,i:number)=>add(p,"",i<landmarks.length&&Number(landmarks[i][4])>=9)
  return {index,add,known}
}

// Give landmarks and street-address queries an immediate result. Build one
// full dictionary cooperatively, without rebuilding ~30k names on every
// network response or tying up the map while the user is typing.
let initial: PlaceName[] | undefined
let preparing: Promise<boolean> | undefined
function basicNames() {
  if (!initial) {
    const {index,known}=nameBuilder()
    points.slice(0,basicCount).forEach(known)
    initial=index
  }
  return initial
}
async function indexNames() {
  const {index,add,known}=nameBuilder()
  const channel=new MessageChannel()
  const yieldToUI=()=>new Promise<void>(resolve=>{
    channel.port1.onmessage=()=>resolve()
    channel.port2.postMessage(null)
  })
  // Snapshot each array for a consistent result during a slow download.
  const basic=points.length, other=extras, historic=extraStops, coast=shoreline
  const coastStart=basic+other.length, end=coastStart+coast.length
  let start=performance.now()
  try {
    for(let i=0;i<end+historic.length;i++){
      if(i%128===0 && performance.now()-start>=6){
        await yieldToUI()
        start=performance.now()
      }
      if(i<basic)known(points[i],i)
      else if(i>=end)add(historic[i-end])
      else if(i>=coastStart){
        const [name,lon,lat,kind,aliases,vicinity] = coast[i-coastStart];
        const amenity = kind==="港" || kind==="桟橋"
          ? "地図上の代表点です。乗り場の位置は現地で確認してください。"
          : "地図上の代表点です。現地の入口とは異なる場合があります。";
        add({name,lon,lat,kind,amenity,vicinity},aliases,false,true)
      }
      else {
        const [name,lon,lat,kind,names]=other[i-basic]
        // Prefer the passenger terminal over runway centroids.
        if(kind==="空港" && ["那覇空港","宮古空港","石垣空港","久米島空港","AMC Terminal"].includes(name))continue
        if(kind==="空港" && (name==="国際線ターミナル"||name==="国内線ターミナル")){
          const airport=landmarkPoints.find(p=>p.name==="新石垣空港")
          if(airport && name==="国内線ターミナル" && distance(airport,{lon,lat})<=2)continue
          if(airport && name==="国際線ターミナル" && distance(airport,{lon,lat})<200){
            add({name:airport.name+" "+name,lon,lat,kind:"旅客棟"},names+" Ishigaki Airport International Terminal")
            continue
          }
        }
        add({name,lon,lat,kind},names)
      }
    }
  } finally {
    channel.port1.close()
    channel.port2.close()
  }
  searchable=index
  initial=undefined
}
const listeners=new Set<()=>void>()
async function prepareNames() {
  const full=Promise.allSettled([loadPlaces(),loadDestinations(),loadPlaceDistricts(),loadStopIndex(),coastNames()])
  // A stalled optional file must not hold back working facilities.
  let timer=0
  const early=await Promise.race([full,new Promise<null>(resolve=>{timer=window.setTimeout(()=>resolve(null),500)})])
  clearTimeout(timer)
  if(!early) {
    await indexNames()
    for (const onPartial of listeners)onPartial()
  }
  const [shops,extra,areas,stops,marks]=early??await full
  await indexNames()
  const missing=[shops,extra,stops,marks].some(r=>r.status==="rejected")
  if(missing || areas.status==="rejected")preparing=undefined
  return missing
}
export function prepareSearch(onPartial:()=>void) {
  listeners.add(onPartial)
  preparing??=prepareNames().catch(()=>{preparing=undefined;return true})
  return preparing.finally(()=>listeners.delete(onPartial))
}

// Proximity uses the same merged records, shore hints and passenger
// categories as ordinary search, without fuzzy name or district matches.
export function placeCategory(label: string) {
  const key = simple(label.trim()).replace(/é/g, "e");
  const term = key.replace(/^([a-z ]+)s$/, "$1");
  if (/^(bus|stops?|cars?|rentals?|conveniences?|stores?)$/.test(key)) return;
  return byKind.get(key) ?? byKind.get(term);
}
export function categoryPlaces(kind: string, inside: (p: Point) => boolean) {
  const matches: Point[] = [];
  for (const { p, shoreKind } of searchable ?? basicNames()) {
    if (p.kind !== kind && shoreKind !== kind &&
        !(kind === "観光" && (p.kind === "展望台" || p.kind === "史跡"))) continue;
    if (kind === "空港" && passengerRank(p) === undefined) continue;
    if (inside(p)) matches.push(p);
  }
  return matches;
}

// A hotel and a nearby transit stop, bike rack or car park can share
// the exact wording. Treat only the one lodging as the named destination.
// All names must match, with the same municipality and the existing 300 m
// parking ambiguity limit. Do not imply an affiliation or public access.
export function lodgingCentre(matches: readonly Point[]) {
  if (matches.length < 2) return;
  const stay = matches.find(p => p.kind === "宿泊");
  if (!stay) return;
  const city = district(stay);
  const name = simple(stay.name).replaceAll(" ", "");
  if (!city || !name || areaOf(stay) < 0) return;
  if (matches.every(p =>
    p === stay ||
    ((p.kind === "バス停" || p.kind === "レンタサイクル" || p.kind === "駐車場") &&
      simple(p.name).replaceAll(" ", "") === name &&
      areaOf(p) === areaOf(stay) && district(p) === city && distance(stay, p) <= 300)
  )) return stay;
}

// Never use just the first fuzzy match as a centre. A repeated name can
// refer to a different branch, municipality or island, even after row 24.
export function uniquePlace(query: string) {
  const preferred = namedDestination(query);
  if (preferred) {
    const p = findPlaces(query)[0];
    return p && p.name === preferred.name && p.kind === preferred.kind &&
      p.lon === preferred.lon && p.lat === preferred.lat ? p : undefined;
  }
  const branch = branchQuery(query);
  // A tenant's branch label can itself name the whole shopping centre.
  // Only a complete brand + branch takes precedence over literal names.
  if (branch?.complete) {
    if (branch.records.length !== 1) return;
    return findPlaces(query, undefined, 1)[0];
  }
  const station = stationQuery(query);
  if (station?.explicit)
    return landmarkPoints.find(p => p.kind === "駅" && p.name === station.name);
  const airport = airportForCode(query);
  if (airport) return landmarkPoints.find(p => p.kind === "空港" && p.name === airport);
  const spelling = simple(query.trim());
  const terminal = terminalNames.get(spelling);
  const key = (terminal ? simple(terminal) : spelling).replaceAll(" ", "");
  // Keep literal venue names first. A *complete* municipal prefix can
  // then disambiguate e.g. 豊見城市 / 久米島町 ふれあい公園.
  const zone = /^(?:沖縄県)?(.+?[市町村])(.+)$/.exec(key);
  const scoped = zone && !placeCategory(zone[2]) ? zone : undefined;
  const qualified = venueArea(query, simple, placeDistrict, sourceLandmark);
  const full: Point[] = [], local: Point[] = [], nearby: Point[] = [];
  let venue = false;
  for (const item of searchable ?? basicNames()) {
    const { p, name, city } = item;
    const place = qualified?.(item);
    if (place) {
      nearby.push(place.p);
      venue ||= place.match;
    }
    const label = name.includes(" ") ? name.replaceAll(" ", "") : name;
    if (label === key) full.push(p);
    else if (scoped && city === scoped[1] && label === scoped[2]) local.push(p);
  }
  // Check every same-name location, including alternatives after row 24.
  const matches = full.length ? full : venue ? nearby : local;
  if (matches.length !== 1) return lodgingCentre(matches);
  const [p] = matches;
  if (p.kind !== "地名" && p.kind !== "道路") return p;
}

export function findPlaces(query:string,ref:Point|undefined=undefined,limit=24):Point[]{
 const q=simple(query.trim()).replace(/(\S)ばす停$/,"$1 ばす停")
 const compact=q.replaceAll(" ","")
 const street=addressKey(q)
 const addresses=street.length>=2?towns.filter(t=>t.key.includes(street)).slice(0,Math.min(limit,5)):[]
 const words=q.split(/\s+/).filter(Boolean)
 const result:{p:Point; rank:number; d:number}[]=[]
 const origin=ref??center
 const tail=words[words.length-1]
 const joined=q && words.length===1 && !byKind.has(q) && endings.find(w=>q.length>w.length && q.endsWith(w))
 const zone=joined ? addressKey(q.slice(0,-joined.length)) : ""
 const queryKind=provinceAirport.test(compact) ? "空港" : byKind.get(q)
 const station=stationQuery(q)
 const terminal=terminalNames.get(q)
 const preferred=namedDestination(q)
 const branch=preferred ? undefined : branchQuery(query)
 const outlets: Point[] = []
 const literal: Point[] = []
 let found=false
 // An explicit filter can still retrieve a stop signed with the full
 // facility name, e.g. イオンライカム バス停, without giving it that alias.
 const qualified=words.length>1 && (tail==="ばす停" || tail==="れんたさいくる")
   ? namedDestination(words.slice(0,-1).join(" ")) : undefined
 const related=qualified && simple(qualified.name)
 const airport=airportCodes.get(q)
 const entrances=entranceGroups.get(compact)
 const door=numberedDoors.get(compact)
 const region=regionalCategory(q.replace(/^(?:沖縄県|おきなわけん)/,""),byKind)
 const nearKind=region?.kind??queryKind??byKind.get(joined||tail)
 const scoped=preferred||branch||region||queryKind||station||terminal||airport
   ? undefined : venueArea(query, simple, placeDistrict, sourceLandmark)
 for(const item of searchable??basicNames()){
   const {p,name,primary}=item
   if(!q && p.ref) continue
   if(p===door){
     result.push({p,rank:-.2,d:0})
     continue
   }
   if(entrances){
     // Preserve the reviewed order (for example floor 1, 2, then 3).
     if(parentPlace(p)===entrances)result.push({p,rank:0,d:0})
     continue
   }
   if(queryKind==="空港"||queryKind==="港"){
     if(p.kind===queryKind){
       const rank=passengerRank(p)
       if(rank!==undefined)result.push({p,rank,d:distance(origin,p)})
     }
     continue
   }
   const place=scoped?.(item)
   if(place?.match){
     result.push({p:place.p,rank:-.13,d:distance(origin,p)})
     continue
   }
   // Match the entire spelling before interpreting e.g. Motobu Port as
   // "any port in Motobu". Distance only breaks ties within a rank.
   if(preferred?.branch && preferred.branch.chain===p.name && preferred.kind===p.kind &&
      preferred.lon===p.lon && preferred.lat===p.lat && !sourceLandmark(p) &&
      preferred.branch.zone===placeDistrict(p)){
     // Label this result only. Preserve the shared point, all other
     // branches and the order of ordinary chain/category searches.
     const shop={...p,name:preferred.name,amenity:preferred.branch.note}
     result.push({p:shop,rank:-.15,d:distance(origin,p)})
     found=true
     continue
   }
   if(preferred?.name===p.name && preferred===reviewedDestination(p)){
     result.push({p,rank:-.15,d:distance(origin,p)})
     found=true
     continue
   }
   if(branch && branchHit(branch,p,item.city)){
     outlets.push(p)
     continue
   }
   const parent=parentPlace(p)
   if((airport && p.kind==="空港" && p.name===airport) ||
      (terminal && (parent===terminal || (p.name===terminal && sourceLandmark(p))))){
     result.push({p,rank:-.12,d:distance(origin,p)})
     continue
   }
   if(terminal==="とまりん" && parent==="泊港"){
     result.push({p,rank:-.1,d:distance(origin,p)})
     continue
   }
   if(queryKind==="駅"){
     if(p.kind==="駅")result.push({p,rank:0,d:distance(origin,p)})
     continue
   }
   if(station?.venue===p){
     result.push({p,rank:-.1,d:distance(origin,p)})
     continue
   }
   if(station && (!region || station.explicit || station.venue) && p.kind==="駅" && p.name===station.name){
     result.push({p,rank:station.explicit||station.venue?-.05:0,d:distance(origin,p)})
     continue
   }
   if(parent && (parent===station?.name || (compact.length>=3 &&
     (name.replaceAll(" ","").startsWith(compact) || item.aliases.split(" ").includes(compact))))){
     const bare=station && !station.explicit && !station.venue
     result.push({p,rank:bare ? .02 : -.02,d:distance(origin,p)})
     continue
   }
   if(region && item.city){
     if(item.city!==region.city)continue
     if(p.kind!==region.kind && item.shoreKind!==region.kind && !(region.kind==="観光" && (p.kind==="展望台"||p.kind==="史跡")))continue
   }
   // While an optional boundary file is pending or unavailable, keep a
   // named landmark such as Naha Airport if its own text is an exact match.
   if(region && !item.city && name!==q && !item.aliases.includes(q))continue
   const regional=region||joined && item.area.includes(zone) && item.words.includes(joined)
   if(!regional && !words.every(w=>item.words.includes(w)) &&
      !(related && name===related && simple(p.kind)===tail))continue
   const term = tail
   // A sightseeing landmark takes precedence over e.g. a named bus stop
   // or a restaurant whose name includes it. Category browsing is by proximity.
   let rank=0
   if(q){
     if(queryKind)rank=p.kind===nearKind || item.shoreKind===nearKind ? 0 : 1
     // A bike hire stand or a bus stop may have the exact name of a
     // shopping centre or station. Rank the mapped landmark first. Keep
     // category searches ordered by distance and leave the alternatives.
     else if(related===name && simple(p.kind)===tail) rank=0
     else if(name===q || name.replaceAll(" ","")===compact){
       literal.push(p)
       rank=primary?-.1:sourceLandmark(p)&&p.kind!=="道路"?-.05:0
     }
     else if(nearKind) rank=p.kind===nearKind || item.shoreKind===nearKind ? .05 : 1
     else if(name===term) rank=.15
     // A fragment such as 石垣島 in 石垣島空港 is not a complete name.
     else if(primary && (name.includes(term)||item.aliases.split(" ").includes(term)))rank=.3
     else if(name.startsWith(q)) rank=1
     else if(name.includes(q)) rank=2
     else if(item.aliases.includes(q)) rank=2.2
     else rank=3
     if(p.ref) rank+=.25
     else if(p.kind==="バス停" && !q.includes("ばす") && name!==q)rank+=.5
   }
   result.push({p,rank,d:distance(origin,p)})
 }
 // During a slow or failed optional download, do not suggest a different
 // island, tenant or branch for a known, unambiguous destination spelling.
 if((preferred && !found) || (branch?.complete && !outlets.length))return []
 for(const p of outlets){
   // Two shops already have a co-located full spelling in the second
   // index. Keep that point at its original position. A bike rack with
   // an identical name is a separate destination and stays in the list.
   const label=simple(p.name+branchCaption(p)).replaceAll(" ","")
   const same=result.find(r=>r.p.kind===p.kind &&
     simple(r.p.name).replaceAll(" ","")===label && distance(p,r.p)<2)
   if(same){
     if(branch?.complete)same.rank=-.12
     continue
   }
   result.push({p,rank:branch?.complete?-.12:.05,d:distance(origin,p)})
 }
 // A traveller typing the full hotel name should see the hotel
 // before its same-name bus stop, even if the map is closer to the stop.
 // Keep all alternatives. Mode-specific queries retain their own order.
 if(!preferred && !branch && literal.length>1){
   const stay=lodgingCentre(literal)
   const row=stay && result.find(r=>r.p===stay)
   if(row && row.rank===0)row.rank=-.01
 }
 result.sort((a,b)=>a.rank-b.rank||a.d-b.d)
 // An exact place (e.g. おもろまち station) is a better first result
 // than the first one of several districts for the unnumbered query.
 let exact=0
 if (addresses.length && !/[0-9]/.test(q) && !queryKind) {
   while (exact<3 && result[exact]?.rank<=0)exact++
 }
 return [...result.slice(0,exact).map(r=>r.p),...addresses,...result.slice(exact,limit-addresses.length).map(r=>r.p)].slice(0,limit)
}
