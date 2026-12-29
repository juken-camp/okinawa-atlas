import guide from "./selection.json" with {type:"json"}
import {safe,type Course,type School} from "./catalog.ts"
import {sources} from "./sources.ts"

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

