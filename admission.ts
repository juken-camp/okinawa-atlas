import guide from "./selection.json" with {type:"json"}
import {safe,type Course,type School} from "./catalog.ts"
import {sources} from "./sources.ts"
import {dateJP,todayJST} from "./calendar.ts"
import {privateAdmissions,privateChecked,type PrivateDate} from "./private-admissions.ts"

type Guide={url:string,checked:string,source:string,points:string[],note?:string}
export const selection:Readonly<Record<string,Guide>>=guide

// An administrator may use distinct application pages for two tracks at
// the same school. Keep the official source tied to the selected course.
export function privateGuide(s:School,c:Course){
 const info=s.private
 return c.track==="通信制" && info?.correspondence ? info.correspondence : info
}
export function admissionUrl(s:School,c:Course){
 if(s.isPrivate)return privateGuide(s,c)?.url??s.contact.exam??s.contact.url
 return c.other ? sources.remote : selection[c.id].url
}

// This HTML is shared by the server-rendered school pages and in-app details.
export function admissionDetails(c:Course){
 const entry=selection[c.id]
 if(!entry||c.other)return ""
 const {points,note,source,checked,url}=entry
 const stamp=(source==="学校資料"?"学校公表資料を確認":"JUKEN CAMP の資料確認")+" "+checked.replaceAll("-","/")
 return `<details class="selection" data-guide="${safe(c.id)}">
 <summary>特色選抜の出願条件・選考のポイント</summary>
 <h5>2027年度　${safe(c.dept)}</h5>
 <ul>${points.map(p=>`<li>${safe(p)}</li>`).join("")}</ul>
 ${note?`<p class="review-note">${safe(note)}</p>`:""}
 <p class="hint">学校の入試資料から一部を要約しています。出願条件や提出書類の全項目は最新の募集要項で確認してください。</p>
 <a class="guide-source" href="${safe(url)}" target="_blank" rel="noopener noreferrer">学校の入試情報を開く ↗</a>
 <small>${stamp}</small></details>`
}


function privateDay(event:PrivateDate){
 if(event.alternative)return dateJP(event.day)+"・"+dateJP(event.alternative)+"のいずれか"
 const time=event.time==="12:00"?"正午":event.time?.replace(":00","時")
 return dateJP(event.day)+(time||"")
}

// Pass null for pre-rendered pages. Only the interactive view has a visitor's
// clock. A calendar date by itself says nothing about remaining places.
export function privateDetails(c:Course,now:number|null){
 const entry=privateAdmissions[c.id]
 if(c.zone!=="private"||!entry)return ""
 const {title,dates=[],points=[],sources:links=[],caution,primaryPublished}=entry
 const today=now===null?"":todayJST(now)
 const elapsed=now===null?0:dates.filter(d=>d.time
   ? now>=Date.parse(d.day+"T"+d.time+":00+09:00")
   : (d.alternative||d.day)<today).length
 const upcoming=dates.slice(elapsed)
 const past=dates.slice(0,elapsed)
 const summary=now===null||!dates.length?"":upcoming.length
   ? privateDay(upcoming[0])+"　"+upcoming[0].label
   : "掲載日程はすべて過ぎています"
 const list=(rows:PrivateDate[])=>rows.length?`<ul>${rows.map(d=>
   `<li><strong>${safe(privateDay(d))}　${safe(d.label)}</strong><br>${safe(d.detail)}</li>`).join("")}</ul>`:""
 return `<details class="selection" data-private-guide="${safe(c.id)}">
 <summary>${dates.length?"2027年度　":""}${safe(title)}${summary?`<small>${safe(summary)}</small>`:""}</summary>
 <small>公表資料を確認 ${privateChecked.replaceAll("-","/")}（日本時間）${primaryPublished?"<br>"+safe(primaryPublished):""}</small>
 ${caution?`<p class="review-note">${safe(caution)}</p>`:""}
 ${list(upcoming)}
 ${points.map(p=>`<p>${safe(p)}</p>`).join("")}
 ${past.length?`<details><summary>過ぎた日程（${past.length}件）</summary>${list(past)}</details>`:""}
 ${dates.length?'<p class="hint">日程は日本時間で、確認時点の予定です。受付状況や変更は出願前に学校の案内で確認してください。</p>':""}
 ${links.map(a=>`<div><a class="guide-source" href="${safe(a.url)}" target="_blank" rel="noopener noreferrer">${safe(a.label)} ↗</a>${a.published?`<small>${safe(a.published)}</small>`:""}</div>`).join("")}
 </details>`
}
