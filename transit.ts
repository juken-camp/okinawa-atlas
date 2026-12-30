import type { Network, Coord, Route } from "./foot.ts";
import rail from "./rail.json" with {type:"json"}
import {separation,walkingTime} from "./commute.ts"
import {stationAccess} from "./passenger-access.ts"
import type {BusService} from "./bus-days.ts"
// GTFS only: 1 forbids boarding, 2 forbids alighting. The four-column
// OSM records do not carry any information about these restrictions.
export type Stop=[string,number,number,number,(1|2)?]
export type Line={line:string,path:[number,number][],stops:Stop[],service?:BusService}
export type Trip={
 kind:"bus"|"rail"; line:string; board:string; exit:string
 stops:string[]; stopProgress?:{name:string;distance:number;restriction?:1|2}[]; legs:[Route,Route,Route];
 service?:BusService
 station?:string;fare?:number[]; // adult, standard minutes, student 1 month, student 3 months
}
const coord=(s:Stop)=>({lon:s[2],lat:s[3]})
const railLine=rail as unknown as Omit<Line,"line">&{slugs:string[],fares:(number[]|null)[][]}
function ride(path:Coord[]):Route{
 const length=path.reduce((n,p,i)=>i?n+separation(p,path[i-1]):0,0)
 return {length,path,gaps:[0,0]}
}
export function railway(net:Network,from:Coord,to:Coord,pace=80,noSteps=false):Trip|null{
 const stations=railLine.stops
 const nearby=(p:Coord)=>stations.map((s,i)=>({i,s,d:separation(p,coord(s))})).filter(a=>a.d<=1550).sort((a,b)=>a.d-b.d).slice(0,4)
 const board=nearby(from),exit=nearby(to)
 if(!board.length||!exit.length)return null
 // Keep fares and the ride on the track. A walk may end at a documented
 // station entrance. Don't draw or time an imaginary leg to the platform.
 const entrance=(s:Stop)=>stationAccess(s[0])??coord(s)
 const first=net.routes(from,board.map(a=>entrance(a.s)),noSteps,2000)
 const last=exit.map(a=>net.route(entrance(a.s),to,noSteps))
 let best=Infinity,result:Trip|null=null
 for(const [i,a] of board.entries())for(const [j,b] of exit.entries()){
    const f=a.d===0?ride([coord(a.s)]):first[i],l=b.d===0?ride([coord(b.s)]):last[j],fare=railLine.fares[a.i][b.i]
    if(!f||!l||!fare||f.gaps[1]>100||l.gaps[0]>100||l.length>2000)continue
    const score=walkingTime(f.length,pace)+walkingTime(l.length,pace)+fare[1]+(f.length+l.length)/100000
    if(score>=best)continue
    const up=b.i>a.i
    const [x,y]=up?[a,b]:[b,a]
    const polyline=railLine.path.slice(x.s[1],y.s[1]+1).map(([lon,lat])=>({lon,lat}))
    const via=stations.slice(x.i+1,y.i).map(s=>s[0])
    result={kind:"rail",line:"ゆいレール "+(up?"てだこ浦西":"那覇空港")+"方面",board:a.s[0],exit:b.s[0],stops:up?via:via.reverse(),fare,station:railLine.slugs[a.i],legs:[f,ride(up?polyline:polyline.reverse()),l]}
    best=score
 }
 return result
}
// Continuous OSM route sections or one published, directed GTFS pattern.
// Report candidate lines, not a timetable or an assurance a service operates.
export function direct(lines:Line[],net:Network,from:Coord,to:Coord,noSteps=false):Trip[]{
 const options:{cost:number;r:Line;a:Stop;b:Stop}[]=[]
 for(const r of lines){
    const ends=r.stops.filter(b=>b[4]!==2&&separation(to,coord(b))<=850)
    if(!ends.length)continue
    for(const a of r.stops){
      if(a[4]===1)continue
      const start=separation(from,coord(a))
      if(start>850)continue
      for(const b of ends){
        const length=separation(coord(a),coord(b))
        if(a[1]>=b[1]||a[0]===b[0]||length<400)continue
        options.push({cost:start+separation(to,coord(b))+length/6,r,a,b})
      }
    }
 }
 const order=options.sort((a,b)=>a.cost-b.cost)
 const candidates:typeof order=[]
 const lineCount=new Map<string,number>()
 for(const pair of order){
   const lineId=pair.r.service?.key??pair.r.line
   const times=lineCount.get(lineId)??0
   if(times>=4)continue
   candidates.push(pair);lineCount.set(lineId,times+1)
   if(candidates.length>=60)break
 }
 if(!candidates.length)return []
 const key=(s:Stop)=>s[2]+","+s[3]
 const start=new Map(candidates.map(({a})=>[key(a),a]))
 const walks=net.routes(from,Array.from(start.values(),coord),noSteps,1250)
 const first=new Map(Array.from(start.keys(),(k,i)=>[k,walks[i]]))
 const last=new Map<string,Route|null>()
 const hits:{trip:Trip;cost:number}[]=[]
 for(const {r,a,b} of candidates){
   const f=first.get(key(a))
   if(!f||f.gaps[1]>50)continue
   const id=key(b)
   if(!last.has(id))last.set(id,net.route(coord(b),to,noSteps))
   const l=last.get(id)
   if(!l||l.length>1250||l.gaps[0]>50)continue
   const segment=ride(r.path.slice(a[1],b[1]+1).map(([lon,lat])=>({lon,lat})))
   if(segment.length>separation(coord(a),coord(b))*3)continue
   // Match each intermediate stop to its actual vertex in this direction.
   // A repeated name can occur twice on a loop, so do not look it up by name.
   const via=r.stops.filter(s=>a[1]<s[1]&&s[1]<b[1])
   const cumulative=[0]
   for(let i=1;i<segment.path.length;i++)
     cumulative.push(cumulative[i-1]+separation(segment.path[i-1],segment.path[i]))
   const stopProgress=via.map(s=>({name:s[0],distance:cumulative[s[1]-a[1]],...(s[4]?{restriction:s[4]}:{})}))
   hits.push({cost:f.length+l.length+segment.length/5,trip:{kind:"bus",line:r.line,board:a[0],exit:b[0],stops:via.map(s=>s[0]),stopProgress,legs:[f,segment,l],...(r.service?{service:r.service}:{})}})
 }
 const seen=new Set<string>()
 return hits.sort((a,b)=>a.cost-b.cost).flatMap(({trip})=>{
   const k=trip.service?.key??trip.line.replace(/[ (（].*$/,"")
   if(seen.has(k))return []
   seen.add(k);return [trip]
 }).slice(0,4)
}
