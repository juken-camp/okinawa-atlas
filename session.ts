import {decodeBook} from "./place-book.ts"
import {catalog} from "./catalog.ts"
import {coursesById,maxCompare} from "./school-view.ts"
import {type Point} from "./explore.ts"
import {areaOf} from "./map-state.ts"
import type {RequestData,Results} from "./foot.worker.ts"

export const keys={saved:"atlas.saved.v1",home:"atlas.home.v1",compare:"atlas.compare.v1",notes:"atlas.notes.v1",places:"atlas.places.v1"}
export function store(key:string,value:unknown){
 try{
  if(value==null)localStorage.removeItem(key)
  else localStorage.setItem(key,JSON.stringify(value))
  return true
 }catch{return false}
}
function read(key:string){
 try{return JSON.parse(localStorage.getItem(key)??"null")}catch{return null}
}
export const savedPlaces=()=>decodeBook(read(keys.places))
export function savedSchools(){
 const data=read(keys.saved)
 return new Set(catalog.map(s=>s.short).filter(n=>Array.isArray(data)&&data.includes(n)))
}
export function myHome():Point|undefined{
 const p=read(keys.home)
 if(typeof p?.lat==="number"&&typeof p?.lon==="number"&&areaOf(p)>=0)return {lat:p.lat,lon:p.lon,kind:"自宅",name:"自宅"}
}
export function readNotes(){
 const data=read(keys.notes)
 const notes:Record<string,string>={}
 for(const {slug} of catalog)if(typeof data?.[slug]==="string")notes[slug]=data[slug].slice(0,800)
 return notes
}
export function filterCompare(ids:unknown){
 return Array.isArray(ids)?[...new Set(ids.filter((k):k is string=>typeof k==="string"&&coursesById.has(k)))].slice(0,maxCompare):[]
}
export function readCompare(){return filterCompare(read(keys.compare))}
export function shareUrl(ids:string[]){
 return new URL("./#compare/"+filterCompare(ids).join(","),document.baseURI).href
}
let worker:Worker|undefined, ticket=0
const tasks=new Map<number,(data:Results)=>void>()
export function disposeWorker(){
 worker?.terminate()
 worker=undefined
 for(const [key,fn] of tasks)fn({ticket:key,error:true})
 tasks.clear()
}
export function request(input:RequestData):Promise<Results>{
 try{
   if(!worker){
     worker=new Worker(new URL("./foot.worker.ts",import.meta.url),{type:"module"})
     worker.onmessage=({data}:{data:Results})=>{tasks.get(data.ticket)?.(data);tasks.delete(data.ticket)}
     worker.onerror=disposeWorker
     worker.onmessageerror=disposeWorker
   }
   const id=++ticket
   return new Promise(resolve=>{
     tasks.set(id,resolve)
     worker!.postMessage({...input,ticket:id})
   })
 }catch{return Promise.resolve({ticket:++ticket,error:true})}
}
