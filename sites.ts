import data from "./school-sites.json" with {type:"json"}
import type {School} from "./catalog.ts"
import type {Coord} from "./foot.ts"

type Gate = {node:number;at:number;label:string}
export type Site = {way:number;kind:string;ring:number[][];gates:Gate[]}
const sites:Record<string,Site> = data
export const siteOf=(school:Pick<School,"short">|undefined):Site|undefined=>school?sites[school.short]:undefined
export function entries(site?:Site){
 return (site?.gates??[]).map((g,i)=>{
    const [lon,lat]=site!.ring[g.at]
    return {...g,lon,lat,code:String.fromCharCode(65+i)}
 })
}
export const siteTitle=(site?:Site)=>site?.kind==="建物"?"代表点の建物":site?.kind==="旧校地"?"旧伊良部高校の敷地":site?.kind??"学校の代表点"

// Sample along long mapped edges before projecting onto the terrain.
const samples=new WeakMap<Site,Coord[]>()
export function outline(site:Site):Coord[]{
 const cached=samples.get(site)
 if(cached)return cached
 const boundary:Coord[]=[]
 site.ring.forEach(([lon,lat],i)=>{
    const [x,y]=site.ring[(i+1)%site.ring.length]
    const count=Math.ceil(Math.hypot((x-lon)*100000,(y-lat)*111320)/12)
    for(let j=0;j<count;j++)boundary.push({lon:lon+(x-lon)*j/count,lat:lat+(y-lat)*j/count})
 })
 samples.set(site,boundary)
 return boundary
}
