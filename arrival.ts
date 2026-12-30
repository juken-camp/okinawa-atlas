import {walkingTime} from "./commute.ts"
import type {Trip} from "./transit.ts"

export type Goal = {time:string,early:number,boarding:number}
export type Service = {depart:string,arrive:string}
export type ClockState = {
  there:Goal,back:Goal,open:boolean,services:Map<string,Service>
}
export function createClock():ClockState {
 const goal=():Goal=>({time:"",early:10,boarding:5})
 return {there:goal(),back:goal(),open:false,services:new Map()}
}
export function serviceKey(t:Trip){
 // Never reuse entered times on a different service, direction or stop pair.
 const published=t.service?[t.service.key,t.service.pattern,t.service.day]:[]
 return JSON.stringify([t.kind,t.line,t.board,t.exit,t.legs[1].path[0],t.legs[1].path.at(-1),...published])
}
export function resetBusTimes(clock:ClockState){
 // All entries use serviceKey. A bus date change must leave manually
 // entered rail times, walking targets and other settings intact.
 for(const key of clock.services.keys())if(JSON.parse(key)[0]==="bus")clock.services.delete(key)
}

const day=1440
export function minuteOfDay(time:string):number|null{
 const match=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(time)
 return match?Number(match[1])*60+Number(match[2]):null
}
export function clockText(minute:number){
 const offset=Math.floor(minute/day)
 const m=minute-offset*day
 const hhmm=String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0")
 return (offset===0?"":offset===-1?"前日 ":offset===1?"翌日 ":Math.abs(offset)+(offset<0?"日前 ":"日後 "))+hhmm
}

// Times are relative to the date of the desired arrival. These calculations
// never create a scheduled service and never guess a bus travel time.
export function walkClock(goal:Goal,length:number,pace:number){
 const target=minuteOfDay(goal.time)
 if(target==null)return null
 const walk=walkingTime(length,pace)
 const end=target-goal.early
 return {start:end-walk,end,target,walk}
}
export function travelClock(goal:Goal,t:Trip,pace:number,service?:Service){
 const target=minuteOfDay(goal.time)
 if(target==null)return null
 const first=walkingTime(t.legs[0].length,pace)
 const last=walkingTime(t.legs[2].length,pace)
 const arriveBy=target-goal.early-last
 const boardBy=t.fare?arriveBy-t.fare[1]:undefined
 const common={first,last,arriveBy,target,boardBy}
 const depart=minuteOfDay(service?.depart??"")
 const arrive=minuteOfDay(service?.arrive??"")
 if(depart==null&&arrive==null&&boardBy!=null){
   return {...common,kind:"estimate" as const,start:boardBy-first-goal.boarding,end:arriveBy+last}
 }
 if(depart==null||(arrive==null&&!t.fare))return {...common,kind:"incomplete" as const}
 const minutes=arrive==null?t.fare![1]:(arrive-depart+day)%day
 if(minutes<1||minutes>360)return {...common,kind:"invalid" as const}
 // Use the service ending nearest to the target, even around midnight.
 const naturalEnd=depart+minutes+last
 const adjustment=Math.round((target-naturalEnd)/day)*day
 const end=naturalEnd+adjustment
 const boardAt=depart+adjustment
 return {...common,kind:"service" as const,start:boardAt-first-goal.boarding,boardAt,
     exitAt:end-last,end,minutes,slack:target-end,estimated:arrive==null}
}
