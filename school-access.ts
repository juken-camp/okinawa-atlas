import {separation} from "./commute.ts"
import {steps,type Coord,type Network} from "./foot.ts"
import rail from "./rail.json" with {type:"json"}
import landmarks from "./map-places.ts"
import type {Point} from "./explore.ts"

export type AccessPoint=Point&{length:number;gaps:[number,number];stairs:boolean}
export const accessLimit=3000

export type StopRecord=[id:string,name:string,lon:number,lat:number,operator:string,lines:string[]]
export type PlaceRecord=[string,number,number,string]
const label=(p:Point)=>p.kind+":"+p.name.normalize("NFKC").replace(/\s/g,"").replace(/駅$/,"")
// Matched bilingual OSM stop pair and the P11 name at the same park.
const japaneseNames:Record<string,string>={
 "Tonoshori Elementary School":"登野城小学校前",
 "Maezato Park":"真栄里公園",
}
export function listedStops(places:PlaceRecord[],references:StopRecord[]){
 const stations:Point[]=rail.stops.map(([name,,lon,lat])=>({name:String(name),lon:Number(lon),lat:Number(lat),kind:"駅"}))
 const current:Point[]=[
   ...landmarks.filter(p=>p[3]==="bus").map(([name,lon,lat])=>({name:String(name),lon:Number(lon),lat:Number(lat),kind:"バス停"})),
   ...places.filter(p=>p[3]==="バス停").map(([name,lon,lat,kind])=>({name:japaneseNames[name]??name,lon,lat,kind}))
 ]
 // A reference is a historical location, never evidence of current service.
 // Do not insert it again when OSM already has either side of this stop.
 const buckets=new Map<string,Point[]>()
 for(const p of current){
   const key=label(p)
   const group=buckets.get(key)??[]
   group.push(p)
   buckets.set(key,group)
 }
 const extra:Point[]=[]
 for(const [ref,name,lon,lat] of references){
    const p={name,lon,lat,kind:"バス停",ref}
    if(buckets.get(label(p))?.some(other=>separation(p,other)<350))continue
    extra.push(p)
 }
 return [...stations,...current,...extra]
}

// OSM includes the same station with and without 駅 and several platforms
// for each stop. Keep both sides of a road until we know the walking cost.
export function accessFromStops(net:Network,school:Coord,stops:Point[],noSteps=false){
  const best:AccessPoint[]=[],seen=new Set<string>()
  const candidates=stops
    .filter(p=>p.kind==="駅"||p.kind==="バス停")
    .map(p=>({p,near:separation(p,school)}))
    .filter(o=>o.near<=accessLimit+300)
    .sort((a,b)=>a.near-b.near)
  const counts={"駅":2,"バス停":4} as Record<string,number>
  const worst:Record<string,number>={}
  for(const {p,near} of candidates){
    // A pedestrian route can be directed. Always search towards school.
    if(near>(worst[p.kind]??accessLimit)+310)continue
    const key=label(p)+"|"+p.lon+","+p.lat
    if(seen.has(key))continue
    seen.add(key)
    const leg=net.routes(p,[{lon:school.lon,lat:school.lat,campus:school.campus??true}],noSteps,accessLimit)[0]
    if(!leg||leg.length>accessLimit||leg.gaps[0]>100)continue
    const at=best.findIndex(other=>label(other)===label(p))
    if(at>=0){
      if(best[at].length<=leg.length)continue
      best.splice(at,1)
    }
    best.push({...p,length:leg.length,gaps:[Math.round(leg.gaps[0]),Math.round(leg.gaps[1])],stairs:!!leg.flags?.some(f=>f&steps)})
    best.sort((a,b)=>a.length-b.length)
    const rows=best.filter(o=>o.kind===p.kind)
    if(rows.length>counts[p.kind])best.splice(best.indexOf(rows.pop()!),1)
    if(rows.length===counts[p.kind])worst[p.kind]=rows.at(-1)!.length
  }
  return best
}
