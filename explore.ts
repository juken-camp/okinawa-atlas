import type {StopRecord,PlaceRecord} from "./school-access.ts"
import {areaOf} from "./map-state.ts"
import education from "./education.json" with {type:"json"};
import addresses from "./addresses.json" with {type:"json"};

import { district, loadDistricts } from "./locality.ts";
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
let keys: string[] = [];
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
export function findPlaces(query:string,ref:Point|undefined=undefined,limit=24):Point[]{
 const q=normalize(query.trim()).replace(/(\S)ばす停$/,"$1 ばす停")
 const street=addressKey(q)
 const addresses=street.length>=2?towns.filter(t=>t.key.includes(street)).slice(0,5):[]
 const words=q.split(/\s+/).filter(Boolean)
 const result=points.flatMap((p,i)=>{
   const key=keys[i]??=normalize([p.name,p.kind,district(p)].join(" "))
   if(!words.every(w=>key.includes(w)))return []
   const label=normalize(p.name)
   return [{p,rank:q?(label===q?0:label.startsWith(q)?1:label.includes(q)?2:3):0,d:distance(ref??center,p)}]
 })
 if(q){
   for(const p of extraStops){
     const label=normalize(p.name)
     if(!words.every(w=>label.includes(w)||normalize(p.kind).includes(w)||normalize(district(p)||"").includes(w)))continue
     result.push({p,rank:label===q?.25:label.startsWith(q)?1.25:label.includes(q)?2.25:3.25,d:distance(ref??center,p)})
   }
 }
 result.sort((a,b)=>a.rank-b.rank||a.d-b.d)
 return [...addresses,...result.slice(0,limit-addresses.length).map(r=>r.p)]
}
