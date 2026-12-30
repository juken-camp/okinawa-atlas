import {readRoadIndex,type RoadIndex,type RoadNote} from "./walk-info.ts"
import type {WalkingArea} from "./reach.ts"
import {listedStops,accessFromStops,type AccessPoint} from "./school-access.ts"
import type {Point} from "./explore.ts"
import {Network,type Coord,type Route} from "./foot.ts"
import {direct,railway,type Trip,type Line} from "./transit.ts"
import {busCalendar,type BusCheck} from "./bus-days.ts"
import {profile,cutOff,type Summary} from "./commute.ts"
import {routeEstimates,type NearbyRequest,type NearbyValue} from "./nearby.ts"
type Input={ticket:number; area:number; from:Coord;noSteps:boolean;pace:number}&(NearbyRequest|{mode:"guide";refs:number[]}|{mode:"access"}|{mode:"reach"}|{mode:"batch";targets:Coord[]}|{mode:"walk"|"bus"|"rail"|"car";to:Coord;busDay?:string})
export type RequestData=Input extends infer I?I extends Input?Omit<I,"ticket">:never:never
export type Results={ticket:number;nearby?:NearbyValue[];guide?:RoadNote[];reach?:WalkingArea|null;access?:AccessPoint[];route?:Route|null;trips?:Trip[];busCheck?:BusCheck;summaries?:(Summary|null)[];error?:boolean}
let cache:{area:number;motor:boolean;loaded:Promise<Network>}|undefined
let buses:Promise<Line[]>|undefined
let stops:Promise<Point[]>|undefined
const guides=new WeakMap<Network,Promise<RoadIndex>>()
const published=busCalendar(name=>load(name).then(r=>r.json()))
const mapLines=()=>buses??=load("bus").then(r=>r.json())
async function load(name:string) {
 const url=new URL(name+".bin",self.location.href.replace(/assets\/[^/]*$/,""))
 const res=await fetch(url)
 if(!res.ok||!res.body)throw Error("missing graph")
 return new Response(res.body.pipeThrough(new DecompressionStream("gzip")))
}
async function network(area:number,motor:boolean){
 if(motor)return new Network(await (await load("car-"+area)).arrayBuffer(),"car")
 const [data,dem]=await Promise.all([
   load("walk-"+area).then(r=>r.arrayBuffer()),
   load("elevation-"+area).then(r=>r.arrayBuffer()).catch(()=>null),
 ])
 const net=new Network(data)
 if(dem)net.setElevation(dem)
 return net
}
self.onmessage=async ({data}:{data:Input})=>{
 const {area,ticket,from,noSteps,pace}=data
 const reply=(result:Omit<Results,"ticket">)=>self.postMessage({...result,ticket})
 try{
   // Keep at most one large graph. Car requests never fall back to footpaths.
   const motor=data.mode==="car"||data.mode==="nearby"&&data.motor
   if(!cache||cache.area!==area||cache.motor!==motor)cache={area,motor,loaded:network(area,motor)}
   const net=await cache.loaded
   if(data.mode==="nearby")reply({nearby:routeEstimates(net,from,data.targets,data.motor,data.reverse,noSteps)})
   else if(data.mode==="car")reply({route:net.route(from,data.to,false)})
   else if(data.mode==="guide"){
     // Optional information has its own retry path. The route, profile and
     // directions remain usable even if a separate metadata tile is missing.
     try{
       if(!guides.has(net))guides.set(net,load("walk-info-"+area).then(r=>r.arrayBuffer()).then(b=>readRoadIndex(b,net)))
       const index=await guides.get(net)!
       reply({guide:index(data.refs)})
     }catch{guides.delete(net);reply({error:true})}
   }else if(data.mode==="reach"){
     const reach=net.walkingArea(from,noSteps)
     self.postMessage({ticket,reach},{transfer:reach?[reach.segments.buffer]:[]})
   }else if(data.mode==="access"){
     stops??=Promise.all([load("places").then(r=>r.json()),load("p11-22").then(r=>r.json())]).then(([places,ref])=>listedStops(places,ref))
     reply({access:accessFromStops(net,from,await stops,noSteps)})
   }else if(data.mode==="batch"){
     const routes=net.routes(from,data.targets,noSteps,cutOff)
     reply({summaries:routes.map(r=>r?profile(r).summary:null)})
   }else if(data.mode==="rail"){
     const rail=railway(net,from,data.to,pace,noSteps)
     reply({trips:rail?[rail]:[]})
   }else if(data.mode==="bus"){
     if(data.busDay!==undefined){
       // Independent sources. An optional feed outage must not remove the
       // existing map choices. The OSM route file covers areas 0 and 1 only.
       const [{check,lines},reference]=await Promise.all([
         published(area,data.busDay),
         area<2?mapLines().catch(()=>{buses=undefined;return undefined}):[],
       ])
       const verified=direct(lines,net,from,data.to,noSteps)
       const map=direct(reference??[],net,from,data.to,noSteps)
       reply({busCheck:{...check,mapMissing:!reference},trips:[...verified,...map]})
     }else reply({trips:direct(await mapLines(),net,from,data.to,noSteps)})
   }else reply({route:net.route(from,data.to,noSteps)})
 }catch{
   if(cache?.area===area&&cache.motor===(data.mode==="car"||data.mode==="nearby"&&data.motor))cache=undefined
   buses=undefined
   stops=undefined
   reply({error:true})
 }
}
