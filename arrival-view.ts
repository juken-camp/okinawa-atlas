import {createClock, walkClock, travelClock, clockText, minuteOfDay, serviceKey, type Goal} from "./arrival.ts"
import {icon,options} from "./ui.ts"
import {safe} from "./catalog.ts"
import type {Planner} from "./route-view.ts"

const minutePicker=(key:string,label:string,value:number)=>
 `<label>${label}<select data-time="${key}">${options([0,3,5,10,15,20,25,30,40,45,60].map(i=>[String(i),i+"分"] as const),String(value))}</select></label>`
const timeInput=(key:string,label:string,time:string)=>
 `<label>${label}<input type="time" data-time="${key}" step="60" autocomplete="off" value="${safe(time)}"></label>`

function report(plan:Planner){
 const {clock,reverse,walk,mode,pace}=plan
 const g=reverse?clock.back:clock.there
 const empty={summary:"",html:""}
 if(minuteOfDay(g.time)==null)return empty
 const trip=plan.trips[plan.tripIndex]
 const point=(k:string,t:number)=>`<div><small>${k}</small><b>${clockText(t)}</b></div>`
 const hint=(t:string)=>`<p class="hint">${t}</p>`
 const startLabel=(t:number)=>clockText(t)+" 出発"
 if(mode==="walk"&&walk){
   const w=walkClock(g,walk.length,pace)!
   return {summary:startLabel(w.start),html:`<div class="clock-line">${point(plan.via?"駐車場を出る目安":"出発の目安",w.start)}${icon("right",18)}${point("到着の目安",w.end)}</div>
    ${hint(`徒歩${w.walk}分。信号待ち、道路までの移動や${reverse?"目的地付近":"校内"}の移動を見込んで余裕を調整してください。`)}`}
 }
 if(!trip)return empty
 const r=travelClock(g,trip,pace,clock.services.get(serviceKey(trip)))!
 const board=trip.kind==="bus"?"バス":"列車"
 const by=`<p class="by-stop">${safe(trip.exit)}に <b>${clockText(r.arriveBy)}</b> までに着く便を確認</p>`
 const target=r.boardBy==null?by:`<p class="by-stop"><b>${clockText(r.boardBy)}</b> までに ${safe(trip.board)} を発車する${board}を探してください。</p>`
 if(r.kind==="incomplete")return {summary:"乗車時刻を確認",html:target+hint(`降りた後は徒歩${r.last}分。${board}の時刻を入力すると出発時刻が分かります。`)}
 if(r.kind==="invalid")return {summary:"時刻を確認",html:`<p class="warn">乗車・降車時刻を確認してください。1分〜6時間の乗車に対応しています。</p>`}
 if(r.kind==="estimate")return {summary:"概算 "+clockText(r.start),html:`<div class="clock-line">${point("出発の目安",r.start)}${icon("right",18)}${point("到着の目安",r.end)}</div>${target}
   ${hint("標準乗車時間での逆算です。時刻表と駅構内の移動は含みません。実際の発車時刻を入力して確認できます。")}`}
 const warning=r.slack<g.early
 const result=r.slack<0?`目標より${-r.slack}分遅く着きます。早い便をご確認ください。`:r.slack<g.early?`目標まで${r.slack}分。設定した余裕より${g.early-r.slack}分短くなります。`:r.slack===0?"目標の時刻に到着します。":`目標の${r.slack}分前に到着します。`
 return {summary:warning?"到着に注意":startLabel(r.start),html:`<div class="clock-line">${point("出発の目安",r.start)}${icon("right",18)}${point("到着の目安",r.end)}</div>
 <p class="${warning?"warn":"by-stop"}">${result}</p>
 ${hint(`乗る前に徒歩${r.first}分＋余裕${g.boarding}分、乗車${r.minutes}分${r.estimated?"（標準）":""}、降りてから徒歩${r.last}分。遅延や駅構内の移動も考慮してください。`)}`}
}

export function planClock(p:Planner){
 const {clock,reverse,mode}=p
 const g=reverse?clock.back:clock.there
 const trip=mode==="walk"?null:p.trips[p.tripIndex]
 const service=trip?clock.services.get(serviceKey(trip)):undefined
 const {summary,html}=report(p)
 return `<details class="time-card" ${clock.open?"open":""}>
 <summary>${icon("time",18)}${p.via?"駐車場からの出発":"出発時刻を逆算"} <b data-time-summary>${summary}</b>${icon("down",17)}</summary>
 <div class="time-body">
 ${p.via?'<p class="hint">駐車後に歩き始める時刻です。車の移動と駐車に必要な時間は別に見込んでください。</p>':""}
 <div class="clock-fields">${timeInput("time",reverse?"目的地の到着目標":"学校の到着目標",g.time)}${minutePicker("early","早めに着く余裕",g.early)}</div>
 ${trip?`<div class="clock-service">
 ${minutePicker("boarding",trip.kind==="rail"?"駅に早く着く時間":"バス停に早く着く時間",g.boarding)}
 <h4>${trip.kind==="rail"?"調べた列車の時刻を入れる（任意）":"調べたバスの時刻を入れる"}</h4>
 <p>${safe(trip.board)} → ${safe(trip.exit)}</p>
 ${trip.service?'<p class="hint">この乗り場と降り場の時刻を公式案内で調べてください。逆算の日付は到着目標を基準にします。</p>':""}
 <div class="clock-fields">${timeInput("depart","乗車時刻",service?.depart??"")}${timeInput("arrive","降車時刻",service?.arrive??"")}</div>
 ${trip.kind==="rail"?'<p class="hint">降車時刻が空欄のときは標準乗車時間で計算します。</p>':""}
 </div>`:""}
 <div data-time-result aria-live="polite">${html}</div>
 <div class="between"><small>時刻はこのタブだけで使用します</small><button class="text-link" data-act="resetClock">リセット</button></div>
 </div></details>`
}

export function updateClock(p:Planner,box:HTMLDetailsElement){
 const value=(key:string)=>box.querySelector<HTMLInputElement|HTMLSelectElement>(`[data-time="${key}"]`)?.value??""
 const goal=p.reverse?p.clock.back:p.clock.there
 goal.time=value("time")
 goal.early=Number(value("early"))
 const t=p.trips[p.tripIndex]
 if(t&&p.mode!=="walk"){
   goal.boarding=Number(value("boarding"))
   p.clock.services.set(serviceKey(t),{depart:value("depart"),arrive:value("arrive")})
 }
 const {summary,html}=report(p)
 box.querySelector<HTMLElement>("[data-time-summary]")!.textContent=summary
 box.querySelector<HTMLElement>("[data-time-result]")!.innerHTML=html
}

export function resetClock(p:Planner){
 const key=p.reverse?"back":"there"
 p.clock[key]=createClock()[key]
 const trip=p.trips[p.tripIndex]
 if(trip)p.clock.services.delete(serviceKey(trip))
 const box=document.querySelector<HTMLDetailsElement>(".time-card")
 if(box)box.outerHTML=planClock(p)
}
export function walkStart(goal:Goal,length:number,pace:number){
 const result=walkClock(goal,length,pace)
 return result?clockText(result.start):"—"
}
