import {busGuide} from "./bus-guide.ts"
import type {AccessPoint} from "./school-access.ts"
import type {School} from "./catalog.ts"
import {safe} from "./catalog.ts"
import {meters,walkEstimate} from "./commute.ts"
import {icon,external} from "./ui.ts"
import {sources} from "./sources.ts"

export const accessCredit=()=>`国土交通省「${external(sources.stops,"国土数値情報 バス停留所（2022年度）")}」（${external(sources.cc,"CC BY 4.0")}）を加工。徒歩道路・その他の候補は © OpenStreetMap contributors。`
const label=(p:AccessPoint)=>p.kind==="駅"?"駅":"バス停"
const info=(p:AccessPoint)=>`道路上 ${meters(p.length)}${p.stairs?" ・ 階段あり":""}`
const time=(p:AccessPoint,pace:number)=>walkEstimate(p.length,pace)
const gap=(p:AccessPoint)=>`道路までの区間は別　${label(p)}側 ${meters(p.gaps[0])}・学校側 ${meters(p.gaps[1])}`
function legend(pace:number,adjusted:boolean,noSteps:boolean){
 return `分速${pace}m${noSteps?"、階段を避ける設定":""}で、各地点から${adjusted?"学校側の指定点":"学校の代表点"}までの道路上の時間順です。敷地内の移動や信号待ちは含みません。`
}
const dated="「2022年度」は当時の資料に基づく停留所です。移転・廃止や乗り場の違いがあるため、最新の路線と時刻は事業者にご確認ください。"

export function accessRows(rows:AccessPoint[],pace:number,adjusted:boolean,noSteps:boolean,s:School){
 if(!rows.length)return '<p class="hint">この条件では、道路上で3km以内の駅・バス停が見つかりませんでした。出発地を指定して個別に調べられます。</p>'
 return `<p class="hint">${legend(pace,adjusted,noSteps)}</p>
 ${rows.some(p=>p.ref)?`<p class="access-note">${dated}</p>`:""}
 ${rows.map((p,i)=>`<button class="near-line" data-act="near" data-id="${i}" data-stop="${safe(p.name)}">
 <span class="near-kind">${icon(p.kind==="駅"?"rail":"bus",18)}${label(p)}</span>
 <span class="near-name"><b>${safe(p.name)}</b> ${p.ref?'<span class="year-ref">2022年度</span>':""}<small>${info(p)}</small></span>
 <strong>${time(p,pace)}</strong>${icon("right",16)}
 <small class="access-gap">${gap(p)}</small></button>`).join("")}
 ${busGuide(s)}
 <small class="access-credit">駅は2か所、バス停は4か所まで表示。同じ名前の乗り場は道路上で近い側を例示しています。${rows.some(p=>p.ref)?accessCredit():""}</small>`
}

// Render the same edition and caveats on the no-JavaScript school page.
export function accessHtml(s:School,rows:AccessPoint[]){
 if(!rows.length)return ""
 return `<section><h2>${safe(s.name)}の近くの駅・バス停から歩く</h2><p>${legend(80,false,false)}</p>
 <ul>${rows.map(p=>`<li>${safe(p.name)}（${label(p)}${p.ref?"・2022年度":""}）から徒歩${time(p,80)}　${info(p)}。${gap(p)}</li>`).join("")}</ul>
 ${rows.some(p=>p.ref)?`<p>${dated}</p>`:""}<small>${accessCredit()}</small></section>`
}
