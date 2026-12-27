import {steps,structure,crossing,crossingNode,signalNode, type Coord,type Route} from "./foot.ts"
import {slopePalette} from "./map-state.ts"

export const walkingTime=(m:number,pace:number)=>Math.ceil(m/pace)
export const meters=(m:number)=>m<1000?Math.round(m)+" m":(m/1000).toFixed(m>=10_000?1:2)+" km"
export const separation=(a:Coord,b:Coord)=>Math.hypot((a.lon-b.lon)*111320*Math.cos((a.lat+b.lat)*Math.PI/360),(a.lat-b.lat)*110800)
export const cutOff=12000
export type Summary={length:number;gaps:[number,number];ascent:number|null;descent:number|null;uphill:number;flights:number;structures:number;signals:number;crossings:number;missing:number;known:boolean}
type GradePoint=Coord&{distance:number;metres:number|null;grade:number|null}
function mix(a:number,b:number,t:number){return a+(b-a)*t}
function bisect(distances:number[],value:number){
 let a=0,b=distances.length-1
 while(a<b-1){
   const k=(a+b)>>>1
   if(distances[k]<value)a=k;else b=k
 }
 return a
}
// GSI's grid represents ground, not a bridge deck or tunnel. Sample by
// distance instead of summing vertex noise, and split at every missing link.
export function profile(leg:Route){
 const {path,length,flags=[],elevation=[]}=leg
 const distances=[0],groups=[0]
 let crossings=0,signals=0,flights=0,structures=0,lastCross=-100,lastSignal=-100,missing=0,uphill=0
 let lastSteps=-100,lastStructure=-100
 const missingEdges:boolean[]=[]
 for(let i=1;i<path.length;i++)distances.push(distances[i-1]+separation(path[i-1],path[i]))
 const total=distances.at(-1)!
 const scale=total?length/total:1
 for(let i=1;i<path.length;i++){
   const n=i-1,bits=flags[n]||0
   const start=distances[n],end=distances[i]*=scale
   if(bits&steps&&end-start>.05){
     if(start-lastSteps>5)flights++
     lastSteps=end
   }
   if(bits&structure&&end-start>.05){
     if(start-lastStructure>5)structures++
     lastStructure=end
   }
   if(bits&(crossing|crossingNode)){
      if(end-lastCross>22)crossings++
      lastCross=end
   }
   if(bits&signalNode){
      if(end-lastSignal>22)signals++
      lastSignal=end
   }
   const unknown=!!(bits&structure)||elevation[i]==null||elevation[n]==null
   missingEdges.push(unknown)
   if(unknown)missing+=end-start
   groups.push(groups[n]+(unknown?1:0))
 }
 function sample(d:number):GradePoint{
    const distance=Math.max(0,Math.min(length,d))
    const idx=bisect(distances,distance)
    const span=distances[idx+1]-distances[idx]
    const t=span?Math.min(1,Math.max(0,(distance-distances[idx])/span)):0
    const a=path[idx],b=path[idx+1]??a
    return {lon:mix(a.lon,b.lon,t),lat:mix(a.lat,b.lat,t),distance,grade:null,
      metres:missingEdges[idx]||elevation[idx]==null||elevation[idx+1]==null?null:mix(elevation[idx]!,elevation[idx+1]!,t)}
 }
 const samples:GradePoint[]=[]
 const count=Math.max(1,Math.ceil(length/20))
 let gain=0,loss=0,good=0
 const segments:{start:number;end:number;grade:number|null}[]=[]
 for(let i=0;i<=count;i++){
   const p=sample(length*i/count),prev=samples.at(-1)
   const left=sample(p.distance-25),right=sample(p.distance+25)
   const same=(x:number,y:number)=>groups[bisect(distances,x)]===groups[bisect(distances,y)]
   if(left.metres!=null&&right.metres!=null&&right.distance-left.distance>=10&&same(left.distance,right.distance)){
      p.grade=(right.metres-left.metres)/(right.distance-left.distance)*100
   }
   if(prev){
      const valid=p.metres!=null&&prev.metres!=null&&same(prev.distance,p.distance)
      if(valid){
        const dh=p.metres!-prev.metres!
        gain+=Math.max(dh,0)
        loss+=Math.max(-dh,0)
        good++
      }
      const grade=valid&&p.grade!=null&&prev.grade!=null?(p.grade+prev.grade)/2:null
      if(grade!=null&&grade>=5)uphill+=p.distance-prev.distance
      segments.push({start:prev.distance,end:p.distance,grade})
   }
   samples.push(p)
 }
 const known=missing<.5&&good===count&&length>=10
 const summary:Summary={length,gaps:leg.gaps,ascent:known?Math.round(gain):null,descent:known?Math.round(loss):null,uphill:Math.round(uphill),flights,signals,crossings,structures,missing:Math.round(missing),known}
 const colors=missingEdges.map((unknown,i)=>{
   if(unknown)return slopePalette.missing
   const d=(distances[i]+distances[i+1])/2
   const g=segments[Math.floor(d/(length||1)*count)]?.grade
   return g==null?slopePalette.missing:g>=5?slopePalette.up:g<=-5?slopePalette.down:slopePalette.flat
 })
 return {summary,samples,segments,colors,distances}
}
