import type {RoutePart} from "./route-access.ts"
import type {RoadSlice} from "./road-review.ts"
import type {ReachDisplay} from "./reach.ts"
import type {Coord,Route} from "./foot.ts"
import type {Point} from "./explore.ts"
import type {Match} from "./catalog.ts"

export type StopMarks = { point: Point; depart: Point }
export type DisplayRoute={stopover?:StopMarks;parking?:{point:Point;around:boolean;back?:boolean};preview?:RoutePart;section?:RoadSlice;legs:Route[], colors?:string[], focus?:Coord, from:Point, to:Point}
export type MapState={
   region:number
   selected:number
   results:Match[]
   metric:number
   saved:Set<string>
   target?:Point
   picking:boolean
   campus:boolean
   reach?:ReachDisplay
   journey?:DisplayRoute
}
export type Action="results"|"keep"|"school"|"region"|"target"|"journey"|"pick"|"focus"|"campus"|"reach"|"section"
export type Events={road:(p:Coord&{distance:number})=>void;reachError:()=>void;school:(i:number)=>void,point:(point:Point)=>void,center:(point:Point)=>void,ready:()=>void,fail:()=>void}
export const limits = [
  [35, 67],[60, 150],[0, 1.7],[0, 400],[20, 50],[0,60]
]
export const colors = ["#3164d9", "#069ac1", "#00947d", "#eb8717", "#e63e65"]
export const colorsFor=(metric:number)=>metric===5?["#00856b","#37ae77","#eab331","#df712e","#ce435b"]:colors
export const slopePalette={flat:"#1762de",up:"#e45123",down:"#067c66",missing:"#687686",transit:"#7a48b0"}
export function areaOf(p:Coord) {
 if(p.lat>25.76&&p.lat<27.73&&p.lon>127.08&&p.lon<128.49)return 0
 if(p.lon>126.50&&p.lon<126.99&&p.lat>26.20&&p.lat<26.49)return 1
 if(p.lon>124.99&&p.lon<125.65&&p.lat>24.59&&p.lat<25.06)return 2
 if(p.lon>123.40&&p.lon<124.55&&p.lat>24.00&&p.lat<24.75)return 3
 return -1
}
